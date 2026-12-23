import * as THREE from 'three';
import { COMBAT_CONFIG } from '../../data/combatConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { getTerrainHeight } from '../world/terrainMath';
import { buildDroneModel, type DroneRig } from './droneModel';

import { POWERS_CONFIG } from '../../data/powersConfig';
import { buildBossModel, type BossRig } from './bossModel';
import { buildPhaseEnemyModel } from './phaseEnemyModel';

export type DroneAIState = 'patrol' | 'chase' | 'telegraph' | 'retreat';
export type WorldRealm = 'normal' | 'phase';

export interface DroneEntity {
  id: number;
  kind: 'drone' | 'wraith' | 'boss';
  realm: WorldRealm;
  rig: DroneRig;
  localPos: THREE.Vector3;
  velocity: THREE.Vector3;
  knockbackVel: THREE.Vector3;
  anchorWorldX: number;
  anchorWorldZ: number;
  patrolAngle: number;
  patrolDir: 1 | -1;
  hoverPhase: number;
  hp: number;
  maxHp: number;
  state: DroneAIState;
  attackCooldown: number;
  telegraphTimer: number;
  hurtFlashTimer: number;
  alive: boolean;
  missionTag?: string;
}

export interface DroneShotEvent {
  origin: THREE.Vector3;
  direction: THREE.Vector3;
}

export interface DroneTelegraphEvent {
  drone: DroneEntity;
}

// Pre-allocated scratch helpers (zero GC inside update loops)
const _toPlayer = new THREE.Vector3();
const _desiredPos = new THREE.Vector3();
const _desiredVel = new THREE.Vector3();
const _muzzleWorld = new THREE.Vector3();
const _shotDir = new THREE.Vector3();

const EYE_COLORS = {
  patrol: 0x3ad6b4,
  chase: 0xffb340,
  telegraph: 0xff3b2f,
  retreat: 0x9b7cff,
} as const;

const WRAITH_EYE_COLORS = {
  patrol: 0x38bdf8,
  chase: 0xc084fc,
  telegraph: 0xff70f0,
  retreat: 0x818cf8,
} as const;

/**
 * Manages active enemies across both realms:
 * - Normal realm: Aegis Striker drones
 * - Parallel Echo Realm: Echo Wraith crystalline skirmishers
 */
export class DroneManager {
  public readonly root = new THREE.Group();
  public readonly drones: DroneEntity[] = [];
  public activeRealm: WorldRealm = 'normal';
  private nextId = 1;

  constructor() {
    this.root.name = 'EnemyManager';
  }

  public setActiveRealm(realm: WorldRealm): void {
    this.activeRealm = realm;
    for (let i = 0; i < this.drones.length; i++) {
      const d = this.drones[i];
      d.rig.root.visible = d.alive && d.realm === realm;
    }
  }

  public getActiveCount(): number {
    let c = 0;
    for (let i = 0; i < this.drones.length; i++) {
      if (this.drones[i].alive && this.drones[i].realm === this.activeRealm) c++;
    }
    return c;
  }

  public spawnInitialGroups(originX: number, originZ: number): void {
    this.clearAll();
    // Normal realm drone squads
    this.spawnGroup(-16, -28, 3, originX, originZ, 'drone', 'normal');
    this.spawnGroup(28, -42, 2, originX, originZ, 'drone', 'normal');
    // Parallel Echo Realm wraith squads near Vance Overlook & Phase Rifts
    this.spawnGroup(14, -30, 3, originX, originZ, 'wraith', 'phase');
    this.spawnGroup(-28, -48, 2, originX, originZ, 'wraith', 'phase');
    this.setActiveRealm(this.activeRealm);
  }

