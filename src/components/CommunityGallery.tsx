import { useEffect, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { SkinPreview } from "@/components/SkinPreview";
import { getSkinToken } from "@/lib/skinauth";
import {
  fetchGallerySkins,
  listMyUpvotes,
  toggleSkinUpvote,
  type GallerySkin,
  type GallerySort,
} from "@/lib/skincreator";
import { useSkinT } from "@/lib/skin-i18n";
import { PixelGlyph, PixelSpinner } from "@/components/skin/PixelGlyph";

const PAGE_SIZE = 20;

const SORTS: { id: GallerySort; labelKey: string }[] = [
  { id: "newest", labelKey: "sortNewest" },
  { id: "top", labelKey: "sortTop" },
];

/**
 * Cards get a rarity colour like skins in the game: the more upvotes, the rarer.
 * Skins that made it into the game are always gold.
 */
function rarityColor(s: GallerySkin): string {
  if (s.status === "in_game") return "var(--r-special)";
  const v = Number(s.vote_count ?? 0);
  if (v >= 10) return "var(--r-covert)";
  if (v >= 5) return "var(--r-classified)";
  if (v >= 2) return "var(--r-restricted)";
  return "var(--r-milspec)";
}

export function CommunityGallery({ userKey }: { userKey?: string | null }) {
  const { t } = useSkinT();
  const [skins, setSkins] = useState<GallerySkin[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [sort, setSort] = useState<GallerySort>("newest");
  const [myVotes, setMyVotes] = useState<Set<string>>(new Set());
  const [voting, setVoting] = useState<string | null>(null);
  const signedIn = !!getSkinToken();

  const markVoted = async (rows: GallerySkin[]) => {
    if (!getSkinToken() || rows.length === 0) return;
    try {
      const ids = await listMyUpvotes(rows.map((r) => r.id));
      setMyVotes((prev) => new Set([...prev, ...ids]));
    } catch {
      /* votes stay unmarked, voting still works */
    }
  };

  const load = async (offset: number, nextSort: GallerySort) => {
    const rows = await fetchGallerySkins(offset, PAGE_SIZE, nextSort);
    setSkins((prev) => (offset === 0 ? rows : [...prev, ...rows]));
    setHasMore(rows.length === PAGE_SIZE);
    void markVoted(rows);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    (async () => {
      try {
        if (active) await load(0, sort);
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
  }, [sort]);

  // Signing in or out on the same page: refresh which skins carry my vote.
  useEffect(() => {
    if (!userKey) {
      setMyVotes(new Set());
      return;
    }
    void markVoted(skins);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userKey]);

  const loadMore = async () => {
    setMore(true);
    try {
      await load(skins.length, sort);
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
    } catch (e) {
      toast.error((e as Error).message || t("couldNotSaveVote"));
    } finally {
      setVoting(null);
    }
  };

  return (
    <section className="sc-gallery">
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

      {loading ? (
        <div className="sc-loading">
          <PixelSpinner /> {t("loadingGallery")}
        </div>
      ) : skins.length === 0 ? (
        <div className="sc-panel sc-empty">{t("noApprovedSkins")}</div>
      ) : (
        <>
          <div className="sc-grid cards">
            {skins.map((s) => {
              const mine = myVotes.has(s.id);
              return (
                <article
                  key={s.id}
                  className="sc-card"
                  style={{ "--rc": rarityColor(s) } as CSSProperties}
                >
                  {s.status === "in_game" && (
                    <span className="sc-tag corner">
                      <PixelGlyph name="star" size={12} /> {t("inGame")}
                    </span>
                  )}
                  <div className="sc-card-art">
                    {Array.isArray(s.pixel_data) && s.pixel_data.length > 0 ? (
                      <SkinPreview
                        weapon={{
                          name: s.weapon_name || "",
                          template_image_url: s.template_image_url || "",
                          canvas_width: s.canvas_width || 64,
                          canvas_height: s.canvas_height || 32,
                        }}
                        pixels={s.pixel_data}
                        scale={4}
                      />
                    ) : s.preview_image_url ? (
                      <img
                        src={s.preview_image_url}
                        alt={s.skin_name || s.weapon_name || "Community skin"}
                        loading="lazy"
                      />
                    ) : (
                      <span className="sc-dim">{t("noPreview")}</span>
                    )}
                  </div>
                  <div className="sc-card-body">
                    <div className="sc-card-name" title={s.skin_name || undefined}>
                      {s.skin_name || t("untitledSkin")}
                    </div>
                    <div className="sc-card-sub">{s.weapon_name || t("unknownWeapon")}</div>
                    <div className="sc-card-row">
                      <span
                        className="sc-dim"
                        style={{
                          minWidth: 0,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {t("by")} {s.player_name?.trim() || t("anonymous")}
                      </span>
                      <button
                        type="button"
                        className="sc-vote"
                        onClick={() => vote(s.id)}
                        disabled={voting === s.id}
                        aria-pressed={mine}
                        aria-label={mine ? t("removeUpvote") : t("upvoteThis")}
                        title={
                          signedIn
                            ? mine
                              ? t("removeUpvote")
                              : t("upvoteThis")
                            : t("signInToUpvoteShort")
                        }
                      >
                        {voting === s.id ? <PixelSpinner /> : <PixelGlyph name="up" size={14} />}
                        <span className="sc-num">{Number(s.vote_count ?? 0)}</span>
                      </button>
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
    </section>
  );
}
