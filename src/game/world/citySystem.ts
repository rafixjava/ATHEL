import * as THREE from 'three';
import { CITY_CONFIG, type CityColliderBox } from '../../data/cityConfig';
import { createCityTextures, type CityTextures } from './cityTextures';

interface DistrictChunk {
  id: string;
  centerX: number; // local offset relative to city center
  centerZ: number;
  lod0Group: THREE.Group;
  lod1Group: THREE.Group;
}

interface VehicleAgent {
  axis: 'x' | 'z';
  laneOffset: number; // perpendicular offset from city center
  pos: number; // longitudinal coordinate in [-halfSpan, halfSpan]
  dir: 1 | -1;
  speed: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  colorHex: number;
}

interface PedestrianAgent {
  axis: 'x' | 'z';
  fixedCoord: number; // sidewalk centerline offset
  pos: number;
  dir: 1 | -1;
  speed: number;
  phase: number;
  heightScale: number;
  colorHex: number;
}

const _dummy = new THREE.Object3D();
const _tint = new THREE.Color();
const _colA = new THREE.Color();
const _colB = new THREE.Color();

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Procedural Solis Prime capital city near spawn:
 * - 7x7 city block grid divided into 4 streaming district chunks (LOD0 detail + LOD1 skyline boxes)
 * - 4 hero-scale landmarks (Aethel Spire, Solaris Gate arch, Council Rotunda, Astral Observatory)
 * - Instanced autonomous traffic & sidewalk pedestrians (slowed smoothly by Time Slow!)
 * - Mirrored Echo Realm transformation (same solid footprint & collisions, astral obsidian/violet facade)
 * - Spatial-hashed AABB colliders for smooth wall-sliding, rooftop landings, and arch fly-throughs
 */
export class CitySystem {
  public readonly root = new THREE.Group();
  public readonly colliders: CityColliderBox[] = [];

  private originX = 0;
  private originZ = 0;
  private readonly textures: CityTextures;

  // Shared materials animated smoothly on Phase Shift
  private readonly facadeMat: THREE.MeshStandardMaterial;
  private readonly roofMat: THREE.MeshStandardMaterial;
  private readonly roadMat: THREE.MeshStandardMaterial;
  private readonly sidewalkMat: THREE.MeshStandardMaterial;
  private readonly landmarkMat: THREE.MeshStandardMaterial;
  private readonly beaconMat: THREE.MeshBasicMaterial;
  private readonly lampGlowMat: THREE.MeshBasicMaterial;
  private readonly vehicleBodyMat: THREE.MeshStandardMaterial;
  private readonly vehicleHeadMat: THREE.MeshBasicMaterial;
  private readonly pedMat: THREE.MeshStandardMaterial;
  private readonly lod1Mat: THREE.MeshStandardMaterial;
  private readonly phaseHoloMat: THREE.MeshBasicMaterial;

  // District chunks (NE / NW / SE / SW)
  private readonly chunks: DistrictChunk[] = [];
  private readonly landmarksGroup = new THREE.Group();
  private readonly phaseOverlayGroup = new THREE.Group();
  private readonly observatoryRing: THREE.Mesh;
  private readonly spireHalo: THREE.Mesh;

  // Traffic & pedestrians
  private readonly vehicles: VehicleAgent[] = [];
  private readonly vehicleBodyMesh: THREE.InstancedMesh;
  private readonly vehicleCabinMesh: THREE.InstancedMesh;
  private readonly vehicleLightMesh: THREE.InstancedMesh;
  private readonly peds: PedestrianAgent[] = [];
  private readonly pedBodyMesh: THREE.InstancedMesh;
  private readonly pedHeadMesh: THREE.InstancedMesh;
  private trafficVisible = true;

  // Spatial bucket lookup for ultra-fast collision checks (7x7 cells + margin)
  private readonly buckets: CityColliderBox[][] = [];
  private readonly bucketCols = CITY_CONFIG.gridCols;
  private readonly bucketRows = CITY_CONFIG.gridRows;