  public spawnGroup(
    centerLocalX: number,
    centerLocalZ: number,
    count: number,
    originX: number,
    originZ: number,
    kind: 'drone' | 'wraith' = this.activeRealm === 'phase' ? 'wraith' : 'drone',
    realm: WorldRealm = this.activeRealm,
  ): void {
    const cfg = kind === 'wraith' ? POWERS_CONFIG.wraith : COMBAT_CONFIG.drone;
    const baseWX = originX + centerLocalX;
    const baseWZ = originZ + centerLocalZ;
    for (let i = 0; i < count; i++) {
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.4;
      const spread = count > 1 ? 8 + Math.random() * 5 : 0;
      const wx = baseWX + Math.cos(angle) * spread;
      const wz = baseWZ + Math.sin(angle) * spread;
      const gy = Math.max(WORLD_CONFIG.seaLevel, getTerrainHeight(wx, wz, 'full'));
      const alt = cfg.preferredAltitude + 1.5 + Math.random() * 2.8;

      const rig = kind === 'wraith' ? buildPhaseEnemyModel() : buildDroneModel();
      const localPos = new THREE.Vector3(wx - originX, gy + alt, wz - originZ);
      rig.root.position.copy(localPos);
      rig.root.visible = realm === this.activeRealm;
      this.root.add(rig.root);

      this.drones.push({
        id: this.nextId++,
        kind,
        realm,
        rig,
        localPos,
        velocity: new THREE.Vector3(),
        knockbackVel: new THREE.Vector3(),
        anchorWorldX: baseWX,
        anchorWorldZ: baseWZ,
        patrolAngle: angle,
        patrolDir: i % 2 === 0 ? 1 : -1,
        hoverPhase: Math.random() * Math.PI * 2,
        hp: cfg.maxHealth,
        maxHp: cfg.maxHealth,
        state: 'patrol',
        attackCooldown: 0.9 + Math.random() * 1.1,
        telegraphTimer: 0,
        hurtFlashTimer: 0,
        alive: true,
      });
    }
  }

  public applyOriginShift(dx: number, dz: number): void {
    for (let i = 0; i < this.drones.length; i++) {
      const d = this.drones[i];
      d.localPos.x -= dx;
      d.localPos.z -= dz;
      d.rig.root.position.copy(d.localPos);
    }
  }

  public bossShieldActive = false;
  public bossResonanceActive = false;

  public countByTag(tag: string): number {
    let c = 0;
    for (let i = 0; i < this.drones.length; i++) {
      const d = this.drones[i];
      if (d.alive && d.missionTag === tag) c++;
    }
    return c;
  }

  public clearByTag(tag: string): void {
    for (let i = this.drones.length - 1; i >= 0; i--) {
      const d = this.drones[i];
      if (d.missionTag === tag) {
        this.root.remove(d.rig.root);
        d.rig.dispose();
        this.drones.splice(i, 1);
      }
    }
  }

  public getBoss(): DroneEntity | null {
    for (let i = 0; i < this.drones.length; i++) {
      const d = this.drones[i];
      if (d.alive && d.kind === 'boss') return d;
    }
    return null;
  }

  public spawnBoss(
    worldX: number,
    worldY: number,
    worldZ: number,
    originX: number,
    originZ: number,
    missionTag: string,
  ): DroneEntity {
    this.bossShieldActive = false;
    this.bossResonanceActive = false;
    const rig = buildBossModel();
    const localPos = new THREE.Vector3(worldX - originX, worldY, worldZ - originZ);
    rig.root.position.copy(localPos);
    rig.root.visible = this.activeRealm === 'normal';
    this.root.add(rig.root);
    const boss: DroneEntity = {
      id: this.nextId++,
      kind: 'boss',
      realm: 'normal',
      rig,
      localPos,
      velocity: new THREE.Vector3(),
      knockbackVel: new THREE.Vector3(),
      anchorWorldX: worldX,
      anchorWorldZ: worldZ,
      patrolAngle: 0,
      patrolDir: 1,
      hoverPhase: 0,
      hp: 620,
      maxHp: 620,
      state: 'chase',
      attackCooldown: 1.6,
      telegraphTimer: 0,
      hurtFlashTimer: 0,
      alive: true,
      missionTag,
    };
    this.drones.push(boss);
    return boss;
  }

