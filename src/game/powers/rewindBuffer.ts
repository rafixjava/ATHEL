import * as THREE from 'three';
import { POWERS_CONFIG, REWIND_BUFFER_CAPACITY } from '../../data/powersConfig';
import type { DroneAIState } from '../ai/droneManager';

export interface RewindEnemySlot {
  id: number;
  kind: 'drone' | 'wraith' | 'boss';
  realm: 'normal' | 'phase';
  worldX: number;
  worldY: number;
  worldZ: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  maxHp: number;
  state: DroneAIState;
  alive: boolean;
  missionTag?: string;
}

export interface RewindSnapshot {
  valid: boolean;
  worldX: number;
  worldY: number;
  worldZ: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  health: number;
  isFlying: boolean;
  isGrounded: boolean;
  enemyCount: number;
  enemies: RewindEnemySlot[];
}

function createEmptyEnemySlot(): RewindEnemySlot {
  return {
    id: 0,
    kind: 'drone',
    realm: 'normal',
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    hp: 0,
    maxHp: 1,
    state: 'patrol',
    alive: false,
    missionTag: undefined,
  };
}

function createEmptySnapshot(): RewindSnapshot {
  const enemies: RewindEnemySlot[] = [];
  for (let i = 0; i < POWERS_CONFIG.rewind.maxTrackedEnemies; i++) {
    enemies.push(createEmptyEnemySlot());
  }
  return {
    valid: false,
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    health: 100,
    isFlying: false,
    isGrounded: true,
    enemyCount: 0,
    enemies,
  };
}

/**
 * Fixed-size ring buffer (zero unbounded memory growth, zero GC inside gameplay loops)
 * storing the last 5 seconds of world-space player & enemy states, paired with a
 * lightweight 3D ghost trail ribbon + translucent echo markers along the path.
 */
export class RewindSystem {
  public readonly root = new THREE.Group();
  private readonly capacity = REWIND_BUFFER_CAPACITY;
  private readonly slots: RewindSnapshot[] = [];
  private writeIndex = 0;
  private count = 0;
  private sampleAccum = 0;

  // Visual ghost trail (single line buffer + pooled translucent silhouettes)
  private readonly trailLine: THREE.Line;
  private readonly trailPositions: Float32Array;
  private readonly trailMat: THREE.LineBasicMaterial;
  private readonly echoMeshes: THREE.Mesh[] = [];
  private readonly echoGeo: THREE.CapsuleGeometry;
  private readonly echoMatBase: THREE.MeshBasicMaterial;
  private trailFlare = 0;

  // Rewind playback state
  public isRewinding = false;
  private playbackTimer = 0;
  private playbackDuration: number = POWERS_CONFIG.rewind.playbackDurationSec;
  private readonly playbackPath: Array<{ x: number; y: number; z: number; yaw: number }> = [];
  private targetSnapshot: RewindSnapshot | null = null;

