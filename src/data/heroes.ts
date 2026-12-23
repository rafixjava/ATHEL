import { POWERS_CONFIG } from './powersConfig';

export type PowerDimension =
  | 'space-flight'
  | 'space-dash'
  | 'time-slow'
  | 'time-rewind'
  | 'phase'
  | 'echo'
  | 'gravity'
  | 'probability';

export type PowerIconId = 'wind' | 'dash' | 'clock' | 'rewind' | 'phase' | 'echo' | 'gravity' | 'probability';

export interface HeroMeleeStepSpec {
  name: string;
  damage: number;
  energyCost: number;
  duration: number;
  hitTime: number;
  knockback: number;
  hitstopMs: number;
  shake: number;
  slashRadius: number;
  slashColor: number;
}

export interface HeroPowerSpec {
  id: string;
  name: string;
  dimension: PowerDimension;
  icon: PowerIconId;
  keyLabel: string;
  energyCost: number;
  cooldownSec: number;
  durationSec?: number;
  implemented: boolean;
  summary: string;
}

export interface HeroProportions {
  overallScale: number;
  torsoWidth: number;
  shoulderWidth: number;
  limbThickness: number;
  backStyle: 'cape' | 'thrusters' | 'scarf';
  helmetStyle: 'crest' | 'juggernaut' | 'assassin';
}

export interface HeroMovementTuning {
  speedScale: number;
  flightScale: number;
  accelScale: number;
  turnScale: number;
  lungeScale: number;
}

export interface HeroSpec {
  id: 'meridian' | 'bastion' | 'vesper';
  hotkey: string;
  codename: string;
  realName: string;
  role: string;
  title: string;
  signatureDimension: 'echo' | 'gravity' | 'probability';
  colors: {
    suitPrimary: number;
    suitSecondary: number;
    armorMetal: number;
    cape: number;
    accentEmissive: number;
  };
  proportions: HeroProportions;
  movement: HeroMovementTuning;
  stats: {
    maxHealth: number;
    maxEnergy: number;
    energyRegenPerSec: number;
  };
  meleeCombo: HeroMeleeStepSpec[];
  powers: HeroPowerSpec[];
}

function makeSharedDimensionalPowers(): HeroPowerSpec[] {
  return [
    {
      id: 'time-slow',
      name: 'Slow Time',
      dimension: 'time-slow',
      icon: 'clock',
      keyLabel: POWERS_CONFIG.timeSlow.keyLabel,
      energyCost: POWERS_CONFIG.timeSlow.energyCost,
      cooldownSec: POWERS_CONFIG.timeSlow.cooldownSec,
      durationSec: POWERS_CONFIG.timeSlow.durationSec,
      implemented: true,
      summary: 'Slows enemies and projectiles while staying near normal speed.',
    },
    {
      id: 'time-rewind',
      name: 'Rewind',
      dimension: 'time-rewind',
      icon: 'rewind',
      keyLabel: POWERS_CONFIG.rewind.keyLabel,
      energyCost: POWERS_CONFIG.rewind.energyCost,
      cooldownSec: POWERS_CONFIG.rewind.cooldownSec,
      implemented: true,
      summary: 'Restores the last 5 seconds of positions, velocities, health, and enemies.',
    },
    {
      id: 'rift-phase',
      name: 'Phase Shift',
      dimension: 'phase',
      icon: 'phase',
      keyLabel: POWERS_CONFIG.phaseShift.keyLabel,
      energyCost: POWERS_CONFIG.phaseShift.energyCost,
      cooldownSec: POWERS_CONFIG.phaseShift.cooldownSec,
      implemented: true,
      summary: 'Shifts between the normal world and the parallel Echo Realm with shortcut rifts.',
    },
  ];
}

