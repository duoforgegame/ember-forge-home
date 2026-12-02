import type { CSSProperties, ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

/** Skin Creator dialog in the Unboxed window style: header strip with accent pip, flat body. */
export function ScDialog({
  open,
  onOpenChange,
  title,
  description,
  accent,
  wide = false,
  huge = false,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  accent?: string;
  wide?: boolean;
  /** Extra wide, for showing a skin large. */
  huge?: boolean;
  children?: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={`sc-dialog max-h-[88vh] overflow-y-auto ${huge ? "sm:max-w-3xl" : wide ? "sm:max-w-xl" : "sm:max-w-md"}`}
        style={accent ? ({ "--ac": accent } as CSSProperties) : undefined}
      >
        <DialogTitle className="sc-dialog-h">{title}</DialogTitle>
        <div className="sc-dialog-b">
          {description ? (
            <DialogDescription className="sc-dialog-desc">{description}</DialogDescription>
          ) : (
            <DialogDescription className="sr-only">{title}</DialogDescription>
          )}
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Yes / no question in the same window style. */
export function ScConfirm({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  danger = true,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: ReactNode;
  body: ReactNode;
  confirmLabel: ReactNode;
  cancelLabel: ReactNode;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ScDialog
      open={open}
      onOpenChange={(o) => {
        if (!o && !busy) onCancel();
      }}
      title={title}
      description={body}
      accent={danger ? "var(--sc-red)" : undefined}
    >
      <div className="sc-dialog-foot">
        <button type="button" className="sc-btn sm" onClick={onCancel} disabled={busy}>
          {cancelLabel}
        </button>
        <button
          type="button"
          className={`sc-btn sm ${danger ? "is-red" : "is-orange"}`}
          onClick={onConfirm}
          disabled={busy}
          autoFocus
        >
          {confirmLabel}
        </button>
      </div>
    </ScDialog>
  );
}
