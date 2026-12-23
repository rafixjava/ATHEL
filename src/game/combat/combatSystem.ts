import * as THREE from 'three';
import { COMBAT_CONFIG } from '../../data/combatConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import type { DroneEntity, DroneManager } from '../ai/droneManager';
import { getTerrainHeight } from '../world/terrainMath';

interface ActiveProjectile {
  active: boolean;
  owner: 'player' | 'enemy';
  charged: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  speed: number;
  life: number;
  damage: number;
  knockback: number;
  hitRadius: number;
  splashRadius: number;
  homingTarget: DroneEntity | null;
  group: THREE.Group;
  coreMesh: THREE.Mesh;
  haloMesh: THREE.Mesh;
  wakeMesh: THREE.Mesh;
}

interface SlashVfx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface ShockwaveVfx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  targetScale: number;
}

const MAX_PROJECTILES = 52;
const MAX_PARTICLES = 380;

const _scratchDir = new THREE.Vector3();
const _desiredDir = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();

/**
 * Pooled layered energy projectiles (core + halo + wake trail + soft homing + charged splash),
 * expanding impact shockwave rings, melee crescent slash VFX, pooled particles,
 * and 3D soft lock-on reticle.
 */
export class CombatSystem {
  public readonly root = new THREE.Group();
  private readonly projectiles: ActiveProjectile[] = [];

  private readonly coreGeo: THREE.SphereGeometry;
  private readonly haloGeo: THREE.SphereGeometry;
  private readonly wakeGeo: THREE.ConeGeometry;
  private readonly playerCoreMat: THREE.MeshBasicMaterial;
  private readonly playerChargedCoreMat: THREE.MeshBasicMaterial;
  private readonly playerHaloMat: THREE.MeshBasicMaterial;
  private readonly playerChargedHaloMat: THREE.MeshBasicMaterial;
  private readonly enemyCoreMat: THREE.MeshBasicMaterial;
  private readonly enemyHaloMat: THREE.MeshBasicMaterial;
  private readonly wraithCoreMat: THREE.MeshBasicMaterial;
  private readonly wraithHaloMat: THREE.MeshBasicMaterial;

  private readonly slashGeo: THREE.RingGeometry;
  private readonly slashes: SlashVfx[] = [];
  private readonly shockwaveGeo: THREE.RingGeometry;
  private readonly shockwaves: ShockwaveVfx[] = [];

  private readonly particlePoints: THREE.Points;
  private readonly particlePositions: Float32Array;
  private readonly particleVelocities: Float32Array;
  private readonly particleColors: Float32Array;
  private readonly particleLifetimes: Float32Array;
  private readonly particleMaxLifetimes: Float32Array;
  private particleCursor = 0;

  private readonly lockReticle: THREE.Group;
  private readonly lockRingMat: THREE.MeshBasicMaterial;

