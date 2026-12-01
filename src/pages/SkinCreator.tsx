import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { PixelEditor, type EditorResult } from "@/components/PixelEditor";
import { clearAutosave } from "@/lib/skinAutosave";
import { checkSkin } from "@/lib/skinQuality";
import { SkinAccountBar } from "@/components/SkinAccountBar";
import { SkinPreview } from "@/components/SkinPreview";
import { SkinLanguageSwitcher } from "@/components/SkinLanguageSwitcher";
import { CommunityGallery } from "@/components/CommunityGallery";
import { HowItWorksDialog } from "@/components/HowItWorksDialog";
import { Turnstile, resetTurnstile } from "@/components/Turnstile";
import { PixelGlyph, PixelSpinner } from "@/components/skin/PixelGlyph";
import { ScConfirm } from "@/components/skin/ScDialog";
import "@/components/skin/skincreator.css";
import unboxedLogo from "@/assets/unboxed/unboxed-logo.webp";
import { useSkinT } from "@/lib/skin-i18n";
import { getSkinUser, type SkinUser } from "@/lib/skinauth";

import {
  fetchCategories,
  fetchWeapons,
  submitSkin,
  uploadPreviewPng,
  skinRarity,
  SKIN_RARITIES,
  DEV_NOTE_MAX,
  type SkinRarity,
  type PixelDatum,
  type Weapon,
  type WeaponCategory,
} from "@/lib/skincreator";

type Step = "categories" | "weapons" | "editor" | "submit" | "done";
const ORDER: Step[] = ["categories", "weapons", "editor", "submit"];

