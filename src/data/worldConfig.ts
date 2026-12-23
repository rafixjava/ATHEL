export interface RegionSite {
  id: string;
  name: string;
  kind: 'capital' | 'town' | 'mountains' | 'forest' | 'coast' | 'river';
  x: number;
  z: number;
  radius: number;
  targetElevation?: number;
}

export const WORLD_CONFIG = {
  /** Fixed world generation seed for deterministic 500x500 km terrain. */
  seed: 20261223,
  /** Country-scale playable map: 500 km x 500 km in game meters. */
  worldSize: 500_000,
  halfWorldSize: 250_000,
  playableLimit: 246_000,
  /** Sea level in world meters. */
  seaLevel: 0,
  /** Shift floating scene origin when local player exceeds this radius (m). */
  originShiftThreshold: 2048,
  /** Quadtree root tile size (m). 3x3 grid covers 49.152 km around player. */
  rootChunkSize: 16_384,
  /** Minimum leaf chunk size (m) at LOD level 6. */
  minChunkSize: 256,
  /** Quadtree max subdivision depth: 16384 / 2^6 = 256 m. */
  maxLodDepth: 6,
  /** Terrain grid subdivisions per chunk side (balances detail & 60 FPS). */
  chunkSegments: 20,
  /** Max new chunk meshes constructed per frame during fast flight. */
  maxChunkBuildsPerFrame: 6,
  /** Initial spawn coordinates on the scenic ridge overlooking bay & valley. */
  spawnX: 0,
  spawnZ: 0,
  /** Initial camera facing yaw (radians, 0 looks along -Z toward valley/peaks). */
  spawnYaw: 0.25,
} as const;

export const REGION_SITES: RegionSite[] = [
  {
    id: 'solis-prime',
    name: 'Solis Prime Plateau',
    kind: 'capital',
    x: 4200,
    z: -6800,
    radius: 3200,
    targetElevation: 38,
  },
  {
    id: 'harrowbend',
    name: 'Harrowbend',
    kind: 'town',
    x: -5400,
    z: -3200,
    radius: 1400,
    targetElevation: 24,
  },
  {
    id: 'cinderbrook',
    name: 'Cinderbrook',
    kind: 'town',
    x: 11200,
    z: 8600,
    radius: 1500,
    targetElevation: 30,
  },
  {
    id: 'northgate',
    name: 'Northgate Hold',
    kind: 'town',
    x: -14500,
    z: -32000,
    radius: 1700,
    targetElevation: 95,
  },
  {
    id: 'crown-spine',
    name: 'Ironcrown Peaks',
    kind: 'mountains',
    x: 18000,
    z: -48000,
    radius: 42000,
  },
  {
    id: 'verdant-reach',
    name: 'Verdant Reach',
    kind: 'forest',
    x: -9500,
    z: -11500,
    radius: 18000,
  },
  {
    id: 'azure-bay',
    name: 'Cobalt Bay',
    kind: 'coast',
    x: -2400,
    z: 2200,
    radius: 6500,
  },
];
