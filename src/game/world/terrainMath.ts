import { REGION_SITES, WORLD_CONFIG } from '../../data/worldConfig';
import { fbm2D, gradientNoise2D, ridged2D } from './noise';

export type BiomeId =
  | 'ocean'
  | 'beach'
  | 'riverbed'
  | 'plains'
  | 'forest'
  | 'foothills'
  | 'alpine'
  | 'snow'
  | 'plateau';

const SEED = WORLD_CONFIG.seed;
const HALF_WORLD = WORLD_CONFIG.halfWorldSize;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Signed distance factor to the country's meandering coastline.
 * Returns positive over interior land, negative out at sea.
 */
function continentMask(x: number, z: number): number {
  const nx = x / HALF_WORLD;
  const nz = z / HALF_WORLD;
  const radial = Math.hypot(nx * 1.04, nz * 1.08);
  const coastWarp =
    fbm2D(x * 0.000011, z * 0.000011, SEED + 17, 3) * 0.28 +
    fbm2D(x * 0.000038, z * 0.000038, SEED + 43, 2) * 0.09;
  const outerLand = smoothstep(0.92, 0.56, radial + coastWarp);

  // Scenic local bay south-west of spawn so the opening vista showcases coastline.
  const bayDx = (x - -2600) / 5200;
  const bayDz = (z - 2500) / 4400;
  const bayDist = Math.hypot(bayDx, bayDz) + gradientNoise2D(x * 0.00035, z * 0.00035, SEED + 99) * 0.22;
  const localBay = smoothstep(0.62, 1.12, bayDist);

  return Math.min(outerLand, localBay);
}

/**
 * Evaluates a winding river valley factor in [0, 1] where 1 is the center of the river channel.
 */
export function getRiverFactor(x: number, z: number): number {
  const meander =
    Math.sin(z * 0.00018 + 0.4) * 3200 +
    fbm2D(x * 0.00004, z * 0.000075, SEED + 311, 2) * 2600;
  const mainChannelX = 1150 + meander + z * 0.14;
  const distMain = Math.abs(x - mainChannelX);
  const riverWidth = 220 + smoothstep(-25000, 18000, z) * 190;
  const mainFactor = 1 - smoothstep(riverWidth * 0.35, riverWidth * 2.1, distMain);

  // Secondary alpine tributary curving from the northeast peaks
  const tribWarp = fbm2D(x * 0.00006, z * 0.00006, SEED + 503, 2) * 1400;
  const distTrib = Math.abs(z - (-9000 - x * 0.28 + tribWarp));
  const tribActive = smoothstep(0, 6000, x - 1200);
  const tribFactor = (1 - smoothstep(90, 680, distTrib)) * tribActive;

  return Math.max(mainFactor, tribFactor * 0.85);
}

/**
 * Returns true world elevation in meters at (x, z) across the 500x500 km country.
 * Guaranteed deterministic and allocation-free.
 */
