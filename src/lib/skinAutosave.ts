import type { PixelDatum } from "@/lib/skincreator";

/**
 * Local autosave of the Skin Creator paint layer, one slot per weapon. Lives only in this browser,
 * so guests do not lose their work when the tab closes or the browser crashes.
 */
const PREFIX = "skincreator_autosave_v1_";

export type Autosave = { pixels: PixelDatum[]; savedAt: number; draftName: string };

export function readAutosave(weaponId: string): Autosave | null {
  try {
    const raw = localStorage.getItem(PREFIX + weaponId);
    if (!raw) return null;
    const v = JSON.parse(raw) as { p: number[]; t: number; n?: string };
    if (!Array.isArray(v.p) || v.p.length < 6) return null;
    const pixels: PixelDatum[] = [];
    for (let i = 0; i + 5 < v.p.length; i += 6) {
      pixels.push({
        x: v.p[i],
        y: v.p[i + 1],
        r: v.p[i + 2],
        g: v.p[i + 3],
        b: v.p[i + 4],
        a: v.p[i + 5],
      });
    }
    return { pixels, savedAt: Number(v.t) || 0, draftName: v.n ?? "" };
  } catch {
    return null;
  }
}

export function writeAutosave(weaponId: string, pixels: PixelDatum[], draftName = "") {
  try {
    if (pixels.length === 0) {
      localStorage.removeItem(PREFIX + weaponId);
      return;
    }
    const p: number[] = [];
    for (const px of pixels) p.push(px.x, px.y, px.r, px.g, px.b, px.a);
    localStorage.setItem(PREFIX + weaponId, JSON.stringify({ p, t: Date.now(), n: draftName }));
  } catch {
    /* storage full or blocked: autosave is a convenience only */
  }
}

export function clearAutosave(weaponId: string) {
  try {
    localStorage.removeItem(PREFIX + weaponId);
  } catch {
    /* nothing to clear */
  }
}

/** Small "seen it" flags (editor tips and so on). */
export function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(`skincreator_${key}`) === "1";
  } catch {
    return false;
  }
}
export function writeFlag(key: string) {
  try {
    localStorage.setItem(`skincreator_${key}`, "1");
  } catch {
    /* not remembered */
  }
}
