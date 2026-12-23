import * as THREE from 'three';
import { POWERS_CONFIG } from '../../data/powersConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import type { DroneEntity, DroneManager } from '../ai/droneManager';
import { getTerrainHeight } from '../world/terrainMath';

export interface EchoRecordedAction {
  t: number; // seconds ago offset when recorded
  worldX: number;
  worldY: number;
  worldZ: number;
  yaw: number;
  kind: 'melee' | 'blast';
  comboStep: number;
  aimDirX: number;
  aimDirY: number;
  aimDirZ: number;
  chargeRatio: number;
}

export type GravityMode = 'pull' | 'lift' | 'slam';

export interface ProbabilityMarker {
  label: string;
  isStrike: boolean;
  worldX: number;
  worldY: number;
  worldZ: number;
  targetEnemy: DroneEntity | null;
  group: THREE.Group;
  bodyMat: THREE.MeshBasicMaterial;
  ringMat: THREE.MeshBasicMaterial;
}

const MAX_ECHO_ACTIONS = 16;

/**
 * Houses the three hero-unique 5th-dimension powers as lightweight, zero-GC modules:
 * - Meridian: Echo (fixed ring buffer of last 3s of attacks replayed by a glowing timeline copy)
 * - Bastion:  Gravity (bends local gravity in Pull -> Lift -> Slam cycle)
 * - Vesper:   Probability (marks 3 possible dodge/strike positions and collapses into chosen one)
 */
export class SignaturePowersSystem {
  public readonly root = new THREE.Group();

  // ---- MERIDIAN: ECHO ----
  private readonly echoActions: EchoRecordedAction[] = [];
  private echoWriteIdx = 0;
  private echoActionCount = 0;
  private echoActive = false;
  private echoTimer = 0;
  private echoReplayElapsed = 0;
  private echoReplayNextIdx = 0;
  private readonly echoCloneGroup = new THREE.Group();
  private readonly echoCloneMat: THREE.MeshBasicMaterial;
  private readonly echoReplayQueue: EchoRecordedAction[] = [];
  private echoReplayLen = 0;

  // ---- BASTION: GRAVITY ----
  public gravityMode: GravityMode = 'pull';
  private readonly gravityWellGroup = new THREE.Group();
  private readonly gravityRingOuter: THREE.Mesh;
  private readonly gravityRingInner: THREE.Mesh;
  private readonly gravityPillar: THREE.Mesh;
  private readonly gravityMat: THREE.MeshBasicMaterial;
  private gravityWellTimer = 0;
  private gravityWellWorldX = 0;
  private gravityWellWorldY = 0;
  private gravityWellWorldZ = 0;
  private gravityLiftTimer = 0;

  // ---- VESPER: PROBABILITY ----
  public probabilityActive = false;
  private probabilityTimer = 0;
  public selectedProbIndex = 0;
  private readonly probMarkers: ProbabilityMarker[] = [];
  private readonly probLineGeo: THREE.BufferGeometry;
  private readonly probLinePositions: Float32Array;
  private readonly probLine: THREE.LineSegments;
  private readonly probLineMat: THREE.LineBasicMaterial;

