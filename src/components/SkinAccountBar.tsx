import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  getSkinUser,
  requestPasswordReset,
  skinLogin,
  skinLogout,
  skinRegister,
  type SkinUser,
} from "@/lib/skinauth";
import { useSkinT } from "@/lib/skin-i18n";
import { PixelGlyph, PixelSpinner } from "@/components/skin/PixelGlyph";
import { ScDialog } from "@/components/skin/ScDialog";

type Mode = "login" | "register" | "forgot" | null;

export function SkinAccountBar({ onUserChange }: { onUserChange?: (u: SkinUser | null) => void }) {
  const { t } = useSkinT();
  const [user, setUser] = useState<SkinUser | null>(() => getSkinUser());
  const [mode, setMode] = useState<Mode>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [email, setEmail] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [resetSent, setResetSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const apply = (u: SkinUser | null) => {
    setUser(u);
    onUserChange?.(u);
  };

  const close = () => {
    setMode(null);
    setPassword("");
    setConfirm("");
    setResetSent(false);
  };

  const submit = async () => {
    if (busy || !username.trim() || !password) return;
    if (mode === "register" && password !== confirm) {
      toast.error(t("passwordsNoMatch"));
      return;
    }
    setBusy(true);
    try {
      const u =
        mode === "register"
          ? await skinRegister(username.trim(), password, email.trim() || undefined)
          : await skinLogin(username.trim(), password);
      apply(u);
      toast.success(
        mode === "register"
          ? `${t("accountCreated")}, ${u.username}!`
          : `${t("welcomeBack")}, ${u.username}!`,
      );
      close();
    } catch (e) {
      toast.error((e as Error).message || t("somethingWrong"));
    } finally {
      setBusy(false);
    }
  };

  const sendReset = async () => {
    if (busy || !identifier.trim()) return;
    setBusy(true);
    try {
      await requestPasswordReset(identifier.trim());
      setResetSent(true);
    } catch (e) {
      toast.error((e as Error).message || t("somethingWrong"));
    } finally {
      setBusy(false);
    }
  };

  const title =
    mode === "register"
      ? t("createAccount")
      : mode === "forgot"
        ? t("forgotPassword")
        : t("signIn");
  const description = resetSent
    ? t("resetSentShort")
    : mode === "forgot"
      ? t("resetDescription")
      : t("signInDescription");

  return (
    <>
      <div className={`sc-panel sc-account ${user ? "is-user" : ""}`}>
        <span className="sc-avatar">
          <PixelGlyph name="user" size={18} />
        </span>
        {user ? (
          <>
            <div className="sc-grow">
              {t("signedInAs")} <strong>{user.username}</strong>
            </div>
            <div className="sc-account-actions">
              <Link to="/skincreator/my-skins" className="sc-btn sm">
                <PixelGlyph name="images" size={18} /> {t("mySkins")}
              </Link>
              <button
                type="button"
                className="sc-btn sm is-ghost"
                onClick={() => {
                  skinLogout();
                  apply(null);
                }}
              >
                <PixelGlyph name="door" size={18} /> {t("signOut")}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="sc-grow">
              {t("guestLine1")} <strong>{t("guestAsGuest")}</strong>
              {t("guestLine2")}
            </div>
            <div className="sc-account-actions">
              <button type="button" className="sc-btn sm" onClick={() => setMode("login")}>
                {t("signIn")}
              </button>
              <button
                type="button"
                className="sc-btn sm is-orange"
                onClick={() => setMode("register")}
              >
                <PixelGlyph name="plus" size={18} /> {t("createAccount")}
              </button>
            </div>
          </>
        )}
      </div>

      <ScDialog
        open={mode !== null}
        onOpenChange={(o) => (o ? null : close())}
        title={title}
        description={description}
      >
        {mode === "forgot" ? (
          resetSent ? (
            <>
              <p className="sc-dialog-desc">{t("resetSentLong")}</p>
              <button
                type="button"
                className="sc-btn block"
                onClick={() => {
                  setResetSent(false);
                  setMode("login");
                }}
              >
                {t("backToSignIn")}
              </button>
            </>
          ) : (
            <form
              className="sc-panel-b"
              style={{ padding: 0 }}
              onSubmit={(e) => {
                e.preventDefault();
                sendReset();
              }}
            >
              <label className="sc-field">
                <span className="sc-label">{t("usernameOrEmail")}</span>
                <input
                  className="sc-input"
                  value={identifier}
                  maxLength={255}
                  autoFocus
                  onChange={(e) => setIdentifier(e.target.value)}
                />
              </label>
              <button
                type="submit"
                className="sc-btn is-orange block"
                disabled={busy || !identifier.trim()}
              >
                {busy && <PixelSpinner />} {t("sendResetLink")}
              </button>
              <button type="button" className="sc-link" onClick={() => setMode("login")}>
                {t("backToSignIn")}
              </button>
            </form>
          )
        ) : (
          <form
            className="sc-panel-b"
            style={{ padding: 0 }}
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <label className="sc-field">
              <span className="sc-label">{t("username")}</span>
              <input
                className="sc-input"
                value={username}
                maxLength={24}
                autoComplete="username"
                autoFocus
                onChange={(e) => setUsername(e.target.value)}
              />
            </label>
            <label className="sc-field">
              <span className="sc-label">{t("password")}</span>
              <input
                className="sc-input"
                type="password"
                value={password}
                maxLength={200}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            {mode === "register" && (
              <>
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
                <label className="sc-field">
                  <span className="sc-label">{t("emailOptionalReset")}</span>
                  <input
                    className="sc-input"
                    type="email"
                    value={email}
                    maxLength={255}
                    autoComplete="email"
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  <span className="sc-note">{t("noEmailWarning")}</span>
                </label>
              </>
            )}
            <button
              type="submit"
              className="sc-btn is-orange block"
              disabled={busy || !username.trim() || !password}
            >
              {busy && <PixelSpinner />} {mode === "register" ? t("createAccount") : t("signIn")}
            </button>
            {mode === "login" && (
              <button type="button" className="sc-link" onClick={() => setMode("forgot")}>
                {t("forgotPassword")}
              </button>
            )}
            <button
              type="button"
              className="sc-link"
              onClick={() => setMode(mode === "register" ? "login" : "register")}
            >
              {mode === "register" ? t("haveAccount") : t("noAccountYet")}
            </button>
          </form>
        )}
      </ScDialog>
    </>
  );
}