  public spawnMissionGroup(
    worldX: number,
    worldZ: number,
    baseY: number,
    count: number,
    originX: number,
    originZ: number,
    kind: 'drone' | 'wraith',
    realm: WorldRealm,
    missionTag: string,
  ): void {
    const cfg = kind === 'wraith' ? POWERS_CONFIG.wraith : COMBAT_CONFIG.drone;
    for (let i = 0; i < count; i++) {
      const angle = (i / Math.max(1, count)) * Math.PI * 2;
      const spread = count > 1 ? 10 + (i % 2) * 4 : 0;
      const wx = worldX + Math.cos(angle) * spread;
      const wz = worldZ + Math.sin(angle) * spread;
      const rig = kind === 'wraith' ? buildPhaseEnemyModel() : buildDroneModel();
      const localPos = new THREE.Vector3(wx - originX, baseY + cfg.preferredAltitude + 2, wz - originZ);
      rig.root.position.copy(localPos);
      rig.root.visible = realm === this.activeRealm;
      this.root.add(rig.root);
      this.drones.push({
        id: this.nextId++,
        kind,
        realm,
        rig,
        localPos,
        velocity: new THREE.Vector3(),
        knockbackVel: new THREE.Vector3(),
        anchorWorldX: worldX,
        anchorWorldZ: worldZ,
        patrolAngle: angle,
        patrolDir: i % 2 === 0 ? 1 : -1,
        hoverPhase: i * 1.3,
        hp: cfg.maxHealth,
        maxHp: cfg.maxHealth,
        state: 'chase',
        attackCooldown: 1.0 + i * 0.25,
        telegraphTimer: 0,
        hurtFlashTimer: 0,
        alive: true,
        missionTag,
      });
    }
  }

