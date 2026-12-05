// Twelve hues at one lightness, so every name reads at the same weight on the
// dark background.
const HUES = [25, 50, 78, 105, 140, 170, 200, 230, 260, 290, 320, 350];

export function nameColor(name: string) {
  // FNV-1a spreads short, similar names (bob_1, bob_2) across the palette.
  // Names are unique ignoring case, so the color is too.
  let hash = 0x811c9dc5;
  for (const char of name.toLowerCase()) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `oklch(0.82 0.12 ${HUES[hash % HUES.length]})`;
}
