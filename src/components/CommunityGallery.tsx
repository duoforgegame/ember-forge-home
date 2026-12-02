import { useEffect, useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { SkinPreview } from "@/components/SkinPreview";
import { getSkinToken } from "@/lib/skinauth";
import {
  fetchGallerySkin,
  fetchGallerySkins,
  galleryRaritySupported,
  listMyUpvotes,
  toggleSkinUpvote,
  SKIN_RARITIES,
  type GalleryFilter,
  type GallerySkin,
  type GallerySort,
  skinRarity,
} from "@/lib/skincreator";
import { useSkinT } from "@/lib/skin-i18n";
import { PixelGlyph, PixelSpinner } from "@/components/skin/PixelGlyph";
import { ScDialog } from "@/components/skin/ScDialog";

const PAGE_SIZE = 20;

const SORTS: { id: GallerySort; labelKey: string }[] = [
  { id: "newest", labelKey: "sortNewest" },
  { id: "top", labelKey: "sortTop" },
];

/** Cards take the rarity the artist picked; older skins without one stay neutral. */
const NEUTRAL = "#5a5a68";

/**
 * Biggest whole pixel zoom that shows the entire skin in the detail view (about 640 x 360 px),
 * so long rifles and tall knives both fit without scrolling. On small screens the preview
 * shrinks further with max-width.
 */
const fitScale = (s: GallerySkin) => {
  const w = s.canvas_width || 64;
  const h = s.canvas_height || 32;
  return Math.max(1, Math.min(8, Math.floor(Math.min(640 / w, 360 / h))));
};

const skinWeapon = (s: GallerySkin) => ({
  name: s.weapon_name || "",
  template_image_url: s.template_image_url || "",
  canvas_width: s.canvas_width || 64,
  canvas_height: s.canvas_height || 32,
});

export function CommunityGallery({
  userKey,
  weaponNames = [],
}: {
  userKey?: string | null;
  weaponNames?: string[];
}) {
  const { t } = useSkinT();
  const [skins, setSkins] = useState<GallerySkin[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [sort, setSort] = useState<GallerySort>("newest");
  const [filter, setFilter] = useState<GalleryFilter>({});
  const [search, setSearch] = useState("");
  const [raritySupported, setRaritySupported] = useState(true);
  const [myVotes, setMyVotes] = useState<Set<string>>(new Set());
  const [voting, setVoting] = useState<string | null>(null);
  const [detail, setDetail] = useState<GallerySkin | null>(null);
  const signedIn = !!getSkinToken();
  const topRef = useRef<HTMLElement | null>(null);

  const markVoted = async (rows: GallerySkin[]) => {
    if (!getSkinToken() || rows.length === 0) return;
    try {
      const ids = await listMyUpvotes(rows.map((r) => r.id));
      setMyVotes((prev) => new Set([...prev, ...ids]));
    } catch {
      /* votes stay unmarked, voting still works */
    }
  };

  const load = async (offset: number) => {
    const rows = await fetchGallerySkins(offset, PAGE_SIZE, sort, filter);
    setRaritySupported(galleryRaritySupported());
    setSkins((prev) => (offset === 0 ? rows : [...prev, ...rows]));
    setHasMore(rows.length === PAGE_SIZE);
    void markVoted(rows);
  };

  // Typing in the search box waits a moment before it asks the database.
  useEffect(() => {
    const id = window.setTimeout(
      () => setFilter((f) => ((f.search ?? "") === search ? f : { ...f, search })),
      350,
    );
    return () => window.clearTimeout(id);
  }, [search]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    (async () => {
      try {
        if (active) await load(0);
      } catch (e) {
        toast.error((e as Error).message || t("couldNotLoadGallery"));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, filter]);

  // Signing in or out on the same page: refresh which skins carry my vote.
  useEffect(() => {
    if (!userKey) {
      setMyVotes(new Set());
      return;
    }
    void markVoted(skins);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userKey]);

  // Shared link: /skincreator?skin=<id> opens that skin right away.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("skin");
    if (!id) return;
    fetchGallerySkin(id)
      .then((s) => {
        if (s) {
          setDetail(s);
          void markVoted([s]);
        }
      })
      .catch(() => {
        /* link to a removed skin: just show the gallery */
      });
  }, []);

  const openDetail = (s: GallerySkin) => {
    setDetail(s);
    const url = new URL(window.location.href);
    url.searchParams.set("skin", s.id);
    window.history.replaceState(window.history.state, "", url);
  };
  const closeDetail = () => {
    setDetail(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("skin");
    window.history.replaceState(window.history.state, "", url);
  };

  const loadMore = async () => {
    setMore(true);
    try {
      await load(skins.length);
    } catch (e) {
      toast.error((e as Error).message || t("couldNotLoadMore"));
    } finally {
      setMore(false);
    }
  };

  const vote = async (id: string) => {
    if (!getSkinToken()) {
      toast.error(t("signInToUpvote"));
      return;
    }
    setVoting(id);
    const mine = myVotes.has(id);
    try {
      const { voted, vote_count } = await toggleSkinUpvote(id, mine);
      setMyVotes((prev) => {
        const next = new Set(prev);
        if (voted) next.add(id);
        else next.delete(id);
        return next;
      });
      setSkins((prev) => prev.map((s) => (s.id === id ? { ...s, vote_count } : s)));
      setDetail((d) => (d && d.id === id ? { ...d, vote_count } : d));
    } catch (e) {
      toast.error((e as Error).message || t("couldNotSaveVote"));
    } finally {
      setVoting(null);
    }
  };

  const showArtist = (name: string | null) => {
    const artist = name?.trim();
    if (!artist) return;
    setDetail(null);
    setSearch("");
    setFilter({ artist });
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const share = async (s: GallerySkin) => {
    const url = `${window.location.origin}/skincreator?skin=${s.id}`;
    try {
      if (navigator.share) await navigator.share({ title: s.skin_name || "Unboxed skin", url });
      else {
        await navigator.clipboard.writeText(url);
        toast.success(t("linkCopied"));
      }
    } catch {
      /* share sheet closed */
    }
  };

  const voteButton = (s: GallerySkin) => {
    const mine = myVotes.has(s.id);
    return (
      <button
        type="button"
        className="sc-vote"
        onClick={() => vote(s.id)}
        disabled={voting === s.id}
        aria-pressed={mine}
        aria-label={mine ? t("removeUpvote") : t("upvoteThis")}
        title={signedIn ? (mine ? t("removeUpvote") : t("upvoteThis")) : t("signInToUpvoteShort")}
      >
        {voting === s.id ? <PixelSpinner /> : <PixelGlyph name="up" size={14} />}
        <span className="sc-num">{Number(s.vote_count ?? 0)}</span>
      </button>
    );
  };

  const filtered = !!(
    filter.rarity ||
    filter.weapon ||
    filter.artist ||
    filter.inGame ||
    filter.search
  );
  const detailRarity = detail ? skinRarity(detail.rarity) : null;

  return (
    <section className="sc-gallery" ref={topRef} style={{ scrollMarginTop: 16 }}>
      <div className="sc-gallery-head">
        <div>
          <h2 className="sc-h2">
            {t("galleryTitle1")} <em>{t("galleryTitle2")}</em>
          </h2>
          <p>{t("galleryIntro")}</p>
        </div>
        <div className="sc-chips">
          {SORTS.map((s) => (
            <button
              key={s.id}
              type="button"
              className="sc-chip"
              onClick={() => setSort(s.id)}
              aria-pressed={sort === s.id}
            >
              {t(s.labelKey)}
            </button>
          ))}
        </div>
      </div>

      <div className="sc-filters">
        <input
          className="sc-input"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("gallerySearch")}
          aria-label={t("gallerySearch")}
        />
        {weaponNames.length > 0 && (
          <select
            className="sc-select"
            value={filter.weapon ?? ""}
            onChange={(e) => setFilter((f) => ({ ...f, weapon: e.target.value || null }))}
            aria-label={t("filterWeapon")}
          >
            <option value="">{t("allWeapons")}</option>
            {weaponNames.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          className="sc-chip"
          aria-pressed={!!filter.inGame}
          onClick={() => setFilter((f) => ({ ...f, inGame: !f.inGame }))}
        >
          <PixelGlyph name="star" size={12} /> {t("inGame")}
        </button>
        {raritySupported &&
          SKIN_RARITIES.map((r) => (
            <button
              key={r.id}
              type="button"
              className="sc-chip rar"
              style={{ "--rc": r.color } as CSSProperties}
              aria-pressed={filter.rarity === r.id}
              onClick={() => setFilter((f) => ({ ...f, rarity: f.rarity === r.id ? null : r.id }))}
            >
              {r.label}
            </button>
          ))}
        {filter.artist && (
          <span className="sc-tag" style={{ "--tc": "var(--sc-orange)" } as CSSProperties}>
            {t("by")} {filter.artist}
          </span>
        )}
        {filtered && (
          <button
            type="button"
            className="sc-link"
            onClick={() => {
              setSearch("");
              setFilter({});
            }}
          >
            {t("resetFilters")}
          </button>
        )}
      </div>

      {loading ? (
        <div className="sc-loading">
          <PixelSpinner /> {t("loadingGallery")}
        </div>
      ) : skins.length === 0 ? (
        <div className="sc-panel sc-empty">
          {filtered ? t("noFilterHits") : t("noApprovedSkins")}
        </div>
      ) : (
        <>
          <div className="sc-grid cards">
            {skins.map((s) => {
              const rar = skinRarity(s.rarity);
              return (
                <article
                  key={s.id}
                  className={`sc-card ${rar?.animated ? "is-animated" : ""}`}
                  style={{ "--rc": rar?.color ?? NEUTRAL } as CSSProperties}
                >
                  {s.status === "in_game" && (
                    <span className="sc-tag corner">
                      <PixelGlyph name="star" size={12} /> {t("inGame")}
                    </span>
                  )}
                  <button
                    type="button"
                    className="sc-card-open"
                    onClick={() => openDetail(s)}
                    aria-label={s.skin_name || t("untitledSkin")}
                  >
                    <div className="sc-card-art">
                      {Array.isArray(s.pixel_data) && s.pixel_data.length > 0 ? (
                        <SkinPreview weapon={skinWeapon(s)} pixels={s.pixel_data} scale={4} />
                      ) : s.preview_image_url ? (
                        <img src={s.preview_image_url} alt="" loading="lazy" />
                      ) : (
                        <span className="sc-dim">{t("noPreview")}</span>
                      )}
                    </div>
                  </button>
                  <div className="sc-card-body">
                    <div className="sc-card-name" title={s.skin_name || undefined}>
                      {s.skin_name || t("untitledSkin")}
                    </div>
                    <div className="sc-card-sub">{s.weapon_name || t("unknownWeapon")}</div>
                    {rar && <div className="sc-card-rarity">{rar.label}</div>}
                    <div className="sc-card-row">
                      <button
                        type="button"
                        className="sc-artist"
                        onClick={() => showArtist(s.player_name)}
                        disabled={!s.player_name?.trim()}
                      >
                        {t("by")} {s.player_name?.trim() || t("anonymous")}
                      </button>
                      {voteButton(s)}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {hasMore && (
            <div style={{ display: "flex", justifyContent: "center", marginTop: 26 }}>
              <button type="button" className="sc-btn" onClick={loadMore} disabled={more}>
                {more ? (
                  <>
                    <PixelSpinner /> {t("loading")}
                  </>
                ) : (
                  t("loadMore")
                )}
              </button>
            </div>
          )}
        </>
      )}

      <ScDialog
        open={!!detail}
        onOpenChange={(o) => {
          if (!o) closeDetail();
        }}
        title={detail?.skin_name || t("untitledSkin")}
        accent={detailRarity?.color}
        huge
      >
        {detail && (
          <>
            <div className="sc-detail-art">
              {Array.isArray(detail.pixel_data) && detail.pixel_data.length > 0 ? (
                <SkinPreview
                  weapon={skinWeapon(detail)}
                  pixels={detail.pixel_data}
                  scale={fitScale(detail)}
                />
              ) : detail.preview_image_url ? (
                <img
                  src={detail.preview_image_url}
                  alt=""
                  style={{ imageRendering: "pixelated", maxWidth: "100%" }}
                />
              ) : null}
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <div>
                <div className="sc-b" style={{ fontSize: 20 }}>
                  {detail.weapon_name || t("unknownWeapon")}
                </div>
                {detailRarity && (
                  <div className="sc-b" style={{ color: detailRarity.color }}>
                    {detailRarity.label}
                  </div>
                )}
                <button
                  type="button"
                  className="sc-artist"
                  onClick={() => showArtist(detail.player_name)}
                  disabled={!detail.player_name?.trim()}
                >
                  {t("by")} {detail.player_name?.trim() || t("anonymous")}
                </button>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                {detail.status === "in_game" && (
                  <span className="sc-tag">
                    <PixelGlyph name="star" size={12} /> {t("inGame")}
                  </span>
                )}
                {voteButton(detail)}
                <button type="button" className="sc-btn sm" onClick={() => share(detail)}>
                  {t("shareSkin")}
                </button>
              </div>
            </div>
          </>
        )}
      </ScDialog>
    </section>
  );
}