  /**
   * Damages a drone, applies knockback + hurt flash, returns true if defeated.
   */
  public damageDrone(drone: DroneEntity, amount: number, knockDir: THREE.Vector3, knockSpeed: number): boolean {
    if (!drone.alive) return false;
    let effAmount = amount;
    if (drone.kind === 'boss') {
      if (this.bossShieldActive) effAmount *= 0.25;
      else if (this.bossResonanceActive) effAmount *= 1.5;
    }
    drone.hp = Math.max(0, drone.hp - effAmount);
    drone.hurtFlashTimer = COMBAT_CONFIG.drone.hurtFlashDuration;
    const kbScale = drone.kind === 'boss' ? 0.22 : 1.0;
    drone.knockbackVel.addScaledVector(knockDir, knockSpeed * kbScale);

    // Light stagger interrupts early telegraph on heavy knockback
    if (drone.kind !== 'boss' && knockSpeed >= 24 && drone.state === 'telegraph') {
      drone.state = 'chase';
      drone.telegraphTimer = 0;
      drone.attackCooldown = 1.1;
    }

    if (drone.hp <= 0) {
      drone.alive = false;
      this.root.remove(drone.rig.root);
      drone.rig.dispose();
      return true;
    }
    return false;
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    originX: number,
    originZ: number,
    onShot: (event: DroneShotEvent & { kind: 'drone' | 'wraith' }) => void,
    onTelegraphStart: (event: DroneTelegraphEvent) => void,
  ): void {
    const playerTargetY = playerPos.y + 1.25;

    for (let i = this.drones.length - 1; i >= 0; i--) {
      const d = this.drones[i];
      if (!d.alive) {
        this.drones.splice(i, 1);
        continue;
      }
      if (d.realm !== this.activeRealm) {
        d.rig.root.visible = false;
        continue;
      }
      d.rig.root.visible = true;
      const isBoss = d.kind === 'boss';
      const cfg = d.kind === 'wraith' ? POWERS_CONFIG.wraith : COMBAT_CONFIG.drone;

      d.attackCooldown = Math.max(0, d.attackCooldown - dt);
      d.hurtFlashTimer = Math.max(0, d.hurtFlashTimer - dt);

      if (isBoss) {
        const bRig = d.rig as BossRig;
        bRig.shieldMesh.visible = this.bossShieldActive;
        if (this.bossShieldActive) {
          bRig.shieldMesh.rotation.y += dt * 1.4;
          bRig.shieldMat.opacity = 0.24 + Math.sin(elapsed * 6) * 0.1;
        }
      }

      _toPlayer.set(
        playerPos.x - d.localPos.x,
        playerTargetY - d.localPos.y,
        playerPos.z - d.localPos.z,
      );
      const dist = _toPlayer.length();
      const horizDist = Math.hypot(_toPlayer.x, _toPlayer.z);
      const lowHp = !isBoss && d.hp / d.maxHp <= cfg.retreatHealthRatio;

      // State transitions
      if (d.state === 'telegraph') {
        d.telegraphTimer -= dt;
        if (d.telegraphTimer <= 0) {
          // Fire aimed plasma bolt
          d.rig.muzzlePoint.getWorldPosition(_muzzleWorld);
          _shotDir
            .set(
              playerPos.x - _muzzleWorld.x,
              playerTargetY - _muzzleWorld.y,
              playerPos.z - _muzzleWorld.z,
            )
            .normalize();
          onShot({
            origin: _muzzleWorld.clone(),
            direction: _shotDir.clone(),
            kind: d.kind === 'wraith' ? 'wraith' : 'drone',
          });

          d.state = lowHp ? 'retreat' : 'chase';
          d.attackCooldown = isBoss ? 1.4 : lowHp ? cfg.retreatAttackCooldown : cfg.attackCooldown;
        }
      } else if (lowHp && dist < cfg.loseInterestRange) {
        d.state = 'retreat';
        if (d.attackCooldown <= 0 && dist < cfg.attackRange * 1.15) {
          d.state = 'telegraph';
          d.telegraphTimer = cfg.telegraphDuration;
          onTelegraphStart({ drone: d });
        }
      } else if (d.state === 'patrol') {
        if (dist <= cfg.detectRange) {
          d.state = 'chase';
        }
      } else if (d.state === 'chase' || d.state === 'retreat') {
        if (dist > cfg.loseInterestRange) {
          d.state = 'patrol';
        } else if (d.attackCooldown <= 0 && dist <= cfg.attackRange) {
          d.state = 'telegraph';
          d.telegraphTimer = cfg.telegraphDuration;
          onTelegraphStart({ drone: d });
        }
      }

      // Compute desired velocity for current AI state
      if (d.state === 'patrol') {
        d.patrolAngle += dt * 0.42 * d.patrolDir;
        const targetWX = d.anchorWorldX + Math.cos(d.patrolAngle) * cfg.patrolRadius;
        const targetWZ = d.anchorWorldZ + Math.sin(d.patrolAngle) * cfg.patrolRadius;
        const gy = Math.max(WORLD_CONFIG.seaLevel, getTerrainHeight(targetWX, targetWZ, 'full'));
        _desiredPos.set(
          targetWX - originX,
          gy + cfg.preferredAltitude + Math.sin(elapsed * 1.4 + d.hoverPhase) * 0.9,
          targetWZ - originZ,
        );
        _desiredVel.subVectors(_desiredPos, d.localPos);
        if (_desiredVel.lengthSq() > 0.01) {
          _desiredVel.normalize().multiplyScalar(cfg.patrolSpeed);
        }
      } else if (d.state === 'chase') {
        // Orbit slightly while maintaining preferred combat range so fights feel dynamic
        const dirX = horizDist > 0.01 ? _toPlayer.x / horizDist : 0;
        const dirZ = horizDist > 0.01 ? _toPlayer.z / horizDist : -1;
        const radial = THREE.MathUtils.clamp((dist - cfg.preferredCombatDist) / 10, -0.7, 1.0);
        const strafe = Math.sin(elapsed * 0.9 + d.hoverPhase) * 0.65;
        const targetAlt = Math.max(
          playerTargetY + 1.8 + Math.sin(elapsed * 1.7 + d.hoverPhase) * 1.1,
          Math.max(
            WORLD_CONFIG.seaLevel,
            getTerrainHeight(originX + d.localPos.x, originZ + d.localPos.z, 'full'),
          ) + cfg.minClearance,
        );
        _desiredVel.set(
          (dirX * radial - dirZ * strafe) * cfg.chaseSpeed,
          THREE.MathUtils.clamp((targetAlt - d.localPos.y) * 2.5, -14, 14),
          (dirZ * radial + dirX * strafe) * cfg.chaseSpeed,
        );
      } else if (d.state === 'retreat') {
        // Actively flee away from player while rising and weaving laterally
        const awayX = horizDist > 0.01 ? -_toPlayer.x / horizDist : 0;
        const awayZ = horizDist > 0.01 ? -_toPlayer.z / horizDist : 1;
        const weave = Math.cos(elapsed * 2.6 + d.hoverPhase) * 0.55;
        const targetAlt = Math.max(
          playerTargetY + 6.5,
          Math.max(
            WORLD_CONFIG.seaLevel,
            getTerrainHeight(originX + d.localPos.x, originZ + d.localPos.z, 'full'),
          ) + cfg.preferredAltitude + 3.0,
        );
        _desiredVel.set(
          (awayX - awayZ * weave) * cfg.retreatSpeed,
          THREE.MathUtils.clamp((targetAlt - d.localPos.y) * 2.2, -10, 14),
          (awayZ + awayX * weave) * cfg.retreatSpeed,
        );
      } else {
        // Hold mostly steady while telegraphing so player can read & dodge the line
        _desiredVel.set(0, Math.sin(elapsed * 8) * 0.5, 0);
      }

      // Soft separation between nearby enemies in the same realm
      for (let j = 0; j < this.drones.length; j++) {
        if (i === j) continue;
        const other = this.drones[j];
        if (!other.alive || other.realm !== d.realm) continue;
        const sx = d.localPos.x - other.localPos.x;
        const sy = d.localPos.y - other.localPos.y;
        const sz = d.localPos.z - other.localPos.z;
        const sd = Math.hypot(sx, sy, sz);
        if (sd > 0.01 && sd < 5.5) {
          const push = ((5.5 - sd) / 5.5) * 11;
          _desiredVel.x += (sx / sd) * push;
          _desiredVel.y += (sy / sd) * push * 0.4;
          _desiredVel.z += (sz / sd) * push;
        }
      }

      const velAlpha = 1 - Math.exp(-4.8 * dt);
      d.velocity.lerp(_desiredVel, velAlpha);

      // Decay knockback impulse smoothly
      d.knockbackVel.multiplyScalar(Math.exp(-cfg.knockbackDrag * dt));

      d.localPos.addScaledVector(d.velocity, dt);
      d.localPos.addScaledVector(d.knockbackVel, dt);

      // Keep drone above ground/water surface
      const groundAtDrone = Math.max(
        WORLD_CONFIG.seaLevel,
        getTerrainHeight(originX + d.localPos.x, originZ + d.localPos.z, 'full'),
      );
      if (d.localPos.y < groundAtDrone + cfg.minClearance) {
        d.localPos.y = groundAtDrone + cfg.minClearance;
        d.velocity.y = Math.max(0, d.velocity.y);
      }

      // Update mesh transform & facing
      d.rig.root.position.copy(d.localPos);
      if (d.state === 'patrol' && d.velocity.lengthSq() > 0.5) {
        const patrolYaw = Math.atan2(-d.velocity.x, -d.velocity.z);
        d.rig.root.rotation.y = patrolYaw;
        d.rig.body.rotation.x = -0.14;
      } else {
        const faceYaw = Math.atan2(-_toPlayer.x, -_toPlayer.z);
        d.rig.root.rotation.y = faceYaw;
        const pitchToPlayer = THREE.MathUtils.clamp(
          Math.atan2(_toPlayer.y, Math.max(1, horizDist)) * 0.5,
          -0.45,
          0.45,
        );
        d.rig.body.rotation.x = d.state === 'retreat' ? 0.25 : pitchToPlayer - 0.1;
      }

      // Spin gyro stabilizer ring & bob subtly
      d.rig.gyroRing.rotation.z += dt * (d.state === 'telegraph' ? 8.5 : 2.8);
      d.rig.body.position.y = Math.sin(elapsed * 3.1 + d.hoverPhase) * 0.14;

      // Eye color reflects AI state; armor flashes white-amber / bright violet on damage
      const targetEye = d.kind === 'wraith' ? WRAITH_EYE_COLORS[d.state] : EYE_COLORS[d.state];
      d.rig.eyeMaterial.color.setHex(targetEye);
      d.rig.eyeMaterial.emissive.setHex(targetEye);
      if (d.hurtFlashTimer > 0) {
        const flash = d.hurtFlashTimer / cfg.hurtFlashDuration;
        d.rig.armorMat.emissive.setHex(d.kind === 'wraith' ? 0xf5d0fe : 0xffc99e);
        d.rig.armorMat.emissiveIntensity = flash * 1.6;
      } else {
        d.rig.armorMat.emissiveIntensity = d.kind === 'wraith' ? 0.35 : 0;
      }

      // Attack telegraph warning ring + laser sight aimed straight at player!
      if (d.state === 'telegraph') {
        const progress = 1 - Math.max(0, d.telegraphTimer / cfg.telegraphDuration);
        const pulse = 0.72 + Math.sin(progress * Math.PI * 10) * 0.28;
        d.rig.warningRing.visible = true;
        d.rig.warningRing.scale.setScalar(2.4 - progress * 1.65);
        d.rig.warningRingMat.opacity = Math.min(1, (0.35 + progress * 0.65) * pulse);
        d.rig.warningRingMat.color.setHex(
          d.kind === 'wraith'
            ? progress > 0.65 ? 0xffffff : 0xe879f9
            : progress > 0.65 ? 0xffef9e : 0xff5a28,
        );

        d.rig.aimBeam.visible = true;
        d.rig.aimBeam.scale.set(1 + progress * 0.8, 1 + progress * 0.8, Math.min(dist, 42));
        d.rig.aimBeam.lookAt(playerPos.x, playerTargetY, playerPos.z);
        d.rig.aimBeamMat.opacity = (0.2 + progress * 0.55) * pulse;
      } else {
        d.rig.warningRing.visible = false;
        d.rig.aimBeam.visible = false;
      }

      // World-space floating health bar (visible when damaged or near combat)
      const showHp = d.hp < d.maxHp || d.state !== 'patrol';
      d.rig.hpBarGroup.visible = showHp;
      if (showHp) {
        d.rig.hpBarGroup.lookAt(cameraPos);
        const ratio = Math.max(0.01, d.hp / d.maxHp);
        d.rig.hpFill.scale.x = ratio;
        d.rig.hpFillMat.color.setHex(ratio <= cfg.retreatHealthRatio ? 0xb484ff : 0xff5d47);
      }
    }
  }

