/**
 * Single deterministic configuration source for Solis Prime (the capital city)
 * near spawn: grid geometry, LOD thresholds, traffic/pedestrian counts,
 * architectural palettes (normal + mirrored Echo Realm), and landmarks.
 */
export const CITY_CONFIG = {
  seed: 804177,
  name: 'Solis Prime',
  centerX: -180,
  centerZ: -720,
  /** Exact flattened terrace height from terrainMath.ts. */
  groundY: 42.0,
  roadY: 42.06,
  sidewalkY: 42.32,
  sidewalkWidth: 5.5,
  /** 7x7 city blocks separated by wide hero-scale boulevards. */
  gridCols: 7,
  gridRows: 7,
  blockSize: 82,
  roadWidth: 20,
  /** Derived cell pitch = blockSize + roadWidth = 102 m. */
  cellPitch: 102,
  /** Half width/depth of the full paved grid footprint (~367 m). */
  halfSpan: (7 * 102 + 20) * 0.5,

  /** Streaming & LOD distances from player to city chunk center. */
  lod0Distance: 1150,
  lod1Distance: 4600,
  activeTrafficDistance: 1050,

  /** Instanced ambient life counts (kept lean for rock-solid 60 FPS). */
  vehicleCount: 56,
  pedestrianCount: 108,
  streetLightSpacing: 42,

  /** Collision radii for player hero. */
  playerRadius: 0.65,
  playerHeight: 1.9,

  /** Landmark block coordinates (col, row) inside the 7x7 grid. */
  landmarks: {
    spire: { col: 3, row: 3, name: 'Aethel Spire', height: 210 },
    arch: { col: 3, row: 6, name: 'Solaris Gate', height: 58 },
    rotunda: { col: 1, row: 3, name: 'Council Rotunda', height: 48 },
    observatory: { col: 5, row: 1, name: 'Astral Observatory', height: 128 },
  },

  /** Color palettes for smooth morphing between normal world and mirrored Phase Realm. */
  normalPalette: {
    road: 0x323740,
    sidewalk: 0x9aa2ac,
    glassTint: 0xffffff,
    emissive: 0xffe4b3,
    emissiveIntensity: 0.14,
    beacon: 0x38bdf8,
    streetLight: 0xffd27a,
    landmarkTrim: 0xdbe6f2,
  },
  phasePalette: {
    road: 0x1b1530,
    sidewalk: 0x3a2e5c,
    glassTint: 0x8f74ff,
    emissive: 0x9d7bff,
    emissiveIntensity: 0.95,
    beacon: 0xe879f9,
    streetLight: 0xa78bfa,
    landmarkTrim: 0x67e8f9,
  },
} as const;

export interface CityColliderBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  label?: string;
}

/** Convenience world-space bounds check for keeping terrain trees/rocks off city streets. */
export function isInsideCityBounds(worldX: number, worldZ: number, margin = 24): boolean {
  return (
    Math.abs(worldX - CITY_CONFIG.centerX) <= CITY_CONFIG.halfSpan + margin &&
    Math.abs(worldZ - CITY_CONFIG.centerZ) <= CITY_CONFIG.halfSpan + margin
  );
}
