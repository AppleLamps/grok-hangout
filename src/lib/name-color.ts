// Twelve hues at one lightness, so every name reads at the same weight on the
// dark background.
const HUES = [25, 50, 78, 105, 140, 170, 200, 230, 260, 290, 320, 350];

function nameHue(name: string) {
  // FNV-1a spreads short, similar names (bob_1, bob_2) across the palette.
  // Names are unique ignoring case, so the color is too.
  let hash = 0x811c9dc5;
  for (const char of name.toLowerCase()) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return HUES[hash % HUES.length];
}

export function nameColor(name: string) {
  return `oklch(0.83 0.12 ${nameHue(name)})`;
}

export function nameAvatarStyle(name: string) {
  const hue = nameHue(name);
  return {
    color: `oklch(0.86 0.11 ${hue})`,
    backgroundColor: `oklch(0.23 0.045 ${hue})`,
    borderColor: `oklch(0.35 0.065 ${hue})`,
  };
}

export function nameInitial(name: string) {
  const clean = name.replace(/^@+/, "");
  const match = clean.match(/[A-Za-z0-9]/);
  return (match?.[0] ?? clean[0] ?? "?").toUpperCase();
}
