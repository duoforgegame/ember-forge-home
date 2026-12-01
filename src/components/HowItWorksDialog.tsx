import { useState } from "react";
import { useSkinT } from "@/lib/skin-i18n";
import { PixelGlyph } from "@/components/skin/PixelGlyph";
import { ScDialog } from "@/components/skin/ScDialog";

export function HowItWorksDialog() {
  const [open, setOpen] = useState(false);
  const { t } = useSkinT();

  const steps = [1, 2, 3, 4, 5].map((n) => ({
    title: t(`hiwStep${n}Title`),
    body: t(`hiwStep${n}Body`),
  }));

  return (
    <>
      <button type="button" className="sc-btn sm" onClick={() => setOpen(true)}>
        <PixelGlyph name="help" size={18} /> {t("howItWorks")}
      </button>

      <ScDialog
        open={open}
        onOpenChange={setOpen}
        title={t("hiwTitle")}
        description={t("hiwDescription")}
        wide
      >
        <ol className="sc-steplist">
          {steps.map((s, i) => (
            <li key={i}>
              <span className="n">{i + 1}</span>
              <div>
                {/* step titles already carry their own number ("1. Pick a category"), drop it */}
                <b>{s.title.replace(/^\s*\d+[.)]\s*/, "")}</b>
                <p>{s.body}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="sc-box is-gold">
          <b className="sc-gold">{t("hiwGoodToKnow")}</b>
          <p>{t("hiwGoodToKnowBody")}</p>
        </div>

        <div className="sc-box">
          <b>{t("hiwAccountTitle")}</b>
          <p>{t("hiwAccountBody")}</p>
        </div>
      </ScDialog>
    </>
  );
}
