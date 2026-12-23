import * as THREE from 'three';
import { COMBAT_CONFIG } from '../../data/combatConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { getTerrainHeight } from '../world/terrainMath';
import type { DroneEntity, DroneManager } from '../ai/droneManager';

interface ActiveProjectile {
  active: boolean;
  owner: 'player' | 'enemy';
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  damage: number;
  knockback: number;
  hitRadius: number;
  mesh: THREE.Mesh;
}

interface SlashVfx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

const MAX_PROJECTILES = 48;
const MAX_PARTICLES = 320;

const _scratchDir = new THREE.Vector3();

/**
 * Pooled projectiles, melee crescent slash VFX, pooled impact/explosion particles,
 * and 3D soft lock-on target reticle.
 */
export class CombatSystem {
  public readonly root = new THREE.Group();
  private readonly projectiles: ActiveProjectile[] = [];
  private readonly playerProjMat: THREE.MeshBasicMaterial;
  private readonly enemyProjMat: THREE.MeshBasicMaterial;
  private readonly projGeo: THREE.SphereGeometry;

  private readonly slashGeo: THREE.RingGeometry;
  private readonly slashes: SlashVfx[] = [];

  // Ring-buffer pooled particle burst system
  private readonly particlePoints: THREE.Points;
  private readonly particlePositions: Float32Array;
  private readonly particleVelocities: Float32Array;
  private readonly particleColors: Float32Array;
  private readonly particleLifetimes: Float32Array;
  private readonly particleMaxLifetimes: Float32Array;
  private particleCursor = 0;

  // Soft lock-on 3D rotating reticle
  private readonly lockReticle: THREE.Group;
  private readonly lockRingMat: THREE.MeshBasicMaterial;

  constructor(particleTex: THREE.CanvasTexture) {
    this.root.name = 'CombatVfxSystem';

    this.projGeo = new THREE.SphereGeometry(0.32, 8, 8);
    this.playerProjMat = new THREE.MeshBasicMaterial({ color: COMBAT_CONFIG.blast.color });
    this.enemyProjMat = new THREE.MeshBasicMaterial({ color: 0xff622e });

    for (let i = 0; i < MAX_PROJECTILES; i++) {
      const mesh = new THREE.Mesh(this.projGeo, this.playerProjMat);
      mesh.visible = false;
      this.root.add(mesh);
      this.projectiles.push({
        active: false,
        owner: 'player',
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        damage: 0,
        knockback: 0,
        hitRadius: 1,
        mesh,
      });
    }

    // Melee crescent arc slash geometry
    this.slashGeo = new THREE.RingGeometry(0.68, 1.0, 20, 1, -Math.PI * 0.45, Math.PI * 0.9);
    this.slashGeo.rotateX(-Math.PI / 2);

    // Pooled GPU particle array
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
      size: 1.05,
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

    // 3D soft lock-on diamond ring
    this.lockReticle = new THREE.Group();
    this.lockRingMat = new THREE.MeshBasicMaterial({
      color: 0x7be6ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
    });
    const lockGeo = new THREE.RingGeometry(1.45, 1.62, 4);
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
      p.mesh.position.copy(p.pos);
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
  }

  public spawnProjectile(
    owner: 'player' | 'enemy',
    origin: THREE.Vector3,
    direction: THREE.Vector3,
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

    if (owner === 'player') {
      const cfg = COMBAT_CONFIG.blast;
      slot.vel.copy(direction).normalize().multiplyScalar(cfg.speed);
      slot.life = cfg.lifetimeSec;
      slot.damage = cfg.damage;
      slot.knockback = cfg.knockback;
      slot.hitRadius = cfg.hitRadius;
      slot.mesh.material = this.playerProjMat;
      slot.mesh.scale.set(1.0, 1.0, 2.8);
    } else {
      const cfg = COMBAT_CONFIG.drone;
      slot.vel.copy(direction).normalize().multiplyScalar(cfg.projectileSpeed);
      slot.life = cfg.projectileLifetime;
      slot.damage = cfg.projectileDamage;
      slot.knockback = cfg.projectileKnockback;
      slot.hitRadius = cfg.projectileHitRadius;
      slot.mesh.material = this.enemyProjMat;
      slot.mesh.scale.set(0.85, 0.85, 2.3);
    }

    slot.mesh.position.copy(slot.pos);
    _scratchDir.copy(slot.pos).add(slot.vel);
    slot.mesh.lookAt(_scratchDir);
    slot.mesh.visible = true;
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
      opacity: 0.9,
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
      this.projectiles[i].mesh.visible = false;
    }
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    originX: number,
    originZ: number,
    droneManager: DroneManager,
    lockedDrone: DroneEntity | null,
    onPlayerHit: (damage: number, knockDir: THREE.Vector3, knockSpeed: number) => void,
    onDroneHit: (drone: DroneEntity, killed: boolean, pos: THREE.Vector3, owner: 'player') => void,
  ): void {
    // Update projectiles
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (!p.active) continue;

      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }

      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);

      // Terrain collision
      const groundY = Math.max(
        WORLD_CONFIG.seaLevel - 0.1,
        getTerrainHeight(originX + p.pos.x, originZ + p.pos.z, 'full'),
      );
      if (p.pos.y <= groundY) {
        this.spawnBurst(p.pos, p.owner === 'player' ? 0x5be1ff : 0xff7b36, 10, 12, 0.35);
        p.active = false;
        p.mesh.visible = false;
        continue;
      }

      if (p.owner === 'player') {
        for (let j = 0; j < droneManager.drones.length; j++) {
          const d = droneManager.drones[j];
          if (!d.alive) continue;
          const dist = p.pos.distanceTo(d.localPos);
          if (dist <= p.hitRadius) {
            _scratchDir.copy(p.vel).normalize();
            const killed = droneManager.damageDrone(d, p.damage, _scratchDir, p.knockback);
            this.spawnBurst(
              d.localPos,
              killed ? 0xff7b2f : 0x5be1ff,
              killed ? 28 : 14,
              killed ? 22 : 13,
              killed ? 0.65 : 0.32,
            );
            onDroneHit(d, killed, d.localPos, 'player');
            p.active = false;
            p.mesh.visible = false;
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
          p.mesh.visible = false;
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
        s.mat.opacity = (1 - t) * 0.9;
        s.mesh.scale.multiplyScalar(1 + dt * 2.2);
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

    // Update soft lock-on reticle over current target
    if (lockedDrone && lockedDrone.alive) {
      this.lockReticle.visible = true;
      this.lockReticle.position.copy(lockedDrone.localPos);
      this.lockReticle.lookAt(cameraPos);
      this.lockReticle.children[0].rotation.z = elapsed * 2.2;
    } else {
      this.lockReticle.visible = false;
    }
  }

  public dispose(): void {
    this.projGeo.dispose();
    this.playerProjMat.dispose();
    this.enemyProjMat.dispose();
    this.slashGeo.dispose();
    for (const s of this.slashes) {
      this.root.remove(s.mesh);
      s.mat.dispose();
    }
    this.particlePoints.geometry.dispose();
    (this.particlePoints.material as THREE.PointsMaterial).dispose();
    this.lockRingMat.dispose();
  }
}
