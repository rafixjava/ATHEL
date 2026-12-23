import * as THREE from 'three';
import type { HeroSpec } from '../../data/heroes';
import { MOVEMENT_CONFIG } from '../../data/movementConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { getTerrainHeight } from '../world/terrainMath';
import type { CitySystem } from '../world/citySystem';
import type { HeroRig } from './heroModel';

export type MovementMode =
  | 'idle'
  | 'walk'
  | 'jog'
  | 'sprint'
  | 'jump_anticipation'
  | 'jump_rise'
  | 'falling'
  | 'landing'
  | 'takeoff'
  | 'hover'
  | 'cruise'
  | 'boost'
  | 'braking'
  | 'flight_landing';

export interface InputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  jump: boolean;
  descend: boolean;
  sprint: boolean;
  walkMode: boolean;
  justJumped: boolean;
  justToggledFlight: boolean;
}

export interface PlayerTelemetry {
  worldX: number;
  worldY: number;
  worldZ: number;
  groundY: number;
  altitude: number;
  speedMs: number;
  headingDeg: number;
  mode: MovementMode;
  isFlying: boolean;
  isBoosting: boolean;
  isDiving: boolean;
  walkMode: boolean;
}

// Pre-allocated math helpers (zero GC inside simulation & render loops)
const _moveWish = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _horizVel = new THREE.Vector3();
const _targetVel = new THREE.Vector3();
const _leftFootLocal = new THREE.Vector2();
const _rightFootLocal = new THREE.Vector2();

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  return current + normalizeAngle(target - current) * (1 - Math.exp(-lambda * dt));
}

/**
 * Analytic 2-bone IK solver in the sagittal (Z-Y) plane.
 * Forward in local hero space is -Z; positive hip/knee X rotation bends thigh forward / shin backward.
 */
function solveSagittalLegIK(
  targetForwardZ: number, // negative is forward in hero space
  targetYFromHip: number, // negative is downward
  thighLen: number,
  shinLen: number,
  out: { hipX: number; kneeX: number },
): void {
  const maxReach = (thighLen + shinLen) * 0.996;
  const minReach = Math.abs(thighLen - shinLen) + 0.04;
  let dist = Math.hypot(targetForwardZ, targetYFromHip);
  if (dist > maxReach) dist = maxReach;
  if (dist < minReach) dist = minReach;

  // Law of cosines for knee bend angle (always bend knee backward: negative kneeX in Three.js)
  const cosKnee = THREE.MathUtils.clamp(
    (thighLen * thighLen + shinLen * shinLen - dist * dist) / (2 * thighLen * shinLen),
    -1,
    1,
  );
  const kneeInterior = Math.acos(cosKnee);
  const kneeBend = Math.PI - kneeInterior; // 0 = straight, >0 = bent

  // Law of cosines for thigh offset from line-to-target
  const cosAlpha = THREE.MathUtils.clamp(
    (thighLen * thighLen + dist * dist - shinLen * shinLen) / (2 * thighLen * dist),
    -1,
    1,
  );
  const alpha = Math.acos(cosAlpha);

  // Base direction angle relative to straight down (-Y). Forward (-Z) gives positive pitch angle.
  const lineAngle = Math.atan2(-targetForwardZ, -targetYFromHip);

  out.hipX = lineAngle + alpha;
  out.kneeX = -kneeBend;
}

const _ikLeft = { hipX: 0, kneeX: 0 };
const _ikRight = { hipX: 0, kneeX: 0 };

/**
 * Fixed-timestep physics + interpolated skeleton animation controller for Meridian.
 * Ground: momentum damping, idle/walk/jog/sprint blends, speed-matched stride, slope foot IK,
 *         turn leaning, jump anticipation, falling, and impact-scaled landing recovery.
 * Flight: takeoff, hover, cruise, boost, braking, and landing states with inertia, banking & pitching.
 */
export class PlayerController {
  public rig: HeroRig;
  public spec: HeroSpec;
  private city: CitySystem | null = null;

  // Fixed-timestep simulation state (previous + current for interpolation)
  public readonly prevPos = new THREE.Vector3();
  public readonly currPos = new THREE.Vector3();
  public readonly renderPos = new THREE.Vector3();
  public readonly velocity = new THREE.Vector3();

  public prevYaw: number = WORLD_CONFIG.spawnYaw;
  public currYaw: number = WORLD_CONFIG.spawnYaw;
  public renderYaw: number = WORLD_CONFIG.spawnYaw;

  private turnVelocity = 0;
  private prevGroundY = 0;
  private currGroundY = 0;
  private renderGroundY = 0;

  public isGrounded = true;
  public isFlying = false;
  public isBoosting = false;
  public isDiving = false;
  public mode: MovementMode = 'idle';

  // Timers & state trackers
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private doubleTapTimer = 0;
  private jumpAnticipationTimer = 0;
  private landingTimer = 0;
  private landingDuration = 0.2;
  private landingIntensity = 0;
  private peakFallSpeed = 0;
  private exitedFlightMidAir = false;
  private heightAboveFloor = 0;
  private fallDiveBlend = 0;

  private takeoffTimer = 0;
  private flightLandingTimer = 0;
  private brakeBlend = 0;

  // Smooth gait blend weights & stride phase (locked to actual horizontal travel)
  private wWalk = 0;
  private wJog = 0;
  private wSprint = 0;
  private stridePhase = 0; // radians; 0 = right foot down, PI = left foot down
  private prevStrideSide = 0;
  private speedSmoothed = 0;
  private leanAngle = 0;
  private flightPitch = 0;
  private flightBank = 0;
  private flightHorizPose = 0; // 0 = upright hover, 1 = full horizontal boost
  private hoverBobBlend = 0;
  private flightBlend = 0; // 0 = ground rig, 1 = flight rig
  private airBlend = 0;
  private crouchAmount = 0;

  // One-shot audio triggers consumed by engine
  public didFootstep = false;
  public didJump = false;
  public didLand = false;
  public lastLandIntensity = 0;
  public didToggleFlight = false;

  constructor(rig: HeroRig, spec: HeroSpec, spawnX: number, spawnZ: number) {
    this.rig = rig;
    this.spec = spec;
    const gy = Math.max(WORLD_CONFIG.seaLevel, getTerrainHeight(spawnX, spawnZ, 'full'));
    this.prevPos.set(spawnX, gy, spawnZ);
    this.currPos.copy(this.prevPos);
    this.renderPos.copy(this.prevPos);
    this.prevGroundY = gy;
    this.currGroundY = gy;
    this.renderGroundY = gy;
    this.rig.root.position.copy(this.renderPos);
    this.rig.root.rotation.y = this.renderYaw;
  }

  public setHero(nextRig: HeroRig, nextSpec: HeroSpec): void {
    this.rig = nextRig;
    this.spec = nextSpec;
    this.rig.root.position.copy(this.renderPos);
    this.rig.root.rotation.y = this.renderYaw;
  }

  public setCitySystem(city: CitySystem | null): void {
    this.city = city;
  }

  private sampleSurfaceY(worldX: number, worldZ: number, currentY: number, minSeaOffset = -0.05): number {
    const terrainY = Math.max(
      WORLD_CONFIG.seaLevel + minSeaOffset,
      getTerrainHeight(worldX, worldZ, 'full'),
    );
    if (!this.city) return terrainY;
    const cityY = this.city.sampleFloorY(worldX, worldZ, currentY, 0.85);
    return cityY !== null && cityY > terrainY ? cityY : terrainY;
  }

  public applyOriginShift(dx: number, dz: number): void {
    this.prevPos.x -= dx;
    this.prevPos.z -= dz;
    this.currPos.x -= dx;
    this.currPos.z -= dz;
    this.renderPos.x -= dx;
    this.renderPos.z -= dz;
    this.rig.root.position.copy(this.renderPos);
  }

  public resetToSpawn(originX: number, originZ: number): void {
    const wx = WORLD_CONFIG.spawnX;
    const wz = WORLD_CONFIG.spawnZ;
    const gy = Math.max(WORLD_CONFIG.seaLevel, getTerrainHeight(wx, wz, 'full'));
    this.currPos.set(wx - originX, gy, wz - originZ);
    this.prevPos.copy(this.currPos);
    this.renderPos.copy(this.currPos);
    this.prevGroundY = gy;
    this.currGroundY = gy;
    this.renderGroundY = gy;
    this.velocity.set(0, 0, 0);
    this.prevYaw = WORLD_CONFIG.spawnYaw;
    this.currYaw = WORLD_CONFIG.spawnYaw;
    this.renderYaw = WORLD_CONFIG.spawnYaw;
    this.turnVelocity = 0;
    this.isFlying = false;
    this.isGrounded = true;
    this.isBoosting = false;
    this.isDiving = false;
    this.exitedFlightMidAir = false;
    this.fallDiveBlend = 0;
    this.heightAboveFloor = 0;
    this.mode = 'idle';
    this.jumpAnticipationTimer = 0;
    this.landingTimer = 0;
    this.takeoffTimer = 0;
    this.flightLandingTimer = 0;
    this.peakFallSpeed = 0;
    this.crouchAmount = 0;
    this.flightPitch = 0;
    this.flightBank = 0;
    this.flightHorizPose = 0;
    this.flightBlend = 0;
    this.leanAngle = 0;
    this.rig.root.position.copy(this.renderPos);
    this.rig.root.rotation.y = this.renderYaw;
  }