export default function SkinCreator() {
  const { t } = useSkinT();
  const location = useLocation();
  const resumeDraft =
    (
      location.state as {
        draft?: {
          id: string;
          name: string | null;
          weapon_template_id: string | null;
          canvas_data: PixelDatum[] | null;
        };
      } | null
    )?.draft ?? null;
  const [step, setStep] = useState<Step>("categories");
  const [categories, setCategories] = useState<WeaponCategory[]>([]);
  const [weapons, setWeapons] = useState<Weapon[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<WeaponCategory | null>(null);
  const [weapon, setWeapon] = useState<Weapon | null>(null);
  const [result, setResult] = useState<EditorResult | null>(null);
  /** Search over all weapons, skips the category step. */
  const [query, setQuery] = useState("");
  const [form, setForm] = useState({ skin_name: "", player_name: "", email: "" });
  /** Rarity the artist picks for the skin, shown on its gallery card. */
  const [rarity, setRarity] = useState<SkinRarity | null>(null);
  const picked = skinRarity(rarity);
  /** Exotic only: how the dev should animate the skin. */
  const [devNote, setDevNote] = useState("");
  const needsNote = !!picked?.animated;
  const [sending, setSending] = useState(false);
  const [captchaToken, setCaptchaToken] = useState("");
  const [draft, setDraft] = useState(resumeDraft);
  const [user, setUser] = useState<SkinUser | null>(() => getSkinUser());
  /** The editor holds paint that is neither saved as a draft nor submitted. */
  const [dirty, setDirty] = useState(false);
  /** Navigation waiting for "leave without saving?" confirmation. */
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [cats, wps] = await Promise.all([fetchCategories(), fetchWeapons()]);
        setCategories(cats);
        const active = wps.filter((w) => w.active);
        setWeapons(active);
        if (resumeDraft?.weapon_template_id) {
          const target = wps.find((w) => w.id === resumeDraft.weapon_template_id);
          if (target) {
            setCategory(cats.find((c) => c.id === target.category_id) ?? null);
            setWeapon(target);
            setStep("editor");
          }
        }
      } catch (e) {
        toast.error((e as Error).message || t("couldNotLoadWeapons"));
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Closing the tab or reloading would throw the painting away.
  useEffect(() => {
    if (!dirty || step !== "editor") return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty, step]);

  // Every step change starts at the top of the content, not wherever the gallery scroll left it.
  useEffect(() => {
    if (step === "categories" && !category) return;
    document.getElementById("sc-steps")?.scrollIntoView({ block: "start", behavior: "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  /** Runs `go` right away, or after confirmation when it would drop unsaved paint. */
  const guard = (go: () => void) => {
    if (step === "editor" && dirty) setPendingLeave(() => go);
    else go();
  };

  const onDirtyChange = useCallback((d: boolean) => setDirty(d), []);

  const inCategory = useMemo(
    () => weapons.filter((w) => w.category_id === category?.id),
    [weapons, category],
  );
  const weaponsFor = (id: string) => weapons.filter((w) => w.category_id === id);

  const handleSubmit = async () => {
    if (!weapon || !result) return;
    if (!form.skin_name.trim()) {
      toast.error(t("skinNameRequired"));
      return;
    }
    if (!rarity) {
      toast.error(t("rarityRequired"));
      return;
    }
    if (needsNote && !devNote.trim()) {
      toast.error(t("devNoteRequired"));
      return;
    }
    if (!captchaToken) {
      toast.error(t("completeCaptcha"));
      return;
    }
    setSending(true);
    try {
      let previewUrl = "";
      try {
        previewUrl = await uploadPreviewPng(
          result.dataUrl,
          `${weapon.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}.png`,
        );
      } catch (e) {
        toast.error(`${t("previewUploadFailed")}: ${(e as Error).message}. ${t("savingAnyway")}`);
      }
      await submitSkin({
        weapon_id: weapon.id,
        pixel_data: result.pixels,
        preview_image_url: previewUrl,
        skin_name: form.skin_name,
        player_name: form.player_name,
        email: form.email,
        turnstile_token: captchaToken,
        rarity,
        dev_note: needsNote ? devNote : null,
      });
      clearAutosave(weapon.id);
      setStep("done");
    } catch (e) {
      // Turnstile tokens are single use, hand the user a fresh one for the retry.
      setCaptchaToken("");
      resetTurnstile();
      toast.error((e as Error).message || t("submissionFailed"));
    } finally {
      setSending(false);
    }
  };

  const stepLabel = (s: Step) =>
    s === "categories"
      ? t("stepCategory")
      : s === "weapons"
        ? t("stepWeapon")
        : s === "editor"
          ? t("stepDesign")
          : t("stepSubmit");
  const current = ORDER.indexOf(step === "done" ? "submit" : step);
  /** Earlier steps can be revisited as long as what they need is still picked. */
  const canGo = (s: Step) => {
    if (step === "done" || s === step) return false;
    if (s === "categories") return true;
    if (s === "weapons") return !!category;
    if (s === "editor") return !!weapon;
    return !!result && !!weapon;
  };

  const openWeapon = (w: Weapon) => {
    setCategory(categories.find((c) => c.id === w.category_id) ?? category);
    setDraft(null);
    setResult(null);
    setWeapon(w);
    setStep("editor");
  };
  const searchHits = query.trim()
    ? weapons.filter((w) => w.name.toLowerCase().includes(query.trim().toLowerCase()))
    : [];
  const quality = step === "submit" && result ? checkSkin(result.pixels, result.paintable) : [];
  const weaponCard = (w: Weapon) => (
    <button key={w.id} type="button" className="sc-card" onClick={() => openWeapon(w)}>
      <span className="sc-card-corner sc-num">
        {w.canvas_width}×{w.canvas_height}
      </span>
      <div className="sc-card-art">
        {w.template_image_url ? (
          <img src={w.template_image_url} alt={w.name} loading="lazy" />
        ) : (
          <PixelGlyph name="brush" size={36} className="sc-dim" />
        )}
      </div>
      <div className="sc-card-body">
        <div className="sc-card-name">{w.name}</div>
        <div className="sc-card-sub" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {t("paintThis")} <PixelGlyph name="next" size={14} />
        </div>
      </div>
    </button>
  );

  return (
    <main className="sc">
      <div className="sc-wrap">
        <header className="sc-top">
          <Link to="/" className="sc-crumb">
            <PixelGlyph name="back" size={16} /> {t("backToSite")}
          </Link>
          <div className="sc-top-actions">
            <HowItWorksDialog />
            <SkinLanguageSwitcher />
          </div>
        </header>

        <section className="sc-hero">
          <img src={unboxedLogo} alt={t("title1")} className="sc-logo" width={780} height={415} />
          <div className="sc-hero-copy">
            <h1 className="sc-plaque">{t("title2")}</h1>
            <p className="sc-intro">{t("intro")}</p>
          </div>
        </section>

        <SkinAccountBar onUserChange={setUser} />

        <ol className="sc-steps" id="sc-steps" style={{ scrollMarginTop: 16 }}>
          {ORDER.map((s, i) => {
            const isCurrent = i === current && step !== "done";
            const isDone = i < current || step === "done";
            const clickable = canGo(s);
            return (
              <li key={s}>
                <button
                  type="button"
                  className={`sc-step ${isCurrent ? "is-current" : ""} ${isDone && clickable ? "is-done" : ""}`}
                  disabled={!clickable}
                  aria-current={isCurrent ? "step" : undefined}
                  onClick={() => guard(() => setStep(s))}
                >
                  <span className="n">
                    {isDone ? <PixelGlyph name="check" size={18} /> : i + 1}
                  </span>
                  <span className="l">{stepLabel(s)}</span>
                </button>
              </li>
            );
          })}
        </ol>

        {loading ? (
          <div className="sc-loading">
            <PixelSpinner /> {t("loading")}
          </div>
        ) : step === "categories" ? (
          <div>
            <label className="sc-search">
              <PixelGlyph name="zoomIn" size={20} />
              <input
                className="sc-input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("searchWeapons")}
                aria-label={t("searchWeapons")}
              />
            </label>
            {query.trim() ? (
              searchHits.length === 0 ? (
                <div className="sc-panel sc-empty">{t("noWeaponHits")}</div>
              ) : (
                <div className="sc-grid cards">{searchHits.map(weaponCard)}</div>
              )
            ) : categories.length === 0 ? (
              <div className="sc-panel sc-empty">{t("noCategories")}</div>
            ) : (
              <div className="sc-grid cats">
                {categories.map((c) => {
                  const list = weaponsFor(c.id);
                  const art = list.find((w) => w.template_image_url)?.template_image_url;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className={`sc-tile ${list.length === 0 ? "is-empty" : ""}`}
                      onClick={() => {
                        setCategory(c);
                        setStep("weapons");
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="sc-tile-name">{c.name}</div>
                        <div className="sc-tile-sub">
                          {list.length}{" "}
                          {list.length === 1 ? t("weaponCountOne") : t("weaponCountMany")}
                        </div>
                      </div>
                      {art && (
                        <div className="sc-tile-art">
                          <img src={art} alt="" aria-hidden loading="lazy" />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : step === "weapons" ? (
          <div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 16,
                marginBottom: 16,
                flexWrap: "wrap",
              }}
            >
              <button type="button" className="sc-btn sm" onClick={() => setStep("categories")}>
                <PixelGlyph name="back" size={18} /> {t("stepCategory")}
              </button>
              <h2 className="sc-h2">{category?.name}</h2>
              <span className="sc-dim">
                {inCategory.length}{" "}
                {inCategory.length === 1 ? t("weaponCountOne") : t("weaponCountMany")}
              </span>
            </div>
            {inCategory.length === 0 ? (
              <div className="sc-panel sc-empty">{t("noWeapons")}</div>
            ) : (
              <div className="sc-grid cards">{inCategory.map(weaponCard)}</div>
            )}
          </div>
        ) : step === "editor" && weapon ? (
          <PixelEditor
            key={draft?.id ?? weapon.id}
            weapon={weapon}
            signedIn={!!user}
            initialPixels={
              result?.pixels ??
              (draft?.weapon_template_id === weapon.id ? (draft.canvas_data ?? null) : null)
            }
            initialDraftId={draft?.weapon_template_id === weapon.id ? (draft?.id ?? null) : null}
            initialDraftName={
              draft?.weapon_template_id === weapon.id ? (draft?.name ?? null) : null
            }
            onDirtyChange={onDirtyChange}
            onBack={() =>
              guard(() => {
                setDraft(null);
                setResult(null);
                setDirty(false);
                setStep("weapons");
              })
            }
            onFinish={(r) => {
              setResult(r);
              setDirty(false);
              setStep("submit");
            }}
          />
        ) : step === "submit" && weapon && result ? (
          <div className="sc-two">
            <div className="sc-panel">
              <div className="sc-panel-h">
                <span className="sc-grow">{t("preview")}</span>
              </div>
              <div className="sc-panel-b">
                <div
                  key={rarity ?? "none"}
                  className={`sc-reveal ${picked?.animated ? "is-animated" : ""}`}
                  style={{ "--rc": picked?.color ?? "#5a5a68" } as CSSProperties}
                >
                  <span className="sc-card-corner">{t("inGameLook")}</span>
                  <div className="sc-reveal-art">
                    <SkinPreview weapon={weapon} pixels={result.pixels} scale={6} />
                  </div>
                  <div className="sc-reveal-body">
                    <div className="sc-reveal-name">
                      {weapon.name} | {form.skin_name.trim() || t("untitledSkin")}
                    </div>
                    <div className="sc-reveal-sub">{picked ? picked.label : t("rarityNone")}</div>
                  </div>
                </div>
                <div className="sc-cap">{t("qualityTitle")}</div>
                <ul className="sc-checks">
                  {quality.map((q) => (
                    <li key={q.id} className={q.level}>
                      <span className="dot" />
                      <span>{t(`quality_${q.id}`).replace("{0}", String(q.value ?? ""))}</span>
                    </li>
                  ))}
                </ul>
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button type="button" className="sc-btn sm" onClick={() => setStep("editor")}>
                    <PixelGlyph name="pencil" size={16} /> {t("keepEditing")}
                  </button>
                </div>
              </div>
            </div>

            <form
              className="sc-panel"
              onSubmit={(e) => {
                e.preventDefault();
                handleSubmit();
              }}
            >
              <div className="sc-panel-h">{t("yourDetails")}</div>
              <div className="sc-panel-b">
                <label className="sc-field">
                  <span className="sc-label">{t("skinNameLabel")}</span>
                  <input
                    className="sc-input"
                    value={form.skin_name}
                    maxLength={80}
                    autoFocus
                    required
                    onChange={(e) => setForm({ ...form, skin_name: e.target.value })}
                    placeholder={t("skinNamePlaceholder")}
                  />
                </label>
                <div className="sc-field" role="radiogroup" aria-label={t("rarityLabel")}>
                  <span className="sc-label">{t("rarityLabel")}</span>
                  <div className="sc-rarities">
                    {SKIN_RARITIES.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        role="radio"
                        aria-checked={rarity === r.id}
                        className={`sc-rarity ${r.animated ? "is-animated" : ""}`}
                        style={{ "--rc": r.color } as CSSProperties}
                        onClick={() => setRarity(r.id)}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                  <span className="sc-note">{t("rarityHint")}</span>
                </div>
                {needsNote && (
                  <div className="sc-exotic">
                    <div className="sc-exotic-head">
                      <PixelGlyph name="star" size={16} /> {t("exoticTitle")}
                    </div>
                    <p>{t("exoticHint")}</p>
                    <label className="sc-field">
                      <span className="sc-label">{t("devNoteLabel")}</span>
                      <textarea
                        className="sc-input sc-textarea"
                        value={devNote}
                        maxLength={DEV_NOTE_MAX}
                        rows={4}
                        required
                        onChange={(e) => setDevNote(e.target.value)}
                        placeholder={t("devNotePlaceholder")}
                      />
                      <span className="sc-note sc-num" style={{ textAlign: "right" }}>
                        {devNote.length} / {DEV_NOTE_MAX}
                      </span>
                    </label>
                  </div>
                )}
                <label className="sc-field">
                  <span className="sc-label">{t("yourNameLabel")}</span>
                  <input
                    className="sc-input"
                    value={form.player_name}
                    maxLength={80}
                    autoComplete="nickname"
                    onChange={(e) => setForm({ ...form, player_name: e.target.value })}
                    placeholder={user?.username ?? ""}
                  />
                </label>
                <label className="sc-field">
                  <span className="sc-label">{t("emailLabel")}</span>
                  <input
                    className="sc-input"
                    type="email"
                    value={form.email}
                    maxLength={255}
                    autoComplete="email"
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                </label>
                <div>
                  <Turnstile onToken={setCaptchaToken} />
                </div>
                <button
                  type="submit"
                  className="sc-btn is-orange lg block"
                  disabled={
                    sending ||
                    !form.skin_name.trim() ||
                    !rarity ||
                    (needsNote && !devNote.trim()) ||
                    !captchaToken
                  }
                >
                  {sending ? (
                    <>
                      <PixelSpinner /> {t("submitting")}
                    </>
                  ) : (
                    t("submitSkin")
                  )}
                </button>
                <p className="sc-note">{t("submitConsent")}</p>
              </div>
            </form>
          </div>
        ) : step === "done" ? (
          <div className="sc-result">
            <div className="sc-result-h">
              <PixelGlyph name="check" size={32} /> {t("doneTitle")}
            </div>
            <div className="sc-result-b">
              {weapon && result && (
                <div className="sc-showcase" style={{ width: "100%", minHeight: 180 }}>
                  <SkinPreview weapon={weapon} pixels={result.pixels} scale={5} />
                </div>
              )}
              {picked && (
                <div
                  className={`sc-rarity-bar ${picked.animated ? "is-animated" : ""}`}
                  style={{ "--rc": picked.color, width: "100%" } as CSSProperties}
                >
                  {form.skin_name.trim() && <b>{form.skin_name.trim()}</b>} {picked.label}
                </div>
              )}
              <p>{t("doneBody")}</p>
              {picked?.animated && <p className="sc-orange">{t("exoticDone")}</p>}
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center" }}>
                <button
                  type="button"
                  className="sc-btn is-orange"
                  onClick={() => {
                    setResult(null);
                    setWeapon(null);
                    setStep("categories");
                    setForm({ skin_name: "", player_name: form.player_name, email: form.email });
                    setRarity(null);
                    setDevNote("");
                  }}
                >
                  {t("createAnother")}
                </button>
                {user && (
                  <Link to="/skincreator/my-skins" className="sc-btn">
                    <PixelGlyph name="images" size={18} /> {t("mySkins")}
                  </Link>
                )}
                <Link to="/" className="sc-btn is-ghost">
                  {t("backToSiteBtn")}
                </Link>
              </div>
            </div>
          </div>
        ) : null}

        <CommunityGallery
          userKey={user?.username ?? null}
          weaponNames={[...new Set(weapons.map((w) => w.name))].sort()}
        />
      </div>

      <ScConfirm
        open={!!pendingLeave}
        title={t("leaveTitle")}
        body={t("leaveBody")}
        confirmLabel={t("leave")}
        cancelLabel={t("stay")}
        onConfirm={() => {
          const go = pendingLeave;
          setPendingLeave(null);
          setDirty(false);
          go?.();
        }}
        onCancel={() => setPendingLeave(null)}
      />
    </main>
  );
}