  public captureStates(
    originX: number,
    originZ: number,
    outSlots: Array<{
      id: number;
      kind: 'drone' | 'wraith' | 'boss';
      realm: WorldRealm;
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
    }>,
    maxCount: number,
  ): number {
    const n = Math.min(this.drones.length, maxCount);
    for (let i = 0; i < n; i++) {
      const d = this.drones[i];
      const s = outSlots[i];
      s.id = d.id;
      s.kind = d.kind;
      s.realm = d.realm;
      s.worldX = originX + d.localPos.x;
      s.worldY = d.localPos.y;
      s.worldZ = originZ + d.localPos.z;
      s.vx = d.velocity.x;
      s.vy = d.velocity.y;
      s.vz = d.velocity.z;
      s.hp = d.hp;
      s.maxHp = d.maxHp;
      s.state = d.state;
      s.alive = d.alive;
      s.missionTag = d.missionTag;
    }
    return n;
  }

  public restoreStates(
    originX: number,
    originZ: number,
    slots: Array<{
      id: number;
      kind: 'drone' | 'wraith' | 'boss';
      realm: WorldRealm;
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
    }>,
    count: number,
  ): void {
    // Map existing alive entities by id
    const existingById = new Map<number, DroneEntity>();
    for (let i = 0; i < this.drones.length; i++) {
      existingById.set(this.drones[i].id, this.drones[i]);
    }

    const nextList: DroneEntity[] = [];
    for (let i = 0; i < count; i++) {
      const s = slots[i];
      if (!s.alive) continue;
      let d = existingById.get(s.id);
      if (d) {
        existingById.delete(s.id);
        d.localPos.set(s.worldX - originX, s.worldY, s.worldZ - originZ);
        d.velocity.set(s.vx, s.vy, s.vz);
        d.knockbackVel.set(0, 0, 0);
        d.hp = s.hp;
        d.maxHp = s.maxHp;
        d.state = s.state;
        d.telegraphTimer = 0;
        d.alive = true;
        d.missionTag = s.missionTag;
        d.rig.root.position.copy(d.localPos);
        d.rig.root.visible = d.realm === this.activeRealm;
        nextList.push(d);
      } else {
        // Recreate enemy (including Boss & Wraith) if defeated within the last 5 seconds
        const rig =
          s.kind === 'boss'
            ? buildBossModel()
            : s.kind === 'wraith'
              ? buildPhaseEnemyModel()
              : buildDroneModel();
        const localPos = new THREE.Vector3(s.worldX - originX, s.worldY, s.worldZ - originZ);
        rig.root.position.copy(localPos);
        rig.root.visible = s.realm === this.activeRealm;
        this.root.add(rig.root);
        d = {
          id: s.id,
          kind: s.kind,
          realm: s.realm,
          rig,
          localPos,
          velocity: new THREE.Vector3(s.vx, s.vy, s.vz),
          knockbackVel: new THREE.Vector3(),
          anchorWorldX: s.worldX,
          anchorWorldZ: s.worldZ,
          patrolAngle: Math.random() * Math.PI * 2,
          patrolDir: i % 2 === 0 ? 1 : -1,
          hoverPhase: Math.random() * Math.PI * 2,
          hp: s.hp,
          maxHp: s.maxHp,
          state: s.state,
          attackCooldown: 1.0,
          telegraphTimer: 0,
          hurtFlashTimer: 0,
          alive: true,
          missionTag: s.missionTag,
        };
        nextList.push(d);
      }
    }

    // Remove any entities that were spawned after the snapshot
    for (const leftover of existingById.values()) {
      this.root.remove(leftover.rig.root);
      leftover.rig.dispose();
    }

    this.drones.length = 0;
    for (let i = 0; i < nextList.length; i++) {
      this.drones.push(nextList[i]);
    }
    this.setActiveRealm(this.activeRealm);
  }

  public clearAll(): void {
    for (let i = 0; i < this.drones.length; i++) {
      this.root.remove(this.drones[i].rig.root);
      this.drones[i].rig.dispose();
    }
    this.drones.length = 0;
  }

  public dispose(): void {
    this.clearAll();
  }
}
