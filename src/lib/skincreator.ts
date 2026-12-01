import { supabase } from "./supabase";
import { getSkinToken, skinAuthCall } from "./skinauth";

/** Configurable upload endpoint on the IONOS VPS (see server/skincreator-upload). */
export const UPLOAD_ENDPOINT_URL =
  (import.meta.env.VITE_SKIN_UPLOAD_ENDPOINT as string | undefined) ||
  "https://duoforgegames.com/api/skin-upload";

export type WeaponCategory = { id: string; name: string; sort_order: number };
export type Weapon = {
  id: string;
  category_id: string | null;
  name: string;
  template_image_url: string;
  canvas_width: number;
  canvas_height: number;
  active: boolean;
  sort_order: number;
};
export type PixelDatum = { x: number; y: number; r: number; g: number; b: number; a: number };
export type SkinSubmission = {
  id: string;
  rarity?: SkinRarity | null;
  dev_note?: string | null;
  weapon_id: string | null;
  pixel_data: PixelDatum[];
  preview_image_url: string;
  skin_name: string | null;
  player_name: string | null;
  discord_name: string;
  email: string | null;
  status: string;
  created_at: string;
  weapons?: Pick<
    Weapon,
    "id" | "name" | "category_id" | "template_image_url" | "canvas_width" | "canvas_height"
  > | null;
};

export async function fetchCategories(): Promise<WeaponCategory[]> {
  const { data, error } = await supabase.from("weapon_categories").select("*").order("sort_order");
  if (error) throw error;
  return (data ?? []) as WeaponCategory[];
}

export async function fetchWeapons(categoryId?: string): Promise<Weapon[]> {
  let q = supabase.from("weapons").select("*").order("sort_order");
  if (categoryId) q = q.eq("category_id", categoryId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Weapon[];
}

/** POSTs the preview PNG (as data URL) to the external VPS endpoint, returns the public URL. */
export async function uploadPreviewPng(dataUrl: string, filename: string): Promise<string> {
  const res = await fetch(UPLOAD_ENDPOINT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename, dataUrl }),
  });
  if (!res.ok) throw new Error(await res.text().catch(() => `Upload failed (${res.status})`));
  const out = (await res.json()) as { url?: string; path?: string };
  const url = out.url || out.path;
  if (!url) throw new Error("Upload endpoint returned no URL");
  return url;
}

export async function submitSkin(input: {
  weapon_id: string;
  pixel_data: PixelDatum[];
  preview_image_url: string;
  skin_name: string;
  player_name?: string;
  email?: string;
  turnstile_token: string;
  rarity?: SkinRarity | null;
  dev_note?: string | null;
}) {
  // The database still stores a contact handle column, we fill it from the artist name.
  const contact = (input.player_name?.trim() || input.skin_name.trim() || "anonymous").slice(
    0,
    120,
  );
  // Logged-in players submit through the edge function so the server sets user_id.
  const payload = {
    weapon_id: input.weapon_id,
    pixel_data: input.pixel_data,
    preview_image_url: input.preview_image_url,
    skin_name: input.skin_name.trim(),
    player_name: input.player_name?.trim() || null,
    email: input.email?.trim() || null,
    discord_name: contact,
    turnstile_token: input.turnstile_token,
    rarity: input.rarity ?? null,
    dev_note: input.dev_note?.trim().slice(0, DEV_NOTE_MAX) || null,
  };
  // Both paths go through the edge function so the Turnstile token is verified server side.
  await skinAuthCall(
    { op: getSkinToken() ? "submit" : "guest_submit", ...payload },
    !!getSkinToken(),
  );
}