  constructor(particleTex: THREE.CanvasTexture) {
    this.root.name = 'CombatVfxSystem';

    this.coreGeo = new THREE.SphereGeometry(0.28, 10, 8);
    this.haloGeo = new THREE.SphereGeometry(0.58, 10, 8);
    this.wakeGeo = new THREE.ConeGeometry(0.32, 3.2, 8);
    this.wakeGeo.rotateX(-Math.PI / 2); // group.lookAt aims +Z forward; apex trails behind along -Z
    this.wakeGeo.translate(0, 0, -1.6);

    this.playerCoreMat = new THREE.MeshBasicMaterial({ color: 0xe6fbff });
    this.playerChargedCoreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.playerHaloMat = new THREE.MeshBasicMaterial({
      color: COMBAT_CONFIG.blast.color,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.playerChargedHaloMat = new THREE.MeshBasicMaterial({
      color: COMBAT_CONFIG.blast.chargedColor,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.enemyCoreMat = new THREE.MeshBasicMaterial({ color: 0xffd2a8 });
    this.enemyHaloMat = new THREE.MeshBasicMaterial({
      color: 0xff5424,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.wraithCoreMat = new THREE.MeshBasicMaterial({ color: 0xf5d0fe });
    this.wraithHaloMat = new THREE.MeshBasicMaterial({
      color: 0xd946ef,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    for (let i = 0; i < MAX_PROJECTILES; i++) {
      const group = new THREE.Group();
      const coreMesh = new THREE.Mesh(this.coreGeo, this.playerCoreMat);
      const haloMesh = new THREE.Mesh(this.haloGeo, this.playerHaloMat);
      const wakeMesh = new THREE.Mesh(this.wakeGeo, this.playerHaloMat);
      group.add(coreMesh, haloMesh, wakeMesh);
      group.visible = false;
      this.root.add(group);
      this.projectiles.push({
        active: false,
        owner: 'player',
        charged: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        speed: 0,
        life: 0,
        damage: 0,
        knockback: 0,
        hitRadius: 1,
        splashRadius: 0,
        homingTarget: null,
        group,
        coreMesh,
        haloMesh,
        wakeMesh,
      });
    }

    this.slashGeo = new THREE.RingGeometry(0.68, 1.0, 20, 1, -Math.PI * 0.45, Math.PI * 0.9);
    this.slashGeo.rotateX(-Math.PI / 2);

    this.shockwaveGeo = new THREE.RingGeometry(0.72, 1.0, 28);

    this.particlePositions = new Float32Array(MAX_PARTICLES * 3);
    this.particleVelocities = new Float32Array(MAX_PARTICLES * 3);
    this.particleColors = new Float32Array(MAX_PARTICLES * 3);
    this.particleLifetimes = new Float32Array(MAX_PARTICLES);
    this.particleMaxLifetimes = new Float32Array(MAX_PARTICLES);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particlePositions[i * 3 + 1] = -9999;
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(this.particleColors, 3));
    const pMat = new THREE.PointsMaterial({
      size: 1.15,
      map: particleTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.particlePoints = new THREE.Points(pGeo, pMat);
    this.particlePoints.frustumCulled = false;
    this.root.add(this.particlePoints);

    // 3D soft lock-on diamond bracket
    this.lockReticle = new THREE.Group();
    this.lockRingMat = new THREE.MeshBasicMaterial({
      color: 0x7be6ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
    });
    const lockGeo = new THREE.RingGeometry(1.48, 1.66, 4);
    const lockMesh = new THREE.Mesh(lockGeo, this.lockRingMat);
    lockMesh.renderOrder = 25;
    this.lockReticle.add(lockMesh);
    this.lockReticle.visible = false;
    this.root.add(this.lockReticle);
  }

  public applyOriginShift(dx: number, dz: number): void {
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (!p.active) continue;
      p.pos.x -= dx;
      p.pos.z -= dz;
      p.group.position.copy(p.pos);
    }
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.particleLifetimes[i] > 0) {
        this.particlePositions[i * 3] -= dx;
        this.particlePositions[i * 3 + 2] -= dz;
      }
    }
    this.particlePoints.geometry.attributes.position.needsUpdate = true;
    for (let i = 0; i < this.slashes.length; i++) {
      this.slashes[i].mesh.position.x -= dx;
      this.slashes[i].mesh.position.z -= dz;
    }
    for (let i = 0; i < this.shockwaves.length; i++) {
      this.shockwaves[i].mesh.position.x -= dx;
      this.shockwaves[i].mesh.position.z -= dz;
    }
  }

  public spawnProjectile(
    owner: 'player' | 'enemy',
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    options?: {
      chargeRatio?: number;
      homingTarget?: DroneEntity | null;
      isWraith?: boolean;
    },
  ): void {
    let slot: ActiveProjectile | null = null;
    for (let i = 0; i < this.projectiles.length; i++) {
      if (!this.projectiles[i].active) {
        slot = this.projectiles[i];
        break;
      }
    }
    if (!slot) return;

    slot.active = true;
    slot.owner = owner;
    slot.pos.copy(origin);
    slot.homingTarget = owner === 'player' ? (options?.homingTarget ?? null) : null;

    if (owner === 'player') {
      const cfg = COMBAT_CONFIG.blast;
      const charge = THREE.MathUtils.clamp(options?.chargeRatio ?? 0, 0, 1);
      const isCharged = charge > 0.35;
      slot.charged = isCharged;
      slot.speed = THREE.MathUtils.lerp(cfg.quickSpeed, cfg.chargedSpeed, charge);
      slot.damage = Math.round(THREE.MathUtils.lerp(cfg.quickDamage, cfg.chargedDamage, charge));
      slot.knockback = THREE.MathUtils.lerp(cfg.quickKnockback, cfg.chargedKnockback, charge);
      slot.hitRadius = THREE.MathUtils.lerp(cfg.quickHitRadius, cfg.chargedHitRadius, charge);
      slot.splashRadius = isCharged ? THREE.MathUtils.lerp(3.5, cfg.chargedSplashRadius, charge) : 0;
      slot.life = cfg.lifetimeSec;
      slot.vel.copy(direction).normalize().multiplyScalar(slot.speed);

      slot.coreMesh.material = isCharged ? this.playerChargedCoreMat : this.playerCoreMat;
      slot.haloMesh.material = isCharged ? this.playerChargedHaloMat : this.playerHaloMat;
      slot.wakeMesh.material = isCharged ? this.playerChargedHaloMat : this.playerHaloMat;

      const s = 1 + charge * 1.35;
      slot.coreMesh.scale.set(s, s, s * 1.2);
      slot.haloMesh.scale.set(s * 1.05, s * 1.05, s * 1.35);
      slot.wakeMesh.scale.set(s * 0.9, s * 0.9, 1.0 + charge * 1.5);
    } else {
      const isWraith = Boolean(options?.isWraith);
      const cfg = COMBAT_CONFIG.drone;
      slot.charged = false;
      slot.speed = isWraith ? 56 : cfg.projectileSpeed;
      slot.life = cfg.projectileLifetime;
      slot.damage = isWraith ? 16 : cfg.projectileDamage;
      slot.knockback = isWraith ? 12 : cfg.projectileKnockback;
      slot.hitRadius = isWraith ? 1.45 : cfg.projectileHitRadius;
      slot.splashRadius = 0;
      slot.vel.copy(direction).normalize().multiplyScalar(slot.speed);

      slot.coreMesh.material = isWraith ? this.wraithCoreMat : this.enemyCoreMat;
      slot.haloMesh.material = isWraith ? this.wraithHaloMat : this.enemyHaloMat;
      slot.wakeMesh.material = isWraith ? this.wraithHaloMat : this.enemyHaloMat;
      slot.coreMesh.scale.set(0.85, 0.85, 1.1);
      slot.haloMesh.scale.set(0.85, 0.85, 1.2);
      slot.wakeMesh.scale.set(0.65, 0.65, 0.72);
    }

    slot.group.position.copy(slot.pos);
    _lookTarget.copy(slot.pos).add(slot.vel);
    slot.group.lookAt(_lookTarget);
    slot.group.visible = true;
  }

  public spawnShockwave(origin: THREE.Vector3, colorHex: number, targetRadius: number, cameraPos: THREE.Vector3, flat = false): void {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.shockwaveGeo, mat);
    mesh.position.copy(origin);
    if (flat) {
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y += 0.25;
    } else {
      mesh.lookAt(cameraPos);
    }
    mesh.scale.setScalar(0.35);
    this.root.add(mesh);
    this.shockwaves.push({
      mesh,
      mat,
      life: 0.28,
      maxLife: 0.28,
      targetScale: targetRadius,
    });
  }

  public spawnMeleeSlash(
    origin: THREE.Vector3,
    yaw: number,
    radius: number,
    colorHex: number,
    tiltZ: number,
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.slashGeo, mat);
    mesh.position.set(origin.x, origin.y + 1.25, origin.z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = yaw + Math.PI / 2;
    mesh.rotation.z = tiltZ;
    mesh.scale.setScalar(radius);
    this.root.add(mesh);
    this.slashes.push({ mesh, mat, life: 0.16, maxLife: 0.16 });
  }

  public spawnBurst(
    origin: THREE.Vector3,
    colorHex: number,
    count: number,
    speed: number,
    lifeSec = 0.45,
  ): void {
    const color = new THREE.Color(colorHex);
    for (let i = 0; i < count; i++) {
      const idx = this.particleCursor;
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;

      const i3 = idx * 3;
      this.particlePositions[i3] = origin.x + (Math.random() - 0.5) * 0.45;
      this.particlePositions[i3 + 1] = origin.y + (Math.random() - 0.5) * 0.45;
      this.particlePositions[i3 + 2] = origin.z + (Math.random() - 0.5) * 0.45;

      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.35) * Math.PI;
      const s = speed * (0.4 + Math.random() * 0.75);
      this.particleVelocities[i3] = Math.cos(theta) * Math.cos(phi) * s;
      this.particleVelocities[i3 + 1] = Math.sin(phi) * s + speed * 0.18;
      this.particleVelocities[i3 + 2] = Math.sin(theta) * Math.cos(phi) * s;

      const tintJitter = 0.8 + Math.random() * 0.35;
      this.particleColors[i3] = Math.min(1, color.r * tintJitter);
      this.particleColors[i3 + 1] = Math.min(1, color.g * tintJitter);
      this.particleColors[i3 + 2] = Math.min(1, color.b * tintJitter);

      this.particleMaxLifetimes[idx] = lifeSec * (0.65 + Math.random() * 0.55);
      this.particleLifetimes[idx] = this.particleMaxLifetimes[idx];
    }
    this.particlePoints.geometry.attributes.position.needsUpdate = true;
    this.particlePoints.geometry.attributes.color.needsUpdate = true;
  }

  public clearProjectiles(): void {
    for (let i = 0; i < this.projectiles.length; i++) {
      this.projectiles[i].active = false;
      this.projectiles[i].group.visible = false;
      this.projectiles[i].homingTarget = null;
    }
  }

  public update(
    dt: number,
    enemyDt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    originX: number,
    originZ: number,
    droneManager: DroneManager,
    lockedDrone: DroneEntity | null,
    onPlayerHit: (damage: number, knockDir: THREE.Vector3, knockSpeed: number) => void,
    onDroneHit: (drone: DroneEntity, killed: boolean, charged: boolean) => void,
  ): void {
    const cfgB = COMBAT_CONFIG.blast;

    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (!p.active) continue;

      const stepDt = p.owner === 'enemy' ? enemyDt : dt;
      p.life -= stepDt;
      if (p.life <= 0) {
        p.active = false;
        p.group.visible = false;
        continue;
      }

      // Gentle soft-homing steering for player energy blasts
      if (p.owner === 'player' && p.homingTarget && p.homingTarget.alive && p.homingTarget.realm === droneManager.activeRealm) {
        _desiredDir.subVectors(p.homingTarget.localPos, p.pos);
        const d = _desiredDir.length();
        if (d > 0.5 && d < cfgB.homingMaxDist) {
          _desiredDir.divideScalar(d);
          _scratchDir.copy(p.vel).normalize();
          const blend = 1 - Math.exp(-cfgB.homingTurnRate * stepDt);
          _scratchDir.lerp(_desiredDir, blend).normalize();
          p.vel.copy(_scratchDir).multiplyScalar(p.speed);
        }
      }

      p.pos.addScaledVector(p.vel, stepDt);
      p.group.position.copy(p.pos);
      _lookTarget.copy(p.pos).add(p.vel);
      p.group.lookAt(_lookTarget);

      // Terrain impact
      const groundY = Math.max(
        WORLD_CONFIG.seaLevel - 0.1,
        getTerrainHeight(originX + p.pos.x, originZ + p.pos.z, 'full'),
      );
      if (p.pos.y <= groundY) {
        if (p.owner === 'player' && p.splashRadius > 0) {
          this.detonateSplash(p, droneManager, cameraPos, onDroneHit);
        } else {
          this.spawnBurst(p.pos, p.owner === 'player' ? 0x5be1ff : 0xff7b36, 10, 12, 0.35);
          if (p.owner === 'player') {
            this.spawnShockwave(p.pos, 0x5be1ff, 2.2, cameraPos, true);
          }
        }
        p.active = false;
        p.group.visible = false;
        continue;
      }

      if (p.owner === 'player') {
        for (let j = 0; j < droneManager.drones.length; j++) {
          const d = droneManager.drones[j];
          if (!d.alive || d.realm !== droneManager.activeRealm) continue;
          const dist = p.pos.distanceTo(d.localPos);
          if (dist <= p.hitRadius) {
            if (p.splashRadius > 0) {
              this.detonateSplash(p, droneManager, cameraPos, onDroneHit);
            } else {
              _scratchDir.copy(p.vel).normalize();
              const killed = droneManager.damageDrone(d, p.damage, _scratchDir, p.knockback);
              this.spawnBurst(
                d.localPos,
                killed ? 0xff7b2f : 0x5be1ff,
                killed ? 32 : 14,
                killed ? 24 : 14,
                killed ? 0.65 : 0.32,
              );
              this.spawnShockwave(p.pos, killed ? 0xff8a3c : 0x62e5ff, killed ? 4.8 : 2.5, cameraPos);
              onDroneHit(d, killed, false);
            }
            p.active = false;
            p.group.visible = false;
            break;
          }
        }
      } else {
        const py = playerPos.y + 1.1;
        const dist = Math.hypot(p.pos.x - playerPos.x, p.pos.y - py, p.pos.z - playerPos.z);
        if (dist <= p.hitRadius) {
          _scratchDir.copy(p.vel).normalize();
          onPlayerHit(p.damage, _scratchDir, p.knockback);
          this.spawnBurst(p.pos, 0xff622e, 12, 11, 0.34);
          p.active = false;
          p.group.visible = false;
        }
      }
    }

    // Update melee slash arcs
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.root.remove(s.mesh);
        s.mat.dispose();
        this.slashes.splice(i, 1);
      } else {
        const t = 1 - s.life / s.maxLife;
        s.mat.opacity = (1 - t) * 0.92;
        s.mesh.scale.multiplyScalar(1 + dt * 2.2);
      }
    }

    // Update expanding shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      if (sw.life <= 0) {
        this.root.remove(sw.mesh);
        sw.mat.dispose();
        this.shockwaves.splice(i, 1);
      } else {
        const t = 1 - sw.life / sw.maxLife;
        const eased = 1 - (1 - t) * (1 - t);
        sw.mesh.scale.setScalar(0.35 + eased * sw.targetScale);
        sw.mat.opacity = (1 - t) * 0.85;
      }
    }

