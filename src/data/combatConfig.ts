/**
 * Single configuration source for Stage 2 combat:
 * player health/energy, 3-hit melee combo, tap/charge energy blast with soft homing,
 * responsive dodge, lock-on, Aegis drone AI, telegraph warnings, hit-stop, shake, and respawn.
 */
export const COMBAT_CONFIG = {
  player: {
    maxHealth: 100,
    maxEnergy: 100,
    energyRegenPerSec: 18,
    /** Delay after spending energy before regeneration resumes (s). */
    energyRegenDelay: 0.35,
    respawnDelaySec: 2.2,
    hurtFlashDuration: 0.22,
    hurtInvulnSec: 0.28,
    knockbackDrag: 9.0,
  },

  melee: {
    comboWindowSec: 0.9,
    comboResetDelaySec: 0.28,
    groundLungeSpeed: 16,
    flightLungeSpeed: 42,
    hitRadiusGround: 5.5,
    hitRadiusFlight: 7.4,
    minForwardDot: 0.12,
    steps: [
      {
        name: 'Cross Strike',
        damage: 18,
        energyCost: 0,
        duration: 0.32,
        hitTime: 0.10,
        knockback: 15,
        hitstopMs: 36,
        shake: 0.22,
        slashRadius: 2.2,
        slashColor: 0x4fd2ff,
      },
      {
        name: 'Arc Hook',
        damage: 26,
        energyCost: 0,
        duration: 0.34,
        hitTime: 0.11,
        knockback: 20,
        hitstopMs: 48,
        shake: 0.30,
        slashRadius: 2.5,
        slashColor: 0x74e3ff,
      },
      {
        name: 'Meridian Breaker',
        damage: 42,
        energyCost: 8,
        duration: 0.46,
        hitTime: 0.14,
        knockback: 34,
        hitstopMs: 76,
        shake: 0.55,
        slashRadius: 3.3,
        slashColor: 0xbef5ff,
      },
    ],
  },

  blast: {
    /** Quick tap pulse bolt */
    quickDamage: 20,
    quickEnergyCost: 10,
    quickSpeed: 148,
    quickHitRadius: 2.1,
    quickSplashRadius: 0,
    quickKnockback: 12,
    quickCooldownSec: 0.24,

    /** Hold-to-charge surge blast */
    chargeStartDelaySec: 0.16,
    chargeMaxSec: 0.85,
    chargedDamage: 62,
    chargedEnergyCost: 26,
    chargedSpeed: 132,
    chargedHitRadius: 2.9,
    chargedSplashRadius: 7.5,
    chargedKnockback: 32,
    chargedCooldownSec: 0.46,

    /** Gentle homing steer strength (rad/s) toward locked or aimed drone. */
    homingTurnRate: 4.8,
    homingAcquireDot: 0.88,
    homingMaxDist: 85,

    animDuration: 0.22,
    lifetimeSec: 2.8,
    hitstopQuickMs: 22,
    hitstopChargedMs: 56,
    shakeQuick: 0.15,
    shakeCharged: 0.42,
    color: 0x4fd2ff,
    chargedColor: 0xc2f6ff,
  },

  dodge: {
    energyCost: 12,
    cooldownSec: 0.52,
    durationSec: 0.28,
    invulnSec: 0.36,
    groundSpeed: 36,
    flightSpeed: 145,
    shake: 0.14,
  },

  lockOn: {
    acquireRange: 72,
    breakRange: 92,
    minForwardDot: 0.38,
    freeAimRange: 140,
  },

  drone: {
    name: 'Aegis Striker',
    maxHealth: 85,
    retreatHealthRatio: 0.3,
    patrolSpeed: 7.5,
    chaseSpeed: 18.0,
    retreatSpeed: 24.0,
    patrolRadius: 22,
    preferredAltitude: 4.5,
    minClearance: 2.4,
    detectRange: 50,
    loseInterestRange: 95,
    attackRange: 30,
    preferredCombatDist: 16,
    telegraphDuration: 0.85,
    attackCooldown: 2.35,
    retreatAttackCooldown: 3.4,
    projectileDamage: 14,
    projectileSpeed: 50,
    projectileLifetime: 3.2,
    projectileHitRadius: 1.35,
    projectileKnockback: 10,
    hurtFlashDuration: 0.12,
    knockbackDrag: 5.5,
    defeatShake: 0.42,
    hitstopOnKillMs: 65,
    spawnGroupSize: 3,
  },

  cameraShake: {
    maxOffset: 0.48,
    decayRate: 3.6,
  },
} as const;