export function getTerrainHeight(x: number, z: number, detailLevel: 'full' | 'coarse' = 'full'): number {
  const land = continentMask(x, z);

  // Continental low-frequency relief
  const broad = fbm2D(x * 0.000042, z * 0.000042, SEED + 101, detailLevel === 'full' ? 4 : 3);
  const rolling = fbm2D(x * 0.00022, z * 0.00022, SEED + 211, detailLevel === 'full' ? 4 : 2);
  const micro =
    detailLevel === 'full'
      ? fbm2D(x * 0.0014, z * 0.0014, SEED + 307, 2) * 10
      : 0;

  // Dramatic mountain spine sweeping north and far east
  const ridgeMaskNoise = fbm2D(x * 0.000028, z * 0.000028, SEED + 613, 2);
  const northAlpine = smoothstep(-2500, -28000, z + Math.sin(x * 0.00009) * 8000);
  const eastRange = smoothstep(6500, 32000, x + ridgeMaskNoise * 9000);
  const mountainEnvelope = clamp01(Math.max(northAlpine * 0.95, eastRange * 0.82, smoothstep(0.18, 0.56, ridgeMaskNoise) * 0.78));

  const ridge = ridged2D(x * 0.00014, z * 0.00014, SEED + 733, detailLevel === 'full' ? 4 : 2);
  const mountainHeight = mountainEnvelope * (180 + ridge * 1350);

  // Base landmass elevation (always slopes beneath sea level near coast)
  let h =
    -95 +
    land * 132 +
    land * (broad * 68 + rolling * 36 + micro) +
    Math.pow(land, 1.35) * mountainHeight;

  // Ensure the spawn overlook ridge around (0, 0) is elevated, walkable, and scenic
  const spawnDist = Math.hypot(x - WORLD_CONFIG.spawnX, z - WORLD_CONFIG.spawnZ);
  if (spawnDist < 900) {
    const t = 1 - smoothstep(140, 900, spawnDist);
    h = lerp(h, 52 + rolling * 8 + micro * 0.25, t * 0.92);
  }

  // Smooth terraces for planned capital city and towns
  for (let i = 0; i < REGION_SITES.length; i++) {
    const site = REGION_SITES[i];
    if (site.targetElevation === undefined) continue;
    const d = Math.hypot(x - site.x, z - site.z);
    if (site.kind === 'capital') {
      // Perfectly flat urban grid core so roads, plazas, and towers sit completely flush
      if (d < site.radius * 1.48) {
        const blend = 1 - smoothstep(site.radius * 0.78, site.radius * 1.48, d);
        h = lerp(h, site.targetElevation, blend);
      }
    } else if (d < site.radius * 1.45) {
      const blend = 1 - smoothstep(site.radius * 0.55, site.radius * 1.45, d);
      h = lerp(h, site.targetElevation + rolling * 4, blend * 0.88);
    }
  }

  // Carve winding river valleys slightly below sea level so ocean plane fills them naturally
  const river = getRiverFactor(x, z);
  if (river > 0.001 && h > -16) {
    const riverDepth = lerp(h, -6.5, smoothstep(0.18, 0.82, river));
    h = lerp(h, riverDepth, smoothstep(0.0, 0.9, land));
  }

  // Gently clamp abyss floor and peaks
  return Math.max(-110, Math.min(1850, h));
}

/** Approximate terrain surface normal using central finite differences. */
export function getTerrainSlope(x: number, z: number, step = 12): number {
  const hx1 = getTerrainHeight(x + step, z, 'coarse');
  const hx0 = getTerrainHeight(x - step, z, 'coarse');
  const hz1 = getTerrainHeight(x, z + step, 'coarse');
  const hz0 = getTerrainHeight(x, z - step, 'coarse');
  const dx = (hx1 - hx0) / (2 * step);
  const dz = (hz1 - hz0) / (2 * step);
  const ny = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
  return 1 - ny; // 0 = flat, closer to 1 = vertical cliff
}

export function getMoistureAt(x: number, z: number): number {
  return clamp01(0.52 + fbm2D(x * 0.00009, z * 0.00009, SEED + 919, 3) * 0.65);
}

export function getBiomeAt(x: number, z: number, height: number, slope: number): BiomeId {
  if (height < -1.5) return 'ocean';
  if (height < 4.5) return 'beach';
  if (height > 880) return 'snow';
  if (height > 440 || slope > 0.34) return 'alpine';
  if (height > 195) return 'foothills';

  // Capital plateau tint
  const cap = REGION_SITES[0];
  if (Math.hypot(x - cap.x, z - cap.z) < cap.radius * 0.72) {
    return 'plateau';
  }

  const moisture = getMoistureAt(x, z);
  if (moisture > 0.56 && slope < 0.24) return 'forest';
  return 'plains';
}

/**
 * Computes realistic linear/sRGB surface vertex color blended across elevation, slope,
 * and moisture so close and far LOD rings feel cohesive and photographic.
 */
