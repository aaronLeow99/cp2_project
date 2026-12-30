// A copy of the web's lib/seeded.ts (tests/mobile/stars.test.mjs compares the two).
/**
 * Numbers from 0 to 1 that depend only on `seed` (FNV-1a into mulberry32). A file of its own: the
 * sky of the sign-in pages needs it, and must not bring the cards' star drawings with it.
 */
export function seeded(seed: string): () => number {
  let state = 2166136261;
  for (const letter of seed) state = Math.imul(state ^ (letter.codePointAt(0) ?? 0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
