import * as THREE from 'three';
import { isInsideCityBounds } from '../../data/cityConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { hash2D } from './noise';
import {
  getBiomeAt,
  getMoistureAt,
  getRiverFactor,
  getTerrainHeight,
  getTerrainSlope,
  writeSurfaceColor,
} from './terrainMath';
import type { ProceduralTextures } from './textures';

interface ChunkEntry {
  key: string;
  level: number;
  ix: number;
  iz: number;
  size: number;
  worldX: number; // south-west corner in world meters
  worldZ: number;
  group: THREE.Group;
  terrainMesh: THREE.Mesh;
  lastUsedFrame: number;
}

interface PendingNode {
  key: string;
  level: number;
  ix: number;
  iz: number;
  size: number;
  worldX: number;
  worldZ: number;
  dist: number;
}

// Pre-allocated scratch helpers (zero GC inside update loops)
const _colorScratch: [number, number, number] = [0, 0, 0];
const _dummy = new THREE.Object3D();
const _tint = new THREE.Color();

/**
 * Streams a 500x500 km procedural country using a quadtree LOD hierarchy (~49x49 km active span),
 * vertical edge skirts to seal T-junctions, instanced forest & rock scatter on near chunks,
 * and floating-origin shifting to keep coordinates jitter-free at any location.
 */
export class ChunkManager {
  public readonly root = new THREE.Group();
  public originX = 0;
  public originZ = 0;

  private readonly cache = new Map<string, ChunkEntry>();
  private readonly terrainMaterial: THREE.MeshStandardMaterial;
  private readonly trunkGeo: THREE.CylinderGeometry;
  private readonly foliageLowerGeo: THREE.ConeGeometry;
  private readonly foliageUpperGeo: THREE.ConeGeometry;
  private readonly rockGeo: THREE.DodecahedronGeometry;
  private readonly trunkMat: THREE.MeshStandardMaterial;
  private readonly foliageMat: THREE.MeshStandardMaterial;
  private readonly rockMat: THREE.MeshStandardMaterial;
  private frameCounter = 0;
  private readonly maxCacheSize = 180;

