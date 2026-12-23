/**
 * Data-driven story missions, checkpoints, objectives, and dialogue for Aethel Stage 5.
 * Adding another mission only requires appending a MissionSpec entry to MISSIONS.
 */

export interface DialogueLine {
  speaker: string;
  role: string;
  color: string;
  text: string;
}

export type MissionStepKind =
  | 'reach'
  | 'defeat-enemies'
  | 'phase-shift'
  | 'rescue-beacons'
  | 'defeat-boss';

export interface MissionCheckpoint {
  x: number;
  y: number;
  z: number;
  realm: 'normal' | 'phase';
  label: string;
}

export interface MissionStepSpec {
  id: string;
  kind: MissionStepKind;
  objective: string;
  hint?: string;
  /** World target coordinate shown on minimap, world map, and 3D light beacon. */
  targetX: number;
  targetY: number;
  targetZ: number;
  /** Arrival radius for 'reach' / 'rescue-beacons' steps. */
  radius?: number;
  /** Required realm ('normal' | 'phase') for phase-shift or rescue steps. */
  requiredRealm?: 'normal' | 'phase';
  /** Enemy spawns triggered when this step begins. */
  spawnWave?: {
    kind: 'drone' | 'wraith' | 'boss';
    realm: 'normal' | 'phase';
    count: number;
    offsetX: number;
    offsetZ: number;
  };
  /** Multiple rescue coordinates for 'rescue-beacons'. */
  rescueCoords?: Array<{ x: number; y: number; z: number; label: string }>;
  /** Dialogue triggered when entering this step. */
  dialogue?: DialogueLine[];
  /** Optional checkpoint saved when this step starts. */
  checkpoint?: MissionCheckpoint;
}

export interface MissionSpec {
  id: 'm1-siege' | 'm2-echo-rescue' | 'm3-sovereign';
  number: number;
  title: string;
  subtitle: string;
  accentHex: string;
  startX: number;
  startY: number;
  startZ: number;
  startRadius: number;
  locationName: string;
  recommendedHero?: 'meridian' | 'bastion' | 'vesper';
  introDialogue: DialogueLine[];
  outroDialogue: DialogueLine[];
  steps: MissionStepSpec[];
}

