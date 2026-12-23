/**
 * Deterministic seeded 2D noise module (zero allocations per sample).
 * Used for continental terrain, rivers, biomes, and instanced prop placement.
 */

function mix32(h: number): number {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function hash2D(ix: number, iz: number, seed: number): number {
  const h = mix32(
    Math.imul(ix, 374761393) ^
      Math.imul(iz, 668265263) ^
      Math.imul(seed, 2246822519),
  );
  return h / 4294967296;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Gradient dot product using 8 unit-like directions for smooth organic ridges
 * without axis-aligned grid artifacts.
 */
function grad2D(ix: number, iz: number, dx: number, dz: number, seed: number): number {
  const h = mix32(
    Math.imul(ix, 374761393) ^
      Math.imul(iz, 668265263) ^
      Math.imul(seed, 1597334677),
  ) & 7;
  switch (h) {
    case 0: return dx + dz;
    case 1: return -dx + dz;
    case 2: return dx - dz;
    case 3: return -dx - dz;
    case 4: return dx * 1.4142135;
    case 5: return -dx * 1.4142135;
    case 6: return dz * 1.4142135;
    default: return -dz * 1.4142135;
  }
}

/** Smooth 2D gradient noise in approximately [-1, 1]. */
export function gradientNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fade(fx);
  const v = fade(fz);

  const n00 = grad2D(ix, iz, fx, fz, seed);
  const n10 = grad2D(ix + 1, iz, fx - 1, fz, seed);
  const n01 = grad2D(ix, iz + 1, fx, fz - 1, seed);
  const n11 = grad2D(ix + 1, iz + 1, fx - 1, fz - 1, seed);

  return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v);
}

/** Multi-octave fractional Brownian motion in roughly [-1, 1]. */
export function fbm2D(
  x: number,
  z: number,
  seed: number,
  octaves = 4,
  lacunarity = 2.04,
  gain = 0.5,
): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * gradientNoise2D(x * freq, z * freq, seed + i * 1013);
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return sum / norm;
}

/** Ridged multifractal noise in [0, 1] for crisp mountain spines. */
export function ridged2D(
  x: number,
  z: number,
  seed: number,
  octaves = 4,
  lacunarity = 2.1,
  gain = 0.52,
): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  let weight = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(gradientNoise2D(x * freq, z * freq, seed + i * 2027));
    const signal = n * n * weight;
    weight = Math.min(1, Math.max(0.2, signal * 1.8));
    sum += signal * amp;
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return sum / norm;
}
