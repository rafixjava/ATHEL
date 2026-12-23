/**
 * Single source of truth for Meridian's fixed physics timestep, ground locomotion,
 * gait stride matching, jump/landing poses, 6-state flight aerodynamics, and camera feel.
 */
export const MOVEMENT_CONFIG = {
  physics: {
    /** Fixed simulation step in seconds (60 Hz). */
    fixedDt: 1 / 60,
    /** Clamp frame delta to prevent spiral of death after tab switch. */
    maxFrameDt: 0.05,
    /** Cap physics substeps per rendered frame. */
    maxSubsteps: 5,
  },

  ground: {
    walkSpeed: 4.8,
    jogSpeed: 12.5,
    sprintSpeed: 26.5,

    /** Horizontal acceleration damping rates (higher = snappier). */
    walkAccel: 8.5,
    jogAccel: 7.2,
    sprintAccel: 5.4,
    /** Deceleration damping rates when stopping or coasting. */
    stopDecel: 7.8,
    airControlAccel: 2.6,
    airDrag: 0.8,

    /** Turning angular velocity damping (rad/s limit & response lambda). */
    maxTurnRate: 8.5,
    turnAccelLambda: 11.0,
    turnLeanScale: 0.075,
    turnLeanMax: 0.24,
    turnLeanLambda: 9.0,

    /** Stride lengths matched to each gait so stance feet stay planted without sliding. */
    walkStrideLength: 1.55,
    jogStrideLength: 2.55,
    sprintStrideLength: 3.95,

    /** Slope sampling distance for foot placement & ankle alignment (meters). */
    footSampleHalfWidth: 0.16,
    footSampleHalfLength: 0.42,
    maxSlopeAngle: 0.62,

    /** Jump & impact mechanics. */
    jumpSpeed: 16.5,
    gravity: 34.0,
    coyoteTime: 0.14,
    jumpBufferTime: 0.14,
    doubleTapFlightWindow: 0.3,
    jumpAnticipationDuration: 0.085,
    /** Downward speed thresholds for impact-scaled landing recovery. */
    minLandingSpeed: 4.5,
    heavyLandingSpeed: 28.0,
    maxLandingDuration: 0.42,
    minLandingDuration: 0.14,
  },

  flight: {
    /** Target horizontal speeds (m/s). */
    cruiseSpeed: 64.0,
    boostSpeed: 225.0,
    /** Target vertical speeds (m/s). */
    climbSpeed: 42.0,
    diveSpeed: 48.0,
    boostClimbScale: 1.4,

    /** Inertia & aerodynamic drag lambdas. */
    takeoffDuration: 0.32,
    takeoffImpulseY: 20.0,
    hoverAccel: 4.6,
    cruiseAccel: 3.4,
    boostAccel: 2.5,
    brakeDrag: 4.8,
    idleDrag: 2.3,

    /** Thresholds for state transitions. */
    hoverEnterSpeed: 4.5,
    cruiseEnterSpeed: 9.0,
    brakeMinSpeed: 24.0,
    /** Dot product below which reversing input triggers braking flare. */
    brakeReverseDot: -0.35,
    /** Altitude above ground at which descending triggers touchdown pose. */
    landingProximityHeight: 4.2,
    landingPoseDuration: 0.28,
    maxAltitude: 4200,

    /** Turning & attitude dynamics. */
    turnRateCruise: 5.2,
    turnRateBoost: 3.4,
    turnAccelLambda: 6.5,
    bankScale: 0.22,
    bankMax: 0.72,
    bankLambda: 6.2,
    climbPitchScale: 0.65,
    climbPitchMax: 0.68,
    attitudeLambda: 6.0,

    /** Hover bobbing amplitude (m) and frequency (rad/s). */
    hoverBobAmp: 0.14,
    hoverBobFreq: 2.1,
  },

  camera: {
    baseFov: 60,
    cruiseFov: 66,
    boostFov: 78,
    brakeFov: 56,
    fovLambda: 4.5,

    defaultDistance: 10.2,
    minDistance: 5.4,
    maxDistance: 21.0,
    zoomSensitivity: 0.008,
    lookSensitivity: 0.0026,
    minPitch: -0.58,
    maxPitch: 1.15,

    /** Distance pull-back offsets per flight state (m). */
    cruisePullback: 2.2,
    boostPullback: 4.8,
    brakePullback: -0.6,
    distanceLambda: 4.8,

    /** Exponential follow smoothing (high lambda = tight, jitter-free tracking). */
    followLambda: 18.0,
    boostFollowLambda: 22.0,
    lookTargetLambda: 24.0,

    /** Minimum clearance above terrain surface / sea level (m). */
    terrainClearance: 1.65,
  },
} as const;
