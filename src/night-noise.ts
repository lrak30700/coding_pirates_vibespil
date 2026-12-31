/** Pure helpers for Neon Coast Nights graphics: noise, normal maps and quality settings. */
export type Noise2D = (x: number, y: number, period?: number) => number;

/** Seeded value noise in [0, 1]. A positive integer period makes it tile. */
export function createNoise(seed: number): Noise2D {
  const hash = (x: number, y: number): number => {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const wrap = (value: number, period: number): number =>
    period > 0 ? ((value % period) + period) % period : value;
  return (x, y, period = 0) => {
    const x0 = Math.floor(x),
      y0 = Math.floor(y),
      tx = x - x0,
      ty = y - y0,
      sx = tx * tx * (3 - 2 * tx),
      sy = ty * ty * (3 - 2 * ty);
    const ax = wrap(x0, period),
      bx = wrap(x0 + 1, period),
      ay = wrap(y0, period),
      by = wrap(y0 + 1, period);
    const top = hash(ax, ay) + (hash(bx, ay) - hash(ax, ay)) * sx;
    const bottom = hash(ax, by) + (hash(bx, by) - hash(ax, by)) * sx;
    return top + (bottom - top) * sy;
  };
}

/** Fractal sum of noise octaves, normalised to [0, 1]. */
export function fbm(noise: Noise2D, x: number, y: number, octaves: number, period = 0): number {
  let sum = 0,
    total = 0,
    amplitude = 1,
    frequency = 1;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x * frequency, y * frequency, period * frequency) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }
  return sum / total;
}

export function smoothstep(low: number, high: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

/** Converts a tiling square height field into RGBA tangent-space normal map bytes. */
export function normalMapFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
): Uint8Array<ArrayBuffer> {
  if (height.length !== size * size) throw new Error("Height field does not match size");
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number): number =>
    height[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * strength,
        ny = (at(x, y - 1) - at(x, y + 1)) * strength,
        length = Math.hypot(nx, ny, 1),
        i = (y * size + x) * 4;
      data[i] = Math.round((nx / length) * 127.5 + 127.5);
      data[i + 1] = Math.round((ny / length) * 127.5 + 127.5);
      data[i + 2] = Math.round((1 / length) * 127.5 + 127.5);
      data[i + 3] = 255;
    }
  return data;
}

export type NightQuality = "low" | "high" | "very-low";
const QUALITY_KEY = "neon-coast-nights-graphics";

/** The player's explicit choice, or null when none is stored or storage is unavailable. */
export function loadNightQuality(): NightQuality | null {
  try {
    const value = localStorage.getItem(QUALITY_KEY);
    return value === "low" || value === "high" ? value : null;
  } catch {
    return null;
  }
}

export function saveNightQuality(quality: NightQuality): void {
  try {
    localStorage.setItem(QUALITY_KEY, quality);
  } catch {
    /* Storage can be unavailable. */
  }
}

/**
 * Watches frame times and reports once when the machine is too slow for High:
 * after a warm-up, a whole window averaging below about 28 frames per second.
 */
export function createFrameMonitor(warmup = 3, window = 4): (seconds: number) => boolean {
  let skipped = 0,
    total = 0,
    frames = 0,
    reported = false;
  return (seconds) => {
    if (reported || !(seconds > 0)) return false;
    if (skipped < warmup) {
      skipped += seconds;
      return false;
    }
    total += seconds;
    frames++;
    if (total < window) return false;
    reported = total / frames > 1 / 28;
    total = 0;
    frames = 0;
    return reported;
  };
}
