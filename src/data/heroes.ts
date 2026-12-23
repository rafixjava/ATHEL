import { POWERS_CONFIG } from './powersConfig';

export type PowerDimension =
  | 'space-flight'
  | 'space-dash'
  | 'space-teleport'
  | 'time-slow'
  | 'time-rewind'
  | 'phase';

export type PowerIconId = 'wind' | 'dash' | 'blink' | 'clock' | 'rewind' | 'phase';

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

export interface HeroSpec {
  id: string;
  codename: string;
  realName: string;
  title: string;
  colors: {
    suitPrimary: number;
    suitSecondary: number;
    armorMetal: number;
    cape: number;
    accentEmissive: number;
  };
  stats: {
    maxHealth: number;
    maxEnergy: number;
  };
  powers: HeroPowerSpec[];
}

export const HERO_ROSTER: HeroSpec[] = [
  {
    id: 'meridian',
    codename: 'Meridian',
    realName: 'Kael Vance',
    title: 'Horizon Strider',
    colors: {
      suitPrimary: 0x162436,
      suitSecondary: 0x243a54,
      armorMetal: 0xc9d4e2,
      cape: 0xa82d38,
      accentEmissive: 0x4fd2ff,
    },
    stats: {
      maxHealth: 100,
      maxEnergy: 100,
    },
    powers: [
      {
        id: 'vector-flight',
        name: 'Vector Flight',
        dimension: 'space-flight',
        icon: 'wind',
        keyLabel: 'F',
        energyCost: 0,
        cooldownSec: 0,
        implemented: true,
        summary: 'Sustained six-axis flight with supersonic boost cruise.',
      },
      {
        id: 'fold-dash',
        name: 'Fold Dash',
        dimension: 'space-dash',
        icon: 'dash',
        keyLabel: 'Q',
        energyCost: 12,
        cooldownSec: 0.52,
        implemented: true,
        summary: 'Quick evasive dash with brief invulnerability.',
      },
      {
        id: 'blink-step',
        name: 'Blink Step',
        dimension: 'space-teleport',
        icon: 'blink',
        keyLabel: '—',
        energyCost: 22,
        cooldownSec: 3.0,
        implemented: false,
        summary: 'Short-range spatial teleport (future stage).',
      },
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
        summary: 'Slows enemies and projectiles while Meridian stays near normal speed.',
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
    ],
  },
];

export const ACTIVE_STAGE_HERO: HeroSpec = HERO_ROSTER[0];
