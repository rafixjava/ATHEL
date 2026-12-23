import * as THREE from 'three';
import {
  MISSIONS,
  type DialogueLine,
  type MissionCheckpoint,
  type MissionSpec,
} from '../../data/missions';
import type { DroneManager, WorldRealm } from '../ai/droneManager';

export interface MissionMarkerHud {
  id: string;
  label: string;
  number: number;
  x: number;
  z: number;
  color: string;
  kind: 'start' | 'objective' | 'rescue';
  completed?: boolean;
}

export interface MissionHudState {
  activeMissionId: string | null;
  activeMissionTitle: string | null;
  activeMissionNumber: number | null;
  objectiveText: string | null;
  hintText: string | null;
  stepIndex: number;
  stepCount: number;
  completedIds: string[];
  hasCheckpoint: boolean;
  checkpointLabel: string | null;
  bossStatus: {
    name: string;
    hp: number;
    maxHp: number;
    phase: 1 | 2 | 3;
    shielded: boolean;
    resonanceActive: boolean;
  } | null;
  dialogue: {
    speaker: string;
    role: string;
    color: string;
    text: string;
    remaining: number;
  } | null;
  bannerText: string | null;
  wrongRealmWarning: string | null;
  markers: MissionMarkerHud[];
}

export interface MissionCallbacks {
  onBanner: (text: string) => void;
  onAudioChime: (isComplete: boolean) => void;
  onAutoSave?: () => void;
}

/**
 * Orchestrates the 3 Stage 5 story missions, 3D glowing objective light columns,
 * Echo Realm rescue capsules, boss Temporal Aegis / Hero Resonance phases,
 * checkpoints, restarts, and skippable dialogue queues.
 */
export class MissionManager {
  public readonly root = new THREE.Group();

  public completedIds: string[] = [];
  public activeMission: MissionSpec | null = null;
  public stepIndex = 0;
  public checkpointIndex = 0;
  public lastCheckpoint: MissionCheckpoint | null = null;

  private readonly dialogueQueue: DialogueLine[] = [];
  private bannerText: string | null = null;
  private bannerTimer = 0;

  // Mission 2 rescue capsules
  private rescuedFlags: boolean[] = [];
  private readonly rescueMeshes: THREE.Mesh[] = [];

  // Mission 3 boss mechanics flags
  private bossPhase: 1 | 2 | 3 = 1;
  private bossShieldBroken = false;
  private bossResonanceTriggered = false;