  constructor(textures: ProceduralTextures) {
    this.root.name = 'TerrainChunkStreamer';

    this.terrainMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: textures.terrainDetail,
      roughnessMap: textures.terrainRoughness,
      roughness: 0.92,
      metalness: 0.02,
      envMapIntensity: 0.35,
    });

    // Composite conifer tree sub-geometries (bottom-center pivot at y=0)
    this.trunkGeo = new THREE.CylinderGeometry(0.45, 0.72, 4.6, 5);
    this.trunkGeo.translate(0, 2.3, 0);

    this.foliageLowerGeo = new THREE.ConeGeometry(4.2, 8.8, 6);
    this.foliageLowerGeo.translate(0, 7.2, 0);

    this.foliageUpperGeo = new THREE.ConeGeometry(2.9, 6.8, 6);
    this.foliageUpperGeo.translate(0, 12.1, 0);

    this.rockGeo = new THREE.DodecahedronGeometry(2.6, 0);
    this.rockGeo.scale(1.25, 0.75, 1.05);
    this.rockGeo.translate(0, 1.0, 0);

    this.trunkMat = new THREE.MeshStandardMaterial({
      color: 0x4f3b2b,
      roughness: 0.95,
      metalness: 0.0,
    });
    this.foliageMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, // tinted per-instance
      roughness: 0.86,
      metalness: 0.0,
    });
    this.rockMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, // tinted per-instance
      roughness: 0.9,
      metalness: 0.04,
    });
  }

  /** Shifts floating origin so local player coordinates stay close to (0, 0). */
  public applyOriginShift(deltaX: number, deltaZ: number): void {
    this.originX += deltaX;
    this.originZ += deltaZ;
    for (const entry of this.cache.values()) {
      entry.group.position.x = entry.worldX - this.originX;
      entry.group.position.z = entry.worldZ - this.originZ;
    }
  }

  /** Builds the initial terrain around spawn synchronously so the first frame is complete. */
  public preloadAround(worldX: number, worldZ: number): void {
    this.update(worldX, worldZ, true);
  }

  public update(playerWorldX: number, playerWorldZ: number, forceAll = false): void {
    this.frameCounter++;
    const desired = new Map<string, PendingNode>();

    const rootSize = WORLD_CONFIG.rootChunkSize;
    const baseIx = Math.floor(playerWorldX / rootSize);
    const baseIz = Math.floor(playerWorldZ / rootSize);

    // 3x3 root tiles = 49.152 km x 49.152 km active visible span
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const ix = baseIx + dx;
        const iz = baseIz + dz;
        const wx = ix * rootSize;
        const wz = iz * rootSize;
        if (
          wx + rootSize < -WORLD_CONFIG.halfWorldSize ||
          wx > WORLD_CONFIG.halfWorldSize ||
          wz + rootSize < -WORLD_CONFIG.halfWorldSize ||
          wz > WORLD_CONFIG.halfWorldSize
        ) {
          continue;
        }
        this.visitNode(0, ix, iz, rootSize, playerWorldX, playerWorldZ, desired);
      }
    }

    // Mark active chunks and queue missing ones nearest-first
    const pendingBuilds: PendingNode[] = [];
    for (const node of desired.values()) {
      const existing = this.cache.get(node.key);
      if (existing) {
        existing.group.visible = true;
        existing.lastUsedFrame = this.frameCounter;
        existing.group.position.x = existing.worldX - this.originX;
        existing.group.position.z = existing.worldZ - this.originZ;
      } else {
        pendingBuilds.push(node);
      }
    }

    pendingBuilds.sort((a, b) => a.dist - b.dist);
    const budget = forceAll ? pendingBuilds.length : WORLD_CONFIG.maxChunkBuildsPerFrame;
    for (let i = 0; i < Math.min(budget, pendingBuilds.length); i++) {
      const node = pendingBuilds[i];
      const entry = this.buildChunk(node);
      entry.lastUsedFrame = this.frameCounter;
      this.cache.set(node.key, entry);
      this.root.add(entry.group);
    }

    // Hide inactive chunks (keep cached briefly to avoid pop/rebuilds on turnbacks)
    for (const entry of this.cache.values()) {
      if (!desired.has(entry.key)) {
        entry.group.visible = false;
      }
    }

    // Evict stale LRU chunks
    if (this.cache.size > this.maxCacheSize) {
      const entries = Array.from(this.cache.values()).sort(
        (a, b) => a.lastUsedFrame - b.lastUsedFrame,
      );
      const removeCount = this.cache.size - this.maxCacheSize;
      for (let i = 0; i < removeCount; i++) {
        const victim = entries[i];
        if (!desired.has(victim.key)) {
          this.disposeChunk(victim);
          this.cache.delete(victim.key);
        }
      }
    }
  }

  private visitNode(
    level: number,
    ix: number,
    iz: number,
    size: number,
    px: number,
    pz: number,
    out: Map<string, PendingNode>,
  ): void {
    const worldX = ix * size;
    const worldZ = iz * size;
    const nearestX = Math.max(worldX, Math.min(px, worldX + size));
    const nearestZ = Math.max(worldZ, Math.min(pz, worldZ + size));
    const dist = Math.hypot(px - nearestX, pz - nearestZ);

    const splitThreshold = size * 1.18;
    if (level < WORLD_CONFIG.maxLodDepth && dist < splitThreshold) {
      const half = size * 0.5;
      const cx = ix * 2;
      const cz = iz * 2;
      this.visitNode(level + 1, cx, cz, half, px, pz, out);
      this.visitNode(level + 1, cx + 1, cz, half, px, pz, out);
      this.visitNode(level + 1, cx, cz + 1, half, px, pz, out);
      this.visitNode(level + 1, cx + 1, cz + 1, half, px, pz, out);
    } else {
      const key = `${level}:${ix}:${iz}`;
      out.set(key, { key, level, ix, iz, size, worldX, worldZ, dist });
    }
  }

  private buildChunk(node: PendingNode): ChunkEntry {
    const { level, ix, iz, size, worldX, worldZ } = node;
    const segs =
      level >= 5
        ? WORLD_CONFIG.chunkSegments
        : level >= 3
          ? 16
          : 12;
    const detail = level >= 4 ? 'full' : 'coarse';
    const step = size / segs;

    const rowLen = segs + 1;
    const gridVertCount = rowLen * rowLen;
    // Four edge skirts share top row vertices and append one bottom vertex per edge point.
    const totalVerts = gridVertCount + rowLen * 4;

    const positions = new Float32Array(totalVerts * 3);
    const colors = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    const uvScale = 1 / 42; // 42m world tile for subtle grain texture

    for (let gz = 0; gz <= segs; gz++) {
      const wz = worldZ + gz * step;
      for (let gx = 0; gx <= segs; gx++) {
        const wx = worldX + gx * step;
        const idx = gz * rowLen + gx;
        const h = getTerrainHeight(wx, wz, detail);

        const p3 = idx * 3;
        positions[p3] = gx * step;
        positions[p3 + 1] = h;
        positions[p3 + 2] = gz * step;

        const slope = getTerrainSlope(wx, wz, Math.max(8, step * 0.65));
        const moisture = getMoistureAt(wx, wz);
        writeSurfaceColor(_colorScratch, wx, wz, h, slope, moisture);
        colors[p3] = _colorScratch[0];
        colors[p3 + 1] = _colorScratch[1];
        colors[p3 + 2] = _colorScratch[2];

        const p2 = idx * 2;
        uvs[p2] = wx * uvScale;
        uvs[p2 + 1] = wz * uvScale;
      }
    }

    const indices = new Uint32Array(segs * segs * 6 + segs * 4 * 6);
    let ptr = 0;

    for (let gz = 0; gz < segs; gz++) {
      for (let gx = 0; gx < segs; gx++) {
        const a = gz * rowLen + gx;
        const b = a + 1;
        const c = a + rowLen;
        const d = c + 1;
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = b;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }

    const skirtDepth = size * 0.08 + 14;
    let vCursor = gridVertCount;

    const buildEdgeSkirt = (indexAt: (k: number) => number, flip: boolean) => {
      const botStart = vCursor;
      for (let k = 0; k < rowLen; k++) {
        const src = indexAt(k);
        const dst = vCursor++;
        const s3 = src * 3;
        const d3 = dst * 3;
        positions[d3] = positions[s3];
        positions[d3 + 1] = positions[s3 + 1] - skirtDepth;
        positions[d3 + 2] = positions[s3 + 2];
        colors[d3] = colors[s3] * 0.88;
        colors[d3 + 1] = colors[s3 + 1] * 0.88;
        colors[d3 + 2] = colors[s3 + 2] * 0.88;
        uvs[dst * 2] = uvs[src * 2];
        uvs[dst * 2 + 1] = uvs[src * 2 + 1];
      }
      for (let k = 0; k < segs; k++) {
        const t0 = indexAt(k);
        const t1 = indexAt(k + 1);
        const b0 = botStart + k;
        const b1 = botStart + k + 1;
        if (!flip) {
          indices[ptr++] = t0;
          indices[ptr++] = b0;
          indices[ptr++] = t1;
          indices[ptr++] = t1;
          indices[ptr++] = b0;
          indices[ptr++] = b1;
        } else {
          indices[ptr++] = t0;
          indices[ptr++] = t1;
          indices[ptr++] = b0;
          indices[ptr++] = t1;
          indices[ptr++] = b1;
          indices[ptr++] = b0;
        }
      }
    };

    buildEdgeSkirt((k) => k, true); // z = 0
    buildEdgeSkirt((k) => segs * rowLen + k, false); // z = size
    buildEdgeSkirt((k) => k * rowLen, false); // x = 0
    buildEdgeSkirt((k) => k * rowLen + segs, true); // x = size

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();

    const terrainMesh = new THREE.Mesh(geo, this.terrainMaterial);
    terrainMesh.receiveShadow = level >= 4;
    terrainMesh.castShadow = false;

    const group = new THREE.Group();
    group.position.set(worldX - this.originX, 0, worldZ - this.originZ);
    group.add(terrainMesh);

    if (level >= 5) {
      this.populateChunkProps(group, worldX, worldZ, size, level, ix, iz);
    }

    return {
      key: node.key,
      level,
      ix,
      iz,
      size,
      worldX,
      worldZ,
      group,
      terrainMesh,
      lastUsedFrame: this.frameCounter,
    };
  }

  private populateChunkProps(
    group: THREE.Group,
    worldX: number,
    worldZ: number,
    size: number,
    level: number,
    ix: number,
    iz: number,
  ): void {
    const seedBase = WORLD_CONFIG.seed + level * 9973 + ix * 313 + iz * 719;
    const candidateTrees = level === 6 ? 26 : 14;
    const treeTransforms: Array<{ x: number; y: number; z: number; sx: number; sy: number; rot: number; tint: number }> = [];
    const rockTransforms: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rot: number; tint: number }> = [];

    for (let i = 0; i < candidateTrees; i++) {
      const rx = hash2D(i * 3, ix + level * 7, seedBase);
      const rz = hash2D(iz + level * 11, i * 5 + 1, seedBase + 19);
      const lx = rx * size;
      const lz = rz * size;
      const wx = worldX + lx;
      const wz = worldZ + lz;

      // Keep spawn overlook and Solis Prime city grid clear of wild trees.
      if (Math.hypot(wx - WORLD_CONFIG.spawnX, wz - WORLD_CONFIG.spawnZ) < 42) continue;
      if (isInsideCityBounds(wx, wz, 34)) continue;
      if (getRiverFactor(wx, wz) > 0.42) continue;

      const h = getTerrainHeight(wx, wz, 'full');
      if (h < 7 || h > 420) continue;
      const slope = getTerrainSlope(wx, wz, 8);
      if (slope > 0.25) continue;

      const biome = getBiomeAt(wx, wz, h, slope);
      if (biome === 'plateau') continue;

      const chance = biome === 'forest' ? 0.92 : biome === 'plains' ? 0.26 : 0.18;
      if (hash2D(i, i + 41, seedBase + 53) > chance) continue;

      const scaleBase = 0.85 + hash2D(i + 7, i + 3, seedBase + 71) * 0.65;
      treeTransforms.push({
        x: lx,
        y: h - 0.35, // seat trunk firmly into slope
        z: lz,
        sx: scaleBase * (0.88 + hash2D(i + 2, 9, seedBase) * 0.24),
        sy: scaleBase * (0.9 + hash2D(9, i + 2, seedBase) * 0.32),
        rot: hash2D(i, 19, seedBase + 101) * Math.PI * 2,
        tint: hash2D(i + 13, i + 17, seedBase + 131),
      });
    }

    const candidateRocks = level === 6 ? 9 : 4;
    for (let i = 0; i < candidateRocks; i++) {
      const lx = hash2D(i * 7 + 3, iz, seedBase + 221) * size;
      const lz = hash2D(ix, i * 11 + 5, seedBase + 263) * size;
      const wx = worldX + lx;
      const wz = worldZ + lz;
      if (Math.hypot(wx - WORLD_CONFIG.spawnX, wz - WORLD_CONFIG.spawnZ) < 28) continue;
      if (isInsideCityBounds(wx, wz, 28)) continue;
      const h = getTerrainHeight(wx, wz, 'full');
      if (h < 2) continue;
      const slope = getTerrainSlope(wx, wz, 8);
      const scale = 0.7 + hash2D(i + 5, 29, seedBase + 301) * (slope > 0.22 ? 2.4 : 1.15);
      rockTransforms.push({
        x: lx,
        y: h - 0.55 * scale,
        z: lz,
        sx: scale * (0.85 + hash2D(i, 1, seedBase + 331) * 0.45),
        sy: scale * (0.65 + hash2D(1, i, seedBase + 351) * 0.5),
        sz: scale * (0.85 + hash2D(i, 3, seedBase + 371) * 0.45),
        rot: hash2D(i, 7, seedBase + 391) * Math.PI * 2,
        tint: hash2D(i + 19, 13, seedBase + 409),
      });
    }

    if (treeTransforms.length > 0) {
      const count = treeTransforms.length;
      const trunks = new THREE.InstancedMesh(this.trunkGeo, this.trunkMat, count);
      const lower = new THREE.InstancedMesh(this.foliageLowerGeo, this.foliageMat, count);
      const upper = new THREE.InstancedMesh(this.foliageUpperGeo, this.foliageMat, count);

      trunks.castShadow = level === 6;
      lower.castShadow = level === 6;
      upper.castShadow = level === 6;
      lower.receiveShadow = true;
      upper.receiveShadow = true;

      for (let i = 0; i < count; i++) {
        const t = treeTransforms[i];
        _dummy.position.set(t.x, t.y, t.z);
        _dummy.rotation.set(0, t.rot, 0);
        _dummy.scale.set(t.sx, t.sy, t.sx);
        _dummy.updateMatrix();
        trunks.setMatrixAt(i, _dummy.matrix);
        lower.setMatrixAt(i, _dummy.matrix);
        upper.setMatrixAt(i, _dummy.matrix);

        // Varied evergreen pine / deep cypress hues
        _tint.setHSL(0.29 + (t.tint - 0.5) * 0.08, 0.34 + t.tint * 0.14, 0.19 + t.tint * 0.1);
        lower.setColorAt(i, _tint);
        _tint.offsetHSL(0.01, 0.02, 0.04);
        upper.setColorAt(i, _tint);
      }

      trunks.instanceMatrix.needsUpdate = true;
      lower.instanceMatrix.needsUpdate = true;
      upper.instanceMatrix.needsUpdate = true;
      if (lower.instanceColor) lower.instanceColor.needsUpdate = true;
      if (upper.instanceColor) upper.instanceColor.needsUpdate = true;
      trunks.computeBoundingSphere();
      lower.computeBoundingSphere();
      upper.computeBoundingSphere();

      group.add(trunks, lower, upper);
    }

    if (rockTransforms.length > 0) {
      const rocks = new THREE.InstancedMesh(this.rockGeo, this.rockMat, rockTransforms.length);
      rocks.castShadow = level === 6;
      rocks.receiveShadow = true;
      for (let i = 0; i < rockTransforms.length; i++) {
        const r = rockTransforms[i];
        _dummy.position.set(r.x, r.y, r.z);
        _dummy.rotation.set(r.tint * 0.4, r.rot, (r.tint - 0.5) * 0.3);
        _dummy.scale.set(r.sx, r.sy, r.sz);
        _dummy.updateMatrix();
        rocks.setMatrixAt(i, _dummy.matrix);
        const shade = 0.36 + r.tint * 0.18;
        _tint.setRGB(shade, shade * 1.01, shade * 1.04);
        rocks.setColorAt(i, _tint);
      }
      rocks.instanceMatrix.needsUpdate = true;
      if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
      rocks.computeBoundingSphere();
      group.add(rocks);
    }
  }

  private disposeChunk(entry: ChunkEntry): void {
    this.root.remove(entry.group);
    entry.terrainMesh.geometry.dispose();
  }

  public dispose(): void {
    for (const entry of this.cache.values()) {
      this.disposeChunk(entry);
    }
    this.cache.clear();
    this.terrainMaterial.dispose();
    this.trunkGeo.dispose();
    this.foliageLowerGeo.dispose();
    this.foliageUpperGeo.dispose();
    this.rockGeo.dispose();
    this.trunkMat.dispose();
    this.foliageMat.dispose();
    this.rockMat.dispose();
  }
}
