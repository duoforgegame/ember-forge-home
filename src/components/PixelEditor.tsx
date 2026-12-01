import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { PALETTE, type PixelDatum, type Weapon } from "@/lib/skincreator";
import {
  saveSkinDraft,
  listMyPalettes,
  saveMyPalette,
  deleteMyPalette,
  type SkinPalette,
} from "@/lib/skinauth";
import { useSkinT } from "@/lib/skin-i18n";
import { PixelGlyph, PixelSpinner, type GlyphName } from "@/components/skin/PixelGlyph";
import { ScConfirm } from "@/components/skin/ScDialog";

type Tool = "brush" | "eraser" | "fill" | "picker" | "pan";

const TOOLS: { id: Tool; labelKey: string; icon: GlyphName; key: string }[] = [
  { id: "brush", labelKey: "toolBrush", icon: "brush", key: "B" },
  { id: "eraser", labelKey: "toolEraser", icon: "eraser", key: "E" },
  { id: "fill", labelKey: "toolFill", icon: "fill", key: "G" },
  { id: "picker", labelKey: "toolPicker", icon: "picker", key: "I" },
  { id: "pan", labelKey: "toolPan", icon: "pan", key: "H" },
];

const MIN_ZOOM = 2;
const MAX_ZOOM = 40;

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const full =
    h.length === 3
      ? h
          .split("")
          .map((c) => c + c)
          .join("")
      : h;
  const n = parseInt(full.slice(0, 6) || "000000", 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const rgbToHex = (r: number, g: number, b: number) =>
  "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");

