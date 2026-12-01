import { useEffect, useState, type CSSProperties } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  deleteSkinDraft,
  getSkinUser,
  listMyDrafts,
  listMySubmissions,
  type MySubmission,
  type SkinDraft,
} from "@/lib/skinauth";
import { SkinPreview } from "@/components/SkinPreview";
import { CreateCasePanel } from "@/components/CreateCasePanel";
import { SkinLanguageSwitcher } from "@/components/SkinLanguageSwitcher";
import { PixelGlyph, PixelSpinner } from "@/components/skin/PixelGlyph";
import { ScConfirm } from "@/components/skin/ScDialog";
import "@/components/skin/skincreator.css";
import { useSkinT } from "@/lib/skin-i18n";
import { skinRarity } from "@/lib/skincreator";

/** Status colours as tag colour and card rarity colour. */
const STATUS_COLORS: Record<string, string> = {
  pending: "var(--sc-gold)",
  approved: "var(--sc-green)",
  rejected: "var(--sc-red)",
  in_game: "var(--r-special)",
};

const STATUS_KEYS: Record<string, string> = {
  pending: "statusPending",
  approved: "statusApproved",
  rejected: "statusRejected",
  in_game: "statusInGame",
};

export default function MySkins() {
  const { t } = useSkinT();
  const navigate = useNavigate();
  const user = getSkinUser();
  const [rows, setRows] = useState<MySubmission[]>([]);
  const [drafts, setDrafts] = useState<SkinDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pendingDelete, setPendingDelete] = useState<SkinDraft | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    Promise.all([listMySubmissions(), listMyDrafts()])
      .then(([subs, drf]) => {
        setRows(subs);
        setDrafts(drf);
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await deleteSkinDraft(pendingDelete.id);
      setDrafts((d) => d.filter((x) => x.id !== pendingDelete.id));
      setPendingDelete(null);
      toast.success(t("draftDeleted"));
    } catch (e) {
      toast.error((e as Error).message || t("draftDeleteFailed"));
    } finally {
      setDeleting(false);
    }
  };

  const continueDraft = (d: SkinDraft) => {
    navigate("/skincreator", {
      state: {
        draft: {
          id: d.id,
          name: d.name,
          weapon_template_id: d.weapon_template_id,
          canvas_data: d.canvas_data ?? [],
        },
      },
    });
  };

  const [tab, setTab] = useState<"submissions" | "drafts" | "case">("submissions");
  const tabs: { id: typeof tab; label: string }[] = [
    { id: "submissions", label: `${t("tabSubmissions")}` },
    { id: "drafts", label: `${t("tabDrafts")}` },
    { id: "case", label: t("tabCreateCase") },
  ];
  const counts: Record<string, number | undefined> = {
    submissions: rows.length,
    drafts: drafts.length,
  };

  return (
    <main className="sc">
      <div className="sc-wrap">
        <header className="sc-top">
          <Link to="/skincreator" className="sc-crumb">
            <PixelGlyph name="back" size={16} /> {t("skinCreator")}
          </Link>
          <SkinLanguageSwitcher />
        </header>

        <h1 className="sc-h2" style={{ fontSize: 52, margin: "26px 0 22px" }}>
          {t("mySkinsTitle1")} <em>{t("mySkinsTitle2")}</em>
        </h1>

        {!user ? (
          <div className="sc-panel sc-panel-b">
            <p className="sc-muted">{t("signInToSeeSubmissions")}</p>
            <div>
              <Link to="/skincreator" className="sc-btn is-orange">
                {t("goToSkinCreator")}
              </Link>
            </div>
          </div>
        ) : loading ? (
          <div className="sc-loading">
            <PixelSpinner /> {t("loading")}
          </div>
        ) : error ? (
          <div className="sc-panel sc-empty sc-red">{error}</div>
        ) : (
          <>
            <div className="sc-chips" role="tablist" style={{ marginBottom: 20 }}>
              {tabs.map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  role="tab"
                  className="sc-chip"
                  aria-selected={tab === tb.id}
                  onClick={() => setTab(tb.id)}
                >
                  {tb.label}
                  {counts[tb.id] !== undefined && <span className="c sc-num">{counts[tb.id]}</span>}
                </button>
              ))}
            </div>

            {tab === "case" ? (
              <div className="sc-legacy">
                <CreateCasePanel />
              </div>
            ) : tab === "submissions" ? (
              rows.length === 0 ? (
                <div className="sc-panel sc-panel-b">
                  <p className="sc-muted">{t("noSubmissionsYet")}</p>
                  <div>
                    <Link to="/skincreator" className="sc-btn is-orange">
                      {t("createFirstSkin")}
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="sc-grid cards">
                  {rows.map((s) => {
                    const c = STATUS_COLORS[s.status] ?? "#5a5a68";
                    const rar = skinRarity(s.rarity);
                    return (
                      <article
                        key={s.id}
                        className={`sc-card ${rar?.animated ? "is-animated" : ""}`}
                        style={{ "--rc": rar?.color ?? "#5a5a68" } as CSSProperties}
                      >
                        <span className="sc-tag corner" style={{ "--tc": c } as CSSProperties}>
                          {STATUS_KEYS[s.status] ? t(STATUS_KEYS[s.status]) : s.status}
                        </span>
                        <div className="sc-card-art">
                          {s.weapons && s.pixel_data?.length ? (
                            <SkinPreview
                              weapon={{
                                ...s.weapons,
                                template_image_url: s.weapons.template_image_url ?? "",
                              }}
                              pixels={s.pixel_data}
                              scale={4}
                            />
                          ) : s.preview_image_url ? (
                            <img
                              src={s.preview_image_url}
                              alt={`Skin for ${s.weapons?.name ?? "weapon"}`}
                            />
                          ) : (
                            <span className="sc-dim">{t("noPreview")}</span>
                          )}
                        </div>
                        <div className="sc-card-body">
                          <div className="sc-card-name">
                            {s.skin_name || s.weapons?.name || t("unknownWeapon")}
                          </div>
                          <div className="sc-card-sub">
                            {s.weapons?.name} · {new Date(s.created_at).toLocaleDateString()}
                          </div>
                          {rar && <div className="sc-card-rarity">{rar.label}</div>}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )
            ) : drafts.length === 0 ? (
              <div className="sc-panel sc-panel-b">
                <p className="sc-muted">{t("noDraftsYet")}</p>
                <div>
                  <Link to="/skincreator" className="sc-btn is-orange">
                    {t("goToSkinCreator")}
                  </Link>
                </div>
              </div>
            ) : (
              <div className="sc-grid cards">
                {drafts.map((d) => (
                  <article key={d.id} className="sc-card">
                    <div className="sc-card-art">
                      {d.weapons ? (
                        <SkinPreview
                          weapon={{
                            ...d.weapons,
                            template_image_url: d.weapons.template_image_url ?? "",
                          }}
                          pixels={d.canvas_data ?? []}
                          scale={4}
                        />
                      ) : (
                        <span className="sc-dim">{t("noPreview")}</span>
                      )}
                    </div>
                    <div className="sc-card-body">
                      <div className="sc-card-name">{d.name || t("untitledDraft")}</div>
                      <div className="sc-card-sub">
                        {d.weapons?.name ?? t("unknownWeapon")} ·{" "}
                        {new Date(d.updated_at).toLocaleDateString()}
                      </div>
                      <div className="sc-card-row">
                        <button
                          type="button"
                          className="sc-btn sm is-orange sc-grow"
                          onClick={() => continueDraft(d)}
                          disabled={!d.weapons}
                        >
                          <PixelGlyph name="pencil" size={16} /> {t("continueEditing")}
                        </button>
                        <button
                          type="button"
                          className="sc-btn sm sq"
                          title={t("deleteDraftTitle")}
                          aria-label={t("deleteDraftTitle")}
                          onClick={() => setPendingDelete(d)}
                        >
                          <PixelGlyph name="trash" size={16} />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <ScConfirm
        open={!!pendingDelete}
        title={t("deleteDraftTitle")}
        body={
          <>
            {t("deleteDraftBody")} {pendingDelete?.name ? `"${pendingDelete.name}"` : ""}
          </>
        }
        confirmLabel={t("deleteDraftConfirm")}
        cancelLabel={t("cancel")}
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </main>
  );
}
