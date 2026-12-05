// Twelve hues spaced around the wheel, each dark enough for white text.
const COLORS = [
  "#1d9bf0", // blue
  "#5b5bd6", // indigo
  "#8e4ec6", // violet
  "#c2298a", // magenta
  "#f91880", // pink
  "#d93036", // red
  "#e5590f", // orange
  "#b07800", // gold
  "#4d8c00", // lime
  "#00965f", // green
  "#0d8f8f", // teal
  "#8a5a3c", // brown
];

function colorFor(name: string) {
  // FNV-1a spreads short, similar names (bob_1, bob_2) across the palette.
  // Names are unique ignoring case, so the color is too.
  let hash = 0x811c9dc5;
  for (const char of name.toLowerCase()) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return COLORS[hash % COLORS.length];
}

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const color = colorFor(name);
  const letter = Array.from(name)[0]?.toUpperCase() ?? "?";
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full font-bold"
      style={{
        width: size,
        height: size,
        background: color,
        color: "#fff",
        fontSize: size < 36 ? 13 : 16,
        boxShadow: `0 0 0 1px rgba(255,255,255,0.14), 0 8px 20px ${color}33`,
      }}
    >
      {letter}
    </span>
  );
}