  // Shared disposable geometries
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];

  constructor(maxAnisotropy: number) {
    this.root.name = 'SolisPrimeCity';
    this.root.position.set(CITY_CONFIG.centerX, 0, CITY_CONFIG.centerZ);

    this.textures = createCityTextures(maxAnisotropy);

    // Initialize spatial buckets
    for (let i = 0; i < this.bucketCols * this.bucketRows; i++) {
      this.buckets.push([]);
    }

    // Core shared PBR materials
    this.facadeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.facadeAlbedo,
      emissive: CITY_CONFIG.normalPalette.emissive,
      emissiveMap: this.textures.facadeEmissive,
      emissiveIntensity: CITY_CONFIG.normalPalette.emissiveIntensity,
      roughness: 0.42,
      metalness: 0.45,
      envMapIntensity: 0.9,
    });
    this.roofMat = new THREE.MeshStandardMaterial({
      color: 0x565f6b,
      roughness: 0.85,
      metalness: 0.15,
    });
    this.roadMat = new THREE.MeshStandardMaterial({
      color: CITY_CONFIG.normalPalette.road,
      map: this.textures.roadSurface,
      roughness: 0.92,
      metalness: 0.05,
    });
    this.sidewalkMat = new THREE.MeshStandardMaterial({
      color: CITY_CONFIG.normalPalette.sidewalk,
      map: this.textures.sidewalkSurface,
      roughness: 0.88,
      metalness: 0.04,
    });
    this.landmarkMat = new THREE.MeshStandardMaterial({
      color: CITY_CONFIG.normalPalette.landmarkTrim,
      roughness: 0.28,
      metalness: 0.65,
      envMapIntensity: 1.0,
    });
    this.beaconMat = new THREE.MeshBasicMaterial({
      color: CITY_CONFIG.normalPalette.beacon,
      transparent: true,
      opacity: 0.92,
    });
    this.lampGlowMat = new THREE.MeshBasicMaterial({
      color: CITY_CONFIG.normalPalette.streetLight,
    });
    this.vehicleBodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.35,
      metalness: 0.55,
    });
    this.vehicleHeadMat = new THREE.MeshBasicMaterial({
      color: 0xfff3c4,
    });
    this.pedMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.05,
    });
    this.lod1Mat = new THREE.MeshStandardMaterial({
      color: 0x8d9eb0,
      roughness: 0.62,
      metalness: 0.32,
      emissive: 0x1a2636,
      emissiveIntensity: 0.12,
    });
    this.phaseHoloMat = new THREE.MeshBasicMaterial({
      color: 0xc084fc,
      transparent: true,
      opacity: 0,
      wireframe: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.sharedMats.push(
      this.facadeMat,
      this.roofMat,
      this.roadMat,
      this.sidewalkMat,
      this.landmarkMat,
      this.beaconMat,
      this.lampGlowMat,
      this.vehicleBodyMat,
      this.vehicleHeadMat,
      this.pedMat,
      this.lod1Mat,
      this.phaseHoloMat,
    );

    // 1. Build ground boulevard deck + south approach highway from Vance Overlook
    this.buildRoadDeck();

    // 2. Build 4 district chunks (buildings, sidewalks, streetlights, LOD0 + LOD1)
    this.buildDistrictChunks();

    // 3. Build 4 signature landmarks (Aethel Spire, Solaris Gate, Council Rotunda, Astral Observatory)
    const { observatoryRing, spireHalo } = this.buildLandmarks();
    this.observatoryRing = observatoryRing;
    this.spireHalo = spireHalo;
    this.root.add(this.landmarksGroup);

    // 4. Phase Realm astral silhouette rings hovering around landmarks
    this.phaseOverlayGroup.visible = false;
    this.root.add(this.phaseOverlayGroup);

    // 5. Build instanced traffic & pedestrians
    const traffic = this.buildTraffic();
    this.vehicleBodyMesh = traffic.body;
    this.vehicleCabinMesh = traffic.cabin;
    this.vehicleLightMesh = traffic.lights;

    const people = this.buildPedestrians();
    this.pedBodyMesh = people.body;
    this.pedHeadMesh = people.head;
  }

  private blockCenter(col: number, row: number): { x: number; z: number } {
    const start = -CITY_CONFIG.halfSpan + CITY_CONFIG.roadWidth + CITY_CONFIG.blockSize * 0.5;
    return {
      x: start + col * CITY_CONFIG.cellPitch,
      z: start + row * CITY_CONFIG.cellPitch,
    };
  }

  private registerCollider(
    localMinX: number,
    localMaxX: number,
    minY: number,
    maxY: number,
    localMinZ: number,
    localMaxZ: number,
    label?: string,
  ): void {
    const box: CityColliderBox = {
      minX: CITY_CONFIG.centerX + localMinX,
      maxX: CITY_CONFIG.centerX + localMaxX,
      minY,
      maxY,
      minZ: CITY_CONFIG.centerZ + localMinZ,
      maxZ: CITY_CONFIG.centerZ + localMaxZ,
      label,
    };
    this.colliders.push(box);

    // Insert into every overlapping cell bucket for O(1) lookup
    const minC = Math.max(0, Math.min(this.bucketCols - 1, this.worldToCol(box.minX)));
    const maxC = Math.max(0, Math.min(this.bucketCols - 1, this.worldToCol(box.maxX)));
    const minR = Math.max(0, Math.min(this.bucketRows - 1, this.worldToRow(box.minZ)));
    const maxR = Math.max(0, Math.min(this.bucketRows - 1, this.worldToRow(box.maxZ)));
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        this.buckets[r * this.bucketCols + c].push(box);
      }
    }
  }

  private worldToCol(wx: number): number {
    const lx = wx - CITY_CONFIG.centerX + CITY_CONFIG.halfSpan;
    return Math.floor(lx / CITY_CONFIG.cellPitch);
  }

  private worldToRow(wz: number): number {
    const lz = wz - CITY_CONFIG.centerZ + CITY_CONFIG.halfSpan;
    return Math.floor(lz / CITY_CONFIG.cellPitch);
  }

  private buildRoadDeck(): void {
    const span = CITY_CONFIG.halfSpan * 2;
    const baseGeo = new THREE.PlaneGeometry(span + 16, span + 16);
    baseGeo.rotateX(-Math.PI / 2);
    this.sharedGeos.push(baseGeo);

    // Asphalt base pad slightly above exact 42.0m terrain terrace (no z-fighting!)
    const padMat = new THREE.MeshStandardMaterial({
      color: 0x2c323b,
      roughness: 0.94,
      metalness: 0.04,
    });
    this.sharedMats.push(padMat);
    const pad = new THREE.Mesh(baseGeo, padMat);
    pad.position.y = CITY_CONFIG.groundY + 0.04;
    pad.receiveShadow = true;
    this.root.add(pad);

    // Road lane strips along every boulevard axis (8 N/S + 8 E/W)
    const nsGeo = new THREE.PlaneGeometry(CITY_CONFIG.roadWidth, span);
    nsGeo.rotateX(-Math.PI / 2);
    this.sharedGeos.push(nsGeo);
    const roadTex = this.textures.roadSurface;
    roadTex.repeat.set(1, Math.round(span / 26));

    const ewGeo = new THREE.PlaneGeometry(CITY_CONFIG.roadWidth, span);
    ewGeo.rotateX(-Math.PI / 2);
    ewGeo.rotateY(Math.PI / 2);
    this.sharedGeos.push(ewGeo);

    const nsInst = new THREE.InstancedMesh(nsGeo, this.roadMat, CITY_CONFIG.gridCols + 1);
    const ewInst = new THREE.InstancedMesh(ewGeo, this.roadMat, CITY_CONFIG.gridRows + 1);
    nsInst.receiveShadow = true;
    ewInst.receiveShadow = true;

    for (let i = 0; i <= CITY_CONFIG.gridCols; i++) {
      const offset = -CITY_CONFIG.halfSpan + CITY_CONFIG.roadWidth * 0.5 + i * CITY_CONFIG.cellPitch;
      _dummy.position.set(offset, CITY_CONFIG.roadY + 0.02, 0);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      nsInst.setMatrixAt(i, _dummy.matrix);
    }
    for (let i = 0; i <= CITY_CONFIG.gridRows; i++) {
      const offset = -CITY_CONFIG.halfSpan + CITY_CONFIG.roadWidth * 0.5 + i * CITY_CONFIG.cellPitch;
      _dummy.position.set(0, CITY_CONFIG.roadY + 0.03, offset);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      ewInst.setMatrixAt(i, _dummy.matrix);
    }
    nsInst.instanceMatrix.needsUpdate = true;
    ewInst.instanceMatrix.needsUpdate = true;
    this.root.add(nsInst, ewInst);

    // Scenic South Approach Causeway connecting Solaris Gate toward Vance Overlook!
    const causewayLen = 280;
    const cwGeo = new THREE.PlaneGeometry(24, causewayLen);
    cwGeo.rotateX(-Math.PI / 2);
    this.sharedGeos.push(cwGeo);
    const cw = new THREE.Mesh(cwGeo, padMat);
    cw.position.set(0, CITY_CONFIG.roadY + 0.01, CITY_CONFIG.halfSpan + causewayLen * 0.5 - 4);
    cw.receiveShadow = true;
    this.root.add(cw);
  }

  private buildDistrictChunks(): void {
    const rand = seededRand(CITY_CONFIG.seed);
    const { landmarks } = CITY_CONFIG;
    const isLandmark = (c: number, r: number) =>
      (c === landmarks.spire.col && r === landmarks.spire.row) ||
      (c === landmarks.arch.col && r === landmarks.arch.row) ||
      (c === landmarks.rotunda.col && r === landmarks.rotunda.row) ||
      (c === landmarks.observatory.col && r === landmarks.observatory.row);

    const chunkDefs = [
      { id: 'NW', minC: 0, maxC: 3, minR: 0, maxR: 3 },
      { id: 'NE', minC: 4, maxC: 6, minR: 0, maxR: 3 },
      { id: 'SW', minC: 0, maxC: 3, minR: 4, maxR: 6 },
      { id: 'SE', minC: 4, maxC: 6, minR: 4, maxR: 6 },
    ];

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    boxGeo.translate(0, 0.5, 0);
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.2, 6.2, 5);
    poleGeo.translate(0, 3.1, 0);
    const bulbGeo = new THREE.SphereGeometry(0.45, 6, 5);
    this.sharedGeos.push(boxGeo, poleGeo, bulbGeo);

    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x3b4450,
      roughness: 0.65,
      metalness: 0.6,
    });
    this.sharedMats.push(poleMat);

    for (const def of chunkDefs) {
      const lod0Group = new THREE.Group();
      const lod1Group = new THREE.Group();
      lod0Group.name = `CityChunk_${def.id}_LOD0`;
      lod1Group.name = `CityChunk_${def.id}_LOD1`;

      const sidewalkList: Array<{ x: number; z: number; w: number; d: number }> = [];
      const towerList: Array<{
        x: number;
        z: number;
        w: number;
        h: number;
        d: number;
        baseY: number;
        hueShift: number;
        sat: number;
        lit: number;
      }> = [];
      const capList: Array<{ x: number; y: number; z: number; w: number; h: number; d: number }> = [];
      const lampList: Array<{ x: number; z: number }> = [];

      let sumX = 0;
      let sumZ = 0;
      let blockCount = 0;

      for (let r = def.minR; r <= def.maxR; r++) {
        for (let c = def.minC; c <= def.maxC; c++) {
          const bc = this.blockCenter(c, r);
          sumX += bc.x;
          sumZ += bc.z;
          blockCount++;

          // Raised sidewalk slab for EVERY block (including landmark plazas!)
          sidewalkList.push({
            x: bc.x,
            z: bc.z,
            w: CITY_CONFIG.blockSize,
            d: CITY_CONFIG.blockSize,
          });

          // Corner streetlights along sidewalks
          const off = CITY_CONFIG.blockSize * 0.5 - 2.0;
          lampList.push(
            { x: bc.x - off, z: bc.z - off },
            { x: bc.x + off, z: bc.z - off },
            { x: bc.x - off, z: bc.z + off },
            { x: bc.x + off, z: bc.z + off },
          );

          if (isLandmark(c, r)) continue;

          // Distance from downtown Aethel Spire drives realistic skyline taper
          const distFromCore = Math.hypot(c - landmarks.spire.col, r - landmarks.spire.row);
          const downtownFactor = THREE.MathUtils.clamp(1 - distFromCore / 4.2, 0.15, 1.0);

          const innerSpan = CITY_CONFIG.blockSize - CITY_CONFIG.sidewalkWidth * 2;
          const layoutRoll = rand();

          if (layoutRoll < 0.36 && downtownFactor > 0.45) {
            // Single sleek high-rise podium + setback tower
            const pw = innerSpan * (0.86 + rand() * 0.1);
            const pd = innerSpan * (0.86 + rand() * 0.1);
            const ph = 12 + rand() * 10;
            const tw = pw * (0.62 + rand() * 0.18);
            const td = pd * (0.62 + rand() * 0.18);
            const th = 46 + downtownFactor * 92 + rand() * 44;

            const tint = rand();
            towerList.push({
              x: bc.x,
              z: bc.z,
              w: pw,
              h: ph,
              d: pd,
              baseY: CITY_CONFIG.sidewalkY,
              hueShift: 0.56 + (tint - 0.5) * 0.08,
              sat: 0.14 + rand() * 0.12,
              lit: 0.62 + rand() * 0.22,
            });
            towerList.push({
              x: bc.x,
              z: bc.z,
              w: tw,
              h: th,
              d: td,
              baseY: CITY_CONFIG.sidewalkY + ph,
              hueShift: 0.58 + (tint - 0.5) * 0.1,
              sat: 0.18 + rand() * 0.16,
              lit: 0.68 + rand() * 0.24,
            });
            capList.push({
              x: bc.x,
              y: CITY_CONFIG.sidewalkY + ph + th,
              z: bc.z,
              w: tw * 0.62,
              h: 4.5 + rand() * 4.5,
              d: td * 0.62,
            });
            this.registerCollider(
              bc.x - pw * 0.5,
              bc.x + pw * 0.5,
              CITY_CONFIG.sidewalkY,
              CITY_CONFIG.sidewalkY + ph,
              bc.z - pd * 0.5,
              bc.z + pd * 0.5,
            );
            this.registerCollider(
              bc.x - tw * 0.5,
              bc.x + tw * 0.5,
              CITY_CONFIG.sidewalkY + ph,
              CITY_CONFIG.sidewalkY + ph + th,
              bc.z - td * 0.5,
              bc.z + td * 0.5,
            );
          } else {
            // 2x2 sub-lots with varied apartments / offices and cozy central alleyway
            const subSize = innerSpan * 0.44;
            const subOff = innerSpan * 0.26;
            for (let sz = -1; sz <= 1; sz += 2) {
              for (let sx = -1; sx <= 1; sx += 2) {
                if (rand() < 0.12) continue; // breathing room courtyard
                const bx = bc.x + sx * subOff;
                const bz = bc.z + sz * subOff;
                const bw = subSize * (0.76 + rand() * 0.24);
                const bd = subSize * (0.76 + rand() * 0.24);
                const bh = 18 + downtownFactor * 54 + rand() * 34;

                const warmBias = rand() > 0.55;
                towerList.push({
                  x: bx,
                  z: bz,
                  w: bw,
                  h: bh,
                  d: bd,
                  baseY: CITY_CONFIG.sidewalkY,
                  hueShift: warmBias ? 0.08 + rand() * 0.05 : 0.57 + rand() * 0.06,
                  sat: warmBias ? 0.14 : 0.16,
                  lit: 0.64 + rand() * 0.24,
                });
                capList.push({
                  x: bx,
                  y: CITY_CONFIG.sidewalkY + bh,
                  z: bz,
                  w: bw * 0.88,
                  h: 1.4 + rand() * 2.2,
                  d: bd * 0.88,
                });
                this.registerCollider(
                  bx - bw * 0.5,
                  bx + bw * 0.5,
                  CITY_CONFIG.sidewalkY,
                  CITY_CONFIG.sidewalkY + bh,
                  bz - bd * 0.5,
                  bz + bd * 0.5,
                );
              }
            }
          }
        }
      }

      // Build InstancedMeshes for LOD0
      if (sidewalkList.length > 0) {
        const swMesh = new THREE.InstancedMesh(boxGeo, this.sidewalkMat, sidewalkList.length);
        swMesh.receiveShadow = true;
        for (let i = 0; i < sidewalkList.length; i++) {
          const s = sidewalkList[i];
          _dummy.position.set(s.x, CITY_CONFIG.roadY, s.z);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(s.w, CITY_CONFIG.sidewalkY - CITY_CONFIG.roadY, s.d);
          _dummy.updateMatrix();
          swMesh.setMatrixAt(i, _dummy.matrix);
        }
        swMesh.instanceMatrix.needsUpdate = true;
        swMesh.computeBoundingSphere();
        lod0Group.add(swMesh);
      }

      if (towerList.length > 0) {
        const twMesh = new THREE.InstancedMesh(boxGeo, this.facadeMat, towerList.length);
        const lod1Mesh = new THREE.InstancedMesh(boxGeo, this.lod1Mat, towerList.length);
        twMesh.castShadow = true;
        twMesh.receiveShadow = true;
        for (let i = 0; i < towerList.length; i++) {
          const t = towerList[i];
          _dummy.position.set(t.x, t.baseY, t.z);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(t.w, t.h, t.d);
          _dummy.updateMatrix();
          twMesh.setMatrixAt(i, _dummy.matrix);
          lod1Mesh.setMatrixAt(i, _dummy.matrix);

          _tint.setHSL(t.hueShift, t.sat, t.lit);
          twMesh.setColorAt(i, _tint);
          lod1Mesh.setColorAt(i, _tint);
        }
        twMesh.instanceMatrix.needsUpdate = true;
        lod1Mesh.instanceMatrix.needsUpdate = true;
        if (twMesh.instanceColor) twMesh.instanceColor.needsUpdate = true;
        if (lod1Mesh.instanceColor) lod1Mesh.instanceColor.needsUpdate = true;
        twMesh.computeBoundingSphere();
        lod1Mesh.computeBoundingSphere();
        lod0Group.add(twMesh);
        lod1Group.add(lod1Mesh);
      }

      if (capList.length > 0) {
        const capMesh = new THREE.InstancedMesh(boxGeo, this.roofMat, capList.length);
        capMesh.receiveShadow = true;
        for (let i = 0; i < capList.length; i++) {
          const c = capList[i];
          _dummy.position.set(c.x, c.y, c.z);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(c.w, c.h, c.d);
          _dummy.updateMatrix();
          capMesh.setMatrixAt(i, _dummy.matrix);
        }
        capMesh.instanceMatrix.needsUpdate = true;
        capMesh.computeBoundingSphere();
        lod0Group.add(capMesh);
      }

      if (lampList.length > 0) {
        const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampList.length);
        const bulbs = new THREE.InstancedMesh(bulbGeo, this.lampGlowMat, lampList.length);
        for (let i = 0; i < lampList.length; i++) {
          const l = lampList[i];
          _dummy.position.set(l.x, CITY_CONFIG.sidewalkY, l.z);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(1, 1, 1);
          _dummy.updateMatrix();
          poles.setMatrixAt(i, _dummy.matrix);

          _dummy.position.set(l.x, CITY_CONFIG.sidewalkY + 6.3, l.z);
          _dummy.updateMatrix();
          bulbs.setMatrixAt(i, _dummy.matrix);
        }
        poles.instanceMatrix.needsUpdate = true;
        bulbs.instanceMatrix.needsUpdate = true;
        poles.computeBoundingSphere();
        bulbs.computeBoundingSphere();
        lod0Group.add(poles, bulbs);
      }

      lod1Group.visible = false;
      this.root.add(lod0Group, lod1Group);
      this.chunks.push({
        id: def.id,
        centerX: blockCount > 0 ? sumX / blockCount : 0,
        centerZ: blockCount > 0 ? sumZ / blockCount : 0,
        lod0Group,
        lod1Group,
      });
    }
  }

  private buildLandmarks(): { observatoryRing: THREE.Mesh; spireHalo: THREE.Mesh } {
    const sy = CITY_CONFIG.sidewalkY;
    const { landmarks } = CITY_CONFIG;

    // --- 1. Aethel Spire (centerpiece 210m supertall tower) ---
    const sp = this.blockCenter(landmarks.spire.col, landmarks.spire.row);
    const spireGroup = new THREE.Group();
    spireGroup.position.set(sp.x, sy, sp.z);

    const pBaseGeo = new THREE.CylinderGeometry(28, 34, 16, 8);
    const shaft1Geo = new THREE.CylinderGeometry(16, 22, 92, 8);
    const shaft2Geo = new THREE.CylinderGeometry(9, 15, 72, 8);
    const needleGeo = new THREE.CylinderGeometry(0.6, 4.2, 42, 6);
    const haloGeo = new THREE.TorusGeometry(22, 1.1, 10, 36);
    haloGeo.rotateX(Math.PI / 2);
    this.sharedGeos.push(pBaseGeo, shaft1Geo, shaft2Geo, needleGeo, haloGeo);

    const pBase = new THREE.Mesh(pBaseGeo, this.landmarkMat);
    pBase.position.y = 8;
    pBase.castShadow = true;
    pBase.receiveShadow = true;
    const shaft1 = new THREE.Mesh(shaft1Geo, this.facadeMat);
    shaft1.position.y = 16 + 46;
    shaft1.castShadow = true;
    shaft1.receiveShadow = true;
    const shaft2 = new THREE.Mesh(shaft2Geo, this.landmarkMat);
    shaft2.position.y = 108 + 36;
    shaft2.castShadow = true;
    const needle = new THREE.Mesh(needleGeo, this.landmarkMat);
    needle.position.y = 180 + 21;
    const beaconGeo = new THREE.SphereGeometry(2.6, 10, 8);
    this.sharedGeos.push(beaconGeo);
    const beacon = new THREE.Mesh(beaconGeo, this.beaconMat);
    beacon.position.y = 223;
    const spireHalo = new THREE.Mesh(haloGeo, this.beaconMat);
    spireHalo.position.y = 112;

    spireGroup.add(pBase, shaft1, shaft2, needle, beacon, spireHalo);
    this.landmarksGroup.add(spireGroup);

    // Phase-realm energy wireframe shell around Aethel Spire
    const phaseShellGeo = new THREE.OctahedronGeometry(36, 1);
    this.sharedGeos.push(phaseShellGeo);
    const phaseShell = new THREE.Mesh(phaseShellGeo, this.phaseHoloMat);
    phaseShell.position.set(sp.x, sy + 135, sp.z);
    phaseShell.scale.set(1, 2.5, 1);
    this.phaseOverlayGroup.add(phaseShell);

    // Stepped colliders (can land on the podium & shaft setbacks!)
    this.registerCollider(sp.x - 24, sp.x + 24, sy, sy + 16, sp.z - 24, sp.z + 24, 'Aethel Spire');
    this.registerCollider(sp.x - 16, sp.x + 16, sy + 16, sy + 108, sp.z - 16, sp.z + 16, 'Aethel Spire');
    this.registerCollider(sp.x - 10, sp.x + 10, sy + 108, sy + 180, sp.z - 10, sp.z + 10, 'Aethel Spire');

    // --- 2. Solaris Gate (south triumphal arch — fly straight through the opening!) ---
    const ar = this.blockCenter(landmarks.arch.col, landmarks.arch.row);
    const archGroup = new THREE.Group();
    archGroup.position.set(ar.x, sy, ar.z);

    const pillarGeo = new THREE.BoxGeometry(11, 46, 18);
    const lintelGeo = new THREE.BoxGeometry(56, 12, 20);
    const crestGeo = new THREE.BoxGeometry(34, 4, 22);
    this.sharedGeos.push(pillarGeo, lintelGeo, crestGeo);

    const leftPillar = new THREE.Mesh(pillarGeo, this.landmarkMat);
    leftPillar.position.set(-22, 23, 0);
    leftPillar.castShadow = true;
    leftPillar.receiveShadow = true;
    const rightPillar = new THREE.Mesh(pillarGeo, this.landmarkMat);
    rightPillar.position.set(22, 23, 0);
    rightPillar.castShadow = true;
    rightPillar.receiveShadow = true;
    const lintel = new THREE.Mesh(lintelGeo, this.landmarkMat);
    lintel.position.set(0, 52, 0);
    lintel.castShadow = true;
    const crest = new THREE.Mesh(crestGeo, this.beaconMat);
    crest.position.set(0, 59, 0);

    archGroup.add(leftPillar, rightPillar, lintel, crest);
    this.landmarksGroup.add(archGroup);

    // 3 separate colliders so the central arch portal is wide open to run or fly through!
    this.registerCollider(ar.x - 27.5, ar.x - 16.5, sy, sy + 46, ar.z - 9, ar.z + 9, 'Solaris Gate');
    this.registerCollider(ar.x + 16.5, ar.x + 27.5, sy, sy + 46, ar.z - 9, ar.z + 9, 'Solaris Gate');
    this.registerCollider(ar.x - 28, ar.x + 28, sy + 46, sy + 58, ar.z - 10, ar.z + 10, 'Solaris Gate');

    // --- 3. Council Rotunda (west domed civic hall) ---
    const rt = this.blockCenter(landmarks.rotunda.col, landmarks.rotunda.row);
    const rotGroup = new THREE.Group();
    rotGroup.position.set(rt.x, sy, rt.z);

    const rotBaseGeo = new THREE.CylinderGeometry(28, 30, 18, 20);
    const rotDomeGeo = new THREE.SphereGeometry(22, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
    const rotCupolaGeo = new THREE.CylinderGeometry(3.2, 4.5, 9, 8);
    this.sharedGeos.push(rotBaseGeo, rotDomeGeo, rotCupolaGeo);

    const rotBase = new THREE.Mesh(rotBaseGeo, this.landmarkMat);
    rotBase.position.y = 9;
    rotBase.castShadow = true;
    rotBase.receiveShadow = true;
    const rotDome = new THREE.Mesh(rotDomeGeo, this.facadeMat);
    rotDome.position.y = 18;
    rotDome.castShadow = true;
    const rotCupola = new THREE.Mesh(rotCupolaGeo, this.beaconMat);
    rotCupola.position.y = 43;

    rotGroup.add(rotBase, rotDome, rotCupola);
    this.landmarksGroup.add(rotGroup);
    this.registerCollider(rt.x - 26, rt.x + 26, sy, sy + 18, rt.z - 26, rt.z + 26, 'Council Rotunda');
    this.registerCollider(rt.x - 16, rt.x + 16, sy + 18, sy + 36, rt.z - 16, rt.z + 16, 'Council Rotunda');

    // --- 4. Astral Observatory (NE twin towers + skybridge + spinning orbital ring) ---
    const ob = this.blockCenter(landmarks.observatory.col, landmarks.observatory.row);
    const obGroup = new THREE.Group();
    obGroup.position.set(ob.x, sy, ob.z);

    const obTowerGeo = new THREE.BoxGeometry(16, 118, 16);
    const obBridgeGeo = new THREE.BoxGeometry(36, 9, 10);
    const obRingGeo = new THREE.TorusGeometry(20, 0.9, 8, 32);
    this.sharedGeos.push(obTowerGeo, obBridgeGeo, obRingGeo);

    const obLeft = new THREE.Mesh(obTowerGeo, this.facadeMat);
    obLeft.position.set(-16, 59, 0);
    obLeft.castShadow = true;
    const obRight = new THREE.Mesh(obTowerGeo, this.facadeMat);
    obRight.position.set(16, 59, 0);
    obRight.castShadow = true;
    const obBridge = new THREE.Mesh(obBridgeGeo, this.landmarkMat);
    obBridge.position.set(0, 92, 0);
    obBridge.castShadow = true;
    const observatoryRing = new THREE.Mesh(obRingGeo, this.beaconMat);
    observatoryRing.position.set(0, 118, 0);

    obGroup.add(obLeft, obRight, obBridge, observatoryRing);
    this.landmarksGroup.add(obGroup);

    this.registerCollider(ob.x - 24, ob.x - 8, sy, sy + 118, ob.z - 8, ob.z + 8, 'Astral Observatory');
    this.registerCollider(ob.x + 8, ob.x + 24, sy, sy + 118, ob.z - 8, ob.z + 8, 'Astral Observatory');
    this.registerCollider(ob.x - 16, ob.x + 16, sy + 87.5, sy + 96.5, ob.z - 5, ob.z + 5, 'Skybridge');

    return { observatoryRing, spireHalo };
  }

  private buildTraffic(): {
    body: THREE.InstancedMesh;
    cabin: THREE.InstancedMesh;
    lights: THREE.InstancedMesh;
  } {
    const rand = seededRand(CITY_CONFIG.seed + 303);
    const count = CITY_CONFIG.vehicleCount;

    const bodyGeo = new THREE.BoxGeometry(2.1, 0.95, 4.4);
    bodyGeo.translate(0, 0.72, 0);
    const cabinGeo = new THREE.BoxGeometry(1.75, 0.72, 2.2);
    cabinGeo.translate(0, 1.48, -0.2);
    const lightGeo = new THREE.BoxGeometry(1.7, 0.22, 0.16);
    lightGeo.translate(0, 0.75, 2.24);
    this.sharedGeos.push(bodyGeo, cabinGeo, lightGeo);

    const cabinMat = new THREE.MeshStandardMaterial({
      color: 0x182230,
      roughness: 0.18,
      metalness: 0.85,
    });
    this.sharedMats.push(cabinMat);

    const body = new THREE.InstancedMesh(bodyGeo, this.vehicleBodyMat, count);
    const cabin = new THREE.InstancedMesh(cabinGeo, cabinMat, count);
    const lights = new THREE.InstancedMesh(lightGeo, this.vehicleHeadMat, count);
    body.frustumCulled = false;
    cabin.frustumCulled = false;
    lights.frustumCulled = false;

    const palette = [0xdbe4ee, 0x334155, 0x991b1b, 0x1d4ed8, 0xd97706, 0x0f766e, 0x64748b];
    const span = CITY_CONFIG.halfSpan;
    for (let i = 0; i < count; i++) {
      const axis: 'x' | 'z' = i % 2 === 0 ? 'x' : 'z';
      const roadIdx = Math.floor(rand() * (CITY_CONFIG.gridCols + 1));
      const roadCenter = -span + CITY_CONFIG.roadWidth * 0.5 + roadIdx * CITY_CONFIG.cellPitch;
      const dir: 1 | -1 = rand() > 0.5 ? 1 : -1;
      const laneOffset = roadCenter + (axis === 'x' ? dir * 4.5 : -dir * 4.5);
      const isVan = rand() > 0.72;

      this.vehicles.push({
        axis,
        laneOffset,
        pos: (rand() * 2 - 1) * (span - 8),
        dir,
        speed: 13 + rand() * 14,
        scaleX: isVan ? 1.12 : 1.0,
        scaleY: isVan ? 1.38 : 1.0,
        scaleZ: isVan ? 1.18 : 1.0,
        colorHex: palette[Math.floor(rand() * palette.length)],
      });
      _tint.setHex(this.vehicles[i].colorHex);
      body.setColorAt(i, _tint);
    }
    if (body.instanceColor) body.instanceColor.needsUpdate = true;
    this.root.add(body, cabin, lights);
    return { body, cabin, lights };
  }

  private buildPedestrians(): { body: THREE.InstancedMesh; head: THREE.InstancedMesh } {
    const rand = seededRand(CITY_CONFIG.seed + 709);
    const count = CITY_CONFIG.pedestrianCount;

    const pBodyGeo = new THREE.CapsuleGeometry(0.24, 0.92, 3, 6);
    pBodyGeo.translate(0, 0.72, 0);
    const pHeadGeo = new THREE.SphereGeometry(0.2, 6, 5);
    pHeadGeo.translate(0, 1.48, 0);
    this.sharedGeos.push(pBodyGeo, pHeadGeo);

    const headMat = new THREE.MeshStandardMaterial({
      color: 0xd8b499,
      roughness: 0.78,
    });
    this.sharedMats.push(headMat);

    const body = new THREE.InstancedMesh(pBodyGeo, this.pedMat, count);
    const head = new THREE.InstancedMesh(pHeadGeo, headMat, count);
    body.frustumCulled = false;
    head.frustumCulled = false;

    const coats = [0x334155, 0x7c2d12, 0x1e3a5f, 0x365314, 0x4c1d95, 0x52525b, 0x9f1239, 0xd4d4d8];
    const span = CITY_CONFIG.halfSpan;
    for (let i = 0; i < count; i++) {
      const axis: 'x' | 'z' = i % 2 === 0 ? 'x' : 'z';
      const roadIdx = Math.floor(rand() * (CITY_CONFIG.gridCols + 1));
      const roadCenter = -span + CITY_CONFIG.roadWidth * 0.5 + roadIdx * CITY_CONFIG.cellPitch;
      const side = rand() > 0.5 ? 1 : -1;
      const fixedCoord = roadCenter + side * (CITY_CONFIG.roadWidth * 0.5 + 2.4);

      this.peds.push({
        axis,
        fixedCoord,
        pos: (rand() * 2 - 1) * (span - 14),
        dir: rand() > 0.5 ? 1 : -1,
        speed: 1.45 + rand() * 0.9,
        phase: rand() * Math.PI * 2,
        heightScale: 0.9 + rand() * 0.22,
        colorHex: coats[Math.floor(rand() * coats.length)],
      });
      _tint.setHex(this.peds[i].colorHex);
      body.setColorAt(i, _tint);
    }
    if (body.instanceColor) body.instanceColor.needsUpdate = true;
    this.root.add(body, head);
    return { body, head };
  }

  public applyOriginShift(deltaX: number, deltaZ: number): void {
    this.originX += deltaX;
    this.originZ += deltaZ;
    this.root.position.set(CITY_CONFIG.centerX - this.originX, 0, CITY_CONFIG.centerZ - this.originZ);
  }

  /** Smoothly mirrors the entire capital city into the twilight Echo Realm. */
  public setPhaseBlend(blend: number): void {
    const pN = CITY_CONFIG.normalPalette;
    const pP = CITY_CONFIG.phasePalette;
    const mix = (hexA: number, hexB: number, out: THREE.Color) =>
      out.copy(_colA.setHex(hexA)).lerp(_colB.setHex(hexB), blend);

    mix(pN.road, pP.road, this.roadMat.color);
    mix(pN.sidewalk, pP.sidewalk, this.sidewalkMat.color);
    mix(pN.glassTint, pP.glassTint, this.facadeMat.color);
    mix(pN.emissive, pP.emissive, this.facadeMat.emissive);
    this.facadeMat.emissiveIntensity = THREE.MathUtils.lerp(
      pN.emissiveIntensity,
      pP.emissiveIntensity,
      blend,
    );
    mix(pN.beacon, pP.beacon, this.beaconMat.color);
    mix(pN.streetLight, pP.streetLight, this.lampGlowMat.color);
    mix(pN.landmarkTrim, pP.landmarkTrim, this.landmarkMat.color);

    this.phaseOverlayGroup.visible = blend > 0.08;
    this.phaseHoloMat.opacity = blend * 0.34;
    this.pedMat.transparent = blend > 0.1;
    this.pedMat.opacity = THREE.MathUtils.lerp(1, 0.42, blend);
  }

  /** Updates district LODs, landmark animations, traffic, and pedestrians (respects Time Slow!). */
  public update(
    ambientDt: number,
    elapsed: number,
    playerWorldX: number,
    playerWorldZ: number,
  ): void {
    const distToCenter = Math.hypot(
      playerWorldX - CITY_CONFIG.centerX,
      playerWorldZ - CITY_CONFIG.centerZ,
    );

    // Toggle visibility & LODs for each of the 4 district chunks
    const anyChunkLod0 = distToCenter < CITY_CONFIG.lod0Distance;
    for (let i = 0; i < this.chunks.length; i++) {
      const ch = this.chunks[i];
      const cwX = CITY_CONFIG.centerX + ch.centerX;
      const cwZ = CITY_CONFIG.centerZ + ch.centerZ;
      const d = Math.hypot(playerWorldX - cwX, playerWorldZ - cwZ);
      if (d < CITY_CONFIG.lod0Distance) {
        ch.lod0Group.visible = true;
        ch.lod1Group.visible = false;
      } else if (d < CITY_CONFIG.lod1Distance) {
        ch.lod0Group.visible = false;
        ch.lod1Group.visible = true;
      } else {
        ch.lod0Group.visible = false;
        ch.lod1Group.visible = false;
      }
    }

    this.landmarksGroup.visible = distToCenter < 9000;
    this.observatoryRing.rotation.y = elapsed * 0.48;
    this.observatoryRing.rotation.x = Math.sin(elapsed * 0.25) * 0.24;
    this.spireHalo.rotation.z = elapsed * 0.32;
    this.phaseOverlayGroup.rotation.y = -elapsed * 0.15;

    // Only simulate/render traffic & pedestrians when close enough to see them
    const showLife = anyChunkLod0 && distToCenter < CITY_CONFIG.activeTrafficDistance;
    if (showLife !== this.trafficVisible) {
      this.trafficVisible = showLife;
      this.vehicleBodyMesh.visible = showLife;
      this.vehicleCabinMesh.visible = showLife;
      this.vehicleLightMesh.visible = showLife;
      this.pedBodyMesh.visible = showLife;
      this.pedHeadMesh.visible = showLife;
    }
    if (!showLife) return;

    const span = CITY_CONFIG.halfSpan - 6;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      v.pos += v.dir * v.speed * ambientDt;
      if (v.pos > span) v.pos = -span;
      else if (v.pos < -span) v.pos = span;

      if (v.axis === 'x') {
        _dummy.position.set(v.pos, CITY_CONFIG.roadY + 0.05, v.laneOffset);
        _dummy.rotation.set(0, v.dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 0);
      } else {
        _dummy.position.set(v.laneOffset, CITY_CONFIG.roadY + 0.05, v.pos);
        _dummy.rotation.set(0, v.dir > 0 ? 0 : Math.PI, 0);
      }
      _dummy.scale.set(v.scaleX, v.scaleY, v.scaleZ);
      _dummy.updateMatrix();
      this.vehicleBodyMesh.setMatrixAt(i, _dummy.matrix);
      this.vehicleCabinMesh.setMatrixAt(i, _dummy.matrix);
      this.vehicleLightMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.vehicleBodyMesh.instanceMatrix.needsUpdate = true;
    this.vehicleCabinMesh.instanceMatrix.needsUpdate = true;
    this.vehicleLightMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      p.pos += p.dir * p.speed * ambientDt;
      if (p.pos > span) p.pos = -span;
      else if (p.pos < -span) p.pos = span;
      const bob = Math.abs(Math.sin(elapsed * 5.2 + p.phase)) * 0.08;

      if (p.axis === 'x') {
        _dummy.position.set(p.pos, CITY_CONFIG.sidewalkY + bob, p.fixedCoord);
        _dummy.rotation.set(0, p.dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 0);
      } else {
        _dummy.position.set(p.fixedCoord, CITY_CONFIG.sidewalkY + bob, p.pos);
        _dummy.rotation.set(0, p.dir > 0 ? 0 : Math.PI, 0);
      }
      _dummy.scale.set(1, p.heightScale, 1);
      _dummy.updateMatrix();
      this.pedBodyMesh.setMatrixAt(i, _dummy.matrix);
      this.pedHeadMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.pedBodyMesh.instanceMatrix.needsUpdate = true;
    this.pedHeadMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Returns highest solid surface (sidewalk or building roof) beneath/near `(worldX, worldZ)`
   * that is at or below `currentY + stepUp`, so heroes stand cleanly on sidewalks AND rooftops!
   */
  public sampleFloorY(worldX: number, worldZ: number, currentY: number, stepUp = 0.85): number | null {
    const lx = worldX - CITY_CONFIG.centerX;
    const lz = worldZ - CITY_CONFIG.centerZ;
    if (Math.abs(lx) > CITY_CONFIG.halfSpan + 4 || Math.abs(lz) > CITY_CONFIG.halfSpan + 4) {
      return null;
    }

    let bestY: number = CITY_CONFIG.roadY;

    // Check raised sidewalk edges inside the block grid
    const c = Math.max(0, Math.min(this.bucketCols - 1, this.worldToCol(worldX)));
    const r = Math.max(0, Math.min(this.bucketRows - 1, this.worldToRow(worldZ)));
    const bc = this.blockCenter(c, r);
    const halfBlock = CITY_CONFIG.blockSize * 0.5;
    if (Math.abs(lx - bc.x) <= halfBlock && Math.abs(lz - bc.z) <= halfBlock) {
      bestY = CITY_CONFIG.sidewalkY;
    }

    // Check building roofs within spatial bucket
    const list = this.buckets[r * this.bucketCols + c];
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (
        worldX >= b.minX - 0.3 &&
        worldX <= b.maxX + 0.3 &&
        worldZ >= b.minZ - 0.3 &&
        worldZ <= b.maxZ + 0.3 &&
        b.maxY <= currentY + stepUp
      ) {
        if (b.maxY > bestY) bestY = b.maxY;
      }
    }
    return bestY;
  }

  /**
   * Resolves solid AABB wall collisions in world space for running AND flying heroes.
   * Slides smoothly along facades instead of snagging.
   */
  public resolveCollisions(
    worldX: number,
    worldY: number,
    worldZ: number,
    velocity: THREE.Vector3,
    radius = CITY_CONFIG.playerRadius,
    height = CITY_CONFIG.playerHeight,
  ): { x: number; y: number; z: number; hit: boolean } {
    if (
      Math.abs(worldX - CITY_CONFIG.centerX) > CITY_CONFIG.halfSpan + 8 ||
      Math.abs(worldZ - CITY_CONFIG.centerZ) > CITY_CONFIG.halfSpan + 8
    ) {
      return { x: worldX, y: worldY, z: worldZ, hit: false };
    }

    let x = worldX;
    let y = worldY;
    let z = worldZ;
    let hit = false;

    const cMin = Math.max(0, this.worldToCol(x - radius - 1));
    const cMax = Math.min(this.bucketCols - 1, this.worldToCol(x + radius + 1));
    const rMin = Math.max(0, this.worldToRow(z - radius - 1));
    const rMax = Math.min(this.bucketRows - 1, this.worldToRow(z + radius + 1));

    for (let r = rMin; r <= rMax; r++) {
      for (let c = cMin; c <= cMax; c++) {
        const list = this.buckets[r * this.bucketCols + c];
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          // Vertical overlap test (allow standing flush on roof without pushing sideways)
          if (y + height <= b.minY + 0.08 || y >= b.maxY - 0.14) continue;
          // Horizontal expanded AABB overlap
          if (
            x + radius <= b.minX ||
            x - radius >= b.maxX ||
            z + radius <= b.minZ ||
            z - radius >= b.maxZ
          ) {
            continue;
          }

          hit = true;
          const penLeft = x + radius - b.minX;
          const penRight = b.maxX - (x - radius);
          const penFront = z + radius - b.minZ;
          const penBack = b.maxZ - (z - radius);
          const penTop = b.maxY - y;
          const minHoriz = Math.min(penLeft, penRight, penFront, penBack);

          // Step up onto roof cleanly if hitting very near the top edge
          if (penTop < 0.72 && penTop < minHoriz + 0.25) {
            y = b.maxY;
            if (velocity.y < 0) velocity.y = 0;
            continue;
          }

          if (minHoriz === penLeft) {
            x = b.minX - radius;
            if (velocity.x > 0) velocity.x = 0;
          } else if (minHoriz === penRight) {
            x = b.maxX + radius;
            if (velocity.x < 0) velocity.x = 0;
          } else if (minHoriz === penFront) {
            z = b.minZ - radius;
            if (velocity.z > 0) velocity.z = 0;
          } else {
            z = b.maxZ + radius;
            if (velocity.z < 0) velocity.z = 0;
          }
        }
      }
    }

    return { x, y, z, hit };
  }

  /**
   * Ensures a coordinate (e.g. after Phase Shift or Rewind) is never inside a building.
   * Lifts safely above roof if overlapping horizontally.
   */
  public getSafeClearanceY(worldX: number, worldY: number, worldZ: number): number {
    if (
      Math.abs(worldX - CITY_CONFIG.centerX) > CITY_CONFIG.halfSpan + 4 ||
      Math.abs(worldZ - CITY_CONFIG.centerZ) > CITY_CONFIG.halfSpan + 4
    ) {
      return worldY;
    }
    const c = Math.max(0, Math.min(this.bucketCols - 1, this.worldToCol(worldX)));
    const r = Math.max(0, Math.min(this.bucketRows - 1, this.worldToRow(worldZ)));
    const list = this.buckets[r * this.bucketCols + c];
    let safeY = worldY;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (
        worldX >= b.minX - 0.7 &&
        worldX <= b.maxX + 0.7 &&
        worldZ >= b.minZ - 0.7 &&
        worldZ <= b.maxZ + 0.7 &&
        safeY >= b.minY &&
        safeY < b.maxY
      ) {
        safeY = b.maxY + 0.5;
      }
    }
    return safeY;
  }

  public dispose(): void {
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
    this.textures.dispose();
  }
}
