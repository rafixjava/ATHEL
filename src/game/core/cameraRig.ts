import * as THREE from 'three';
import { MOVEMENT_CONFIG } from '../../data/movementConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import type { MovementMode } from '../player/playerController';
import { getTerrainHeight } from '../world/terrainMath';

const _desiredPos = new THREE.Vector3();
const _targetPoint = new THREE.Vector3();

/**
 * Silky third-person chase camera with exponential damping, dynamic FOV & pull-back,
 * multi-point terrain collision clearance (never clips underground), and title-screen pan.
 */
export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  public yaw: number = WORLD_CONFIG.spawnYaw;
  public pitch = 0.22;
  public distance: number = MOVEMENT_CONFIG.camera.defaultDistance;

  private currentDistance: number = MOVEMENT_CONFIG.camera.defaultDistance;
  private readonly currentPos = new THREE.Vector3();
  private readonly currentLook = new THREE.Vector3();
  private shakeTrauma = 0;
  private shakeClock = 0;
  private initialized = false;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(MOVEMENT_CONFIG.camera.baseFov, aspect, 0.4, 34_000);
  }

  public rotate(deltaX: number, deltaY: number): void {
    const cfg = MOVEMENT_CONFIG.camera;
    this.yaw -= deltaX * cfg.lookSensitivity;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch + deltaY * cfg.lookSensitivity,
      cfg.minPitch,
      cfg.maxPitch,
    );
  }

  public zoom(delta: number): void {
    const cfg = MOVEMENT_CONFIG.camera;
    this.distance = THREE.MathUtils.clamp(
      this.distance + delta * cfg.zoomSensitivity,
      cfg.minDistance,
      cfg.maxDistance,
    );
  }

  public addShake(amount: number): void {
    this.shakeTrauma = Math.min(1, this.shakeTrauma + amount);
  }

  public applyOriginShift(dx: number, dz: number): void {
    this.currentPos.x -= dx;
    this.currentPos.z -= dz;
    this.currentLook.x -= dx;
    this.currentLook.z -= dz;
    this.camera.position.copy(this.currentPos);
  }

  public snapToPlayer(playerPos: THREE.Vector3): void {
    this.currentDistance = this.distance;
    this.currentLook.set(playerPos.x, playerPos.y + 1.65, playerPos.z);
    const horiz = Math.cos(this.pitch) * this.currentDistance;
    this.currentPos.set(
      this.currentLook.x + Math.sin(this.yaw) * horiz,
      this.currentLook.y + Math.sin(this.pitch) * this.currentDistance,
      this.currentLook.z + Math.cos(this.yaw) * horiz,
    );
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
    this.initialized = true;
  }

  public updateTitlePan(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    originX: number,
    originZ: number,
  ): void {
    const angle = WORLD_CONFIG.spawnYaw + 0.55 + Math.sin(elapsed * 0.14) * 0.42;
    const dist = 16.0;
    _desiredPos.set(
      playerPos.x + Math.sin(angle) * dist,
      playerPos.y + 5.6 + Math.sin(elapsed * 0.21) * 0.85,
      playerPos.z + Math.cos(angle) * dist,
    );
    _targetPoint.set(playerPos.x - 1.1, playerPos.y + 1.9, playerPos.z - 2.4);

    const floorAtCam =
      getTerrainHeight(originX + _desiredPos.x, originZ + _desiredPos.z, 'full') + 2.2;
    if (_desiredPos.y < floorAtCam) _desiredPos.y = floorAtCam;

    if (!this.initialized) {
      this.currentPos.copy(_desiredPos);
      this.currentLook.copy(_targetPoint);
      this.initialized = true;
    } else {
      const k = 1 - Math.exp(-3.5 * dt);
      this.currentPos.lerp(_desiredPos, k);
      this.currentLook.lerp(_targetPoint, k);
    }

    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
    const nextFov = THREE.MathUtils.damp(this.camera.fov, 54, 4, dt);
    if (Math.abs(nextFov - this.camera.fov) > 0.01) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
  }

  public updateFollow(
    dt: number,
    playerPos: THREE.Vector3,
    mode: MovementMode,
    speedMs: number,
    isFlying: boolean,
    isDiving: boolean,
    originX: number,
    originZ: number,
  ): void {
    const cfg = MOVEMENT_CONFIG.camera;

    // Smooth pull-back & FOV per flight/movement/dive state
    let pullback = 0;
    let targetFov: number = cfg.baseFov;
    if (mode === 'boost') {
      pullback = cfg.boostPullback;
      targetFov = cfg.boostFov;
    } else if (isDiving && !isFlying) {
      const diveT = THREE.MathUtils.clamp((speedMs - 14) / 60, 0, 1);
      pullback = THREE.MathUtils.lerp(0.8, 3.0, diveT);
      targetFov = THREE.MathUtils.lerp(cfg.baseFov + 4, 78, diveT);
    } else if (mode === 'braking') {
      pullback = cfg.brakePullback;
      targetFov = cfg.brakeFov;
    } else if (mode === 'cruise') {
      pullback = cfg.cruisePullback;
      targetFov = THREE.MathUtils.lerp(
        cfg.baseFov + 2,
        cfg.cruiseFov + 3,
        THREE.MathUtils.clamp(speedMs / 90, 0, 1),
      );
    } else if (mode === 'sprint') {
      pullback = 0.85;
      targetFov = 63;
    } else if (isFlying) {
      pullback = 1.0;
      targetFov = 62;
    }

    this.currentDistance = THREE.MathUtils.damp(
      this.currentDistance,
      this.distance + pullback,
      cfg.distanceLambda,
      dt,
    );

    const lookHeight = isFlying ? 1.85 : 1.55;
    _targetPoint.set(playerPos.x, playerPos.y + lookHeight, playerPos.z);

    // Tightly damped look target prevents jitter while staying ultra-responsive
    const lookAlpha = 1 - Math.exp(-cfg.lookTargetLambda * dt);
    this.currentLook.lerp(_targetPoint, lookAlpha);

    const horizDist = Math.cos(this.pitch) * this.currentDistance;
    _desiredPos.set(
      this.currentLook.x + Math.sin(this.yaw) * horizDist,
      this.currentLook.y + Math.sin(this.pitch) * this.currentDistance,
      this.currentLook.z + Math.cos(this.yaw) * horizDist,
    );

    // Multi-point terrain clearance along camera boom so camera never clips through slopes or ridges
    let safePosX = _desiredPos.x;
    let safePosY = _desiredPos.y;
    let safePosZ = _desiredPos.z;
    let pulledIn = false;
    for (let s = 1; s <= 3; s++) {
      const t = s / 3;
      const sx = THREE.MathUtils.lerp(this.currentLook.x, _desiredPos.x, t);
      const sy = THREE.MathUtils.lerp(this.currentLook.y, _desiredPos.y, t);
      const sz = THREE.MathUtils.lerp(this.currentLook.z, _desiredPos.z, t);
      const minY =
        Math.max(WORLD_CONFIG.seaLevel, getTerrainHeight(originX + sx, originZ + sz, 'full')) +
        cfg.terrainClearance;
      if (sy < minY) {
        if (s === 3) {
          safePosY = minY;
        } else {
          // Raise desired height smoothly when intermediate hillside rises between hero & camera
          safePosY = Math.max(safePosY, minY + 0.6);
          pulledIn = true;
        }
      }
    }
    if (pulledIn) {
      safePosX = THREE.MathUtils.lerp(this.currentLook.x, _desiredPos.x, 0.88);
      safePosZ = THREE.MathUtils.lerp(this.currentLook.z, _desiredPos.z, 0.88);
    }
    _desiredPos.set(safePosX, safePosY, safePosZ);

    const followLambda = mode === 'boost' ? cfg.boostFollowLambda : cfg.followLambda;
    const posAlpha = 1 - Math.exp(-followLambda * dt);
    this.currentPos.lerp(_desiredPos, posAlpha);

    // Hard final floor clamp right before applying to camera so zero frame ever dips underground
    const hardFloor =
      Math.max(
        WORLD_CONFIG.seaLevel,
        getTerrainHeight(originX + this.currentPos.x, originZ + this.currentPos.z, 'full'),
      ) + cfg.terrainClearance;
    if (this.currentPos.y < hardFloor) {
      this.currentPos.y = hardFloor;
    }

    // Apply light decaying combat camera shake offset without modifying damped base path
    if (this.shakeTrauma > 0.001) {
      this.shakeClock += dt * 42;
      const amp = this.shakeTrauma * this.shakeTrauma * 0.48;
      this.camera.position.set(
        this.currentPos.x + Math.sin(this.shakeClock * 1.13) * amp,
        this.currentPos.y + Math.cos(this.shakeClock * 1.71) * amp * 0.85,
        this.currentPos.z + Math.sin(this.shakeClock * 0.87) * amp,
      );
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 3.6);
    } else {
      this.camera.position.copy(this.currentPos);
    }
    this.camera.lookAt(this.currentLook);

    const nextFov = THREE.MathUtils.damp(this.camera.fov, targetFov, cfg.fovLambda, dt);
    if (Math.abs(nextFov - this.camera.fov) > 0.01) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
  }

  public resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
