import * as THREE from 'three';
import { POWERS_CONFIG } from '../../data/powersConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { getTerrainHeight } from '../world/terrainMath';

interface RiftEndpoint {
  id: string;
  pairLabel: string;
  worldX: number;
  worldY: number;
  worldZ: number;
  destX: number;
  destY: number;
  destZ: number;
  group: THREE.Group;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
  coreDisc: THREE.Mesh;
  pillar: THREE.Mesh;
  color: number;
}

/**
 * Floating shortcut rift portals that appear inside the parallel Echo Realm.
 * Entering one safely warps Meridian to its paired landmark rift above terrain.
 */
export class PhaseRiftManager {
  public readonly root = new THREE.Group();
  private readonly rifts: RiftEndpoint[] = [];
  private readonly outerGeo: THREE.TorusGeometry;
  private readonly innerGeo: THREE.TorusGeometry;
  private readonly discGeo: THREE.CircleGeometry;
  private readonly pillarGeo: THREE.CylinderGeometry;
  private readonly sharedMats: THREE.Material[] = [];

  private warpCooldown = 0;

  constructor() {
    this.root.name = 'PhaseRifts';
    this.outerGeo = new THREE.TorusGeometry(3.4, 0.22, 10, 32);
    this.innerGeo = new THREE.TorusGeometry(2.6, 0.12, 8, 6);
    this.discGeo = new THREE.CircleGeometry(3.15, 28);
    this.pillarGeo = new THREE.CylinderGeometry(0.18, 0.65, 52, 8, 1, true);

    for (const pair of POWERS_CONFIG.riftPairs) {
      const aY =
        Math.max(WORLD_CONFIG.seaLevel, getTerrainHeight(pair.a.x, pair.a.z, 'full')) +
        pair.a.altAboveGround;
      const bY =
        Math.max(WORLD_CONFIG.seaLevel, getTerrainHeight(pair.b.x, pair.b.z, 'full')) +
        pair.b.altAboveGround;

      this.rifts.push(
        this.buildEndpoint(`${pair.id}-a`, pair.b.label, pair.a.x, aY, pair.a.z, pair.b.x, bY, pair.b.z, pair.color),
      );
      this.rifts.push(
        this.buildEndpoint(`${pair.id}-b`, pair.a.label, pair.b.x, bY, pair.b.z, pair.a.x, aY, pair.a.z, pair.color),
      );
    }
    this.root.visible = false;
  }

  private buildEndpoint(
    id: string,
    pairLabel: string,
    worldX: number,
    worldY: number,
    worldZ: number,
    destX: number,
    destY: number,
    destZ: number,
    color: number,
  ): RiftEndpoint {
    const group = new THREE.Group();
    group.position.set(worldX, worldY, worldZ);

    const outerMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const discMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pillarMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sharedMats.push(outerMat, innerMat, discMat, pillarMat);

    const outerRing = new THREE.Mesh(this.outerGeo, outerMat);
    const innerRing = new THREE.Mesh(this.innerGeo, innerMat);
    const coreDisc = new THREE.Mesh(this.discGeo, discMat);
    const pillar = new THREE.Mesh(this.pillarGeo, pillarMat);
    pillar.position.y = 22;

    group.add(outerRing, innerRing, coreDisc, pillar);
    this.root.add(group);

    return {
      id,
      pairLabel,
      worldX,
      worldY,
      worldZ,
      destX,
      destY,
      destZ,
      group,
      outerRing,
      innerRing,
      coreDisc,
      pillar,
      color,
    };
  }

  public update(
    dt: number,
    elapsed: number,
    phaseBlend: number,
    inPhaseRealm: boolean,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    originX: number,
    originZ: number,
    onWarp: (destWorldX: number, destWorldY: number, destWorldZ: number, label: string, color: number) => void,
  ): void {
    this.warpCooldown = Math.max(0, this.warpCooldown - dt);
    const visible = phaseBlend > 0.04;
    this.root.visible = visible;
    if (!visible) return;

    const triggerR = POWERS_CONFIG.phaseShift.riftTriggerRadius;

    for (let i = 0; i < this.rifts.length; i++) {
      const r = this.rifts[i];
      const lx = r.worldX - originX;
      const lz = r.worldZ - originZ;
      const bob = Math.sin(elapsed * 2.1 + i * 1.4) * 0.65;
      r.group.position.set(lx, r.worldY + bob, lz);

      // Billboard portal face toward camera for crisp silhouette from any angle
      r.outerRing.lookAt(cameraPos);
      r.innerRing.lookAt(cameraPos);
      r.coreDisc.lookAt(cameraPos);
      r.innerRing.rotation.z += elapsed * 1.35;

      const s = (0.75 + phaseBlend * 0.25) * (1 + Math.sin(elapsed * 3.4 + i) * 0.04);
      r.outerRing.scale.setScalar(s);
      r.coreDisc.scale.setScalar(s);
      (r.outerRing.material as THREE.MeshBasicMaterial).opacity = 0.88 * phaseBlend;
      (r.innerRing.material as THREE.MeshBasicMaterial).opacity = 0.82 * phaseBlend;
      (r.coreDisc.material as THREE.MeshBasicMaterial).opacity = 0.34 * phaseBlend;
      (r.pillar.material as THREE.MeshBasicMaterial).opacity = 0.14 * phaseBlend;

      if (inPhaseRealm && this.warpCooldown <= 0) {
        const dist = Math.hypot(
          playerPos.x - lx,
          playerPos.y + 1.1 - (r.worldY + bob),
          playerPos.z - lz,
        );
        if (dist <= triggerR) {
          this.warpCooldown = POWERS_CONFIG.phaseShift.riftCooldownSec;
          const safeGround = Math.max(
            WORLD_CONFIG.seaLevel,
            getTerrainHeight(r.destX, r.destZ, 'full'),
          );
          const safeY = Math.max(r.destY, safeGround + POWERS_CONFIG.phaseShift.safeFloorClearance + 2.0);
          onWarp(r.destX, safeY, r.destZ, r.pairLabel, r.color);
          break;
        }
      }
    }
  }

  public dispose(): void {
    this.outerGeo.dispose();
    this.innerGeo.dispose();
    this.discGeo.dispose();
    this.pillarGeo.dispose();
    for (const m of this.sharedMats) {
      m.dispose();
    }
  }
}
