export type PowerDimension =
  | 'space-flight'
  | 'space-dash'
  | 'space-teleport'
  | 'time'
  | 'phase';

export interface HeroPowerSpec {
  id: string;
  name: string;
  dimension: PowerDimension;
  energyCost: number;
  cooldownSec: number;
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
        energyCost: 0,
        cooldownSec: 0,
        summary: 'Sustained six-axis flight with supersonic boost cruise.',
      },
      {
        id: 'fold-dash',
        name: 'Fold Dash',
        dimension: 'space-dash',
        energyCost: 14,
        cooldownSec: 1.2,
        summary: 'Instant momentum surge forward (scheduled for powers stage).',
      },
      {
        id: 'blink-step',
        name: 'Blink Step',
        dimension: 'space-teleport',
        energyCost: 22,
        cooldownSec: 3.0,
        summary: 'Short-range spatial teleport (scheduled for powers stage).',
      },
      {
        id: 'chrono-slip',
        name: 'Chrono Slip',
        dimension: 'time',
        energyCost: 30,
        cooldownSec: 6.0,
        summary: 'Slow time or rewind 5 seconds (scheduled for powers stage).',
      },
      {
        id: 'rift-phase',
        name: 'Rift Phase',
        dimension: 'phase',
        energyCost: 25,
        cooldownSec: 4.5,
        summary: 'Shift into the parallel echo world (scheduled for powers stage).',
      },
    ],
  },
];

export const ACTIVE_STAGE_HERO: HeroSpec = HERO_ROSTER[0];