/** Shift a hex colour's HSL lightness by `amount` percentage points (-50..50). */
function adjustBrightness(hex: string, amount: number): string {
  if (!amount) return hex;
  const [r0, g0, b0] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r0, g0, b0);
  const min = Math.min(r0, g0, b0);
  let h = 0;
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d !== 0) {
    if (max === r0) h = ((g0 - b0) / d) % 6;
    else if (max === g0) h = (b0 - r0) / d + 2;
    else h = (r0 - g0) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const nl = Math.max(0, Math.min(1, l + amount / 100));
  const c = (1 - Math.abs(2 * nl - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = nl - c / 2;
  let rgb: [number, number, number] = [0, 0, 0];
  if (h < 60) rgb = [c, x, 0];
  else if (h < 120) rgb = [x, c, 0];
  else if (h < 180) rgb = [0, c, x];
  else if (h < 240) rgb = [0, x, c];
  else if (h < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return rgbToHex(...(rgb.map((v) => Math.round((v + m) * 255)) as [number, number, number]));
}

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);

export function PixelEditor({
  weapon,
  onBack,
  onFinish,
  onDirtyChange,
  signedIn,
  initialPixels,
  initialDraftId,
  initialDraftName,
}: {
  weapon: Weapon;
  onBack: () => void;
  onFinish: (result: { dataUrl: string; pixels: PixelDatum[] }) => void;
  /** Called when the painting gets unsaved changes or loses them (saved / submitted). */
  onDirtyChange?: (dirty: boolean) => void;
  signedIn: boolean;
  initialPixels?: PixelDatum[] | null;
  initialDraftId?: string | null;
  initialDraftName?: string | null;
}) {
  const { t } = useSkinT();
  const W = Math.max(1, Math.min(512, weapon.canvas_width || 64));
  const H = Math.max(1, Math.min(512, weapon.canvas_height || 32));

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const bufRef = useRef<Uint8ClampedArray>(new Uint8ClampedArray(W * H * 4));
  const undoRef = useRef<Uint8ClampedArray[]>([]);
  const redoRef = useRef<Uint8ClampedArray[]>([]);
  const drawingRef = useRef(false);
  /** True while the current stroke erases (eraser tool or right mouse button). */
  const strokeEraseRef = useRef(false);
  /** Last pixel of the current stroke, so fast moves are joined with a line instead of leaving gaps. */
  const lastRef = useRef<{ x: number; y: number } | null>(null);
  /** Pixels already touched by the current stroke, so opacity never stacks twice. */
  const strokeRef = useRef<Set<number>>(new Set());
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const panRef = useRef<{ x: number; y: number; sl: number; st: number } | null>(null);
  const spaceRef = useRef(false);
  /** 1 = paintable (template alpha > 0), 0 = outside the weapon shape. */
  const maskRef = useRef<Uint8Array>(new Uint8Array(W * H).fill(1));
  /** RGBA of the original template, used as colour region boundaries for the fill tool. */
  const tplDataRef = useRef<Uint8ClampedArray | null>(null);

  const [tool, setTool] = useState<Tool>("brush");
  const [color, setColor] = useState("#ef7d57");
  const [hexInput, setHexInput] = useState("#ef7d57");
  const [alpha, setAlpha] = useState(100);
  const [brightness, setBrightness] = useState(0);
  const [brushSize, setBrushSize] = useState(1);
  const [scale, setScale] = useState(() => Math.max(6, Math.min(24, Math.floor(720 / W) || 14)));
  const [showTemplate, setShowTemplate] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [painted, setPainted] = useState(0);
  const [, setHistoryTick] = useState(0);
  const [maskReady, setMaskReady] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(initialDraftId ?? null);
  const [draftName, setDraftName] = useState(initialDraftName ?? "");
  const [confirmClear, setConfirmClear] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const paintColor = adjustBrightness(color, brightness);
  const [recent, setRecent] = useState<string[]>([]);
  const [customColors, setCustomColors] = useState<string[]>([]);
  const [palettes, setPalettes] = useState<SkinPalette[]>([]);
  const [paletteName, setPaletteName] = useState("");
  const [savingPalette, setSavingPalette] = useState(false);
  const [confirmDeletePalette, setConfirmDeletePalette] = useState<string | null>(null);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (!signedIn) {
      setPalettes([]);
      return;
    }
    listMyPalettes()
      .then(setPalettes)
      .catch(() => {
        /* palettes stay empty */
      });
  }, [signedIn]);

  /** Zoom so the whole weapon fits the stage width. */
  const fitZoom = useCallback(() => {
    const sc = scrollRef.current;
    if (!sc) return;
    const room = sc.clientWidth - 80;
    const roomH = Math.max(240, window.innerHeight * 0.68 - 80);
    const fit = Math.floor(Math.min(room / W, roomH / H));
    setScale(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, fit || 8)));
  }, [W, H]);

  useEffect(() => {
    fitZoom();
    window.addEventListener("resize", fitZoom);
    return () => window.removeEventListener("resize", fitZoom);
  }, [fitZoom]);

  const chooseColor = (c: string) => {
    setColor(c);
    setHexInput(c);
    setBrightness(0);
  };

  const handleSavePalette = async () => {
    if (!paletteName.trim()) {
      toast.error(t("paletteNameRequired"));
      return;
    }
    if (customColors.length === 0) {
      toast.error(t("addColoursFirst"));
      return;
    }
    setSavingPalette(true);
    try {
      const existing = palettes.find(
        (p) => p.name.toLowerCase() === paletteName.trim().toLowerCase(),
      );
      await saveMyPalette({
        palette_id: existing?.id ?? null,
        name: paletteName.trim(),
        colors: customColors,
      });
      setPalettes(await listMyPalettes());
      toast.success(t("paletteSaved"));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSavingPalette(false);
    }
  };

  const handleDeletePalette = async (id: string) => {
    try {
      await deleteMyPalette(id);
      setPalettes((prev) => prev.filter((p) => p.id !== id));
      toast.success(t("paletteDeleted"));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setConfirmDeletePalette(null);
    }
  };

  const redraw = useCallback(() => {
    const data = new ImageData(new Uint8ClampedArray(bufRef.current), W, H);
    for (const cv of [canvasRef.current, previewRef.current]) {
      const ctx = cv?.getContext("2d");
      if (!ctx) continue;
      ctx.clearRect(0, 0, W, H);
      ctx.putImageData(data, 0, 0);
    }
    let n = 0;
    const buf = bufRef.current;
    const mask = maskRef.current;
    for (let i = 0; i < W * H; i++) if (buf[i * 4 + 3] && mask[i]) n++;
    setPainted(n);
  }, [W, H]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  /** Restore a saved draft's paint layer into the working buffer. */
  useEffect(() => {
    if (!initialPixels?.length) return;
    const buf = new Uint8ClampedArray(W * H * 4);
    for (const p of initialPixels) {
      if (p.x < 0 || p.y < 0 || p.x >= W || p.y >= H) continue;
      const i = (p.y * W + p.x) * 4;
      buf[i] = p.r;
      buf[i + 1] = p.g;
      buf[i + 2] = p.b;
      buf[i + 3] = p.a;
    }
    bufRef.current = buf;
    undoRef.current = [];
    redoRef.current = [];
    redraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPixels, W, H]);

  /** Paint the "you can't draw here" overlay from the alpha mask. */
  const drawMaskOverlay = useCallback(() => {
    const cv = maskCanvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(W, H);
    const mask = maskRef.current;
    for (let i = 0; i < W * H; i++) {
      if (mask[i]) continue;
      const p = i * 4;
      img.data[p] = 8;
      img.data[p + 1] = 8;
      img.data[p + 2] = 10;
      img.data[p + 3] = 150;
    }
    ctx.clearRect(0, 0, W, H);
    ctx.putImageData(img, 0, 0);
  }, [W, H]);

  useEffect(() => {
    maskRef.current = new Uint8Array(W * H).fill(1);
    tplDataRef.current = null;
    setMaskReady(false);
    if (!weapon.template_image_url) {
      drawMaskOverlay();
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled) return;
      try {
        const off = document.createElement("canvas");
        off.width = W;
        off.height = H;
        const octx = off.getContext("2d")!;
        octx.imageSmoothingEnabled = false;
        octx.drawImage(img, 0, 0, W, H);
        const data = octx.getImageData(0, 0, W, H).data;
        tplDataRef.current = data;
        const mask = new Uint8Array(W * H);
        // Dark outline pixels of the template stay unpaintable, just like the
        // transparent area around the weapon.
        const OUTLINE_MAX = 45;
        for (let i = 0; i < W * H; i++) {
          const o = i * 4;
          const opaque = data[o + 3] > 0;
          const isOutline =
            data[o] <= OUTLINE_MAX && data[o + 1] <= OUTLINE_MAX && data[o + 2] <= OUTLINE_MAX;
          mask[i] = opaque && !isOutline ? 1 : 0;
        }
        // A fully transparent (or fully opaque) template gives no useful mask.
        let paintable = 0;
        for (let i = 0; i < mask.length; i++) paintable += mask[i];
        if (paintable > 0) {
          maskRef.current = mask;
          setMaskReady(true);
        }
      } catch {
        /* cross-origin template: keep the whole canvas paintable */
      }
      drawMaskOverlay();
      redraw();
    };
    img.onerror = () => {
      if (!cancelled) drawMaskOverlay();
    };
    img.src = weapon.template_image_url;
    return () => {
      cancelled = true;
    };
  }, [weapon.template_image_url, W, H, drawMaskOverlay, redraw]);

  const paintable = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < W && y < H && maskRef.current[y * W + x] === 1;

  const pushUndo = () => {
    undoRef.current.push(new Uint8ClampedArray(bufRef.current));
    if (undoRef.current.length > 80) undoRef.current.shift();
    redoRef.current = [];
    setDirty(true);
    setHistoryTick((n) => n + 1);
  };

  const undo = () => {
    const prev = undoRef.current.pop();
    if (!prev) return;
    redoRef.current.push(new Uint8ClampedArray(bufRef.current));
    bufRef.current = prev;
    setDirty(true);
    redraw();
    setHistoryTick((n) => n + 1);
  };
  const redo = () => {
    const next = redoRef.current.pop();
    if (!next) return;
    undoRef.current.push(new Uint8ClampedArray(bufRef.current));
    bufRef.current = next;
    setDirty(true);
    redraw();
    setHistoryTick((n) => n + 1);
  };

  const setPixel = (x: number, y: number, erase: boolean) => {
    if (!paintable(x, y)) return;
    const buf = bufRef.current;
    const key = y * W + x;
    const i = key * 4;
    if (erase) {
      buf[i] = buf[i + 1] = buf[i + 2] = buf[i + 3] = 0;
      strokeRef.current.add(key);
      return;
    }
    // Each pixel is painted at most once per stroke, so opacity stays as chosen.
    if (strokeRef.current.has(key)) return;
    strokeRef.current.add(key);
    const [r, g, b] = hexToRgb(paintColor);
    const a = Math.round((alpha / 100) * 255);
    // alpha-composite over the existing pixel so partial transparency stacks predictably
    const sa = a / 255;
    const da = buf[i + 3] / 255;
    const outA = sa + da * (1 - sa);
    if (outA <= 0) {
      buf[i] = buf[i + 1] = buf[i + 2] = buf[i + 3] = 0;
      return;
    }
    buf[i] = Math.round((r * sa + buf[i] * da * (1 - sa)) / outA);
    buf[i + 1] = Math.round((g * sa + buf[i + 1] * da * (1 - sa)) / outA);
    buf[i + 2] = Math.round((b * sa + buf[i + 2] * da * (1 - sa)) / outA);
    buf[i + 3] = Math.round(outA * 255);
  };

  /** Brush stamp: a square of brushSize pixels centred on (x, y). */
  const stamp = (x: number, y: number, erase: boolean) => {
    const off = Math.floor((brushSize - 1) / 2);
    for (let dy = 0; dy < brushSize; dy++) {
      for (let dx = 0; dx < brushSize; dx++) setPixel(x - off + dx, y - off + dy, erase);
    }
  };

  /** Bresenham line between two pixels, stamping every step. */
  const line = (x0: number, y0: number, x1: number, y1: number, erase: boolean) => {
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      stamp(x0, y0, erase);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
    }
  };

  /** Tolerance (per channel, squared distance) for template colour regions. */
  const TPL_TOLERANCE = 32;

  /**
   * Flood fill bounded by: the painted layer's own colour edges, the weapon's
   * alpha mask, and the colour regions of the original template (barrel, grip,
   * stock, etc. stay separate fill areas).
   */
  const floodFill = (x: number, y: number, erase: boolean) => {
    if (!paintable(x, y)) return false;
    const buf = bufRef.current;
    const tpl = tplDataRef.current;
    const at = (px: number, py: number) => (py * W + px) * 4;
    const start = at(x, y);
    const target = [buf[start], buf[start + 1], buf[start + 2], buf[start + 3]];
    const tplTarget = tpl ? [tpl[start], tpl[start + 1], tpl[start + 2]] : null;
    const sameTemplateRegion = (p: number) => {
      if (!tpl || !tplTarget) return true;
      const dr = tpl[p] - tplTarget[0];
      const dg = tpl[p + 1] - tplTarget[1];
      const db = tpl[p + 2] - tplTarget[2];
      return Math.sqrt(dr * dr + dg * dg + db * db) <= TPL_TOLERANCE;
    };
    const [r, g, b] = erase ? [0, 0, 0] : hexToRgb(paintColor);
    const a = erase ? 0 : Math.round((alpha / 100) * 255);
    if (target[0] === r && target[1] === g && target[2] === b && target[3] === a) return false;
    const stack: [number, number][] = [[x, y]];
    const seen = new Uint8Array(W * H);
    while (stack.length) {
      const [cx, cy] = stack.pop()!;
      if (!paintable(cx, cy)) continue;
      const idx = cy * W + cx;
      if (seen[idx]) continue;
      const p = idx * 4;
      if (
        buf[p] !== target[0] ||
        buf[p + 1] !== target[1] ||
        buf[p + 2] !== target[2] ||
        buf[p + 3] !== target[3]
      )
        continue;
      if (!sameTemplateRegion(p)) continue;
      seen[idx] = 1;
      buf[p] = r;
      buf[p + 1] = g;
      buf[p + 2] = b;
      buf[p + 3] = a;
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
    return true;
  };

  const pick = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const buf = bufRef.current;
    const i = (y * W + x) * 4;
    if (buf[i + 3] === 0) return;
    chooseColor(rgbToHex(buf[i], buf[i + 1], buf[i + 2]));
    setTool("brush");
  };

  const rememberColor = (c: string) =>
    setRecent((prev) => [c, ...prev.filter((x) => x !== c)].slice(0, 10));

  const posFromEvent = (e: React.PointerEvent) => {
    const cv = canvasRef.current!;
    const rect = cv.getBoundingClientRect();
    return {
      x: Math.floor(((e.clientX - rect.left) / rect.width) * W),
      y: Math.floor(((e.clientY - rect.top) / rect.height) * H),
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (tool === "pan" || e.button === 1 || spaceRef.current) {
      const sc = scrollRef.current;
      if (sc) panRef.current = { x: e.clientX, y: e.clientY, sl: sc.scrollLeft, st: sc.scrollTop };
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      e.preventDefault();
      return;
    }
    if (e.button !== 0 && e.button !== 2) return;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const { x, y } = posFromEvent(e);
    if (tool === "picker") {
      pick(x, y);
      return;
    }
    const erase = tool === "eraser" || e.button === 2;
    if (tool === "fill") {
      const before = new Uint8ClampedArray(bufRef.current);
      if (floodFill(x, y, erase)) {
        undoRef.current.push(before);
        redoRef.current = [];
        setDirty(true);
        setHistoryTick((n) => n + 1);
        if (!erase) rememberColor(paintColor);
        redraw();
      }
      return;
    }
    pushUndo();
    strokeRef.current = new Set();
    strokeEraseRef.current = erase;
    drawingRef.current = true;
    lastRef.current = { x, y };
    if (!erase) rememberColor(paintColor);
    stamp(x, y, erase);
    redraw();
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (panRef.current) {
      const sc = scrollRef.current;
      if (sc) {
        sc.scrollLeft = panRef.current.sl - (e.clientX - panRef.current.x);
        sc.scrollTop = panRef.current.st - (e.clientY - panRef.current.y);
      }
      return;
    }
    const { x, y } = posFromEvent(e);
    setHover((h) =>
      h && h.x === x && h.y === y ? h : x >= 0 && y >= 0 && x < W && y < H ? { x, y } : null,
    );
    if (!drawingRef.current) return;
    const last = lastRef.current ?? { x, y };
    if (last.x === x && last.y === y) return;
    line(last.x, last.y, x, y, strokeEraseRef.current);
    lastRef.current = { x, y };
    redraw();
  };

  const endStroke = () => {
    drawingRef.current = false;
    panRef.current = null;
    lastRef.current = null;
  };

  const clearAll = () => {
    pushUndo();
    bufRef.current = new Uint8ClampedArray(W * H * 4);
    redraw();
    setConfirmClear(false);
  };

  /** Collects the masked paint layer as plain pixel data (draft and submission format). */
  const collectPixels = (): PixelDatum[] => {
    const buf = bufRef.current;
    const pixels: PixelDatum[] = [];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        if (buf[i + 3] === 0 || maskRef.current[y * W + x] === 0) continue;
        pixels.push({ x, y, r: buf[i], g: buf[i + 1], b: buf[i + 2], a: buf[i + 3] });
      }
    }
    return pixels;
  };

  /** Paint layer only, at the weapon's native size, transparent everywhere else. */
  const layerCanvas = (pixels: PixelDatum[]) => {
    const out = document.createElement("canvas");
    out.width = W;
    out.height = H;
    const ctx = out.getContext("2d")!;
    const img = ctx.createImageData(W, H);
    for (const p of pixels) {
      const i = (p.y * W + p.x) * 4;
      img.data[i] = p.r;
      img.data[i + 1] = p.g;
      img.data[i + 2] = p.b;
      img.data[i + 3] = p.a;
    }
    ctx.putImageData(img, 0, 0);
    return out;
  };

  const exportSkin = () => {
    const pixels = collectPixels();
    if (pixels.length === 0) {
      toast.error(t("emptySkin"));
      return;
    }
    setDirty(false);
    onFinish({ dataUrl: layerCanvas(pixels).toDataURL("image/png"), pixels });
  };

  /** The How it works guide promises a transparent PNG download at any time. */
  const downloadPng = () => {
    const pixels = collectPixels();
    if (pixels.length === 0) {
      toast.error(t("emptySkin"));
      return;
    }
    const a = document.createElement("a");
    a.href = layerCanvas(pixels).toDataURL("image/png");
    a.download = `${(draftName.trim() || weapon.name).toLowerCase().replace(/[^a-z0-9]+/g, "-")}-skin.png`;
    a.click();
  };

  const saveDraft = async () => {
    setSavingDraft(true);
    try {
      const id = await saveSkinDraft({
        draft_id: draftId,
        weapon_template_id: weapon.id,
        canvas_data: collectPixels(),
        name: draftName.trim() || null,
      });
      setDraftId(id);
      setDirty(false);
      toast.success(t("draftSaved"));
    } catch (e) {
      toast.error((e as Error).message || t("draftSaveFailed"));
    } finally {
      setSavingDraft(false);
    }
  };

  const zoomBy = (d: number) => setScale((s) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, s + d)));

  // Keyboard shortcuts. Handlers read the latest state through this ref.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (isTyping(e.target) || document.querySelector("[role=dialog]")) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && k === "y") {
      e.preventDefault();
      redo();
      return;
    }
    if (mod || e.altKey) return;
    if (e.key === " ") {
      e.preventDefault();
      spaceRef.current = true;
      setSpaceHeld(true);
      return;
    }
    const toolHit = TOOLS.find((tl) => tl.key.toLowerCase() === k);
    if (toolHit) {
      setTool(toolHit.id);
      return;
    }
    if (k === "1" || k === "2" || k === "3") {
      setBrushSize(Number(k));
      return;
    }
    if (k === "+" || k === "=") {
      zoomBy(2);
      return;
    }
    if (k === "-") {
      zoomBy(-2);
      return;
    }
    if (k === "0") {
      fitZoom();
      return;
    }
    if (k === "x") {
      setShowGrid((v) => !v);
      return;
    }
  };
  useEffect(() => {
    const down = (e: KeyboardEvent) => keyRef.current(e);
    const up = (e: KeyboardEvent) => {
      if (e.key === " ") {
        spaceRef.current = false;
        setSpaceHeld(false);
      }
    };
    const blur = () => {
      spaceRef.current = false;
      setSpaceHeld(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  // Ctrl / Cmd + wheel zooms the canvas (needs a non passive listener to stop page zoom).
  useEffect(() => {
    const sc = scrollRef.current;
    if (!sc) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 2 : -2);
    };
    sc.addEventListener("wheel", onWheel, { passive: false });
    return () => sc.removeEventListener("wheel", onWheel);
  }, []);

  const cssW = W * scale;
  const cssH = H * scale;
  const previewScale = Math.max(1, Math.min(4, Math.floor(240 / W)));
  const panning = tool === "pan" || spaceHeld;
  const cursorOff = Math.floor((brushSize - 1) / 2);
  const showCursor = hover && !panning && (tool === "brush" || tool === "eraser");
  const pct = (v: number, min: number, max: number) =>
    ({ "--v": `${((v - min) / (max - min)) * 100}%` }) as CSSProperties;

  return (
    <div>
      <div className="sc-panel sc-ed-head">
        <button type="button" className="sc-btn sm" onClick={onBack}>
          <PixelGlyph name="back" size={18} /> {t("backToWeapons")}
        </button>
        <div className="sc-ed-title">
          <b>{weapon.name}</b>
          <span className="sc-dim sc-num">
            {W}×{H} px
          </span>
          {dirty && (
            <span className="sc-tag" style={{ "--tc": "var(--sc-gold)" } as CSSProperties}>
              {t("unsaved")}
            </span>
          )}
        </div>
        <div className="sc-ed-actions">
          <button
            type="button"
            className="sc-btn sq"
            onClick={downloadPng}
            disabled={painted === 0}
            title={t("downloadPng")}
            aria-label={t("downloadPng")}
          >
            <PixelGlyph name="download" size={18} />
          </button>
          {signedIn && (
            <button type="button" className="sc-btn" onClick={saveDraft} disabled={savingDraft}>
              {savingDraft ? <PixelSpinner /> : <PixelGlyph name="save" size={18} />}
              {draftId ? t("updateDraft") : t("saveDraft")}
            </button>
          )}
          <button
            type="button"
            className="sc-btn is-orange"
            onClick={exportSkin}
            disabled={painted === 0}
            title={painted === 0 ? t("emptySkin") : undefined}
          >
            <PixelGlyph name="check" size={18} /> {t("doneSubmit")}
          </button>
        </div>
      </div>

      <div className="sc-ed">
        {/* Tool rail, like the icon column on the left of the game HUD */}
        <nav className="sc-panel sc-rail" aria-label={t("tools")}>
          {TOOLS.map((tl) => (
            <button
              key={tl.id}
              type="button"
              className="sc-tool"
              title={`${t(tl.labelKey)} (${tl.key})`}
              aria-label={t(tl.labelKey)}
              aria-pressed={tool === tl.id}
              onClick={() => setTool(tl.id)}
            >
              <PixelGlyph name={tl.icon} size={22} />
              <span className="k">{tl.key}</span>
            </button>
          ))}
          <span className="sc-rail-sep" />
          <button
            type="button"
            className="sc-tool"
            title={`${t("undo")} (Ctrl+Z)`}
            aria-label={t("undo")}
            onClick={undo}
            disabled={!undoRef.current.length}
          >
            <PixelGlyph name="undo" size={22} />
          </button>
          <button
            type="button"
            className="sc-tool"
            title={`${t("redo")} (Ctrl+Y)`}
            aria-label={t("redo")}
            onClick={redo}
            disabled={!redoRef.current.length}
          >
            <PixelGlyph name="redo" size={22} />
          </button>
          <span className="sc-rail-sep" />
          <button
            type="button"
            className="sc-tool"
            title={t("toggleTemplate")}
            aria-label={t("toggleTemplate")}
            aria-pressed={showTemplate}
            onClick={() => setShowTemplate((v) => !v)}
          >
            <PixelGlyph name={showTemplate ? "eye" : "eyeOff"} size={22} />
          </button>
          <button
            type="button"
            className="sc-tool"
            title={`${t("toggleGrid")} (X)`}
            aria-label={t("toggleGrid")}
            aria-pressed={showGrid}
            onClick={() => setShowGrid((v) => !v)}
          >
            <PixelGlyph name="grid" size={22} />
          </button>
          <button
            type="button"
            className="sc-tool is-danger"
            title={t("clearCanvas")}
            aria-label={t("clearCanvas")}
            onClick={() => setConfirmClear(true)}
          >
            <PixelGlyph name="trash" size={22} />
          </button>
        </nav>

        <div className="sc-stage">
          <div className="sc-stage-bar">
            <div className="sc-zoom">
              <button
                type="button"
                className="sc-btn sm sq"
                title={`${t("zoomOut")} (-)`}
                aria-label={t("zoomOut")}
                onClick={() => zoomBy(-2)}
              >
                <PixelGlyph name="zoomOut" size={18} />
              </button>
              <output className="sc-num">{scale}×</output>
              <button
                type="button"
                className="sc-btn sm sq"
                title={`${t("zoomIn")} (+)`}
                aria-label={t("zoomIn")}
                onClick={() => zoomBy(2)}
              >
                <PixelGlyph name="zoomIn" size={18} />
              </button>
              <button
                type="button"
                className="sc-btn sm"
                title={`${t("fitZoom")} (0)`}
                onClick={fitZoom}
              >
                {t("fitZoom")}
              </button>
            </div>
            <div className="sc-sizes" role="group" aria-label={t("brushSize")}>
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  className="sc-size"
                  title={`${t("brushSize")} ${n} (${n})`}
                  aria-pressed={brushSize === n}
                  onClick={() => setBrushSize(n)}
                >
                  <i style={{ width: n * 4 + 2, height: n * 4 + 2 }} />
                </button>
              ))}
            </div>
            <div className="sc-readout sc-num">
              <span>
                X <b>{hover ? hover.x : "-"}</b> Y <b>{hover ? hover.y : "-"}</b>
              </span>
              <span>
                <b>{painted}</b> {t("paintedPixels")}
              </span>
            </div>
          </div>

          <div ref={scrollRef} className="sc-stage-scroll">
            <div
              className="sc-canvas"
              style={{
                width: cssW,
                height: cssH,
                backgroundImage:
                  "linear-gradient(45deg,#26262c 25%,transparent 25%),linear-gradient(-45deg,#26262c 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#26262c 75%),linear-gradient(-45deg,transparent 75%,#26262c 75%)",
                backgroundSize: `${scale * 2}px ${scale * 2}px`,
                backgroundPosition: `0 0, 0 ${scale}px, ${scale}px -${scale}px, -${scale}px 0`,
              }}
            >
              {showTemplate && weapon.template_image_url && (
                <img
                  src={weapon.template_image_url}
                  alt=""
                  aria-hidden
                  draggable={false}
                  style={{ pointerEvents: "none" }}
                />
              )}
              <canvas
                ref={maskCanvasRef}
                width={W}
                height={H}
                aria-hidden
                style={{ pointerEvents: "none" }}
              />
              <canvas
                ref={canvasRef}
                width={W}
                height={H}
                aria-label={`${weapon.name} canvas`}
                style={{
                  touchAction: "none",
                  cursor: panning
                    ? panRef.current
                      ? "grabbing"
                      : "grab"
                    : tool === "picker"
                      ? "copy"
                      : "crosshair",
                }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={endStroke}
                onPointerCancel={endStroke}
                onPointerLeave={() => {
                  setHover(null);
                  if (!drawingRef.current) endStroke();
                }}
                onLostPointerCapture={endStroke}
                onContextMenu={(e) => e.preventDefault()}
              />
              {showGrid && scale >= 6 && (
                <div
                  aria-hidden
                  style={{
                    position: "absolute",
                    inset: 0,
                    pointerEvents: "none",
                    backgroundImage:
                      "linear-gradient(to right,rgba(255,255,255,0.07) 1px,transparent 1px),linear-gradient(to bottom,rgba(255,255,255,0.07) 1px,transparent 1px)",
                    backgroundSize: `${scale}px ${scale}px`,
                  }}
                />
              )}
              {showCursor && hover && (
                <div
                  className="sc-cursor"
                  style={{
                    left: (hover.x - cursorOff) * scale,
                    top: (hover.y - cursorOff) * scale,
                    width: brushSize * scale,
                    height: brushSize * scale,
                    background: tool === "brush" ? paintColor : "transparent",
                    opacity: tool === "brush" ? 0.75 : 1,
                  }}
                />
              )}
            </div>
          </div>

          <div className="sc-stage-foot">
            <div className="sc-panel sc-preview">
              <div
                className="sc-preview-art"
                style={{ width: W * previewScale, height: H * previewScale }}
                aria-label={t("livePreview")}
              >
                {weapon.template_image_url && (
                  <img src={weapon.template_image_url} alt="" aria-hidden />
                )}
                <canvas ref={previewRef} width={W} height={H} />
              </div>
              <div>
                <div className="sc-cap">{t("livePreview")}</div>
                <div className="sc-note" style={{ marginTop: 4 }}>
                  {t("livePreviewHint")}
                </div>
              </div>
            </div>
            <div className="sc-panel sc-keys">
              <kbd>B E G I H</kbd>
              <span>{t("keyTools")}</span>
              <kbd>{t("rightClick")}</kbd>
              <span>{t("keyErase")}</span>
              <kbd>Space</kbd>
              <span>{t("keyPan")}</span>
              <kbd>Ctrl + Z / Y</kbd>
              <span>{t("keyUndo")}</span>
              <kbd>Ctrl + {t("wheel")}</kbd>
              <span>{t("keyZoom")}</span>
            </div>
          </div>
        </div>

        {/* Colour panel */}
        <aside className="sc-panel sc-colors">
          <div className="sc-panel-h" style={{ "--ac": paintColor } as CSSProperties}>
            {t("colour")}
          </div>
          <div className="sc-panel-b">
            <div className="sc-current">
              <label
                className="sc-current-swatch is-native"
                style={{ background: paintColor }}
                title={t("colour")}
              >
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(color) ? color : "#ffffff"}
                  onChange={(e) => chooseColor(e.target.value)}
                  aria-label={t("colour")}
                />
              </label>
              <div className="sc-grow" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <input
                  className="sc-input sm sc-num"
                  value={hexInput}
                  aria-label="Hex"
                  spellCheck={false}
                  onChange={(e) => {
                    const v = e.target.value;
                    setHexInput(v);
                    if (/^#?[0-9a-f]{6}$/i.test(v)) {
                      setColor(v.startsWith("#") ? v : `#${v}`);
                      setBrightness(0);
                    }
                  }}
                  placeholder="#ef7d57"
                />
                <span className="sc-note sc-num">
                  {t("paints")} {paintColor} · {alpha}%
                </span>
              </div>
            </div>

            <div>
              <div className="sc-cap" style={{ marginBottom: 8 }}>
                {t("palette")}
              </div>
              <div className="sc-palette">
                {PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    title={c}
                    aria-label={c}
                    className="sc-swatch"
                    aria-pressed={color.toLowerCase() === c.toLowerCase()}
                    onClick={() => chooseColor(c)}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            {recent.length > 0 && (
              <div>
                <div className="sc-cap" style={{ marginBottom: 8 }}>
                  {t("recentColours")}
                </div>
                <div className="sc-swatches">
                  {recent.map((c) => (
                    <button
                      key={c}
                      type="button"
                      title={c}
                      aria-label={c}
                      className="sc-swatch"
                      onClick={() => chooseColor(c)}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            )}

            <div className="sc-field">
              <div className="sc-slider-row">
                <span className="sc-label">{t("brightness")}</span>
                <span className="sc-num sc-b">
                  {brightness > 0 ? `+${brightness}` : brightness}
                </span>
              </div>
              <input
                type="range"
                className="sc-range"
                min={-50}
                max={50}
                step={1}
                value={brightness}
                style={pct(brightness, -50, 50)}
                onChange={(e) => setBrightness(Number(e.target.value))}
                onDoubleClick={() => setBrightness(0)}
                aria-label={t("brightness")}
              />
            </div>

            <div className="sc-field">
              <div className="sc-slider-row">
                <span className="sc-label">{t("brushOpacity")}</span>
                <span className="sc-num sc-b">{alpha}%</span>
              </div>
              <input
                type="range"
                className="sc-range"
                min={0}
                max={100}
                value={alpha}
                style={pct(alpha, 0, 100)}
                onChange={(e) => setAlpha(Number(e.target.value))}
                aria-label={t("brushOpacity")}
              />
            </div>

            <div className="sc-sep" />

            {/* Saved palettes, signed in users only */}
            <div className="sc-field">
              <span className="sc-cap">{t("myPalettes")}</span>
              {!signedIn ? (
                <p className="sc-note">{t("signInToSavePalettes")}</p>
              ) : (
                <>
                  {customColors.length === 0 ? (
                    <p className="sc-note">{t("currentColours")}: 0</p>
                  ) : (
                    <div className="sc-swatches">
                      {customColors.map((c, i) => (
                        <button
                          key={`${c}-${i}`}
                          type="button"
                          title={`${c} (${t("rightClickRemove")})`}
                          className="sc-swatch"
                          onClick={() => chooseColor(c)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setCustomColors(customColors.filter((_, j) => j !== i));
                          }}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    className="sc-btn sm block"
                    onClick={() => {
                      if (!customColors.includes(paintColor))
                        setCustomColors([...customColors, paintColor].slice(0, 32));
                    }}
                  >
                    <PixelGlyph name="plus" size={16} /> {t("addCurrentColour")}
                  </button>
                  <div style={{ display: "flex", gap: 6 }}>
                    <input
                      className="sc-input sm"
                      value={paletteName}
                      onChange={(e) => setPaletteName(e.target.value)}
                      placeholder={t("paletteNamePlaceholder")}
                      maxLength={60}
                    />
                    <button
                      type="button"
                      className="sc-btn sm sq is-orange"
                      disabled={savingPalette}
                      onClick={handleSavePalette}
                      title={t("savePalette")}
                      aria-label={t("savePalette")}
                    >
                      {savingPalette ? <PixelSpinner /> : <PixelGlyph name="save" size={16} />}
                    </button>
                  </div>
                  {palettes.length === 0 ? (
                    <p className="sc-note">{t("noSavedPalettes")}</p>
                  ) : (
                    palettes.map((p) => (
                      <div key={p.id} className="sc-pal-item">
                        <div className="row">
                          <button
                            type="button"
                            className="name"
                            onClick={() => {
                              setCustomColors(p.colors);
                              setPaletteName(p.name);
                            }}
                          >
                            {p.name}
                          </button>
                          <button
                            type="button"
                            className="sc-iconbtn"
                            title={t("deletePalette")}
                            aria-label={t("deletePalette")}
                            onClick={() => setConfirmDeletePalette(p.id)}
                          >
                            <PixelGlyph name="trash" size={14} />
                          </button>
                        </div>
                        <div className="sc-swatches small">
                          {p.colors.map((c, i) => (
                            <button
                              key={`${p.id}-${c}-${i}`}
                              type="button"
                              title={c}
                              className="sc-swatch"
                              onClick={() => chooseColor(c)}
                              style={{ backgroundColor: c }}
                            />
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </>
              )}
            </div>

            {signedIn && (
              <>
                <div className="sc-sep" />
                <label className="sc-field">
                  <span className="sc-cap">{t("draftNameLabel")}</span>
                  <input
                    className="sc-input sm"
                    value={draftName}
                    maxLength={80}
                    onChange={(e) => {
                      setDraftName(e.target.value);
                      setDirty(true);
                    }}
                    placeholder={t("draftNamePlaceholder")}
                  />
                  <span className="sc-note">{t("draftHelp")}</span>
                </label>
              </>
            )}

            <div className="sc-help">
              {maskReady ? t("helpMasked") : t("helpPlain")} {t("helpTail")}
            </div>
          </div>
        </aside>
      </div>

      <ScConfirm
        open={confirmClear}
        title={t("clearCanvasTitle")}
        body={t("clearCanvasBody")}
        confirmLabel={t("deleteDraftConfirm")}
        cancelLabel={t("cancel")}
        onConfirm={clearAll}
        onCancel={() => setConfirmClear(false)}
      />
      <ScConfirm
        open={!!confirmDeletePalette}
        title={t("deletePaletteTitle")}
        body={t("deletePaletteBody")}
        confirmLabel={t("deleteDraftConfirm")}
        cancelLabel={t("cancel")}
        onConfirm={() => {
          if (confirmDeletePalette) handleDeletePalette(confirmDeletePalette);
        }}
        onCancel={() => setConfirmDeletePalette(null)}
      />
    </div>
  );
}