  // 3D world mission beacon (tall vertical column + ground pulse ring)
  private readonly beaconGroup = new THREE.Group();
  private readonly beaconPillar: THREE.Mesh;
  private readonly beaconRing: THREE.Mesh;
  private readonly beaconMat: THREE.MeshBasicMaterial;
  private readonly rescueGroup = new THREE.Group();
  private readonly startBeaconGroup = new THREE.Group();
  private readonly startBeaconMeshes: THREE.Mesh[] = [];

  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];

  constructor() {
    this.root.name = 'MissionBeacons';

    // Active objective light column
    const pillarGeo = new THREE.CylinderGeometry(1.4, 2.2, 160, 12, 1, true);
    pillarGeo.translate(0, 80, 0);
    const ringGeo = new THREE.RingGeometry(4.2, 5.8, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.sharedGeos.push(pillarGeo, ringGeo);

    this.beaconMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sharedMats.push(this.beaconMat);
    this.beaconPillar = new THREE.Mesh(pillarGeo, this.beaconMat);
    this.beaconRing = new THREE.Mesh(ringGeo, this.beaconMat);
    this.beaconRing.position.y = 0.6;
    this.beaconGroup.add(this.beaconPillar, this.beaconRing);
    this.beaconGroup.visible = false;
    this.root.add(this.beaconGroup);

    // Floating start beacons for available missions (visible in free roam!)
    const startPillarGeo = new THREE.CylinderGeometry(1.0, 1.5, 95, 10, 1, true);
    startPillarGeo.translate(0, 47.5, 0);
    this.sharedGeos.push(startPillarGeo);
    for (let i = 0; i < MISSIONS.length; i++) {
      const m = MISSIONS[i];
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(m.accentHex),
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.sharedMats.push(mat);
      const mesh = new THREE.Mesh(startPillarGeo, mat);
      this.startBeaconGroup.add(mesh);
      this.startBeaconMeshes.push(mesh);
    }
    this.root.add(this.startBeaconGroup);

    // Rescue capsule orbs (reused for Mission 2)
    const capsuleGeo = new THREE.OctahedronGeometry(2.2, 0);
    capsuleGeo.scale(0.8, 1.45, 0.8);
    this.sharedGeos.push(capsuleGeo);
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe879f9,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.sharedMats.push(mat);
      const orb = new THREE.Mesh(capsuleGeo, mat);
      orb.visible = false;
      this.rescueGroup.add(orb);
      this.rescueMeshes.push(orb);
    }
    this.root.add(this.rescueGroup);
  }

  public startMission(
    missionId: string,
    droneManager: DroneManager,
    originX: number,
    originZ: number,
    cb: MissionCallbacks,
    startStep = 0,
  ): boolean {
    const spec = MISSIONS.find((m) => m.id === missionId);
    if (!spec) return false;

    this.clearActiveMissionEntities(droneManager);
    this.activeMission = spec;
    this.stepIndex = Math.max(0, Math.min(spec.steps.length - 1, startStep));
    this.checkpointIndex = this.stepIndex;
    this.lastCheckpoint = spec.steps[this.stepIndex].checkpoint ?? null;
    this.bossPhase = 1;
    this.bossShieldBroken = false;
    this.bossResonanceTriggered = false;
    this.dialogueQueue.length = 0;

    if (startStep === 0 && spec.introDialogue.length > 0) {
      this.dialogueQueue.push(...spec.introDialogue);
    }
    this.bannerText = `Mission ${spec.number}: ${spec.title}`;
    this.bannerTimer = 3.2;
    cb.onBanner(this.bannerText);
    cb.onAudioChime(false);

    this.enterStep(this.stepIndex, droneManager, originX, originZ, cb);
    cb.onAutoSave?.();
    return true;
  }

  public restartMission(
    droneManager: DroneManager,
    originX: number,
    originZ: number,
    cb: MissionCallbacks,
  ): { x: number; y: number; z: number; realm: WorldRealm } | null {
    if (!this.activeMission) return null;
    const m = this.activeMission;
    this.startMission(m.id, droneManager, originX, originZ, cb, 0);
    return { x: m.startX, y: m.startY + 1.0, z: m.startZ, realm: 'normal' };
  }

  public loadFromCheckpoint(
    droneManager: DroneManager,
    originX: number,
    originZ: number,
    cb: MissionCallbacks,
  ): MissionCheckpoint | null {
    if (!this.activeMission || !this.lastCheckpoint) return null;
    const cp = this.lastCheckpoint;
    this.clearActiveMissionEntities(droneManager);
    this.stepIndex = this.checkpointIndex;
    this.bossPhase = 1;
    this.bossShieldBroken = false;
    this.bossResonanceTriggered = false;
    this.enterStep(this.stepIndex, droneManager, originX, originZ, cb);
    return cp;
  }

  public clearActiveMissionEntities(droneManager: DroneManager): void {
    droneManager.clearByTag('mission-active');
    droneManager.bossShieldActive = false;
    droneManager.bossResonanceActive = false;
    for (const orb of this.rescueMeshes) orb.visible = false;
  }

  private enterStep(
    idx: number,
    droneManager: DroneManager,
    originX: number,
    originZ: number,
    cb: MissionCallbacks,
  ): void {
    if (!this.activeMission) return;
    const step = this.activeMission.steps[idx];
    if (!step) return;

    this.stepIndex = idx;
    if (step.checkpoint) {
      this.checkpointIndex = idx;
      this.lastCheckpoint = step.checkpoint;
      cb.onAutoSave?.();
    }

    if (step.dialogue && step.dialogue.length > 0) {
      this.dialogueQueue.push(...step.dialogue);
    }

    // Spawn enemies / boss tied to this step
    if (step.spawnWave) {
      const w = step.spawnWave;
      if (w.kind === 'boss') {
        droneManager.spawnBoss(
          step.targetX + w.offsetX,
          step.targetY,
          step.targetZ + w.offsetZ,
          originX,
          originZ,
          'mission-active',
        );
      } else {
        droneManager.spawnMissionGroup(
          step.targetX + w.offsetX,
          step.targetZ + w.offsetZ,
          step.targetY - 6,
          w.count,
          originX,
          originZ,
          w.kind,
          w.realm,
          'mission-active',
        );
      }
    }

    // Setup rescue beacons for Mission 2
    if (step.kind === 'rescue-beacons' && step.rescueCoords) {
      this.rescuedFlags = step.rescueCoords.map(() => false);
    } else {
      this.rescuedFlags = [];
      for (const orb of this.rescueMeshes) orb.visible = false;
    }

    this.beaconMat.color.set(this.activeMission.accentHex);
  }

  public advanceDialogue(): void {
    if (this.dialogueQueue.length > 0) {
      this.dialogueQueue.shift();
    }
  }

  public skipDialogue(): void {
    this.dialogueQueue.length = 0;
  }

  public hasDialogue(): boolean {
    return this.dialogueQueue.length > 0;
  }

  /** Notify mission logic whenever the player uses Time Slow / Rewind during the boss fight. */
  public onTimePowerUsed(droneManager: DroneManager, cb: MissionCallbacks): void {
    if (!this.activeMission || this.activeMission.steps[this.stepIndex]?.kind !== 'defeat-boss') {
      return;
    }
    if (this.bossPhase === 2 && !this.bossShieldBroken) {
      this.bossShieldBroken = true;
      droneManager.bossShieldActive = false;
      this.bannerText = 'Temporal Aegis Shattered! Attack now!';
      this.bannerTimer = 3.0;
      cb.onBanner(this.bannerText);
      cb.onAudioChime(false);
    }
  }

  /** Notify mission logic whenever the player switches heroes during the boss fight. */
  public onHeroSwitched(droneManager: DroneManager, cb: MissionCallbacks): void {
    if (!this.activeMission || this.activeMission.steps[this.stepIndex]?.kind !== 'defeat-boss') {
      return;
    }
    if (this.bossPhase === 3 && !this.bossResonanceTriggered) {
      this.bossResonanceTriggered = true;
      droneManager.bossResonanceActive = true;
      this.bannerText = 'Hero Resonance! +50% Damage vs Sovereign!';
      this.bannerTimer = 3.4;
      cb.onBanner(this.bannerText);
      cb.onAudioChime(false);
    }
  }

  public update(
    dt: number,
    elapsed: number,
    playerWorldX: number,
    playerWorldY: number,
    playerWorldZ: number,
    activeRealm: WorldRealm,
    originX: number,
    originZ: number,
    droneManager: DroneManager,
    cb: MissionCallbacks,
  ): void {
    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
      if (this.bannerTimer <= 0) this.bannerText = null;
    }

    // Update free-roam start beacons when no mission is active
    const showStartBeacons = this.activeMission === null;
    this.startBeaconGroup.visible = showStartBeacons;
    if (showStartBeacons) {
      for (let i = 0; i < MISSIONS.length; i++) {
        const m = MISSIONS[i];
        const mesh = this.startBeaconMeshes[i];
        const done = this.completedIds.includes(m.id);
        mesh.visible = !done;
        if (!done) {
          mesh.position.set(m.startX - originX, m.startY, m.startZ - originZ);
          mesh.rotation.y = elapsed * 0.6 + i;
          // Auto-start if player walks/flies into the glowing beacon ring!
          const dist = Math.hypot(playerWorldX - m.startX, playerWorldZ - m.startZ);
          if (dist < m.startRadius && Math.abs(playerWorldY - m.startY) < 60) {
            this.startMission(m.id, droneManager, originX, originZ, cb, 0);
            break;
          }
        }
      }
    }

    if (!this.activeMission) {
      this.beaconGroup.visible = false;
      return;
    }

    const step = this.activeMission.steps[this.stepIndex];
    if (!step) return;

    // Animate active objective beacon
    this.beaconGroup.visible = step.kind !== 'defeat-boss' && step.kind !== 'rescue-beacons';
    if (this.beaconGroup.visible) {
      this.beaconGroup.position.set(
        step.targetX - originX,
        Math.max(42, step.targetY - 2),
        step.targetZ - originZ,
      );
      this.beaconRing.scale.setScalar(1 + Math.sin(elapsed * 3.5) * 0.14);
      this.beaconPillar.rotation.y = elapsed * 0.8;
    }

    // Advance step conditions
    let advance = false;

    if (step.kind === 'reach') {
      const dist = Math.hypot(playerWorldX - step.targetX, playerWorldZ - step.targetZ);
      const vDist = Math.abs(playerWorldY - step.targetY);
      if (dist <= (step.radius ?? 36) && vDist < 70) {
        advance = true;
      }
    } else if (step.kind === 'phase-shift') {
      if (activeRealm === step.requiredRealm) {
        advance = true;
      }
    } else if (step.kind === 'defeat-enemies') {
      if (droneManager.countByTag('mission-active') === 0) {
        advance = true;
      }
    } else if (step.kind === 'rescue-beacons' && step.rescueCoords) {
      let remaining = 0;
      for (let i = 0; i < step.rescueCoords.length; i++) {
        const rc = step.rescueCoords[i];
        const rescued = this.rescuedFlags[i];
        const mesh = this.rescueMeshes[i];
        if (!rescued) {
          remaining++;
          if (mesh) {
            mesh.visible = activeRealm === 'phase';
            mesh.position.set(
              rc.x - originX,
              rc.y + Math.sin(elapsed * 3 + i * 2) * 0.8,
              rc.z - originZ,
            );
            mesh.rotation.y = elapsed * 2.2;
          }
          if (activeRealm === 'phase') {
            const d = Math.hypot(playerWorldX - rc.x, playerWorldY - rc.y, playerWorldZ - rc.z);
            if (d <= (step.radius ?? 9)) {
              this.rescuedFlags[i] = true;
              if (mesh) mesh.visible = false;
              this.bannerText = `Rescued: ${rc.label} (${step.rescueCoords.length - remaining + 1}/${step.rescueCoords.length})`;
              this.bannerTimer = 2.4;
              cb.onBanner(this.bannerText);
              cb.onAudioChime(false);
            }
          }
        } else if (mesh) {
          mesh.visible = false;
        }
      }
      if (remaining === 0) advance = true;
    } else if (step.kind === 'defeat-boss') {
      const boss = droneManager.getBoss();
      if (!boss) {
        advance = true;
      } else {
        const ratio = boss.hp / boss.maxHp;
        if (this.bossPhase === 1 && ratio <= 0.65) {
          this.bossPhase = 2;
          if (!this.bossShieldBroken) {
            droneManager.bossShieldActive = true;
            this.bannerText = 'Temporal Aegis Active! Use Slow Time (1) or Rewind (2)!';
            this.bannerTimer = 4.2;
            cb.onBanner(this.bannerText);
          }
        } else if (this.bossPhase === 2 && ratio <= 0.3) {
          this.bossPhase = 3;
          droneManager.bossShieldActive = false;
          if (!this.bossResonanceTriggered) {
            this.bannerText = 'Final Phase! Switch Hero (F1–F3 / R) for Resonance Burst!';
            this.bannerTimer = 4.2;
            cb.onBanner(this.bannerText);
          }
        }
      }
    }

    if (advance) {
      const nextIdx = this.stepIndex + 1;
      if (nextIdx >= this.activeMission.steps.length) {
        const doneMission = this.activeMission;
        if (!this.completedIds.includes(doneMission.id)) {
          this.completedIds.push(doneMission.id);
        }
        this.dialogueQueue.push(...doneMission.outroDialogue);
        this.bannerText = `Mission Complete · ${doneMission.title}`;
        this.bannerTimer = 4.0;
        cb.onBanner(this.bannerText);
        cb.onAudioChime(true);
        this.clearActiveMissionEntities(droneManager);
        this.activeMission = null;
        this.stepIndex = 0;
        this.lastCheckpoint = null;
        cb.onAutoSave?.();
      } else {
        this.enterStep(nextIdx, droneManager, originX, originZ, cb);
      }
    }
  }

  public getHudState(droneManager: DroneManager, activeRealm: WorldRealm = 'normal'): MissionHudState {
    const markers: MissionMarkerHud[] = [];
    for (const m of MISSIONS) {
      const done = this.completedIds.includes(m.id);
      if (!this.activeMission) {
        markers.push({
          id: m.id,
          label: m.title,
          number: m.number,
          x: m.startX,
          z: m.startZ,
          color: done ? '#4ade80' : m.accentHex,
          kind: 'start',
          completed: done,
        });
      }
    }

    const active = this.activeMission;
    const step = active ? active.steps[this.stepIndex] : null;
    if (active && step) {
      if (step.kind === 'rescue-beacons' && step.rescueCoords) {
        step.rescueCoords.forEach((rc, i) => {
          if (!this.rescuedFlags[i]) {
            markers.push({
              id: `rescue-${i}`,
              label: rc.label,
              number: i + 1,
              x: rc.x,
              z: rc.z,
              color: '#e879f9',
              kind: 'rescue',
            });
          }
        });
      } else {
        const boss = step.kind === 'defeat-boss' ? droneManager.getBoss() : null;
        markers.push({
          id: step.id,
          label: step.objective,
          number: active.number,
          x: boss ? step.targetX : step.targetX,
          z: boss ? step.targetZ : step.targetZ,
          color: active.accentHex,
          kind: 'objective',
        });
      }
    }

    const boss = droneManager.getBoss();
    const firstDlg = this.dialogueQueue[0];

    let wrongRealmWarning: string | null = null;
    if (active && step) {
      if (step.requiredRealm && activeRealm !== step.requiredRealm) {
        wrongRealmWarning =
          step.requiredRealm === 'phase'
            ? 'Shift into the Echo Realm (3) to continue this objective.'
            : 'Return to the Normal World (3) to continue this objective.';
      } else if (step.kind === 'defeat-boss' && activeRealm !== 'normal') {
        wrongRealmWarning = 'Kaelen-Zero is in the Normal World — press 3 to return!';
      } else if (
        step.kind === 'defeat-enemies' &&
        step.spawnWave &&
        activeRealm !== step.spawnWave.realm
      ) {
        wrongRealmWarning =
          step.spawnWave.realm === 'phase'
            ? 'Wave enemies are in the Echo Realm — press 3 to shift!'
            : 'Wave enemies are in the Normal World — press 3 to return!';
      }
    }

    return {
      activeMissionId: active?.id ?? null,
      activeMissionTitle: active?.title ?? null,
      activeMissionNumber: active?.number ?? null,
      objectiveText: step?.objective ?? null,
      hintText: step?.hint ?? null,
      stepIndex: this.stepIndex,
      stepCount: active?.steps.length ?? 0,
      completedIds: [...this.completedIds],
      hasCheckpoint: this.lastCheckpoint !== null,
      checkpointLabel: this.lastCheckpoint?.label ?? null,
      bossStatus: boss
        ? {
            name: 'Kaelen-Zero, Chronos Sovereign',
            hp: Math.round(boss.hp),
            maxHp: boss.maxHp,
            phase: this.bossPhase,
            shielded: droneManager.bossShieldActive,
            resonanceActive: droneManager.bossResonanceActive,
          }
        : null,
      dialogue: firstDlg
        ? {
            speaker: firstDlg.speaker,
            role: firstDlg.role,
            color: firstDlg.color,
            text: firstDlg.text,
            remaining: this.dialogueQueue.length,
          }
        : null,
      bannerText: this.bannerText,
      wrongRealmWarning,
      markers,
    };
  }

  public dispose(): void {
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
  }
}