  // Shared disposables
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];

  constructor() {
    this.root.name = 'SignaturePowersVfx';

    // Initialize fixed Echo ring buffer & replay queue
    for (let i = 0; i < MAX_ECHO_ACTIONS; i++) {
      this.echoActions.push({
        t: -999,
        worldX: 0,
        worldY: 0,
        worldZ: 0,
        yaw: 0,
        kind: 'melee',
        comboStep: 0,
        aimDirX: 0,
        aimDirY: 0,
        aimDirZ: -1,
        chargeRatio: 0,
      });
      this.echoReplayQueue.push({
        t: 0,
        worldX: 0,
        worldY: 0,
        worldZ: 0,
        yaw: 0,
        kind: 'melee',
        comboStep: 0,
        aimDirX: 0,
        aimDirY: 0,
        aimDirZ: -1,
        chargeRatio: 0,
      });
    }

    // Echo clone silhouette
    const echoBodyGeo = new THREE.CapsuleGeometry(0.32, 0.96, 6, 10);
    const echoRingGeo = new THREE.TorusGeometry(0.75, 0.04, 6, 20);
    echoRingGeo.rotateX(Math.PI / 2);
    this.sharedGeos.push(echoBodyGeo, echoRingGeo);

    this.echoCloneMat = new THREE.MeshBasicMaterial({
      color: POWERS_CONFIG.echo.color,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sharedMats.push(this.echoCloneMat);
    const echoBody = new THREE.Mesh(echoBodyGeo, this.echoCloneMat);
    echoBody.position.y = 0.95;
    const echoBase = new THREE.Mesh(echoRingGeo, this.echoCloneMat);
    echoBase.position.y = 0.1;
    this.echoCloneGroup.add(echoBody, echoBase);
    this.echoCloneGroup.visible = false;
    this.root.add(this.echoCloneGroup);

    // Bastion Gravity well vortex
    const gOuterGeo = new THREE.RingGeometry(0.78, 1.0, 32);
    gOuterGeo.rotateX(-Math.PI / 2);
    const gInnerGeo = new THREE.TorusGeometry(0.55, 0.04, 8, 24);
    gInnerGeo.rotateX(Math.PI / 2);
    const gPillarGeo = new THREE.CylinderGeometry(0.35, 0.95, 16, 12, 1, true);
    this.sharedGeos.push(gOuterGeo, gInnerGeo, gPillarGeo);

    this.gravityMat = new THREE.MeshBasicMaterial({
      color: POWERS_CONFIG.gravity.colorPull,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sharedMats.push(this.gravityMat);
    this.gravityRingOuter = new THREE.Mesh(gOuterGeo, this.gravityMat);
    this.gravityRingInner = new THREE.Mesh(gInnerGeo, this.gravityMat);
    this.gravityPillar = new THREE.Mesh(gPillarGeo, this.gravityMat);
    this.gravityPillar.position.y = 8;
    this.gravityWellGroup.add(this.gravityRingOuter, this.gravityRingInner, this.gravityPillar);
    this.gravityWellGroup.visible = false;
    this.root.add(this.gravityWellGroup);

    // Vesper Probability markers (3 holographic quantum anchors + tether lines)
    const probBodyGeo = new THREE.OctahedronGeometry(0.42, 0);
    probBodyGeo.scale(0.85, 1.85, 0.85);
    const probRingGeo = new THREE.RingGeometry(0.78, 0.94, 4);
    probRingGeo.rotateX(-Math.PI / 2);
    this.sharedGeos.push(probBodyGeo, probRingGeo);

    const labels = ['Left Flank', 'Strike', 'Right Flank'];
    for (let i = 0; i < 3; i++) {
      const group = new THREE.Group();
      const bodyMat = new THREE.MeshBasicMaterial({
        color: POWERS_CONFIG.probability.color,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ringMat = new THREE.MeshBasicMaterial({
        color: POWERS_CONFIG.probability.color,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.sharedMats.push(bodyMat, ringMat);
      const bodyMesh = new THREE.Mesh(probBodyGeo, bodyMat);
      bodyMesh.position.y = 1.0;
      const ringMesh = new THREE.Mesh(probRingGeo, ringMat);
      ringMesh.position.y = 0.08;
      group.add(bodyMesh, ringMesh);
      group.visible = false;
      this.root.add(group);
      this.probMarkers.push({
        label: labels[i],
        isStrike: i === 1,
        worldX: 0,
        worldY: 0,
        worldZ: 0,
        targetEnemy: null,
        group,
        bodyMat,
        ringMat,
      });
    }

    this.probLinePositions = new Float32Array(3 * 2 * 3);
    this.probLineGeo = new THREE.BufferGeometry();
    this.probLineGeo.setAttribute('position', new THREE.BufferAttribute(this.probLinePositions, 3));
    this.probLineMat = new THREE.LineBasicMaterial({
      color: POWERS_CONFIG.probability.color,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sharedGeos.push(this.probLineGeo);
    this.sharedMats.push(this.probLineMat);
    this.probLine = new THREE.LineSegments(this.probLineGeo, this.probLineMat);
    this.probLine.frustumCulled = false;
    this.probLine.visible = false;
    this.root.add(this.probLine);
  }

  public clearAllActive(): void {
    this.echoActive = false;
    this.echoCloneGroup.visible = false;
    this.gravityWellTimer = 0;
    this.gravityLiftTimer = 0;
    this.gravityWellGroup.visible = false;
    this.clearProbability();
  }

  public clearEchoHistory(): void {
    this.echoActionCount = 0;
    this.echoWriteIdx = 0;
    this.echoActive = false;
    this.echoCloneGroup.visible = false;
  }

  public recordEchoAttack(
    elapsed: number,
    worldX: number,
    worldY: number,
    worldZ: number,
    yaw: number,
    kind: 'melee' | 'blast',
    comboStep: number,
    aimDir: THREE.Vector3,
    chargeRatio: number,
  ): void {
    const slot = this.echoActions[this.echoWriteIdx];
    slot.t = elapsed;
    slot.worldX = worldX;
    slot.worldY = worldY;
    slot.worldZ = worldZ;
    slot.yaw = yaw;
    slot.kind = kind;
    slot.comboStep = comboStep;
    slot.aimDirX = aimDir.x;
    slot.aimDirY = aimDir.y;
    slot.aimDirZ = aimDir.z;
    slot.chargeRatio = chargeRatio;
    this.echoWriteIdx = (this.echoWriteIdx + 1) % MAX_ECHO_ACTIONS;
    if (this.echoActionCount < MAX_ECHO_ACTIONS) {
      this.echoActionCount++;
    }
  }

  public getEchoActive(): boolean {
    return this.echoActive;
  }

  /** Spawns Meridian's alternate-timeline Echo replaying attacks from the last 3 seconds. */
  public triggerEcho(elapsed: number, fallbackWX: number, fallbackWY: number, fallbackWZ: number, fallbackYaw: number): boolean {
    const windowSec = POWERS_CONFIG.echo.historyWindowSec;
    this.echoReplayLen = 0;
    for (let i = 0; i < this.echoActionCount; i++) {
      const idx = (this.echoWriteIdx - this.echoActionCount + i + MAX_ECHO_ACTIONS) % MAX_ECHO_ACTIONS;
      const a = this.echoActions[idx];
      if (elapsed - a.t <= windowSec) {
        const dst = this.echoReplayQueue[this.echoReplayLen++];
        dst.t = Math.max(0, windowSec - (elapsed - a.t));
        dst.worldX = a.worldX;
        dst.worldY = a.worldY;
        dst.worldZ = a.worldZ;
        dst.yaw = a.yaw;
        dst.kind = a.kind;
        dst.comboStep = a.comboStep;
        dst.aimDirX = a.aimDirX;
        dst.aimDirY = a.aimDirY;
        dst.aimDirZ = a.aimDirZ;
        dst.chargeRatio = a.chargeRatio;
      }
    }

    // Fallback echo strike if player hasn't attacked in last 3s so power always feels awesome!
    if (this.echoReplayLen === 0) {
      const fwdX = -Math.sin(fallbackYaw);
      const fwdZ = -Math.cos(fallbackYaw);
      for (let k = 0; k < 2; k++) {
        const dst = this.echoReplayQueue[this.echoReplayLen++];
        dst.t = k * 0.42;
        dst.worldX = fallbackWX + fwdX * (1.8 + k * 2.2);
        dst.worldY = fallbackWY;
        dst.worldZ = fallbackWZ + fwdZ * (1.8 + k * 2.2);
        dst.yaw = fallbackYaw;
        dst.kind = k === 0 ? 'melee' : 'blast';
        dst.comboStep = k;
        dst.aimDirX = fwdX;
        dst.aimDirY = 0;
        dst.aimDirZ = fwdZ;
        dst.chargeRatio = 0.4;
      }
    } else {
      // Shift timestamps so replay starts promptly at t=0.05s
      const firstT = this.echoReplayQueue[0].t;
      for (let i = 0; i < this.echoReplayLen; i++) {
        this.echoReplayQueue[i].t = Math.max(0.05, this.echoReplayQueue[i].t - firstT + 0.05);
      }
    }

    this.echoActive = true;
    this.echoTimer = POWERS_CONFIG.echo.activeDurationSec;
    this.echoReplayElapsed = 0;
    this.echoReplayNextIdx = 0;
    this.echoCloneGroup.visible = true;
    return true;
  }

  /** Bastion's Gravity power cycles Pull -> Lift -> Slam around a forward focal point. */
  public triggerGravity(
    playerPos: THREE.Vector3,
    cameraYaw: number,
    originX: number,
    originZ: number,
    droneManager: DroneManager,
    onImpact: (worldCenter: THREE.Vector3, mode: GravityMode, hits: number, kills: number) => void,
  ): { nextCooldown: number; usedMode: GravityMode } {
    const cfg = POWERS_CONFIG.gravity;
    const usedMode = this.gravityMode;
    const fwdX = -Math.sin(cameraYaw);
    const fwdZ = -Math.cos(cameraYaw);
    const wx = originX + playerPos.x + fwdX * cfg.centerForwardOffset;
    const wz = originZ + playerPos.z + fwdZ * cfg.centerForwardOffset;
    const gy = Math.max(WORLD_CONFIG.seaLevel, getTerrainHeight(wx, wz, 'full'));
    const wy = gy + 1.0;

    this.gravityWellWorldX = wx;
    this.gravityWellWorldY = wy;
    this.gravityWellWorldZ = wz;
    this.gravityWellTimer = 0.72;
    this.gravityMat.color.setHex(
      usedMode === 'pull' ? cfg.colorPull : usedMode === 'lift' ? cfg.colorLift : cfg.colorSlam,
    );
    this.gravityWellGroup.visible = true;

    const localCenter = new THREE.Vector3(wx - originX, wy + 2.5, wz - originZ);
    const dir = new THREE.Vector3();
    let hits = 0;
    let kills = 0;

    for (let i = 0; i < droneManager.drones.length; i++) {
      const d = droneManager.drones[i];
      if (!d.alive || d.realm !== droneManager.activeRealm) continue;
      const dist = d.localPos.distanceTo(localCenter);
      const radius = usedMode === 'slam' ? cfg.slamRadius : cfg.radius;
      if (dist > radius) continue;

      hits++;
      if (usedMode === 'pull') {
        dir.subVectors(localCenter, d.localPos);
        if (dir.lengthSq() > 0.01) dir.normalize();
        const k = droneManager.damageDrone(d, cfg.pullDamage, dir, cfg.pullStrength);
        if (k) kills++;
      } else if (usedMode === 'lift') {
        dir.set(0, 1, 0);
        const k = droneManager.damageDrone(d, 10, dir, 28);
        if (k) kills++;
        this.gravityLiftTimer = cfg.liftDurationSec;
      } else {
        // Slam hard downward into ground with massive AoE damage
        dir.set(0, -1, 0);
        const k = droneManager.damageDrone(d, cfg.slamDamage, dir, cfg.slamDownSpeed);
        if (k) kills++;
        const dgY = Math.max(WORLD_CONFIG.seaLevel, getTerrainHeight(originX + d.localPos.x, originZ + d.localPos.z, 'full'));
        d.localPos.y = Math.max(dgY + 1.5, d.localPos.y - 6);
      }
    }

    onImpact(localCenter, usedMode, hits, kills);

    // Advance cycle: pull -> lift -> slam -> pull
    if (usedMode === 'pull') this.gravityMode = 'lift';
    else if (usedMode === 'lift') this.gravityMode = 'slam';
    else this.gravityMode = 'pull';

    return {
      usedMode,
      nextCooldown: usedMode === 'slam' ? cfg.slamCooldownSec : cfg.cooldownSec,
    };
  }

  /** Places 3 quantum Probability markers around Vesper / onto a nearby enemy. */
  public placeProbabilityMarkers(
    playerPos: THREE.Vector3,
    cameraYaw: number,
    originX: number,
    originZ: number,
    droneManager: DroneManager,
    lockedTarget: DroneEntity | null,
  ): void {
    const cfg = POWERS_CONFIG.probability;
    const fwdX = -Math.sin(cameraYaw);
    const fwdZ = -Math.cos(cameraYaw);
    const rightX = Math.cos(cameraYaw);
    const rightZ = -Math.sin(cameraYaw);

    // Choose strike target: locked enemy or closest active enemy ahead
    let strikeEnemy: DroneEntity | null =
      lockedTarget && lockedTarget.alive && lockedTarget.realm === droneManager.activeRealm
        ? lockedTarget
        : null;
    if (!strikeEnemy) {
      let bestDist: number = cfg.strikeRange;
      for (let i = 0; i < droneManager.drones.length; i++) {
        const d = droneManager.drones[i];
        if (!d.alive || d.realm !== droneManager.activeRealm) continue;
        const dist = d.localPos.distanceTo(playerPos);
        if (dist < bestDist) {
          bestDist = dist;
          strikeEnemy = d;
        }
      }
    }

    const baseWX = originX + playerPos.x;
    const baseWZ = originZ + playerPos.z;
    const safeY = (wx: number, wz: number, preferY: number) =>
      Math.max(
        preferY,
        Math.max(WORLD_CONFIG.seaLevel, getTerrainHeight(wx, wz, 'full')) + POWERS_CONFIG.phaseShift.safeFloorClearance,
      );

    // 0: Left flank dodge
    const lx = baseWX - rightX * cfg.spreadRadius + fwdX * 4;
    const lz = baseWZ - rightZ * cfg.spreadRadius + fwdZ * 4;
    this.probMarkers[0].worldX = lx;
    this.probMarkers[0].worldZ = lz;
    this.probMarkers[0].worldY = safeY(lx, lz, playerPos.y + 0.4);
    this.probMarkers[0].targetEnemy = null;

    // 1: Center Strike (snaps right behind target enemy if available!)
    if (strikeEnemy) {
      const sx = originX + strikeEnemy.localPos.x + fwdX * 2.4;
      const sz = originZ + strikeEnemy.localPos.z + fwdZ * 2.4;
      this.probMarkers[1].worldX = sx;
      this.probMarkers[1].worldZ = sz;
      this.probMarkers[1].worldY = safeY(sx, sz, strikeEnemy.localPos.y);
      this.probMarkers[1].targetEnemy = strikeEnemy;
    } else {
      const sx = baseWX + fwdX * (cfg.spreadRadius + 5);
      const sz = baseWZ + fwdZ * (cfg.spreadRadius + 5);
      this.probMarkers[1].worldX = sx;
      this.probMarkers[1].worldZ = sz;
      this.probMarkers[1].worldY = safeY(sx, sz, playerPos.y + 0.4);
      this.probMarkers[1].targetEnemy = null;
    }

    // 2: Right flank dodge
    const rx = baseWX + rightX * cfg.spreadRadius + fwdX * 4;
    const rz = baseWZ + rightZ * cfg.spreadRadius + fwdZ * 4;
    this.probMarkers[2].worldX = rx;
    this.probMarkers[2].worldZ = rz;
    this.probMarkers[2].worldY = safeY(rx, rz, playerPos.y + 0.4);
    this.probMarkers[2].targetEnemy = null;

    this.probabilityActive = true;
    this.probabilityTimer = cfg.durationSec;
    this.selectedProbIndex = 1;
    for (let i = 0; i < 3; i++) {
      this.probMarkers[i].group.visible = true;
    }
    this.probLine.visible = true;
  }

  public collapseProbability(): ProbabilityMarker | null {
    if (!this.probabilityActive) return null;
    const chosen = this.probMarkers[this.selectedProbIndex];
    const result: ProbabilityMarker = { ...chosen };
    this.clearProbability();
    return result;
  }

  public clearProbability(): void {
    this.probabilityActive = false;
    this.probabilityTimer = 0;
    for (let i = 0; i < this.probMarkers.length; i++) {
      this.probMarkers[i].group.visible = false;
    }
    this.probLine.visible = false;
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    cameraDir: THREE.Vector3,
    originX: number,
    originZ: number,
    droneManager: DroneManager,
    onEchoAttack: (action: EchoRecordedAction, localOrigin: THREE.Vector3) => void,
  ): void {
    // 1. Update Meridian's Echo replay clone
    if (this.echoActive) {
      this.echoTimer -= dt;
      this.echoReplayElapsed += dt;

      if (this.echoReplayNextIdx < this.echoReplayLen) {
        const nextAct = this.echoReplayQueue[this.echoReplayNextIdx];
        const lx = nextAct.worldX - originX;
        const lz = nextAct.worldZ - originZ;
        this.echoCloneGroup.position.lerp(
          new THREE.Vector3(lx, nextAct.worldY, lz),
          1 - Math.exp(-14 * dt),
        );
        this.echoCloneGroup.rotation.y = nextAct.yaw;

        if (this.echoReplayElapsed >= nextAct.t) {
          this.echoReplayNextIdx++;
          onEchoAttack(nextAct, this.echoCloneGroup.position);
        }
      }
      this.echoCloneMat.opacity =
        Math.min(0.75, this.echoTimer * 0.65) * (0.75 + Math.sin(elapsed * 22) * 0.25);

      if (this.echoTimer <= 0) {
        this.echoActive = false;
        this.echoCloneGroup.visible = false;
      }
    }

    // 2. Update Bastion's Gravity well VFX + sustained airborne lift
    if (this.gravityWellTimer > 0) {
      this.gravityWellTimer -= dt;
      const t = 1 - Math.max(0, this.gravityWellTimer / 0.72);
      this.gravityWellGroup.position.set(
        this.gravityWellWorldX - originX,
        this.gravityWellWorldY,
        this.gravityWellWorldZ - originZ,
      );
      const scale = 3 + t * POWERS_CONFIG.gravity.radius * 0.82;
      this.gravityRingOuter.scale.setScalar(scale);
      this.gravityRingInner.scale.setScalar(scale * 0.55);
      this.gravityRingInner.rotation.z = elapsed * 6;
      this.gravityPillar.scale.set(2.5 + (1 - t) * 4, 1, 2.5 + (1 - t) * 4);
      this.gravityMat.opacity = (1 - t) * 0.68;
      if (this.gravityWellTimer <= 0) {
        this.gravityWellGroup.visible = false;
      }
    }

    if (this.gravityLiftTimer > 0) {
      this.gravityLiftTimer -= dt;
      const localX = this.gravityWellWorldX - originX;
      const localZ = this.gravityWellWorldZ - originZ;
      for (let i = 0; i < droneManager.drones.length; i++) {
        const d = droneManager.drones[i];
        if (!d.alive || d.realm !== droneManager.activeRealm) continue;
        const hd = Math.hypot(d.localPos.x - localX, d.localPos.z - localZ);
        if (hd <= POWERS_CONFIG.gravity.radius) {
          const targetY = this.gravityWellWorldY + POWERS_CONFIG.gravity.liftHeight;
          d.localPos.y = THREE.MathUtils.damp(d.localPos.y, targetY, 3.2, dt);
          d.velocity.y = 0;
        }
      }
    }

    // 3. Update Vesper's Probability markers & highlight whichever is closest to crosshair
    if (this.probabilityActive) {
      this.probabilityTimer -= dt;
      if (this.probabilityTimer <= 0) {
        this.clearProbability();
        return;
      }

      let bestIdx = 1;
      let bestDot = -2;
      for (let i = 0; i < 3; i++) {
        const m = this.probMarkers[i];
        const lx = m.worldX - originX;
        const lz = m.worldZ - originZ;
        m.group.position.set(lx, m.worldY + Math.sin(elapsed * 4.5 + i * 2.1) * 0.2, lz);
        m.group.rotation.y = elapsed * 1.4;

        const dx = lx - cameraPos.x;
        const dy = m.worldY + 1.0 - cameraPos.y;
        const dz = lz - cameraPos.z;
        const len = Math.hypot(dx, dy, dz) || 1;
        const dot = (dx * cameraDir.x + dy * cameraDir.y + dz * cameraDir.z) / len;
        if (dot > bestDot) {
          bestDot = dot;
          bestIdx = i;
        }

        const i6 = i * 6;
        this.probLinePositions[i6] = playerPos.x;
        this.probLinePositions[i6 + 1] = playerPos.y + 1.1;
        this.probLinePositions[i6 + 2] = playerPos.z;
        this.probLinePositions[i6 + 3] = lx;
        this.probLinePositions[i6 + 4] = m.worldY + 1.0;
        this.probLinePositions[i6 + 5] = lz;
      }
      this.selectedProbIndex = bestIdx;
      this.probLineGeo.attributes.position.needsUpdate = true;

      for (let i = 0; i < 3; i++) {
        const m = this.probMarkers[i];
        const isSel = i === this.selectedProbIndex;
        m.group.scale.setScalar(isSel ? 1.28 : 0.92);
        m.bodyMat.color.setHex(
          isSel ? POWERS_CONFIG.probability.selectedColor : POWERS_CONFIG.probability.color,
        );
        m.bodyMat.opacity = isSel ? 0.95 : 0.48;
        m.ringMat.color.setHex(
          isSel ? POWERS_CONFIG.probability.selectedColor : m.isStrike ? 0x6ee7b7 : POWERS_CONFIG.probability.color,
        );
        m.ringMat.opacity = isSel ? 0.95 : 0.45;
      }
    }
  }

  public dispose(): void {
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
  }
}