    // Update pooled particles
    let anyParticle = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.particleLifetimes[i] <= 0) continue;
      anyParticle = true;
      this.particleLifetimes[i] -= dt;
      const i3 = i * 3;
      if (this.particleLifetimes[i] <= 0) {
        this.particlePositions[i3 + 1] = -9999;
      } else {
        this.particleVelocities[i3 + 1] -= 18 * dt;
        this.particlePositions[i3] += this.particleVelocities[i3] * dt;
        this.particlePositions[i3 + 1] += this.particleVelocities[i3 + 1] * dt;
        this.particlePositions[i3 + 2] += this.particleVelocities[i3 + 2] * dt;
      }
    }
    if (anyParticle) {
      this.particlePoints.geometry.attributes.position.needsUpdate = true;
    }

    if (lockedDrone && lockedDrone.alive) {
      this.lockReticle.visible = true;
      this.lockReticle.position.copy(lockedDrone.localPos);
      this.lockReticle.lookAt(cameraPos);
      this.lockReticle.children[0].rotation.z = elapsed * 2.2;
    } else {
      this.lockReticle.visible = false;
    }
  }

  private detonateSplash(
    p: ActiveProjectile,
    droneManager: DroneManager,
    cameraPos: THREE.Vector3,
    onDroneHit: (drone: DroneEntity, killed: boolean, charged: boolean) => void,
  ): void {
    this.spawnShockwave(p.pos, 0xbef6ff, p.splashRadius * 0.9, cameraPos);
    this.spawnBurst(p.pos, 0x8beeff, 26, 20, 0.5);
    for (let j = 0; j < droneManager.drones.length; j++) {
      const d = droneManager.drones[j];
      if (!d.alive || d.realm !== droneManager.activeRealm) continue;
      const dist = p.pos.distanceTo(d.localPos);
      if (dist <= p.splashRadius) {
        const falloff = 1 - (dist / p.splashRadius) * 0.45;
        _scratchDir.subVectors(d.localPos, p.pos);
        if (_scratchDir.lengthSq() < 0.01) _scratchDir.copy(p.vel);
        _scratchDir.normalize();
        const killed = droneManager.damageDrone(d, Math.round(p.damage * falloff), _scratchDir, p.knockback * falloff);
        if (killed) {
          this.spawnBurst(d.localPos, 0xff7b2f, 30, 24, 0.65);
        }
        onDroneHit(d, killed, true);
      }
    }
  }

  public dispose(): void {
    this.coreGeo.dispose();
    this.haloGeo.dispose();
    this.wakeGeo.dispose();
    this.playerCoreMat.dispose();
    this.playerChargedCoreMat.dispose();
    this.playerHaloMat.dispose();
    this.playerChargedHaloMat.dispose();
    this.enemyCoreMat.dispose();
    this.enemyHaloMat.dispose();
    this.wraithCoreMat.dispose();
    this.wraithHaloMat.dispose();
    this.slashGeo.dispose();
    this.shockwaveGeo.dispose();
    for (const s of this.slashes) {
      this.root.remove(s.mesh);
      s.mat.dispose();
    }
    for (const sw of this.shockwaves) {
      this.root.remove(sw.mesh);
      sw.mat.dispose();
    }
    this.particlePoints.geometry.dispose();
    (this.particlePoints.material as THREE.PointsMaterial).dispose();
    this.lockRingMat.dispose();
  }
}
