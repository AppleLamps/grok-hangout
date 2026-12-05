const COLORS = ["#1d9bf0", "#7856ff", "#f91880", "#ff7a00", "#00ba7c", "#794bc4"];

function colorFor(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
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
      }}
    >
      {letter}
    </span>
  );
}
