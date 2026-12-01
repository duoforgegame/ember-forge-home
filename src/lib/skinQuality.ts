import type { PixelDatum } from "@/lib/skincreator";

/**
 * Friendly checks before a skin is submitted, based on the Unboxed skin design guide
 * (SKIN_DESIGN.md in the game repo): no flat colour areas, the black outline stays separate,
 * the weapon should be painted, not only a corner. Hints only, nothing blocks the submit.
 */
export type QualityHint = {
  id: "coverage" | "flat" | "black" | "good";
  level: "ok" | "warn";
  value?: number;
};

export function checkSkin(pixels: PixelDatum[], paintableCount: number): QualityHint[] {
  const hints: QualityHint[] = [];
  const n = pixels.length;
  if (n === 0) return hints;
  const coverage = paintableCount > 0 ? Math.min(1, n / paintableCount) : 1;
  if (coverage < 0.3)
    hints.push({ id: "coverage", level: "warn", value: Math.round(coverage * 100) });

  // Biggest single colour share: one exact colour over most of the skin reads flat in game.
  const counts = new Map<number, number>();
  let top = 0;
  for (const p of pixels) {
    const k = (p.r << 16) | (p.g << 8) | p.b;
    const c = (counts.get(k) ?? 0) + 1;
    counts.set(k, c);
    if (c > top) top = c;
  }
  if (n >= 60 && top / n > 0.45)
    hints.push({ id: "flat", level: "warn", value: Math.round((top / n) * 100) });

  // Near black competes with the weapon's black outline (design rule 4: dark tones from about 44 up).
  const black = pixels.filter((p) => Math.max(p.r, p.g, p.b) < 40 && p.a > 128).length;
  if (black > 0) hints.push({ id: "black", level: "warn", value: black });

  if (hints.length === 0)
    hints.push({ id: "good", level: "ok", value: Math.round(coverage * 100) });
  return hints;
}
