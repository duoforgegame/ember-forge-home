import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { PixelGlyph, PixelSpinner } from "@/components/skin/PixelGlyph";
import "@/components/skin/skincreator.css";
import { confirmPasswordReset } from "@/lib/skinauth";
import { SkinLanguageSwitcher } from "@/components/SkinLanguageSwitcher";
import { useSkinT } from "@/lib/skin-i18n";

export default function ResetPassword() {
  const { t } = useSkinT();
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async () => {
    if (password.length < 8) {
      toast.error(t("passwordTooShort"));
      return;
    }
    if (password !== confirm) {
      toast.error(t("passwordsNoMatch"));
      return;
    }
    setBusy(true);
    try {
      await confirmPasswordReset(token, password);
      setDone(true);
    } catch (e) {
      toast.error((e as Error).message || t("linkInvalid"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="sc">
      <div className="sc-wrap" style={{ maxWidth: 520 }}>
        <header className="sc-top">
          <Link to="/skincreator" className="sc-crumb">
            <PixelGlyph name="back" size={16} /> {t("skinCreator")}
          </Link>
          <SkinLanguageSwitcher />
        </header>

        <div className="sc-panel" style={{ marginTop: 32 }}>
          <div className="sc-panel-h">
            {t("newPassword1")} {t("newPassword2")}
          </div>
          {!token ? (
            <div className="sc-panel-b">
              <p className="sc-red">{t("linkInvalid")}</p>
            </div>
          ) : done ? (
            <div className="sc-panel-b">
              <p className="sc-muted">{t("passwordChanged")}</p>
              <Link to="/skincreator" className="sc-btn is-orange block">
                {t("goToSkinCreator")}
              </Link>
            </div>
          ) : (
            <form
              className="sc-panel-b"
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <label className="sc-field">
                <span className="sc-label">{t("newPasswordLabel")}</span>
                <input
                  className="sc-input"
                  type="password"
                  value={password}
                  maxLength={200}
                  autoComplete="new-password"
                  autoFocus
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <label className="sc-field">
                <span className="sc-label">{t("confirmPassword")}</span>
                <input
                  className="sc-input"
                  type="password"
                  value={confirm}
                  maxLength={200}
                  autoComplete="new-password"
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </label>
              <button
                type="submit"
                className="sc-btn is-orange block"
                disabled={busy || !password || !confirm}
              >
                {busy && <PixelSpinner />} {t("savePassword")}
              </button>
              <p className="sc-note">{t("resetLinkNote")}</p>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