  constructor() {
    this.root.name = 'RewindGhostTrail';

    for (let i = 0; i < this.capacity; i++) {
      this.slots.push(createEmptySnapshot());
    }
    for (let i = 0; i < this.capacity; i++) {
      this.playbackPath.push({ x: 0, y: 0, z: 0, yaw: 0 });
    }

    this.trailPositions = new Float32Array(this.capacity * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    trailGeo.setDrawRange(0, 0);

    this.trailMat = new THREE.LineBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.trailLine = new THREE.Line(trailGeo, this.trailMat);
    this.trailLine.frustumCulled = false;
    this.root.add(this.trailLine);

    this.echoGeo = new THREE.CapsuleGeometry(0.32, 0.95, 4, 8);
    this.echoMatBase = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    for (let i = 0; i < POWERS_CONFIG.rewind.ghostEchoCount; i++) {
      const m = new THREE.Mesh(this.echoGeo, this.echoMatBase.clone());
      m.visible = false;
      this.root.add(m);
      this.echoMeshes.push(m);
    }
  }

  public getBufferedSeconds(): number {
    return this.count * POWERS_CONFIG.rewind.sampleIntervalSec;
  }

  public canRewind(): boolean {
    return !this.isRewinding && this.getBufferedSeconds() >= POWERS_CONFIG.rewind.minHistorySec;
  }

  public clear(): void {
    this.writeIndex = 0;
    this.count = 0;
    this.sampleAccum = 0;
    this.isRewinding = false;
    this.targetSnapshot = null;
    this.trailFlare = 0;
    for (let i = 0; i < this.capacity; i++) {
      this.slots[i].valid = false;
    }
    this.trailLine.geometry.setDrawRange(0, 0);
    for (let i = 0; i < this.echoMeshes.length; i++) {
      this.echoMeshes[i].visible = false;
    }
  }

  /**
   * Records a snapshot into the fixed ring buffer at sampleIntervalSec (0.1s).
   */
  public recordTick(
    dt: number,
    worldX: number,
    worldY: number,
    worldZ: number,
    vx: number,
    vy: number,
    vz: number,
    yaw: number,
    health: number,
    isFlying: boolean,
    isGrounded: boolean,
    fillEnemies: (outSlots: RewindEnemySlot[], maxCount: number) => number,
  ): void {
    if (this.isRewinding) return;
    this.sampleAccum += dt;
    const interval = POWERS_CONFIG.rewind.sampleIntervalSec;
    if (this.sampleAccum < interval) return;
    this.sampleAccum -= interval;

    const slot = this.slots[this.writeIndex];
    slot.valid = true;
    slot.worldX = worldX;
    slot.worldY = worldY;
    slot.worldZ = worldZ;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.yaw = yaw;
    slot.health = health;
    slot.isFlying = isFlying;
    slot.isGrounded = isGrounded;
    slot.enemyCount = fillEnemies(slot.enemies, POWERS_CONFIG.rewind.maxTrackedEnemies);

    this.writeIndex = (this.writeIndex + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count++;
    }
  }

  /**
   * Begins smooth visual rewind playback back to the oldest recorded snapshot (~5s ago).
   * Returns false if not enough history is buffered.
   */
  public startRewind(): boolean {
    if (!this.canRewind()) return false;

    const n = this.count;
    const oldestIdx = (this.writeIndex - n + this.capacity) % this.capacity;
    // Copy newest -> oldest path for smooth reverse playback without GC
    for (let i = 0; i < n; i++) {
      const idx = (this.writeIndex - 1 - i + this.capacity) % this.capacity;
      const s = this.slots[idx];
      this.playbackPath[i].x = s.worldX;
      this.playbackPath[i].y = s.worldY;
      this.playbackPath[i].z = s.worldZ;
      this.playbackPath[i].yaw = s.yaw;
    }

    this.targetSnapshot = this.slots[oldestIdx];
    this.isRewinding = true;
    this.playbackTimer = 0;
    this.playbackDuration = POWERS_CONFIG.rewind.playbackDurationSec;
    this.trailFlare = 1.0;
    return true;
  }

  /**
   * Steps active rewind playback. Returns the interpolated world pose while rewinding,
   * and fires `onComplete(snapshot)` once playback lands on the 5-second-ago state.
   */
  public updatePlayback(
    dt: number,
    onPoseStep: (worldX: number, worldY: number, worldZ: number, yaw: number) => void,
    onComplete: (snapshot: RewindSnapshot) => void,
  ): void {
    this.trailFlare = Math.max(0, this.trailFlare - dt * 0.9);
    if (!this.isRewinding || !this.targetSnapshot) return;

    this.playbackTimer += dt;
    const progress = Math.min(1, this.playbackTimer / this.playbackDuration);
    const eased = 1 - (1 - progress) * (1 - progress);
    const maxIdx = Math.max(0, this.count - 1);
    const floatIdx = eased * maxIdx;
    const i0 = Math.floor(floatIdx);
    const i1 = Math.min(maxIdx, i0 + 1);
    const frac = floatIdx - i0;

    const p0 = this.playbackPath[i0];
    const p1 = this.playbackPath[i1];
    onPoseStep(
      THREE.MathUtils.lerp(p0.x, p1.x, frac),
      THREE.MathUtils.lerp(p0.y, p1.y, frac),
      THREE.MathUtils.lerp(p0.z, p1.z, frac),
      p0.yaw,
    );

    if (progress >= 1) {
      const snap = this.targetSnapshot;
      this.isRewinding = false;
      this.targetSnapshot = null;
      this.writeIndex = 0;
      this.count = 0;
      this.sampleAccum = 0;
      this.trailFlare = 0.85;
      onComplete(snap);
    }
  }

  /**
   * Updates the 3D ghost trail ribbon & translucent silhouette echoes in current floating-origin coordinates.
   */
  public updateVisualTrail(originX: number, originZ: number): void {
    if (this.count < 2) {
      this.trailLine.visible = false;
      for (let i = 0; i < this.echoMeshes.length; i++) {
        this.echoMeshes[i].visible = false;
      }
      return;
    }

    this.trailLine.visible = true;
    this.trailMat.opacity = this.isRewinding ? 0.92 : 0.16 + this.trailFlare * 0.55;
    this.trailMat.color.setHex(this.isRewinding ? 0xe0f2fe : 0x67e8f9);

    const n = this.count;
    for (let i = 0; i < n; i++) {
      const idx = (this.writeIndex - n + i + this.capacity) % this.capacity;
      const s = this.slots[idx];
      const i3 = i * 3;
      this.trailPositions[i3] = s.worldX - originX;
      this.trailPositions[i3 + 1] = s.worldY + 1.05;
      this.trailPositions[i3 + 2] = s.worldZ - originZ;
    }
    this.trailLine.geometry.setDrawRange(0, n);
    this.trailLine.geometry.attributes.position.needsUpdate = true;

    // Distribute translucent ghost echoes evenly across buffered path
    const echoCount = this.echoMeshes.length;
    const baseOpacity = this.isRewinding ? 0.44 : 0.08 + this.trailFlare * 0.25;
    for (let i = 0; i < echoCount; i++) {
      const mesh = this.echoMeshes[i];
      if (n < 4) {
        mesh.visible = false;
        continue;
      }
      const frac = i / Math.max(1, echoCount - 1);
      const offsetFromOldest = Math.min(n - 1, Math.floor(frac * (n - 2)));
      const idx = (this.writeIndex - n + offsetFromOldest + this.capacity) % this.capacity;
      const s = this.slots[idx];
      mesh.visible = true;
      mesh.position.set(s.worldX - originX, s.worldY + 0.95, s.worldZ - originZ);
      mesh.rotation.y = s.yaw;
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = baseOpacity * (0.35 + (1 - frac) * 0.65);
      mat.color.setHex(i === 0 ? 0xc4b5fd : 0x67e8f9);
    }
  }

  public dispose(): void {
    this.trailLine.geometry.dispose();
    this.trailMat.dispose();
    this.echoGeo.dispose();
    this.echoMatBase.dispose();
    for (const m of this.echoMeshes) {
      (m.material as THREE.Material).dispose();
    }
  }
}
