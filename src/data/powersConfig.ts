/**
 * Single configuration source for Stage 3 dimensional powers:
 * Time Slow, Rewind (fixed-size ring buffer), Phase Shift (parallel Echo Realm),
 * Echo Wraith enemy stats, and Phase Rift shortcut pairs.
 */
export const POWERS_CONFIG = {
  timeSlow: {
    id: 'time-slow',
    energyCost: 24,
    cooldownSec: 7.5,
    durationSec: 5.0,
    /** Speed multiplier applied to enemies & enemy projectiles. */
    worldTimeScale: 0.24,
    /** Speed multiplier applied to player while slow time is active (stays near normal). */
    playerTimeScale: 0.94,
    /** Smooth visual transition speed (1/s). */
    blendLambda: 8.0,
    keyCode: 'Digit1',
    keyLabel: '1',
  },

  rewind: {
    id: 'time-rewind',
    energyCost: 30,
    cooldownSec: 8.5,
    /** Seconds of rewind history retained in the fixed-size ring buffer. */
    historyWindowSec: 5.0,
    /** Fixed interval between snapshots (5.0 / 0.1 = 50 fixed slots, zero growth). */
    sampleIntervalSec: 0.1,
    /** Hard cap on enemy states stored inside each snapshot slot. */
    maxTrackedEnemies: 24,
    /** Playback duration of the visual rewind pull-back effect (s). */
    playbackDurationSec: 0.55,
    /** Minimum buffered history needed before rewind activates (s). */
    minHistorySec: 0.4,
    /** Number of translucent ghost echoes shown along the rewind path. */
    ghostEchoCount: 5,
    keyCode: 'Digit2',
    keyLabel: '2',
  },

  phaseShift: {
    id: 'rift-phase',
    energyCost: 22,
    cooldownSec: 3.5,
    /** Duration of the smooth visual realm shift flash (s). */
    transitionDurationSec: 0.45,
    /** Safe minimum height clearance above terrain after shifting or rift warping (m). */
    safeFloorClearance: 1.0,
    /** Distance from a rift portal center that triggers shortcut teleport (m). */
    riftTriggerRadius: 4.8,
    /** Cooldown after teleporting through a rift so the player doesn't bounce back (s). */
    riftCooldownSec: 1.6,
    /** Palette for normal world vs. parallel Echo Realm. */
    normalPalette: {
      zenith: 0x2d68a8,
      horizon: 0xcde0ec,
      ground: 0x6e8496,
      sun: 0xfff1d2,
      fogColor: 0xcde0ec,
      fogDensity: 0.000088,
      hemiSky: 0xa8cef0,
      hemiGround: 0x4b5c3e,
      sunLight: 0xfff0d4,
      sunIntensity: 2.35,
      exposure: 1.08,
    },
    phasePalette: {
      zenith: 0x17123a,
      horizon: 0x5c3c7e,
      ground: 0x2a1d44,
      sun: 0x9cf0ff,
      fogColor: 0x3b295e,
      fogDensity: 0.000145,
      hemiSky: 0x8ea2ff,
      hemiGround: 0x321d4f,
      sunLight: 0xb6d6ff,
      sunIntensity: 1.75,
      exposure: 1.02,
    },
    keyCode: 'Digit3',
    keyLabel: '3',
  },

  wraith: {
    name: 'Echo Wraith',
    maxHealth: 95,
    retreatHealthRatio: 0.28,
    patrolSpeed: 9.5,
    chaseSpeed: 21.5,
    retreatSpeed: 26.0,
    patrolRadius: 24,
    preferredAltitude: 5.5,
    minClearance: 2.8,
    detectRange: 58,
    loseInterestRange: 105,
    attackRange: 34,
    preferredCombatDist: 17,
    telegraphDuration: 0.72,
    attackCooldown: 2.0,
    retreatAttackCooldown: 3.1,
    projectileDamage: 16,
    projectileSpeed: 56,
    projectileLifetime: 3.0,
    projectileHitRadius: 1.45,
    projectileKnockback: 12,
    hurtFlashDuration: 0.12,
    knockbackDrag: 5.8,
  },

  /**
   * Paired floating shortcut rifts visible inside the parallel Echo Realm.
   * Coordinates are absolute world meters relative to spawn (Vance Overlook ~ 0, 0).
   */
  riftPairs: [
    {
      id: 'overlook-ridge',
      color: 0xa78bfa,
      a: { label: 'Overlook Rift', x: 18, z: -26, altAboveGround: 6.5 },
      b: { label: 'High Ridge Gate', x: -240, z: -320, altAboveGround: 8.5 },
    },
    {
      id: 'overlook-coast',
      color: 0x38bdf8,
      a: { label: 'Cliffline Rift', x: -34, z: -52, altAboveGround: 7.5 },
      b: { label: 'Cobalt Shore Gate', x: 310, z: -260, altAboveGround: 9.0 },
    },
    {
      id: 'ridge-peak',
      color: 0xe879f9,
      a: { label: 'Basin Rift', x: 120, z: 95, altAboveGround: 7.0 },
      b: { label: 'Citadel Spire Gate', x: -160, z: 360, altAboveGround: 10.0 },
    },
  ],

  switching: {
    cooldownSec: 1.5,
    transitionSec: 0.38,
    radialKeyCode: 'KeyR',
    radialKeyLabel: 'R',
    /** Slow factor applied while the radial hero wheel is held open. */
    wheelTimeScale: 0.15,
  },

  signatureKeyCode: 'Digit4',
  signatureKeyLabel: '4',

  /** Meridian's 5th-dimension power: alternate-timeline Echo replaying last 3s of attacks. */
  echo: {
    energyCost: 26,
    cooldownSec: 9.0,
    historyWindowSec: 3.0,
    sampleIntervalSec: 0.1,
    activeDurationSec: 3.2,
    meleeRadius: 7.5,
    blastDamageScale: 0.78,
    color: 0x67e8f9,
  },

  /** Bastion's 5th-dimension power: local Gravity bend (Pull -> Lift -> Slam). */
  gravity: {
    energyCost: 20,
    cooldownSec: 2.2,
    slamCooldownSec: 5.5,
    radius: 26,
    centerForwardOffset: 16,
    pullStrength: 34,
    pullDamage: 12,
    liftHeight: 13.5,
    liftDurationSec: 2.6,
    slamDamage: 54,
    slamRadius: 28,
    slamDownSpeed: 64,
    colorPull: 0xfbbf24,
    colorLift: 0xf59e0b,
    colorSlam: 0xf97316,
  },

  /** Vesper's 5th-dimension power: Probability superposition (mark 3 positions & collapse). */
  probability: {
    energyCost: 24,
    cooldownSec: 6.0,
    durationSec: 4.5,
    spreadRadius: 15,
    strikeRange: 28,
    strikeDamage: 48,
    strikeRadius: 8.5,
    color: 0x34d399,
    selectedColor: 0xffffff,
  },
} as const;

export const REWIND_BUFFER_CAPACITY = Math.round(
  POWERS_CONFIG.rewind.historyWindowSec / POWERS_CONFIG.rewind.sampleIntervalSec,
);
