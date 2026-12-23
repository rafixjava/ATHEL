import * as THREE from 'three';
import { COMBAT_CONFIG } from '../../data/combatConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { getTerrainHeight } from '../world/terrainMath';
import { buildDroneModel, type DroneRig } from './droneModel';

export type DroneAIState = 'patrol' | 'chase' | 'telegraph' | 'retreat';

export interface DroneEntity {
  id: number;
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

/**
 * Manages all active Aegis Striker drones:
 * patrol -> detect -> chase -> telegraph (clear warning!) -> attack -> retreat (low HP).
 */
export class DroneManager {
  public readonly root = new THREE.Group();
  public readonly drones: DroneEntity[] = [];
  private nextId = 1;

  constructor() {
    this.root.name = 'DroneEnemyManager';
  }

  public spawnInitialGroups(originX: number, originZ: number): void {
    this.clearAll();
    // Two visible small groups near Vance Overlook so combat is immediately reachable
    this.spawnGroup(-16, -28, 3, originX, originZ);
    this.spawnGroup(28, -42, 2, originX, originZ);
  }

  public spawnGroup(
    centerLocalX: number,
    centerLocalZ: number,
    count: number,
    originX: number,
    originZ: number,
  ): void {
    const cfg = COMBAT_CONFIG.drone;
    const baseWX = originX + centerLocalX;
    const baseWZ = originZ + centerLocalZ;
    for (let i = 0; i < count; i++) {
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.4;
      const spread = count > 1 ? 8 + Math.random() * 5 : 0;
      const wx = baseWX + Math.cos(angle) * spread;
      const wz = baseWZ + Math.sin(angle) * spread;
      const gy = Math.max(WORLD_CONFIG.seaLevel, getTerrainHeight(wx, wz, 'full'));
      const alt = cfg.preferredAltitude + 1.5 + Math.random() * 2.8;

      const rig = buildDroneModel();
      const localPos = new THREE.Vector3(wx - originX, gy + alt, wz - originZ);
      rig.root.position.copy(localPos);
      this.root.add(rig.root);

      this.drones.push({
        id: this.nextId++,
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

  /**
   * Damages a drone, applies knockback + hurt flash, returns true if defeated.
   */
  public damageDrone(drone: DroneEntity, amount: number, knockDir: THREE.Vector3, knockSpeed: number): boolean {
    if (!drone.alive) return false;
    drone.hp = Math.max(0, drone.hp - amount);
    drone.hurtFlashTimer = COMBAT_CONFIG.drone.hurtFlashDuration;
    drone.knockbackVel.addScaledVector(knockDir, knockSpeed);

    // Light stagger interrupts early telegraph on heavy knockback
    if (knockSpeed >= 24 && drone.state === 'telegraph') {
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
    onShot: (event: DroneShotEvent) => void,
    onTelegraphStart: (event: DroneTelegraphEvent) => void,
  ): void {
    const cfg = COMBAT_CONFIG.drone;
    const playerTargetY = playerPos.y + 1.25;

    for (let i = this.drones.length - 1; i >= 0; i--) {
      const d = this.drones[i];
      if (!d.alive) {
        this.drones.splice(i, 1);
        continue;
      }

      d.attackCooldown = Math.max(0, d.attackCooldown - dt);
      d.hurtFlashTimer = Math.max(0, d.hurtFlashTimer - dt);

      _toPlayer.set(
        playerPos.x - d.localPos.x,
        playerTargetY - d.localPos.y,
        playerPos.z - d.localPos.z,
      );
      const dist = _toPlayer.length();
      const horizDist = Math.hypot(_toPlayer.x, _toPlayer.z);
      const lowHp = d.hp / d.maxHp <= cfg.retreatHealthRatio;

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
          onShot({ origin: _muzzleWorld.clone(), direction: _shotDir.clone() });

          d.state = lowHp ? 'retreat' : 'chase';
          d.attackCooldown = lowHp ? cfg.retreatAttackCooldown : cfg.attackCooldown;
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

      // Soft separation between nearby drones so squads don't stack inside each other
      for (let j = 0; j < this.drones.length; j++) {
        if (i === j) continue;
        const other = this.drones[j];
        if (!other.alive) continue;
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

      // Eye color reflects AI state; armor flashes white-amber on damage
      const targetEye = EYE_COLORS[d.state];
      d.rig.eyeMaterial.color.setHex(targetEye);
      d.rig.eyeMaterial.emissive.setHex(targetEye);
      if (d.hurtFlashTimer > 0) {
        const flash = d.hurtFlashTimer / cfg.hurtFlashDuration;
        d.rig.armorMat.emissive.setHex(0xffc99e);
        d.rig.armorMat.emissiveIntensity = flash * 1.6;
      } else {
        d.rig.armorMat.emissiveIntensity = 0;
      }

      // Attack telegraph warning ring + laser sight aimed straight at player!
      if (d.state === 'telegraph') {
        const progress = 1 - Math.max(0, d.telegraphTimer / cfg.telegraphDuration);
        const pulse = 0.72 + Math.sin(progress * Math.PI * 10) * 0.28;
        d.rig.warningRing.visible = true;
        d.rig.warningRing.scale.setScalar(2.4 - progress * 1.65);
        d.rig.warningRingMat.opacity = Math.min(1, (0.35 + progress * 0.65) * pulse);
        d.rig.warningRingMat.color.setHex(progress > 0.65 ? 0xffef9e : 0xff5a28);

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
