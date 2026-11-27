// Seeded RNG + helpers. All randomness in the game goes through this so the
// same CONFIG.seed produces the same city, props, collectibles, etc.

export type Rng = () => number;

/** mulberry32 — small, fast, deterministic 32-bit PRNG. Returns [0, 1). */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Derive a stable sub-seed from a base seed and a string tag.
 *  Lets each system (roads, buildings, traffic, collectibles) have its own RNG
 *  stream that doesn't shift when unrelated systems change. */
export function deriveSeed(base: number, tag: string): number {
  let h = base >>> 0;
  for (let i = 0; i < tag.length; i++) {
    h = Math.imul(h ^ tag.charCodeAt(i), 0x01000193);
  }
  return h >>> 0;
}

/** Read ?seed= from the URL, fall back to the config seed. */
export function resolveSeed(configSeed: number): number {
  const q = new URLSearchParams(location.search).get('seed');
  if (q) {
    const n = parseInt(q, 10);
    if (Number.isFinite(n)) return n >>> 0;
  }
  return configSeed >>> 0;
}

// Convenience helpers
export const rngRange = (r: Rng, min: number, max: number) => min + (max - min) * r();
export const rngInt = (r: Rng, min: number, maxExclusive: number) =>
  Math.floor(min + (maxExclusive - min) * r());
export const rngPick = <T>(r: Rng, arr: readonly T[]): T =>
  arr[Math.floor(r() * arr.length)];
export const rngChance = (r: Rng, p: number) => r() < p;