/** Renders painted pixels onto a transparent canvas (template is never baked in). */
export function pixelsToCanvas(
  pixels: PixelDatum[],
  width: number,
  height: number,
): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, width);
  cv.height = Math.max(1, height);
  const ctx = cv.getContext("2d")!;
  const img = ctx.createImageData(cv.width, cv.height);
  for (const p of pixels) {
    if (p.x < 0 || p.y < 0 || p.x >= cv.width || p.y >= cv.height) continue;
    const i = (p.y * cv.width + p.x) * 4;
    img.data[i] = p.r;
    img.data[i + 1] = p.g;
    img.data[i + 2] = p.b;
    img.data[i + 3] = p.a;
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

/** Triggers a real browser download of a canvas as a transparent PNG. */
export async function downloadCanvasPng(canvas: HTMLCanvasElement, filename: string) {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Could not encode PNG");
  downloadBlob(blob, filename);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Curated 32-colour pixel-art palette. */
/** Unboxed in game rarities the artist can pick for a skin, cheapest first. */
export type SkinRarity = "mil_spec" | "restricted" | "classified" | "covert" | "special" | "exotic";
/** Colours are the game's own (glow colour from web/src/core/data/generated/rarities.json, readable on dark). */
export const SKIN_RARITIES: { id: SkinRarity; label: string; color: string; animated?: boolean }[] =
  [
    { id: "mil_spec", label: "Mil-Spec", color: "#5e96ff" },
    { id: "restricted", label: "Restricted", color: "#9959ff" },
    { id: "classified", label: "Classified", color: "#ff40b2" },
    { id: "covert", label: "Covert", color: "#ff3333" },
    { id: "special", label: "Special", color: "#ffe033" },
    // Exotic skins are animated in game: the artist leaves the dev a note how it should move.
    { id: "exotic", label: "Exotic", color: "#ff7400", animated: true },
  ];
/** Longest note an artist can leave the dev. */
export const DEV_NOTE_MAX = 1000;
export const skinRarity = (id: string | null | undefined) =>
  SKIN_RARITIES.find((r) => r.id === id) ?? null;

/**
 * Colour sets in the spirit of the Unboxed cases, so players get matching colours with one click.
 * The first set is the general purpose palette.
 */
export const PRESET_PALETTES: { id: string; name: string; colors: string[] }[] = [
  {
    id: "volt",
    name: "Volt",
    colors: [
      "#1d1d16",
      "#3b3a24",
      "#6b6a2e",
      "#f2d21b",
      "#ffe75e",
      "#fff6b8",
      "#9aa0a8",
      "#e7eaee",
    ],
  },
  {
    id: "candy",
    name: "Candy",
    colors: [
      "#5c2a4e",
      "#b8467f",
      "#ff7eb6",
      "#ffb3d4",
      "#ffe3f0",
      "#7fd6ff",
      "#c8f0ff",
      "#fffaf0",
    ],
  },
  {
    id: "deepsea",
    name: "Deep Sea",
    colors: [
      "#0b1d33",
      "#123a5c",
      "#1f6b8f",
      "#2fb3c4",
      "#7ff0e8",
      "#e04b6a",
      "#ffb067",
      "#dff8ff",
    ],
  },
  {
    id: "samurai",
    name: "Samurai",
    colors: [
      "#2a1010",
      "#5c1a1a",
      "#a3262a",
      "#e0463f",
      "#f2e6d0",
      "#c9a45c",
      "#3b3b3b",
      "#7a7a7a",
    ],
  },
  {
    id: "nightmare",
    name: "Nightmare",
    colors: [
      "#16101f",
      "#2e1a40",
      "#5a2d7a",
      "#9b4dd6",
      "#d58cff",
      "#3dff8a",
      "#b7ffcf",
      "#6a6a78",
    ],
  },
  {
    id: "arcade",
    name: "Arcade",
    colors: [
      "#1a1030",
      "#3a1f6e",
      "#ff3df0",
      "#3df0ff",
      "#fff23d",
      "#ff7a1a",
      "#2bff6a",
      "#f4f4ff",
    ],
  },
  {
    id: "inferno",
    name: "Inferno",
    colors: [
      "#2b0f08",
      "#5e1a0b",
      "#a8300f",
      "#e85a12",
      "#ff9a1f",
      "#ffd25e",
      "#fff2b0",
      "#4a4a4a",
    ],
  },
  {
    id: "jungle",
    name: "Jungle",
    colors: [
      "#1b2412",
      "#2f4a1c",
      "#4e7a2a",
      "#7fae3c",
      "#b9d66a",
      "#6b4a2a",
      "#a87a4a",
      "#e2d2a8",
    ],
  },
];

export const PALETTE = [
  "#000000",
  "#1a1c2c",
  "#333c57",
  "#566c86",
  "#94b0c2",
  "#c2c3c7",
  "#f4f4f4",
  "#ffffff",
  "#5d275d",
  "#b13e53",
  "#ef7d57",
  "#ff9f45",
  "#ffcd75",
  "#fff5b8",
  "#a7f070",
  "#38b764",
  "#257179",
  "#29366f",
  "#3b5dc9",
  "#41a6f6",
  "#73eff7",
  "#b57ff5",
  "#e26df8",
  "#ff77a8",
  "#7b3f00",
  "#a9662a",
  "#d9a066",
  "#eec39a",
  "#4b4b4b",
  "#7a7a7a",
  "#2b1d1d",
  "#8f1f1f",
];

/** Composites the weapon template underneath the painted pixels (transparent background). */
export async function renderSkinWithTemplate(
  templateUrl: string | null | undefined,
  pixels: PixelDatum[],
  width: number,
  height: number,
): Promise<HTMLCanvasElement> {
  const W = Math.max(1, width);
  const H = Math.max(1, height);
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  if (templateUrl) {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = "anonymous";
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Could not load weapon template"));
        el.src = templateUrl;
      });
      ctx.drawImage(img, 0, 0, W, H);
    } catch {
      /* template unavailable, export the painted pixels only */
    }
  }
  ctx.drawImage(pixelsToCanvas(pixels, W, H), 0, 0);
  return cv;
}