  /**
   * Advances simulation by a fixed physics timestep (1/60s).
   * Called zero or more times per render frame inside the accumulator loop.
   */
  public stepPhysics(
    dt: number,
    input: InputState,
    cameraYaw: number,
    originX: number,
    originZ: number,
  ): void {
    const cfgG = MOVEMENT_CONFIG.ground;
    const cfgF = MOVEMENT_CONFIG.flight;

    this.prevPos.copy(this.currPos);
    this.prevYaw = this.currYaw;
    this.prevGroundY = this.currGroundY;

    // Input buffering & double-tap Space flight toggle
    if (input.justJumped) {
      this.jumpBufferTimer = cfgG.jumpBufferTime;
      if (!this.isGrounded && !this.isFlying && this.doubleTapTimer > 0) {
        this.enterFlight();
        this.jumpBufferTimer = 0;
        this.doubleTapTimer = 0;
      } else {
        this.doubleTapTimer = cfgG.doubleTapFlightWindow;
      }
    }
    this.doubleTapTimer = Math.max(0, this.doubleTapTimer - dt);
    this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);

    if (input.justToggledFlight) {
      if (this.isFlying) {
        this.exitFlight(false);
      } else {
        this.enterFlight();
      }
    }

    // Build camera-relative movement wish vector
    _camFwd.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
    _camRight.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
    _moveWish.set(0, 0, 0);
    if (input.forward) _moveWish.add(_camFwd);
    if (input.backward) _moveWish.sub(_camFwd);
    if (input.right) _moveWish.add(_camRight);
    if (input.left) _moveWish.sub(_camRight);
    const hasWish = _moveWish.lengthSq() > 0.0001;
    if (hasWish) _moveWish.normalize();

    if (this.isFlying) {
      this.stepFlight(dt, input, hasWish, cameraYaw, originX, originZ, cfgF);
    } else {
      this.stepGround(dt, input, hasWish, originX, originZ, cfgG);
    }

    // Clamp inside 500x500 km world bounds
    const maxBound = WORLD_CONFIG.playableLimit;
    const finalWX = originX + this.currPos.x;
    const finalWZ = originZ + this.currPos.z;
    if (finalWX > maxBound) {
      this.currPos.x = maxBound - originX;
      this.velocity.x = Math.min(0, this.velocity.x);
    } else if (finalWX < -maxBound) {
      this.currPos.x = -maxBound - originX;
      this.velocity.x = Math.max(0, this.velocity.x);
    }
    if (finalWZ > maxBound) {
      this.currPos.z = maxBound - originZ;
      this.velocity.z = Math.min(0, this.velocity.z);
    } else if (finalWZ < -maxBound) {
      this.currPos.z = -maxBound - originZ;
      this.velocity.z = Math.max(0, this.velocity.z);
    }

    // Cache surface elevation (terrain, sidewalk, or skyscraper roof!) at new simulation coordinate
    this.currGroundY = this.sampleSurfaceY(
      originX + this.currPos.x,
      originZ + this.currPos.z,
      this.currPos.y,
    );

    // Track stride phase strictly from actual horizontal displacement on ground (zero foot slide!)
    const stepDist = Math.hypot(
      this.currPos.x - this.prevPos.x,
      this.currPos.z - this.prevPos.z,
    );
    const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.speedSmoothed = damp(this.speedSmoothed, hSpeed, 10, dt);