export function writeSurfaceColor(
  out: [number, number, number],
  x: number,
  z: number,
  height: number,
  slope: number,
  moisture: number,
): void {
  // Subtle macro variation breaks up large terrain expanses
  const patch = gradientNoise2D(x * 0.0009, z * 0.0009, SEED + 1231) * 0.05;

  let r = 0.24;
  let g = 0.36;
  let b = 0.19;

  if (height < 0) {
    // Seabed / shallow turquoise-slate shelf
    const depthT = clamp01(-height / 28);
    r = lerp(0.56, 0.09, depthT);
    g = lerp(0.54, 0.19, depthT);
    b = lerp(0.41, 0.24, depthT);
  } else if (height < 6) {
    // Coastal sand transitioning to warm dune grass
    const t = smoothstep(0.5, 6, height);
    r = lerp(0.68, 0.33, t);
    g = lerp(0.62, 0.42, t);
    b = lerp(0.47, 0.22, t);
  } else {
    // Grasslands & deep pine forest lowlands
    const forestT = smoothstep(0.46, 0.72, moisture);
    r = lerp(0.30, 0.14, forestT) + patch * 0.6;
    g = lerp(0.43, 0.27, forestT) + patch * 0.8;
    b = lerp(0.20, 0.15, forestT) + patch * 0.3;

    // Capital plateau subtle pale stone/urban-cleared meadow hint
    const cap = REGION_SITES[0];
    const capD = Math.hypot(x - cap.x, z - cap.z);
    if (capD < cap.radius) {
      const capT = 1 - smoothstep(cap.radius * 0.45, cap.radius, capD);
      r = lerp(r, 0.44, capT * 0.75);
      g = lerp(g, 0.45, capT * 0.75);
      b = lerp(b, 0.43, capT * 0.75);
    }

    // Dry golden-brown alpine tundra transition
    const tundraT = smoothstep(185, 420, height);
    r = lerp(r, 0.39, tundraT);
    g = lerp(g, 0.38, tundraT);
    b = lerp(b, 0.27, tundraT);

    // Granite rock on steep slopes and high peaks
    const rockSlopeT = smoothstep(0.16, 0.36, slope);
    const rockAltT = smoothstep(420, 680, height);
    const rockT = Math.max(rockSlopeT, rockAltT);
    const strata = Math.sin(height * 0.18 + patch * 12) * 0.03;
    r = lerp(r, 0.36 + strata, rockT);
    g = lerp(g, 0.37 + strata, rockT);
    b = lerp(b, 0.39 + strata, rockT);

    // Crisp alpine snow cap avoiding sheer vertical cliffs
    const snowAltT = smoothstep(720, 1080, height);
    const snowHold = 1 - smoothstep(0.28, 0.48, slope);
    const snowT = snowAltT * snowHold;
    r = lerp(r, 0.86, snowT);
    g = lerp(g, 0.89, snowT);
    b = lerp(b, 0.93, snowT);
  }

  out[0] = clamp01(r);
  out[1] = clamp01(g);
  out[2] = clamp01(b);
}

/** Human-readable region name for the HUD based on current world coordinates. */
export function getRegionName(x: number, z: number, height: number): string {
  // Prefer nearby named landmarks first
  for (let i = 0; i < REGION_SITES.length; i++) {
    const s = REGION_SITES[i];
    if (s.kind === 'capital' || s.kind === 'town') {
      if (Math.hypot(x - s.x, z - s.z) < s.radius * 1.15) {
        return s.name;
      }
    }
  }
  if (height < 0.5) return 'Cobalt Bay Coastline';
  if (getRiverFactor(x, z) > 0.45) return 'Sovereign River Valley';
  if (height > 820) return 'Ironcrown Summit Range';
  if (height > 380) return 'Ironcrown Highlands';
  const moisture = getMoistureAt(x, z);
  if (moisture > 0.58) return 'Verdant Reach Forest';
  if (Math.hypot(x, z) < 1200) return 'Vance Overlook';
  return 'Aethel Heartlands';
}