// Anchored directly to Solis Prime landmarks (centerX: -180, centerZ: -720, groundY: 42.32)
export const MISSIONS: MissionSpec[] = [
  {
    id: 'm1-siege',
    number: 1,
    title: 'Siege of Solaris Gate',
    subtitle: 'Attack on the Capital',
    accentHex: '#38bdf8',
    startX: -180,
    startY: 42.4,
    startZ: -440,
    startRadius: 28,
    locationName: 'Solaris Gate',
    recommendedHero: 'bastion',
    introDialogue: [
      {
        speaker: 'Director Vance',
        role: 'Aethel Command',
        color: '#93c5fd',
        text: 'Striker drones breached the southern perimeter! Intercept them at Solaris Gate before they reach the avenue.',
      },
      {
        speaker: 'Meridian',
        role: 'Horizon Strider',
        color: '#4fd2ff',
        text: 'We see the smoke column ahead. Moving in now—stay sharp around the skyline.',
      },
    ],
    outroDialogue: [
      {
        speaker: 'Bastion',
        role: 'Heavy Vanguard',
        color: '#f59e0b',
        text: 'Plaza is clear. Those drones were probing for something deeper beneath the Spire.',
      },
      {
        speaker: 'Director Vance',
        role: 'Aethel Command',
        color: '#93c5fd',
        text: 'Head west to the Council Rotunda when ready. Our sensors just lost half a rescue crew into the Echo Realm.',
      },
    ],
    steps: [
      {
        id: 'm1-reach-gate',
        kind: 'reach',
        objective: 'Fly or run to Solaris Gate',
        hint: 'Follow the cyan beacon column south of Aethel Spire',
        targetX: -180,
        targetY: 44,
        targetZ: -475,
        radius: 38,
        checkpoint: {
          x: -180,
          y: 44,
          z: -410,
          realm: 'normal',
          label: 'South Causeway',
        },
      },
      {
        id: 'm1-wave-1',
        kind: 'defeat-enemies',
        objective: 'Clear the Aegis Striker vanguard',
        hint: 'Use LMB melee, RMB/E charged blasts, or Q to dodge red shots',
        targetX: -180,
        targetY: 50,
        targetZ: -520,
        spawnWave: {
          kind: 'drone',
          realm: 'normal',
          count: 4,
          offsetX: 0,
          offsetZ: -35,
        },
        dialogue: [
          {
            speaker: 'Meridian',
            role: 'Horizon Strider',
            color: '#4fd2ff',
            text: 'Four Strikers locking onto traffic! Watch their red charge flash and shut them down.',
          },
        ],
      },
      {
        id: 'm1-reach-spire',
        kind: 'reach',
        objective: 'Advance to Aethel Spire Plaza',
        hint: 'Pass under Solaris Gate and head straight north',
        targetX: -180,
        targetY: 44,
        targetZ: -660,
        radius: 42,
        checkpoint: {
          x: -180,
          y: 46,
          z: -560,
          realm: 'normal',
          label: 'Solaris Avenue',
        },
      },
      {
        id: 'm1-wave-2',
        kind: 'defeat-enemies',
        objective: 'Defend Aethel Spire from the second wave',
        hint: 'Try Slow Time (1) or Bastion’s Gravity Slam (F2 → 4)',
        targetX: -180,
        targetY: 58,
        targetZ: -720,
        spawnWave: {
          kind: 'drone',
          realm: 'normal',
          count: 5,
          offsetX: 0,
          offsetZ: -20,
        },
        dialogue: [
          {
            speaker: 'Director Vance',
            role: 'Aethel Command',
            color: '#93c5fd',
            text: 'Checkpoint secured! Five more incoming around the Spire crown. Clear the airspace!',
          },
        ],
      },
    ],
  },

  {
    id: 'm2-echo-rescue',
    number: 2,
    title: 'Echoes in the Rotunda',
    subtitle: 'Phase Shift Rescue',
    accentHex: '#c084fc',
    startX: -384,
    startY: 42.4,
    startZ: -670,
    startRadius: 34,
    locationName: 'Council Rotunda',
    recommendedHero: 'vesper',
    introDialogue: [
      {
        speaker: 'Vesper',
        role: 'Phase Assassin',
        color: '#34d399',
        text: 'A dimensional tear swallowed three council engineers inside the Rotunda plaza. We can’t reach them in normal space.',
      },
      {
        speaker: 'Director Vance',
        role: 'Aethel Command',
        color: '#93c5fd',
        text: 'Shift into the Echo Realm with 3, clear the Wraiths, and pull their stasis beacons back before the tear closes.',
      },
    ],
    outroDialogue: [
      {
        speaker: 'Dr. Sera Lin',
        role: 'Lead Engineer',
        color: '#e9d5ff',
        text: 'All three of us made it through intact! Whatever triggered the tear is perched atop the Astral Observatory.',
      },
      {
        speaker: 'Director Vance',
        role: 'Aethel Command',
        color: '#93c5fd',
        text: 'The Sovereign himself has surfaced at the Observatory twin towers. Prepare all three heroes for extraction—and war.',
      },
    ],
    steps: [
      {
        id: 'm2-enter-phase',
        kind: 'phase-shift',
        objective: 'Shift into the Echo Realm',
        hint: 'Press 3 near Council Rotunda',
        targetX: -384,
        targetY: 46,
        targetZ: -720,
        requiredRealm: 'phase',
        checkpoint: {
          x: -384,
          y: 44,
          z: -665,
          realm: 'normal',
          label: 'Rotunda Steps',
        },
      },
      {
        id: 'm2-clear-wraiths',
        kind: 'defeat-enemies',
        objective: 'Eliminate the Echo Wraith wardens',
        hint: 'Stay in the Echo Realm (3) — Vesper’s Probability (F3 → 4) excels here',
        targetX: -384,
        targetY: 54,
        targetZ: -720,
        requiredRealm: 'phase',
        spawnWave: {
          kind: 'wraith',
          realm: 'phase',
          count: 4,
          offsetX: 0,
          offsetZ: 0,
        },
        dialogue: [
          {
            speaker: 'Vesper',
            role: 'Phase Assassin',
            color: '#34d399',
            text: 'Wraiths circling the dome! Cut them down so the rescue beacons unlock.',
          },
        ],
      },
      {
        id: 'm2-rescue',
        kind: 'rescue-beacons',
        objective: 'Rescue the 3 trapped citizen beacons in the Echo Realm',
        hint: 'Touch each glowing violet-cyan capsule around the Rotunda',
        targetX: -384,
        targetY: 46,
        targetZ: -720,
        requiredRealm: 'phase',
        radius: 9,
        checkpoint: {
          x: -384,
          y: 45,
          z: -680,
          realm: 'phase',
          label: 'Echo Rotunda',
        },
        rescueCoords: [
          { x: -350, y: 46, z: -720, label: 'East Colonade' },
          { x: -418, y: 46, z: -720, label: 'West Steps' },
          { x: -384, y: 63, z: -754, label: 'Upper Terrace' },
        ],
      },
      {
        id: 'm2-exit-phase',
        kind: 'phase-shift',
        objective: 'Return to the normal world to extract civilians',
        hint: 'Press 3 to phase back safely',
        targetX: -384,
        targetY: 46,
        targetZ: -720,
        requiredRealm: 'normal',
        dialogue: [
          {
            speaker: 'Dr. Sera Lin',
            role: 'Lead Engineer',
            color: '#e9d5ff',
            text: 'Tethers locked! Phase us back to normal Solis Prime—now!',
          },
        ],
      },
    ],
  },

  {
    id: 'm3-sovereign',
    number: 3,
    title: 'Crown of the Sovereign',
    subtitle: 'Time & Hero-Switch Boss',
    accentHex: '#f59e0b',
    startX: 24,
    startY: 44,
    startZ: -860,
    startRadius: 48,
    locationName: 'Astral Observatory',
    introDialogue: [
      {
        speaker: 'Kaelen-Zero',
        role: 'Chronos Sovereign',
        color: '#fbbf24',
        text: 'One city, three borrowed timelines. Let us see how quickly your fragile seconds unravel.',
      },
      {
        speaker: 'Meridian',
        role: 'Horizon Strider',
        color: '#4fd2ff',
        text: 'His golden shield bends time itself! Break it with Slow Time or Rewind, then tag-team him across all three heroes!',
      },
    ],
    outroDialogue: [
      {
        speaker: 'Kaelen-Zero',
        role: 'Chronos Sovereign',
        color: '#fbbf24',
        text: 'Impossible… your echoes moved between the ticks… Solis Prime stands… for now.',
      },
      {
        speaker: 'Director Vance',
        role: 'Aethel Command',
        color: '#93c5fd',
        text: 'The skyline is safe and the temporal rift is sealed. Free roam Solis Prime—you’ve earned the sky.',
      },
    ],
    steps: [
      {
        id: 'm3-reach-ob',
        kind: 'reach',
        objective: 'Fly to the Astral Observatory sky-plaza',
        hint: 'Look northeast for the twin towers & spinning orbital ring',
        targetX: 24,
        targetY: 96,
        targetZ: -924,
        radius: 68,
        checkpoint: {
          x: 24,
          y: 102,
          z: -890,
          realm: 'normal',
          label: 'Observatory Approach',
        },
      },
      {
        id: 'm3-boss',
        kind: 'defeat-boss',
        objective: 'Defeat Kaelen-Zero, Chronos Sovereign',
        hint: 'Phase 2: Break Temporal Shield with 1 (Slow Time) or 2 (Rewind). Phase 3: Switch heroes (F1–F3 / R) for Resonance burst!',
        targetX: 24,
        targetY: 118,
        targetZ: -924,
        spawnWave: {
          kind: 'boss',
          realm: 'normal',
          count: 1,
          offsetX: 0,
          offsetZ: -12,
        },
        dialogue: [
          {
            speaker: 'Bastion',
            role: 'Heavy Vanguard',
            color: '#f59e0b',
            text: 'Here he comes! Hit him hard—and watch for his golden Time Aegis!',
          },
        ],
      },
    ],
  },
];

export const TOTAL_MISSIONS = MISSIONS.length;