export type GallerySkin = {
  id: string;
  preview_image_url: string;
  skin_name: string | null;
  player_name: string | null;
  created_at: string;
  weapon_name: string | null;
  status: string;
  vote_count: number;
  rarity?: SkinRarity | null;
  pixel_data?: PixelDatum[] | null;
  template_image_url?: string | null;
  canvas_width?: number | null;
  canvas_height?: number | null;
};

export type GallerySort = "newest" | "top";

const GALLERY_COLUMNS =
  "id, preview_image_url, skin_name, player_name, created_at, status, weapon_name, vote_count, pixel_data, template_image_url, canvas_width, canvas_height";
/** The rarity column only exists once the rarity migration in db/schema.sql has run. */
let galleryHasRarity = true;

/** Public, login-free read of approved and in game community skins (paginated). */
/** Gallery filters. All optional; they only read columns the public gallery view already has. */
export type GalleryFilter = {
  rarity?: string | null;
  weapon?: string | null;
  artist?: string | null;
  search?: string;
  inGame?: boolean;
};

export async function fetchGallerySkins(
  offset = 0,
  limit = 20,
  sort: GallerySort = "newest",
  filter: GalleryFilter = {},
): Promise<GallerySkin[]> {
  const run = (columns: string) => {
    let q = supabase.from("public_skin_gallery").select(columns);
    if (filter.weapon) q = q.eq("weapon_name", filter.weapon);
    if (filter.artist) q = q.eq("player_name", filter.artist);
    if (filter.inGame) q = q.eq("status", "in_game");
    if (filter.rarity && galleryHasRarity) q = q.eq("rarity", filter.rarity);
    // PostgREST filter syntax: keep only characters that cannot break the or() expression.
    const term = (filter.search ?? "").replace(/[^\p{L}\p{N} _.'-]/gu, "").trim();
    if (term)
      q = q.or(`skin_name.ilike.*${term}*,player_name.ilike.*${term}*,weapon_name.ilike.*${term}*`);
    q =
      sort === "top"
        ? q.order("vote_count", { ascending: false }).order("created_at", { ascending: false })
        : q.order("created_at", { ascending: false });
    return q.range(offset, offset + limit - 1);
  };
  if (galleryHasRarity) {
    const { data, error } = await run(`${GALLERY_COLUMNS}, rarity`);
    if (!error) return (data ?? []) as unknown as GallerySkin[];
    // Database not migrated yet: keep the gallery working without rarities.
    galleryHasRarity = false;
  }
  const { data, error } = await run(GALLERY_COLUMNS);
  if (error) throw error;
  return (data ?? []) as unknown as GallerySkin[];
}

/** Whether the gallery view has the rarity column (set after the first gallery load). */
export const galleryRaritySupported = () => galleryHasRarity;

/** One gallery skin by id, for shared links (?skin=<id>). */
export async function fetchGallerySkin(id: string): Promise<GallerySkin | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const cols = galleryHasRarity ? `${GALLERY_COLUMNS}, rarity` : GALLERY_COLUMNS;
  let { data, error } = await supabase
    .from("public_skin_gallery")
    .select(cols)
    .eq("id", id)
    .maybeSingle();
  if (error && galleryHasRarity) {
    galleryHasRarity = false;
    ({ data, error } = await supabase
      .from("public_skin_gallery")
      .select(GALLERY_COLUMNS)
      .eq("id", id)
      .maybeSingle());
  }
  if (error) throw error;
  return (data ?? null) as unknown as GallerySkin | null;
}

/** Ids of gallery skins the signed in user already upvoted. Empty when signed out. */
export async function listMyUpvotes(_submissionIds: string[]): Promise<string[]> {
  if (!getSkinToken()) return [];
  const out = await skinAuthCall({ op: "my_votes" }, true);
  return (out?.ids ?? []) as string[];
}

/** Adds or removes the signed in user's single upvote for a skin, returns the fresh count. */
export async function toggleSkinUpvote(
  submissionId: string,
  _currentlyVoted: boolean,
): Promise<{ voted: boolean; vote_count: number }> {
  if (!getSkinToken()) throw new Error("Please sign in to upvote skins");
  const out = await skinAuthCall({ op: "toggle_vote", submission_id: submissionId }, true);
  return { voted: !!out?.voted, vote_count: Number(out?.vote_count ?? 0) };
}
