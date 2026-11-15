const headingSizes = {
  hero: [30, 44, 1.1],
  title: [26, 34, 1.15],
  sub: [18, 21, 1.28],
} as const;

export type HeadingKind = keyof typeof headingSizes;

export function headingMetrics(
  kind: HeadingKind,
  width: number,
  fontScale: number,
) {
  const [compact, wide, leading] = headingSizes[kind];
  const room = Math.min(1, Math.max(0, (width - 320) / 220));
  const scale = Math.max(1, fontScale);
  // Reduce the display baseline gently as text grows. Native Text still applies
  // the user's full font scale, so the rendered size keeps increasing.
  const fontSize = (compact + (wide - compact) * room) / Math.pow(scale, 0.2);
  return { fontSize, lineHeight: Math.ceil(fontSize * leading) };
}
