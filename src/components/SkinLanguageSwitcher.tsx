import { useEffect, useState } from "react";
import flagUs from "@/assets/flag-us.png";
import flagDe from "@/assets/flag-de.png";
import flagCn from "@/assets/flag-cn.png";
import flagJp from "@/assets/flag-jp.png";

export type SkinLang = "en" | "de" | "zh" | "ja";

const LANGS: { code: SkinLang; label: string; flag: string }[] = [
  { code: "en", label: "English", flag: flagUs },
  { code: "de", label: "Deutsch", flag: flagDe },
  { code: "zh", label: "中文", flag: flagCn },
  { code: "ja", label: "日本語", flag: flagJp },
];

const STORAGE_KEY = "skincreator_lang";

export function getSkinLang(): SkinLang {
  let v: string | null = null;
  try {
    v = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
  } catch {
    /* storage blocked: stay on English */
  }
  return LANGS.some((l) => l.code === v) ? (v as SkinLang) : "en";
}

export function SkinLanguageSwitcher({ className = "" }: { className?: string }) {
  const [lang, setLang] = useState<SkinLang>("en");

  useEffect(() => setLang(getSkinLang()), []);

  const pick = (code: SkinLang) => {
    setLang(code);
    try {
      localStorage.setItem(STORAGE_KEY, code);
    } catch {
      /* not persisted */
    }
    document.documentElement.lang = code;
    window.dispatchEvent(new CustomEvent("skinlangchange", { detail: code }));
  };

  return (
    <div className={`sc-langs ${className}`} role="group" aria-label="Language">
      {LANGS.map((l) => (
        <button
          key={l.code}
          type="button"
          onClick={() => pick(l.code)}
          title={l.label}
          aria-label={l.label}
          aria-pressed={lang === l.code}
          className="sc-flag"
        >
          <img src={l.flag} alt="" aria-hidden />
        </button>
      ))}
    </div>
  );
}