export const HERO_ROSTER: HeroSpec[] = [
  {
    id: 'meridian',
    hotkey: 'F1',
    codename: 'Meridian',
    realName: 'Kael Vance',
    role: 'Horizon Strider',
    title: 'Balanced · Echo Timeline',
    signatureDimension: 'echo',
    colors: {
      suitPrimary: 0x162436,
      suitSecondary: 0x243a54,
      armorMetal: 0xc9d4e2,
      cape: 0xa82d38,
      accentEmissive: 0x4fd2ff,
    },
    proportions: {
      overallScale: 1.0,
      torsoWidth: 1.0,
      shoulderWidth: 1.0,
      limbThickness: 1.0,
      backStyle: 'cape',
      helmetStyle: 'crest',
    },
    movement: {
      speedScale: 1.0,
      flightScale: 1.0,
      accelScale: 1.0,
      turnScale: 1.0,
      lungeScale: 1.0,
    },
    stats: {
      maxHealth: 100,
      maxEnergy: 100,
      energyRegenPerSec: 18,
    },
    meleeCombo: [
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
    powers: [
      ...makeSharedDimensionalPowers(),
      {
        id: 'echo-copy',
        name: 'Echo',
        dimension: 'echo',
        icon: 'echo',
        keyLabel: POWERS_CONFIG.signatureKeyLabel,
        energyCost: POWERS_CONFIG.echo.energyCost,
        cooldownSec: POWERS_CONFIG.echo.cooldownSec,
        durationSec: POWERS_CONFIG.echo.activeDurationSec,
        implemented: true,
        summary: 'Spawns an alternate-timeline copy that repeats Meridian’s last 3 seconds of attacks.',
      },
    ],
  },
  {
    id: 'bastion',
    hotkey: 'F2',
    codename: 'Bastion',
    realName: 'Tarek Oren',
    role: 'Heavy Vanguard',
    title: 'Tank · Gravity Control',
    signatureDimension: 'gravity',
    colors: {
      suitPrimary: 0x222730,
      suitSecondary: 0x3b4452,
      armorMetal: 0x7d8898,
      cape: 0x475569,
      accentEmissive: 0xf59e0b,
    },
    proportions: {
      overallScale: 1.15,
      torsoWidth: 1.32,
      shoulderWidth: 1.28,
      limbThickness: 1.28,
      backStyle: 'thrusters',
      helmetStyle: 'juggernaut',
    },
    movement: {
      speedScale: 0.84,
      flightScale: 0.88,
      accelScale: 0.72,
      turnScale: 0.78,
      lungeScale: 0.85,
    },
    stats: {
      maxHealth: 165,
      maxEnergy: 100,
      energyRegenPerSec: 15,
    },
    meleeCombo: [
      {
        name: 'Iron Jab',
        damage: 26,
        energyCost: 0,
        duration: 0.39,
        hitTime: 0.14,
        knockback: 22,
        hitstopMs: 48,
        shake: 0.30,
        slashRadius: 2.7,
        slashColor: 0xfbbf24,
      },
      {
        name: 'Bastion Cleave',
        damage: 38,
        energyCost: 0,
        duration: 0.42,
        hitTime: 0.16,
        knockback: 30,
        hitstopMs: 62,
        shake: 0.42,
        slashRadius: 3.1,
        slashColor: 0xf59e0b,
      },
      {
        name: 'Seismic Hammer',
        damage: 60,
        energyCost: 10,
        duration: 0.56,
        hitTime: 0.21,
        knockback: 46,
        hitstopMs: 92,
        shake: 0.72,
        slashRadius: 4.1,
        slashColor: 0xf97316,
      },
    ],
    powers: [
      ...makeSharedDimensionalPowers(),
      {
        id: 'gravity-bend',
        name: 'Gravity',
        dimension: 'gravity',
        icon: 'gravity',
        keyLabel: POWERS_CONFIG.signatureKeyLabel,
        energyCost: POWERS_CONFIG.gravity.energyCost,
        cooldownSec: POWERS_CONFIG.gravity.cooldownSec,
        implemented: true,
        summary: 'Bends local gravity to Pull, Lift, and Slam nearby enemies.',
      },
    ],
  },
  {
    id: 'vesper',
    hotkey: 'F3',
    codename: 'Vesper',
    realName: 'Nyx Sato',
    role: 'Phase Assassin',
    title: 'Fast & Fragile · Probability',
    signatureDimension: 'probability',
    colors: {
      suitPrimary: 0x0f1621,
      suitSecondary: 0x261d3a,
      armorMetal: 0x64748b,
      cape: 0x0d9488,
      accentEmissive: 0x34d399,
    },
    proportions: {
      overallScale: 0.94,
      torsoWidth: 0.82,
      shoulderWidth: 0.88,
      limbThickness: 0.80,
      backStyle: 'scarf',
      helmetStyle: 'assassin',
    },
    movement: {
      speedScale: 1.24,
      flightScale: 1.18,
      accelScale: 1.38,
      turnScale: 1.35,
      lungeScale: 1.38,
    },
    stats: {
      maxHealth: 75,
      maxEnergy: 120,
      energyRegenPerSec: 24,
    },
    meleeCombo: [
      {
        name: 'Twin Fang',
        damage: 16,
        energyCost: 0,
        duration: 0.22,
        hitTime: 0.06,
        knockback: 10,
        hitstopMs: 24,
        shake: 0.14,
        slashRadius: 2.3,
        slashColor: 0x34d399,
      },
      {
        name: 'Cross Razor',
        damage: 22,
        energyCost: 0,
        duration: 0.23,
        hitTime: 0.07,
        knockback: 14,
        hitstopMs: 30,
        shake: 0.18,
        slashRadius: 2.5,
        slashColor: 0x6ee7b7,
      },
      {
        name: 'Quantum Rend',
        damage: 38,
        energyCost: 6,
        duration: 0.31,
        hitTime: 0.09,
        knockback: 26,
        hitstopMs: 52,
        shake: 0.36,
        slashRadius: 3.1,
        slashColor: 0xa7f3d0,
      },
    ],
    powers: [
      ...makeSharedDimensionalPowers(),
      {
        id: 'probability-collapse',
        name: 'Probability',
        dimension: 'probability',
        icon: 'probability',
        keyLabel: POWERS_CONFIG.signatureKeyLabel,
        energyCost: POWERS_CONFIG.probability.energyCost,
        cooldownSec: POWERS_CONFIG.probability.cooldownSec,
        durationSec: POWERS_CONFIG.probability.durationSec,
        implemented: true,
        summary: 'Marks 3 possible positions and collapses Vesper into the chosen one.',
      },
    ],
  },
];

export const ACTIVE_STAGE_HERO: HeroSpec = HERO_ROSTER[0];
