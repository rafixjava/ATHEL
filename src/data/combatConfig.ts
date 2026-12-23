/**
 * Single configuration source for Stage 2 combat:
 * player health/energy, 3-hit melee combo, energy blast, dodge, lock-on,
 * Aegis drone AI, telegraph warnings, hit-stop, camera shake, and respawn.
 */
export const COMBAT_CONFIG = {
  player: {
    maxHealth: 100,
    maxEnergy: 100,
    energyRegenPerSec: 15,
    /** Delay after spending energy before regeneration resumes (s). */
    energyRegenDelay: 0.45,
    respawnDelaySec: 2.2,
    hurtFlashDuration: 0.22,
    hurtInvulnSec: 0.28,
    knockbackDrag: 9.0,
  },

  melee: {
    comboWindowSec: 0.85,
    comboResetDelaySec: 0.26,
    groundLungeSpeed: 15,
    flightLungeSpeed: 38,
    hitRadiusGround: 5.2,
    hitRadiusFlight: 6.8,
    minForwardDot: 0.15,
    steps: [
      {
        name: 'Cross Strike',
        damage: 18,
        energyCost: 0,
        duration: 0.34,
        hitTime: 0.11,
        knockback: 14,
        hitstopMs: 36,
        shake: 0.22,
        slashRadius: 2.1,
        slashColor: 0x4fd2ff,
      },
      {
        name: 'Arc Hook',
        damage: 24,
        energyCost: 0,
        duration: 0.36,
        hitTime: 0.12,
        knockback: 18,
        hitstopMs: 46,
        shake: 0.30,
        slashRadius: 2.4,
        slashColor: 0x74e3ff,
      },
      {
        name: 'Meridian Breaker',
        damage: 38,
        energyCost: 8,
        duration: 0.50,
        hitTime: 0.16,
        knockback: 30,
        hitstopMs: 74,
        shake: 0.52,
        slashRadius: 3.1,
        slashColor: 0xb0f2ff,
      },
    ],
  },

  blast: {
    damage: 22,
    energyCost: 16,
    cooldownSec: 0.42,
    animDuration: 0.24,
    speed: 118,
    lifetimeSec: 2.6,
    hitRadius: 1.85,
    knockback: 12,
    hitstopMs: 24,
    shake: 0.18,
    color: 0x4fd2ff,
  },

  dodge: {
    energyCost: 14,
    cooldownSec: 0.65,
    durationSec: 0.28,
    invulnSec: 0.34,
    groundSpeed: 34,
    flightSpeed: 135,
    shake: 0.14,
  },

  lockOn: {
    acquireRange: 62,
    breakRange: 78,
    /** Minimum cosine angle from camera forward to acquire soft lock. */
    minForwardDot: 0.45,
    /** Distance ahead of camera used when firing without lock-on. */
    freeAimRange: 120,
  },

  drone: {
    name: 'Aegis Striker',
    maxHealth: 85,
    /** Retreat AI triggers at or below this fraction of max health. */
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
    /** Clear visual + audio warning before every shot so players can dodge. */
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