    if (this.isGrounded && !this.isFlying && stepDist > 0.002) {
      const strideLen = this.getBlendedStrideLength(this.speedSmoothed);
      this.stridePhase = (this.stridePhase + (stepDist / strideLen) * Math.PI * 2) % (Math.PI * 2);
      const strideSide = Math.sin(this.stridePhase) >= 0 ? 1 : -1;
      if (strideSide !== this.prevStrideSide && this.speedSmoothed > 1.2) {
        this.didFootstep = true;
      }
      this.prevStrideSide = strideSide;
    }
  }

  private stepGround(
    dt: number,
    input: InputState,
    hasWish: boolean,
    originX: number,
    originZ: number,
    cfg: typeof MOVEMENT_CONFIG.ground,
  ): void {
    this.isBoosting = false;
    this.flightLandingTimer = Math.max(0, this.flightLandingTimer - dt);

    // Choose target gait speed scaled by active hero's movement tuning
    const mv = this.spec.movement;
    let targetSpeed = 0;
    let accelLambda: number = cfg.stopDecel;
    if (hasWish) {
      if (input.sprint && !input.walkMode) {
        targetSpeed = cfg.sprintSpeed * mv.speedScale;
        accelLambda = cfg.sprintAccel * mv.accelScale;
      } else if (input.walkMode) {
        targetSpeed = cfg.walkSpeed * mv.speedScale;
        accelLambda = cfg.walkAccel * mv.accelScale;
      } else {
        targetSpeed = cfg.jogSpeed * mv.speedScale;
        accelLambda = cfg.jogAccel * mv.accelScale;
      }
    }

    // Slow down slightly during deep landing absorption for grounded physical weight
    if (this.landingTimer > 0) {
      this.landingTimer = Math.max(0, this.landingTimer - dt);
      targetSpeed *= THREE.MathUtils.lerp(1, 0.45, this.landingIntensity);
    }

    // Jump anticipation coil before upward impulse
    if (this.jumpAnticipationTimer > 0) {
      this.jumpAnticipationTimer -= dt;
      targetSpeed *= 0.65;
      if (this.jumpAnticipationTimer <= 0) {
        this.velocity.y = cfg.jumpSpeed;
        this.isGrounded = false;
        this.coyoteTimer = 0;
        this.didJump = true;
      }
    }

    const effAccel = this.isGrounded ? accelLambda : hasWish ? cfg.airControlAccel * mv.accelScale : cfg.airDrag;
    const vxTarget = hasWish ? _moveWish.x * targetSpeed : 0;
    const vzTarget = hasWish ? _moveWish.z * targetSpeed : 0;
    this.velocity.x = damp(this.velocity.x, vxTarget, effAccel, dt);
    this.velocity.z = damp(this.velocity.z, vzTarget, effAccel, dt);

    // Momentum-based yaw turning with angular damping
    const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (hasWish) {
      const desiredYaw = Math.atan2(-_moveWish.x, -_moveWish.z);
      const diff = normalizeAngle(desiredYaw - this.currYaw);
      const maxTurn = cfg.maxTurnRate * mv.turnScale;
      const desiredRate = THREE.MathUtils.clamp(diff * 8.0 * mv.turnScale, -maxTurn, maxTurn);
      this.turnVelocity = damp(this.turnVelocity, desiredRate, cfg.turnAccelLambda * mv.turnScale, dt);
      const stepYaw = this.turnVelocity * dt;
      if (Math.abs(stepYaw) > Math.abs(diff)) {
        this.currYaw = desiredYaw;
        this.turnVelocity *= 0.5;
      } else {
        this.currYaw = normalizeAngle(this.currYaw + stepYaw);
      }
    } else if (hSpeed > 0.8) {
      const desiredYaw = Math.atan2(-this.velocity.x, -this.velocity.z);
      this.turnVelocity = damp(this.turnVelocity, normalizeAngle(desiredYaw - this.currYaw) * 5, 9, dt);
      this.currYaw = normalizeAngle(this.currYaw + this.turnVelocity * dt);
    } else {
      this.turnVelocity = damp(this.turnVelocity, 0, 10, dt);
    }

    // Coyote time & buffered jump trigger (enters brief anticipation coil)
    if (this.isGrounded) {
      this.coyoteTimer = cfg.coyoteTime;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0 && this.jumpAnticipationTimer <= 0) {
      this.jumpAnticipationTimer = cfg.jumpAnticipationDuration;
      this.jumpBufferTimer = 0;
      this.landingTimer = 0;
    }

    // Vertical gravity integration (with optional faster power-dive when holding descend in mid-air)
    const preFloorY = this.sampleSurfaceY(
      originX + this.currPos.x,
      originZ + this.currPos.z,
      this.currPos.y,
    );
    this.heightAboveFloor = Math.max(0, this.currPos.y - preFloorY);

    if (!this.isGrounded) {
      const powerDive = input.descend && (this.exitedFlightMidAir || this.velocity.y < -4 || this.heightAboveFloor > 5);
      const effGravity = powerDive ? cfg.gravity * 2.1 : this.exitedFlightMidAir ? cfg.gravity * 1.45 : cfg.gravity;
      const terminalFall = powerDive ? 115 : this.exitedFlightMidAir ? 86 : 64;
      this.velocity.y = Math.max(-terminalFall, this.velocity.y - effGravity * dt);
      if (this.velocity.y < 0) {
        this.peakFallSpeed = Math.max(this.peakFallSpeed, -this.velocity.y);
      }
      this.isDiving =
        this.velocity.y < -11 &&
        (this.exitedFlightMidAir || this.velocity.y < -16 || input.descend) &&
        this.heightAboveFloor > 3.5;
    } else {
      this.isDiving = false;
    }

    this.currPos.addScaledVector(this.velocity, dt);

    // Solid building wall collision + smooth sliding for ground running/jumping
    if (this.city) {
      const resolved = this.city.resolveCollisions(
        originX + this.currPos.x,
        this.currPos.y,
        originZ + this.currPos.z,
        this.velocity,
      );
      if (resolved.hit) {
        this.currPos.x = resolved.x - originX;
        this.currPos.y = resolved.y;
        this.currPos.z = resolved.z - originZ;
      }
    }

    const floorY = this.sampleSurfaceY(
      originX + this.currPos.x,
      originZ + this.currPos.z,
      this.currPos.y,
    );
    this.heightAboveFloor = Math.max(0, this.currPos.y - floorY);

    if (this.currPos.y <= floorY + 0.02) {
      if (!this.isGrounded && this.peakFallSpeed > cfg.minLandingSpeed) {
        const intensity = THREE.MathUtils.clamp(
          (this.peakFallSpeed - cfg.minLandingSpeed) /
            (cfg.heavyLandingSpeed - cfg.minLandingSpeed),
          0.12,
          1,
        );
        this.landingIntensity = intensity;
        this.landingDuration = THREE.MathUtils.lerp(
          cfg.minLandingDuration,
          cfg.maxLandingDuration,
          intensity,
        );
        this.landingTimer = this.landingDuration;
        this.lastLandIntensity = intensity;
        this.didLand = true;
      }
      this.currPos.y = floorY;
      this.velocity.y = 0;
      this.isGrounded = true;
      this.isDiving = false;
      this.exitedFlightMidAir = false;
      this.peakFallSpeed = 0;
    } else if (this.currPos.y - floorY < 0.72 && this.velocity.y <= 0 && this.isGrounded) {
      // Smoothly stick to downhill slopes while jogging/sprinting
      this.currPos.y = floorY;
    } else {
      this.isGrounded = false;
    }

    // Lean inward into turns proportional to speed & turn angular velocity
    const targetLean = this.isGrounded
      ? THREE.MathUtils.clamp(
          this.turnVelocity * hSpeed * cfg.turnLeanScale * 0.14,
          -cfg.turnLeanMax,
          cfg.turnLeanMax,
        )
      : 0;
    this.leanAngle = damp(this.leanAngle, targetLean, cfg.turnLeanLambda, dt);

    // Derive crisp ground state label
    if (this.jumpAnticipationTimer > 0) {
      this.mode = 'jump_anticipation';
    } else if (this.flightLandingTimer > 0) {
      this.mode = 'flight_landing';
    } else if (!this.isGrounded) {
      this.mode = this.velocity.y > 0.5 ? 'jump_rise' : 'falling';
    } else if (this.landingTimer > 0 && this.landingIntensity > 0.22 && hSpeed < 4) {
      this.mode = 'landing';
    } else if (hSpeed > cfg.jogSpeed * 1.25) {
      this.mode = 'sprint';
    } else if (hSpeed > cfg.walkSpeed * 1.32) {
      this.mode = 'jog';
    } else if (hSpeed > 0.55) {
      this.mode = 'walk';
    } else {
      this.mode = 'idle';
    }
  }

  private stepFlight(
    dt: number,
    input: InputState,
    hasWish: boolean,
    cameraYaw: number,
    originX: number,
    originZ: number,
    cfg: typeof MOVEMENT_CONFIG.flight,
  ): void {
    this.isGrounded = false;
    this.takeoffTimer = Math.max(0, this.takeoffTimer - dt);

    const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    _horizVel.set(this.velocity.x, 0, this.velocity.z);

    // Detect sharp reverse braking when flying fast
    let isBraking = false;
    if (hSpeed > cfg.brakeMinSpeed && hasWish) {
      const dot = (_horizVel.x * _moveWish.x + _horizVel.z * _moveWish.z) / hSpeed;
      if (dot < cfg.brakeReverseDot) isBraking = true;
    } else if (hSpeed > cfg.brakeMinSpeed && !hasWish && !input.sprint) {
      isBraking = true;
    }

    this.brakeBlend = damp(this.brakeBlend, isBraking ? 1 : 0, 7.5, dt);
    this.isBoosting = input.sprint && hasWish && !isBraking;

    const mv = this.spec.movement;
    const targetHorizSpeed = (this.isBoosting ? cfg.boostSpeed : cfg.cruiseSpeed) * mv.flightScale;
    const vertWish = (input.jump ? 1 : 0) - (input.descend ? 1 : 0);
    const baseVertSpeed = (vertWish > 0 ? cfg.climbSpeed : cfg.diveSpeed) * mv.flightScale;
    const targetVertSpeed = vertWish * baseVertSpeed * (this.isBoosting ? cfg.boostClimbScale : 1);

    _targetVel.set(
      hasWish && !isBraking ? _moveWish.x * targetHorizSpeed : 0,
      targetVertSpeed,
      hasWish && !isBraking ? _moveWish.z * targetHorizSpeed : 0,
    );

    const accelLambda = isBraking
      ? cfg.brakeDrag
      : this.isBoosting
        ? cfg.boostAccel * mv.accelScale
        : hasWish
          ? cfg.cruiseAccel * mv.accelScale
          : cfg.idleDrag;

    this.velocity.x = damp(this.velocity.x, _targetVel.x, accelLambda, dt);
    this.velocity.z = damp(this.velocity.z, _targetVel.z, accelLambda, dt);
    this.velocity.y = damp(
      this.velocity.y,
      _targetVel.y,
      vertWish !== 0 ? cfg.hoverAccel : 3.2,
      dt,
    );

    // Subtle hover bob when nearly stationary
    const newHSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const hovering = !hasWish && vertWish === 0 && newHSpeed < cfg.hoverEnterSpeed;

    this.currPos.addScaledVector(this.velocity, dt);

    // Solid building wall collision + smooth sliding for flying (and Solaris Gate arch fly-through!)
    if (this.city) {
      const resolved = this.city.resolveCollisions(
        originX + this.currPos.x,
        this.currPos.y,
        originZ + this.currPos.z,
        this.velocity,
      );
      if (resolved.hit) {
        this.currPos.x = resolved.x - originX;
        this.currPos.y = resolved.y;
        this.currPos.z = resolved.z - originZ;
      }
    }

    // Altitude ceiling
    if (this.currPos.y > cfg.maxAltitude) {
      this.currPos.y = cfg.maxAltitude;
      if (this.velocity.y > 0) this.velocity.y = 0;
    }

    // Check ground/rooftop proximity for smooth landing pose & automatic touchdown
    const floorY = this.sampleSurfaceY(
      originX + this.currPos.x,
      originZ + this.currPos.z,
      this.currPos.y,
      0.05,
    );
    const heightAboveFloor = this.currPos.y - floorY;

    if (this.currPos.y <= floorY) {
      this.currPos.y = floorY;
      if (input.descend || this.velocity.y < -1.5) {
        this.exitFlight(true);
        return;
      }
      this.velocity.y = Math.max(0, this.velocity.y);
    }

    // Smooth flight heading yaw with inertia
    const desiredYaw =
      newHSpeed > 5.0
        ? Math.atan2(-this.velocity.x, -this.velocity.z)
        : cameraYaw;
    const yawDiff = normalizeAngle(desiredYaw - this.currYaw);
    const maxRate = this.isBoosting ? cfg.turnRateBoost : cfg.turnRateCruise;
    const desiredTurn = THREE.MathUtils.clamp(yawDiff * 4.5, -maxRate, maxRate);
    this.turnVelocity = damp(this.turnVelocity, desiredTurn, cfg.turnAccelLambda, dt);
    this.currYaw = normalizeAngle(this.currYaw + this.turnVelocity * dt);

    // Banking into turns + climb/dive pitch
    const bankTarget = THREE.MathUtils.clamp(
      this.turnVelocity * (0.28 + Math.min(1, newHSpeed / 100) * 0.4) * cfg.bankScale * 2.2,
      -cfg.bankMax,
      cfg.bankMax,
    );
    this.flightBank = damp(this.flightBank, bankTarget, cfg.bankLambda, dt);

    const climbAngle =
      newHSpeed > 4 ? Math.atan2(this.velocity.y, Math.max(8, newHSpeed)) : vertWish * 0.25;
    const pitchTarget = THREE.MathUtils.clamp(
      climbAngle * cfg.climbPitchScale,
      -cfg.climbPitchMax,
      cfg.climbPitchMax,
    );
    this.flightPitch = damp(this.flightPitch, pitchTarget, cfg.attitudeLambda, dt);

    // Derive distinct flight state
    if (this.takeoffTimer > 0) {
      this.mode = 'takeoff';
    } else if (heightAboveFloor < cfg.landingProximityHeight && input.descend) {
      this.mode = 'flight_landing';
    } else if (isBraking) {
      this.mode = 'braking';
    } else if (this.isBoosting) {
      this.mode = 'boost';
    } else if (hovering || newHSpeed < cfg.cruiseEnterSpeed) {
      this.mode = 'hover';
    } else {
      this.mode = 'cruise';
    }
  }

  private enterFlight(): void {
    const cfg = MOVEMENT_CONFIG.flight;
    this.isFlying = true;
    this.isGrounded = false;
    this.isDiving = false;
    this.exitedFlightMidAir = false;
    this.jumpAnticipationTimer = 0;
    this.landingTimer = 0;
    this.takeoffTimer = cfg.takeoffDuration;
    this.flightLandingTimer = 0;
    this.peakFallSpeed = 0;
    this.velocity.y = Math.max(this.velocity.y, cfg.takeoffImpulseY);
    this.currPos.y += 0.25;
    this.mode = 'takeoff';
    this.didToggleFlight = true;
  }

  private exitFlight(touchdown: boolean): void {
    const cfg = MOVEMENT_CONFIG.flight;
    const downSpeed = Math.max(0, -this.velocity.y);
    this.isFlying = false;
    this.isBoosting = false;
    this.takeoffTimer = 0;
    this.brakeBlend = 0;
    this.didToggleFlight = true;
    if (touchdown) {
      this.isGrounded = true;
      this.isDiving = false;
      this.exitedFlightMidAir = false;
      this.velocity.y = 0;
      this.flightLandingTimer = cfg.landingPoseDuration;
      this.landingIntensity = THREE.MathUtils.clamp(downSpeed / 30, 0.2, 0.9);
      this.landingDuration = cfg.landingPoseDuration;
      this.landingTimer = cfg.landingPoseDuration;
      this.lastLandIntensity = this.landingIntensity;
      this.didLand = true;
      this.mode = 'flight_landing';
    } else {
      // Mid-air flight exit immediately enters headfirst gravity drop toward land
      this.exitedFlightMidAir = true;
      this.velocity.y = Math.min(this.velocity.y, -4.5);
    }
  }

  private getBlendedStrideLength(speed: number): number {
    const cfg = MOVEMENT_CONFIG.ground;
    if (speed <= cfg.walkSpeed) return cfg.walkStrideLength;
    if (speed <= cfg.jogSpeed) {
      const t = (speed - cfg.walkSpeed) / (cfg.jogSpeed - cfg.walkSpeed);
      return THREE.MathUtils.lerp(cfg.walkStrideLength, cfg.jogStrideLength, t);
    }
    const t = THREE.MathUtils.clamp(
      (speed - cfg.jogSpeed) / (cfg.sprintSpeed - cfg.jogSpeed),
      0,
      1,
    );
    return THREE.MathUtils.lerp(cfg.jogStrideLength, cfg.sprintStrideLength, t);
  }

  /**
   * Computes smoothly interpolated visual transform & articulated skeleton pose
   * once per render frame using interpolation factor alpha in [0, 1].
   */
  public applyVisualState(
    alpha: number,
    dt: number,
    elapsed: number,
    originX: number,
    originZ: number,
    outTelemetry: PlayerTelemetry,
    walkMode: boolean,
  ): void {
    // Interpolate world/local transform between previous & current physics tick
    this.renderPos.lerpVectors(this.prevPos, this.currPos, alpha);
    this.renderYaw = this.prevYaw + normalizeAngle(this.currYaw - this.prevYaw) * alpha;
    this.renderGroundY = THREE.MathUtils.lerp(this.prevGroundY, this.currGroundY, alpha);

    const r = this.rig;
    r.root.position.copy(this.renderPos);
    r.root.rotation.y = this.renderYaw;

    // Contact shadow stays planted directly on ground beneath hero
    const heightAbove = Math.max(0, this.renderPos.y - this.renderGroundY);
    r.contactShadow.position.y = -heightAbove + 0.06;
    const shadowScale = THREE.MathUtils.clamp(1 + heightAbove * 0.045, 1, 3.0);
    r.contactShadow.scale.setScalar(shadowScale);
    (r.contactShadow.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp(
      0.52 - heightAbove * 0.022,
      0,
      0.52,
    );

    // Smooth blend factors for ground vs. air vs. flight poses
    this.flightBlend = damp(this.flightBlend, this.isFlying ? 1 : 0, 8.5, dt);
    this.airBlend = damp(this.airBlend, !this.isGrounded && !this.isFlying ? 1 : 0, 10, dt);

    // Gait blend weights driven by smoothed horizontal speed
    const cfgG = MOVEMENT_CONFIG.ground;
    const spd = this.speedSmoothed;
    const targetWalk =
      this.isGrounded && spd > 0.35 && spd < cfgG.jogSpeed
        ? THREE.MathUtils.clamp(
            spd <= cfgG.walkSpeed
              ? spd / cfgG.walkSpeed
              : 1 - (spd - cfgG.walkSpeed) / (cfgG.jogSpeed - cfgG.walkSpeed),
            0,
            1,
          )
        : 0;
    const targetJog =
      this.isGrounded && spd > cfgG.walkSpeed * 0.7 && spd < cfgG.sprintSpeed
        ? THREE.MathUtils.clamp(
            spd <= cfgG.jogSpeed
              ? (spd - cfgG.walkSpeed * 0.7) / (cfgG.jogSpeed - cfgG.walkSpeed * 0.7)
              : 1 - (spd - cfgG.jogSpeed) / (cfgG.sprintSpeed - cfgG.jogSpeed),
            0,
            1,
          )
        : 0;
    const targetSprint =
      this.isGrounded && spd > cfgG.jogSpeed
        ? THREE.MathUtils.clamp((spd - cfgG.jogSpeed) / (cfgG.sprintSpeed - cfgG.jogSpeed), 0, 1)
        : 0;

    this.wWalk = damp(this.wWalk, targetWalk, 10, dt);
    this.wJog = damp(this.wJog, targetJog, 10, dt);
    this.wSprint = damp(this.wSprint, targetSprint, 10, dt);

    // Crouch compression for jump anticipation & impact-scaled landing recovery
    let targetCrouch = 0;
    if (this.jumpAnticipationTimer > 0) {
      const p = 1 - this.jumpAnticipationTimer / cfgG.jumpAnticipationDuration;
      targetCrouch = Math.sin(p * Math.PI * 0.5) * 0.28;
    } else if (this.landingTimer > 0) {
      const p = this.landingTimer / Math.max(0.05, this.landingDuration);
      targetCrouch = Math.sin(p * Math.PI) * (0.14 + this.landingIntensity * 0.36);
    }
    this.crouchAmount = damp(this.crouchAmount, targetCrouch, 20, dt);

    // Update boot thruster visual glow
    const thrusterScale = this.isBoosting
      ? 2.2
      : this.mode === 'takeoff'
        ? 2.0
        : this.isFlying
          ? 1.15 + this.brakeBlend * 0.85
          : 0.2;
    for (let i = 0; i < r.thrusterGlows.length; i++) {
      const g = r.thrusterGlows[i];
      g.visible = this.isFlying || !this.isGrounded;
      g.scale.set(1, thrusterScale, 1);
    }

    if (this.isFlying || this.flightBlend > 0.5) {
      this.poseFlight(dt, elapsed, spd);
    } else if (!this.isGrounded || this.airBlend > 0.5) {
      this.poseAirborne(dt, elapsed);
    } else {
      this.poseGrounded(dt, elapsed, originX, originZ);
    }

    // Output zero-GC HUD telemetry (and apply pose in engine right after combat blend)
    const wx = originX + this.renderPos.x;
    const wz = originZ + this.renderPos.z;
    const heading = (((-this.renderYaw * 180) / Math.PI) % 360 + 360) % 360;

    outTelemetry.worldX = wx;
    outTelemetry.worldY = this.renderPos.y;
    outTelemetry.worldZ = wz;
    outTelemetry.groundY = this.renderGroundY;
    outTelemetry.altitude = Math.max(0, this.renderPos.y - this.renderGroundY);
    outTelemetry.speedMs = this.velocity.length();
    outTelemetry.headingDeg = heading;
    outTelemetry.mode = this.mode;
    outTelemetry.isFlying = this.isFlying;
    outTelemetry.isBoosting = this.isBoosting;
    outTelemetry.isDiving = this.isDiving;
    outTelemetry.walkMode = walkMode;
  }

  private poseGrounded(dt: number, elapsed: number, originX: number, originZ: number): void {
    const r = this.rig;
    const m = r.metrics;
    const movingBlend = THREE.MathUtils.clamp(this.wWalk + this.wJog + this.wSprint, 0, 1);

    // Sample terrain heights beneath left and right feet for true slope grounding!
    const worldX = originX + this.renderPos.x;
    const worldZ = originZ + this.renderPos.z;
    const fwdX = -Math.sin(this.renderYaw);
    const fwdZ = -Math.cos(this.renderYaw);
    const rightX = Math.cos(this.renderYaw);
    const rightZ = -Math.sin(this.renderYaw);

    const sampleFootGroundDelta = (sideX: number, forwardZOffset: number): { dy: number; pitch: number } => {
      const fx = worldX + rightX * sideX + fwdX * forwardZOffset;
      const fz = worldZ + rightZ * sideX + fwdZ * forwardZOffset;
      const h = Math.max(WORLD_CONFIG.seaLevel - 0.05, getTerrainHeight(fx, fz, 'full'));
      const hAhead = Math.max(
        WORLD_CONFIG.seaLevel - 0.05,
        getTerrainHeight(fx + fwdX * 0.22, fz + fwdZ * 0.22, 'full'),
      );
      const hBehind = Math.max(
        WORLD_CONFIG.seaLevel - 0.05,
        getTerrainHeight(fx - fwdX * 0.22, fz - fwdZ * 0.22, 'full'),
      );
      const slopePitch = THREE.MathUtils.clamp(
        Math.atan2(hAhead - hBehind, 0.44),
        -MOVEMENT_CONFIG.ground.maxSlopeAngle,
        MOVEMENT_CONFIG.ground.maxSlopeAngle,
      );
      return {
        dy: THREE.MathUtils.clamp(h - this.renderPos.y, -0.34, 0.34),
        pitch: slopePitch,
      };
    };

    // Gait-blended stride geometry (forward reach & foot lift)
    const stepReach =
      this.wWalk * 0.34 + this.wJog * 0.50 + this.wSprint * 0.64;
    const stepLift =
      this.wWalk * 0.11 + this.wJog * 0.24 + this.wSprint * 0.34;

    // Sinusoidal gait paths (opposite phase for left/right legs)
    const sinL = Math.sin(this.stridePhase + Math.PI);
    const cosL = Math.cos(this.stridePhase + Math.PI);
    const sinR = Math.sin(this.stridePhase);
    const cosR = Math.cos(this.stridePhase);

    const zL = -sinL * stepReach; // negative = forward
    const zR = -sinR * stepReach;
    const liftL = Math.max(0, cosL) * stepLift * movingBlend;
    const liftR = Math.max(0, cosR) * stepLift * movingBlend;

    const footGroundL = sampleFootGroundDelta(-m.hipHalfWidth, -zL);
    const footGroundR = sampleFootGroundDelta(m.hipHalfWidth, -zR);

    // Lower hips on slopes to the lower foot + crouch compression + natural double-frequency bob
    const slopeHipDrop = Math.min(footGroundL.dy, footGroundR.dy, 0) * (1 - movingBlend * 0.5);
    const gaitBob =
      (Math.abs(Math.sin(this.stridePhase)) * (this.wWalk * 0.025 + this.wJog * 0.065 + this.wSprint * 0.085)) -
      (this.wJog * 0.03 + this.wSprint * 0.065);
    const breathe = Math.sin(elapsed * 1.9) * 0.01 * (1 - movingBlend);

    const targetHipY = m.hipRestY + slopeHipDrop - this.crouchAmount + gaitBob + breathe;
    r.hips.position.y = damp(r.hips.position.y, targetHipY, 20, dt);

    // Subtle hip sway, twist, and inward turn lean (+Z rotates +Y torso to -X left)
    const hipTwist = Math.sin(this.stridePhase) * (0.06 * this.wWalk + 0.12 * this.wJog + 0.16 * this.wSprint);
    r.hips.rotation.x = damp(r.hips.rotation.x, 0, 12, dt);
    r.hips.rotation.y = damp(r.hips.rotation.y, hipTwist, 14, dt);
    r.hips.rotation.z = damp(r.hips.rotation.z, this.leanAngle, 12, dt);

    // Solve 2-bone IK from hip joint to each foot target
    const hipJointY = r.hips.position.y + m.hipJointOffsetY;
    _leftFootLocal.set(zL, footGroundL.dy + m.ankleHeight + liftL - hipJointY);
    _rightFootLocal.set(zR, footGroundR.dy + m.ankleHeight + liftR - hipJointY);

    solveSagittalLegIK(_leftFootLocal.x, _leftFootLocal.y, m.thighLength, m.shinLength, _ikLeft);
    solveSagittalLegIK(_rightFootLocal.x, _rightFootLocal.y, m.thighLength, m.shinLength, _ikRight);

    r.leftLeg.hip.rotation.x = damp(r.leftLeg.hip.rotation.x, _ikLeft.hipX, 22, dt);
    r.leftLeg.knee.rotation.x = damp(r.leftLeg.knee.rotation.x, _ikLeft.kneeX, 22, dt);
    r.rightLeg.hip.rotation.x = damp(r.rightLeg.hip.rotation.x, _ikRight.hipX, 22, dt);
    r.rightLeg.knee.rotation.x = damp(r.rightLeg.knee.rotation.x, _ikRight.kneeX, 22, dt);

    // Keep soles planted flat to slope during stance, slightly pointing toes in swing
    const ankleL =
      -(r.leftLeg.hip.rotation.x + r.leftLeg.knee.rotation.x) +
      footGroundL.pitch * (1 - Math.max(0, cosL) * movingBlend) -
      Math.max(0, cosL) * 0.25 * movingBlend;
    const ankleR =
      -(r.rightLeg.hip.rotation.x + r.rightLeg.knee.rotation.x) +
      footGroundR.pitch * (1 - Math.max(0, cosR) * movingBlend) -
      Math.max(0, cosR) * 0.25 * movingBlend;
    r.leftLeg.ankle.rotation.x = damp(r.leftLeg.ankle.rotation.x, ankleL, 20, dt);
    r.rightLeg.ankle.rotation.x = damp(r.rightLeg.ankle.rotation.x, ankleR, 20, dt);

    // Spine forward lean scales with gait & crouch; chest counter-rotates against hip twist
    const forwardLean =
      -(this.wWalk * 0.05 + this.wJog * 0.16 + this.wSprint * 0.34 + this.crouchAmount * 0.85);
    r.spine.rotation.x = damp(r.spine.rotation.x, forwardLean, 12, dt);
    r.spine.rotation.y = damp(r.spine.rotation.y, -hipTwist * 0.7, 14, dt);
    r.spine.rotation.z = damp(r.spine.rotation.z, this.leanAngle * 0.45, 10, dt);

    r.chest.rotation.x = damp(r.chest.rotation.x, forwardLean * 0.25, 12, dt);
    r.chest.rotation.y = damp(r.chest.rotation.y, -hipTwist * 0.55, 14, dt);
    r.neck.rotation.x = damp(r.neck.rotation.x, -forwardLean * 0.65, 12, dt);
    r.head.rotation.x = damp(r.head.rotation.x, -forwardLean * 0.35, 12, dt);

    // Arms swing opposite to legs with natural elbow bend (straighter at idle, bent running)
    const armAmp = this.wWalk * 0.42 + this.wJog * 0.72 + this.wSprint * 1.05;
    const armSwing = Math.sin(this.stridePhase) * armAmp;
    const crouchArmBack = this.crouchAmount > 0.08 ? this.crouchAmount * 1.4 : 0;
    const elbowBendBase = 0.16 + this.wWalk * 0.18 + this.wJog * 0.72 + this.wSprint * 1.1 + this.crouchAmount * 0.7;

    r.leftArm.shoulder.rotation.x = damp(r.leftArm.shoulder.rotation.x, armSwing - crouchArmBack, 18, dt);
    r.rightArm.shoulder.rotation.x = damp(r.rightArm.shoulder.rotation.x, -armSwing - crouchArmBack, 18, dt);
    r.leftArm.shoulder.rotation.z = damp(r.leftArm.shoulder.rotation.z, -0.10 - breathe * 1.2, 12, dt);
    r.rightArm.shoulder.rotation.z = damp(r.rightArm.shoulder.rotation.z, 0.10 + breathe * 1.2, 12, dt);
    r.leftArm.elbow.rotation.x = damp(r.leftArm.elbow.rotation.x, elbowBendBase + Math.max(0, armSwing) * 0.28, 16, dt);
    r.rightArm.elbow.rotation.x = damp(r.rightArm.elbow.rotation.x, elbowBendBase + Math.max(0, -armSwing) * 0.28, 16, dt);

    // 3-segment cape drape & breeze ripple (negative X lifts hanging cape backward toward +Z)
    const capeLift = THREE.MathUtils.clamp(this.speedSmoothed * 0.036, 0.08, 1.05);
    const windFreq = 2.4 + this.speedSmoothed * 0.5;
    const windAmp = 0.03 + movingBlend * 0.08;
    r.capeUpper.rotation.x = damp(r.capeUpper.rotation.x, -capeLift + Math.sin(elapsed * windFreq) * windAmp, 10, dt);
    r.capeMid.rotation.x = damp(r.capeMid.rotation.x, Math.sin(elapsed * windFreq - 0.8) * (windAmp * 1.4), 10, dt);
    r.capeLower.rotation.x = damp(r.capeLower.rotation.x, Math.sin(elapsed * windFreq - 1.6) * (windAmp * 1.8), 10, dt);
  }

  private poseAirborne(dt: number, elapsed: number): void {
    const r = this.rig;
    const rising = this.velocity.y > 0.5;
    const downSpeed = Math.max(0, -this.velocity.y);
    const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const fallIntensity = THREE.MathUtils.clamp(downSpeed / 32, 0, 1);

    // Blend smoothly into a headfirst high-speed dive when falling after flight or from height
    const wantsDive =
      !rising &&
      (this.isDiving || (this.exitedFlightMidAir && downSpeed > 3)) &&
      this.heightAboveFloor > 5.0;
    const preLandingFlare = THREE.MathUtils.clamp((this.heightAboveFloor - 3.5) / 8.5, 0, 1);
    const targetDiveBlend = wantsDive
      ? THREE.MathUtils.clamp((downSpeed - 3) / 18, 0.35, 1) * preLandingFlare
      : 0;
    this.fallDiveBlend = damp(this.fallDiveBlend, targetDiveBlend, wantsDive ? 8.5 : 14, dt);

    // Velocity-aligned headfirst pitch: -PI/2 is horizontal forward, -PI is head pointing straight down to land
    const diveSlopeAngle = Math.atan2(downSpeed, Math.max(4, hSpeed));
    const headfirstPitch = -THREE.MathUtils.clamp(Math.PI * 0.5 + diveSlopeAngle, 1.62, 2.94);

    const standardHipsX = rising ? -0.18 : 0.08 * fallIntensity;
    const targetHipsX = THREE.MathUtils.lerp(standardHipsX, headfirstPitch, this.fallDiveBlend);

    r.hips.position.y = damp(
      r.hips.position.y,
      r.metrics.hipRestY + (rising ? 0.06 : 0) + this.fallDiveBlend * 0.25,
      12,
      dt,
    );
    r.hips.rotation.x = damp(r.hips.rotation.x, targetHipsX, 10, dt);
    r.hips.rotation.y = damp(r.hips.rotation.y, 0, 8, dt);
    r.hips.rotation.z = damp(r.hips.rotation.z, 0, 8, dt);

    const diveSpineArch = -0.14; // heroic forward arch along dive line
    r.spine.rotation.x = damp(
      r.spine.rotation.x,
      THREE.MathUtils.lerp(rising ? -0.14 : -0.04, diveSpineArch, this.fallDiveBlend),
      10,
      dt,
    );
    r.spine.rotation.y = damp(r.spine.rotation.y, 0, 8, dt);
    r.spine.rotation.z = damp(r.spine.rotation.z, 0, 8, dt);
    r.chest.rotation.set(0, 0, 0);

    // Visor tilts forward along local +Y (down toward the rushing terrain below)
    r.neck.rotation.x = damp(
      r.neck.rotation.x,
      THREE.MathUtils.lerp(rising ? 0.1 : -0.18, 0.28, this.fallDiveBlend),
      10,
      dt,
    );
    r.head.rotation.x = damp(
      r.head.rotation.x,
      THREE.MathUtils.lerp(0, 0.24, this.fallDiveBlend),
      10,
      dt,
    );

    // Streamlined legs trail straight behind toward the sky while diving; tuck when bracing for landing
    r.leftLeg.hip.rotation.x = damp(
      r.leftLeg.hip.rotation.x,
      THREE.MathUtils.lerp(rising ? 0.58 : 0.28 + fallIntensity * 0.18, -0.06, this.fallDiveBlend),
      10,
      dt,
    );
    r.leftLeg.knee.rotation.x = damp(
      r.leftLeg.knee.rotation.x,
      THREE.MathUtils.lerp(rising ? -0.78 : -0.45 - fallIntensity * 0.2, -0.12, this.fallDiveBlend),
      10,
      dt,
    );
    r.leftLeg.ankle.rotation.x = damp(
      r.leftLeg.ankle.rotation.x,
      THREE.MathUtils.lerp(-0.22, -0.5, this.fallDiveBlend),
      10,
      dt,
    );

    r.rightLeg.hip.rotation.x = damp(
      r.rightLeg.hip.rotation.x,
      THREE.MathUtils.lerp(rising ? -0.22 : 0.48 + fallIntensity * 0.14, 0.08, this.fallDiveBlend),
      10,
      dt,
    );
    r.rightLeg.knee.rotation.x = damp(
      r.rightLeg.knee.rotation.x,
      THREE.MathUtils.lerp(rising ? -0.45 : -0.62, -0.22, this.fallDiveBlend),
      10,
      dt,
    );
    r.rightLeg.ankle.rotation.x = damp(
      r.rightLeg.ankle.rotation.x,
      THREE.MathUtils.lerp(-0.2, -0.44, this.fallDiveBlend),
      10,
      dt,
    );

    // Dive pose: lead right fist reaches toward ground ahead, left arm pinned streamlined back
    r.leftArm.shoulder.rotation.x = damp(
      r.leftArm.shoulder.rotation.x,
      THREE.MathUtils.lerp(rising ? 0.5 : -0.38, -0.16, this.fallDiveBlend),
      10,
      dt,
    );
    r.rightArm.shoulder.rotation.x = damp(
      r.rightArm.shoulder.rotation.x,
      THREE.MathUtils.lerp(rising ? -0.35 : -0.28, 2.95, this.fallDiveBlend),
      10,
      dt,
    );
    r.leftArm.shoulder.rotation.z = damp(
      r.leftArm.shoulder.rotation.z,
      THREE.MathUtils.lerp(rising ? -0.32 : -0.68, -0.20, this.fallDiveBlend),
      10,
      dt,
    );
    r.rightArm.shoulder.rotation.z = damp(
      r.rightArm.shoulder.rotation.z,
      THREE.MathUtils.lerp(rising ? 0.32 : 0.68, 0.10, this.fallDiveBlend),
      10,
      dt,
    );
    r.leftArm.elbow.rotation.x = damp(
      r.leftArm.elbow.rotation.x,
      THREE.MathUtils.lerp(rising ? 0.65 : 0.35, 0.22, this.fallDiveBlend),
      10,
      dt,
    );
    r.rightArm.elbow.rotation.x = damp(
      r.rightArm.elbow.rotation.x,
      THREE.MathUtils.lerp(rising ? 0.55 : 0.35, 0.12, this.fallDiveBlend),
      10,
      dt,
    );

    // During headfirst dive, local -Y points skyward behind the hero so cape whips straight up behind legs!
    const whipFreq = 14 + this.fallDiveBlend * 12;
    const whipAmp = 0.16 + this.fallDiveBlend * 0.12;
    const capeTarget = THREE.MathUtils.lerp(
      rising ? -0.45 : -(0.95 + fallIntensity * 0.32),
      -0.16,
      this.fallDiveBlend,
    );
    r.capeUpper.rotation.x = damp(r.capeUpper.rotation.x, capeTarget + Math.sin(elapsed * whipFreq) * whipAmp * 0.5, 11, dt);
    r.capeMid.rotation.x = damp(r.capeMid.rotation.x, Math.sin(elapsed * whipFreq - 0.8) * whipAmp, 12, dt);
    r.capeLower.rotation.x = damp(r.capeLower.rotation.x, Math.sin(elapsed * whipFreq - 1.6) * whipAmp * 1.35, 12, dt);
  }

  private poseFlight(dt: number, elapsed: number, horizSpeed: number): void {
    const r = this.rig;
    const cfg = MOVEMENT_CONFIG.flight;

    // 0 = upright hover, 0.7 = cruise, 1.0 = full horizontal boost
    const speedRatio = THREE.MathUtils.clamp(horizSpeed / cfg.cruiseSpeed, 0, 1.5);
    let targetHorizPose = 0;
    if (this.mode === 'boost') targetHorizPose = 1.0;
    else if (this.mode === 'cruise') targetHorizPose = THREE.MathUtils.clamp(speedRatio * 0.85, 0.45, 0.92);
    else if (this.mode === 'braking') targetHorizPose = -0.24; // chest flares back!
    else if (this.mode === 'takeoff') targetHorizPose = -0.06;
    else if (this.mode === 'flight_landing') targetHorizPose = -0.05;

    this.flightHorizPose = damp(this.flightHorizPose, targetHorizPose, 6.2, dt);

    // Subtle vertical bobbing only when hovering upright
    const targetBobBlend = this.mode === 'hover' ? 1 : 0;
    this.hoverBobBlend = damp(this.hoverBobBlend, targetBobBlend, 5, dt);
    const hoverBob = Math.sin(elapsed * cfg.hoverBobFreq) * cfg.hoverBobAmp * this.hoverBobBlend;
    r.hips.position.y = damp(r.hips.position.y, r.metrics.hipRestY + hoverBob, 12, dt);

    // Pitch: horizontal body lean + climb/dive pitch; Bank: roll inward on turns
    const baseBodyTilt = -this.flightHorizPose * 1.42;
    const totalPitch = baseBodyTilt + this.flightPitch * (0.4 + Math.max(0, this.flightHorizPose) * 0.6);
    r.hips.rotation.x = damp(r.hips.rotation.x, totalPitch, 8.5, dt);
    r.hips.rotation.y = damp(r.hips.rotation.y, 0, 8, dt);
    r.hips.rotation.z = damp(r.hips.rotation.z, this.flightBank, 8.5, dt);

    // Spine arches slightly heroic in cruise/boost, curves upright in hover/braking
    const spineArch = this.mode === 'braking' ? 0.22 : this.flightHorizPose > 0.3 ? -0.1 : -0.04;
    r.spine.rotation.x = damp(r.spine.rotation.x, spineArch, 8, dt);
    r.spine.rotation.y = damp(r.spine.rotation.y, 0, 8, dt);
    r.spine.rotation.z = damp(r.spine.rotation.z, 0, 8, dt);
    r.chest.rotation.set(0, 0, 0);

    // Head looks cleanly forward along flight trajectory even when body is horizontal
    const headCounter = THREE.MathUtils.clamp(-totalPitch * 0.82, -0.35, 1.25);
    r.neck.rotation.x = damp(r.neck.rotation.x, headCounter * 0.55, 10, dt);
    r.head.rotation.x = damp(r.head.rotation.x, headCounter * 0.45, 10, dt);

    // Distinct limb poses across all 6 flight states
    if (this.mode === 'boost') {
      // Iconic streamlined boost: right arm extended forward, left swept back
      r.leftArm.shoulder.rotation.x = damp(r.leftArm.shoulder.rotation.x, -0.18, 9, dt);
      r.leftArm.shoulder.rotation.z = damp(r.leftArm.shoulder.rotation.z, -0.16, 9, dt);
      r.leftArm.elbow.rotation.x = damp(r.leftArm.elbow.rotation.x, 0.25, 9, dt);

      r.rightArm.shoulder.rotation.x = damp(r.rightArm.shoulder.rotation.x, 3.05, 9, dt);
      r.rightArm.shoulder.rotation.z = damp(r.rightArm.shoulder.rotation.z, 0.08, 9, dt);
      r.rightArm.elbow.rotation.x = damp(r.rightArm.elbow.rotation.x, 0.14, 9, dt);

      r.leftLeg.hip.rotation.x = damp(r.leftLeg.hip.rotation.x, -0.05, 9, dt);
      r.leftLeg.knee.rotation.x = damp(r.leftLeg.knee.rotation.x, -0.08, 9, dt);
      r.rightLeg.hip.rotation.x = damp(r.rightLeg.hip.rotation.x, 0.08, 9, dt);
      r.rightLeg.knee.rotation.x = damp(r.rightLeg.knee.rotation.x, -0.18, 9, dt);
    } else if (this.mode === 'braking') {
      // Wide aerodynamic airbrake flare
      r.leftArm.shoulder.rotation.x = damp(r.leftArm.shoulder.rotation.x, 0.55, 10, dt);
      r.rightArm.shoulder.rotation.x = damp(r.rightArm.shoulder.rotation.x, 0.55, 10, dt);
      r.leftArm.shoulder.rotation.z = damp(r.leftArm.shoulder.rotation.z, -0.95, 10, dt);
      r.rightArm.shoulder.rotation.z = damp(r.rightArm.shoulder.rotation.z, 0.95, 10, dt);
      r.leftArm.elbow.rotation.x = damp(r.leftArm.elbow.rotation.x, 0.45, 10, dt);
      r.rightArm.elbow.rotation.x = damp(r.rightArm.elbow.rotation.x, 0.45, 10, dt);

      r.leftLeg.hip.rotation.x = damp(r.leftLeg.hip.rotation.x, 0.65, 10, dt);
      r.leftLeg.knee.rotation.x = damp(r.leftLeg.knee.rotation.x, -0.75, 10, dt);
      r.rightLeg.hip.rotation.x = damp(r.rightLeg.hip.rotation.x, 0.35, 10, dt);
      r.rightLeg.knee.rotation.x = damp(r.rightLeg.knee.rotation.x, -0.45, 10, dt);
    } else if (this.mode === 'takeoff') {
      // Heroic upward launch drive
      r.leftArm.shoulder.rotation.x = damp(r.leftArm.shoulder.rotation.x, 0.25, 10, dt);
      r.rightArm.shoulder.rotation.x = damp(r.rightArm.shoulder.rotation.x, 2.25, 10, dt);
      r.leftArm.shoulder.rotation.z = damp(r.leftArm.shoulder.rotation.z, -0.35, 10, dt);
      r.rightArm.shoulder.rotation.z = damp(r.rightArm.shoulder.rotation.z, 0.25, 10, dt);
      r.leftArm.elbow.rotation.x = damp(r.leftArm.elbow.rotation.x, 0.6, 10, dt);
      r.rightArm.elbow.rotation.x = damp(r.rightArm.elbow.rotation.x, 0.25, 10, dt);

      r.leftLeg.hip.rotation.x = damp(r.leftLeg.hip.rotation.x, 0.52, 10, dt);
      r.leftLeg.knee.rotation.x = damp(r.leftLeg.knee.rotation.x, -0.88, 10, dt);
      r.rightLeg.hip.rotation.x = damp(r.rightLeg.hip.rotation.x, -0.1, 10, dt);
      r.rightLeg.knee.rotation.x = damp(r.rightLeg.knee.rotation.x, -0.2, 10, dt);
    } else if (this.mode === 'cruise') {
      // Swept-back dynamic cruising glide
      r.leftArm.shoulder.rotation.x = damp(r.leftArm.shoulder.rotation.x, -0.32, 8, dt);
      r.rightArm.shoulder.rotation.x = damp(r.rightArm.shoulder.rotation.x, -0.22, 8, dt);
      r.leftArm.shoulder.rotation.z = damp(r.leftArm.shoulder.rotation.z, -0.24, 8, dt);
      r.rightArm.shoulder.rotation.z = damp(r.rightArm.shoulder.rotation.z, 0.24, 8, dt);
      r.leftArm.elbow.rotation.x = damp(r.leftArm.elbow.rotation.x, 0.36, 8, dt);
      r.rightArm.elbow.rotation.x = damp(r.rightArm.elbow.rotation.x, 0.36, 8, dt);

      r.leftLeg.hip.rotation.x = damp(r.leftLeg.hip.rotation.x, -0.04, 8, dt);
      r.leftLeg.knee.rotation.x = damp(r.leftLeg.knee.rotation.x, -0.12, 8, dt);
      r.rightLeg.hip.rotation.x = damp(r.rightLeg.hip.rotation.x, 0.14, 8, dt);
      r.rightLeg.knee.rotation.x = damp(r.rightLeg.knee.rotation.x, -0.28, 8, dt);
    } else {
      // Upright poised hover & gentle landing descent
      const drift = Math.sin(elapsed * cfg.hoverBobFreq + 0.4) * 0.04;
      r.leftArm.shoulder.rotation.x = damp(r.leftArm.shoulder.rotation.x, 0.08 + drift, 8, dt);
      r.rightArm.shoulder.rotation.x = damp(r.rightArm.shoulder.rotation.x, 0.08 - drift, 8, dt);
      r.leftArm.shoulder.rotation.z = damp(r.leftArm.shoulder.rotation.z, -0.26, 8, dt);
      r.rightArm.shoulder.rotation.z = damp(r.rightArm.shoulder.rotation.z, 0.26, 8, dt);
      r.leftArm.elbow.rotation.x = damp(r.leftArm.elbow.rotation.x, 0.38, 8, dt);
      r.rightArm.elbow.rotation.x = damp(r.rightArm.elbow.rotation.x, 0.38, 8, dt);

      r.leftLeg.hip.rotation.x = damp(r.leftLeg.hip.rotation.x, 0.06, 8, dt);
      r.leftLeg.knee.rotation.x = damp(r.leftLeg.knee.rotation.x, -0.14, 8, dt);
      r.rightLeg.hip.rotation.x = damp(r.rightLeg.hip.rotation.x, 0.22, 8, dt);
      r.rightLeg.knee.rotation.x = damp(r.rightLeg.knee.rotation.x, -0.44, 8, dt);
    }

    r.leftLeg.ankle.rotation.x = damp(r.leftLeg.ankle.rotation.x, -0.42, 9, dt);
    r.rightLeg.ankle.rotation.x = damp(r.rightLeg.ankle.rotation.x, -0.35, 9, dt);

    // Streaming cape ripple scaled by airspeed (negative X trails cape behind back)
    const freq = 3.5 + horizSpeed * 0.12;
    const amp = this.mode === 'boost' ? 0.12 : this.mode === 'cruise' ? 0.08 : 0.05;
    const upperTarget = this.mode === 'hover' ? -0.14 : -(0.08 + this.brakeBlend * 0.55);
    r.capeUpper.rotation.x = damp(r.capeUpper.rotation.x, upperTarget + Math.sin(elapsed * freq) * amp, 11, dt);
    r.capeMid.rotation.x = damp(r.capeMid.rotation.x, Math.sin(elapsed * freq - 0.9) * (amp * 1.35), 12, dt);
    r.capeLower.rotation.x = damp(r.capeLower.rotation.x, Math.sin(elapsed * freq - 1.8) * (amp * 1.75), 12, dt);
  }

  /**
   * Smoothly layers melee combo swings, energy blast palm thrusts, and dodge rolls
   * right on top of the current ground or flight skeleton pose.
   */
  public applyCombatPose(
    kind: 'none' | 'melee' | 'blast' | 'dodge',
    comboStep: number,
    progress: number, // 0..1 across current combat action
    chargeRatio: number, // 0..1 while holding Energy Blast
    elapsed: number,
    dt: number,
  ): void {
    const r = this.rig;

    // Right-hand palm charge orb & stance while holding Energy Blast
    if (chargeRatio > 0.01) {
      const pulse = 1 + Math.sin(elapsed * 26) * (0.1 + chargeRatio * 0.14);
      const orbScale = (0.35 + chargeRatio * 1.45) * pulse;
      r.chargeOrb.visible = true;
      r.chargeOrb.scale.setScalar(orbScale);
      const mat = r.chargeOrb.material as THREE.MeshBasicMaterial;
      mat.color.setHex(chargeRatio > 0.85 ? 0xffffff : 0x62e6ff);
      mat.opacity = 0.65 + chargeRatio * 0.3;

      if (kind === 'none') {
        r.spine.rotation.y = damp(r.spine.rotation.y, 0.26 * chargeRatio, 18, dt);
        r.rightArm.shoulder.rotation.x = damp(r.rightArm.shoulder.rotation.x, 1.56, 22, dt);
        r.rightArm.shoulder.rotation.z = damp(r.rightArm.shoulder.rotation.z, 0.06, 22, dt);
        r.rightArm.elbow.rotation.x = damp(r.rightArm.elbow.rotation.x, 0.12, 22, dt);
      }
    } else {
      r.chargeOrb.visible = false;
      r.chargeOrb.scale.setScalar(0.01);
    }

    if (kind === 'none') return;
    const env = Math.sin(Math.min(1, Math.max(0, progress)) * Math.PI);
    const snap = Math.min(1, env * 1.35);

    if (kind === 'melee') {
      if (comboStep === 0) {
        // Right cross strike
        r.spine.rotation.y = damp(r.spine.rotation.y, 0.58 * snap, 26, dt);
        r.chest.rotation.y = damp(r.chest.rotation.y, 0.42 * snap, 26, dt);
        r.rightArm.shoulder.rotation.x = damp(r.rightArm.shoulder.rotation.x, 1.65 * snap, 30, dt);
        r.rightArm.shoulder.rotation.z = damp(r.rightArm.shoulder.rotation.z, 0.35 * snap, 26, dt);
        r.rightArm.elbow.rotation.x = damp(r.rightArm.elbow.rotation.x, 0.14, 28, dt);
        r.leftArm.shoulder.rotation.x = damp(r.leftArm.shoulder.rotation.x, -0.45 * snap, 24, dt);
      } else if (comboStep === 1) {
        // Left sweeping arc hook
        r.spine.rotation.y = damp(r.spine.rotation.y, -0.66 * snap, 26, dt);
        r.chest.rotation.y = damp(r.chest.rotation.y, -0.48 * snap, 26, dt);
        r.leftArm.shoulder.rotation.x = damp(r.leftArm.shoulder.rotation.x, 1.55 * snap, 30, dt);
        r.leftArm.shoulder.rotation.z = damp(r.leftArm.shoulder.rotation.z, -0.58 * snap, 26, dt);
        r.leftArm.elbow.rotation.x = damp(r.leftArm.elbow.rotation.x, 0.65, 28, dt);
        r.rightArm.shoulder.rotation.x = damp(r.rightArm.shoulder.rotation.x, -0.52 * snap, 24, dt);
      } else {
        // Heavy finisher: Meridian Breaker (twin-arm surge forward!)
        r.spine.rotation.x = damp(r.spine.rotation.x, -0.48 * snap, 28, dt);
        r.rightArm.shoulder.rotation.x = damp(r.rightArm.shoulder.rotation.x, 1.85 * snap, 30, dt);
        r.leftArm.shoulder.rotation.x = damp(r.leftArm.shoulder.rotation.x, 1.85 * snap, 30, dt);
        r.rightArm.shoulder.rotation.z = damp(r.rightArm.shoulder.rotation.z, -0.18 * snap, 26, dt);
        r.leftArm.shoulder.rotation.z = damp(r.leftArm.shoulder.rotation.z, 0.18 * snap, 26, dt);
        r.rightArm.elbow.rotation.x = damp(r.rightArm.elbow.rotation.x, 0.1, 28, dt);
        r.leftArm.elbow.rotation.x = damp(r.leftArm.elbow.rotation.x, 0.1, 28, dt);
      }
    } else if (kind === 'blast') {
      // Crisp right-hand energy blast thrust & recoil
      r.spine.rotation.y = damp(r.spine.rotation.y, 0.34 * snap, 28, dt);
      r.rightArm.shoulder.rotation.x = damp(r.rightArm.shoulder.rotation.x, 1.62 * snap, 34, dt);
      r.rightArm.shoulder.rotation.z = damp(r.rightArm.shoulder.rotation.z, 0.05, 26, dt);
      r.rightArm.elbow.rotation.x = damp(r.rightArm.elbow.rotation.x, 0.08, 30, dt);
      r.chest.rotation.x = damp(r.chest.rotation.x, 0.14 * snap, 24, dt);
    } else if (kind === 'dodge') {
      // Tight evasive tuck & barrel tilt
      r.hips.rotation.x = damp(r.hips.rotation.x, -0.58 * snap, 26, dt);
      r.hips.rotation.z = damp(r.hips.rotation.z, 0.65 * snap, 26, dt);
      r.spine.rotation.x = damp(r.spine.rotation.x, -0.45 * snap, 26, dt);
      r.leftArm.shoulder.rotation.x = damp(r.leftArm.shoulder.rotation.x, 0.55 * snap, 24, dt);
      r.rightArm.shoulder.rotation.x = damp(r.rightArm.shoulder.rotation.x, -0.45 * snap, 24, dt);
      r.leftLeg.knee.rotation.x = damp(r.leftLeg.knee.rotation.x, -0.95 * snap, 24, dt);
      r.rightLeg.knee.rotation.x = damp(r.rightLeg.knee.rotation.x, -0.75 * snap, 24, dt);
    }
  }
}
