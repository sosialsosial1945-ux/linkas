"use client";

import { useEffect, useId, useRef } from "react";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Native modal <dialog> sesuai modern-web-guidance (`dialog`):
 * - Menggunakan `showModal()` tanpa `role="dialog"` / `aria-modal` manual.
 * - `autofocus` ditempatkan pada tombol aman (`Batal`) saat aksi destruktif.
 * - Mereset `dialog.returnValue = ""` setiap kali ditutup.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = "Batal",
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = "";
    }
    onCancel();
  };

  return (
    <dialog
      ref={dialogRef}
      className="lk-dialog"
      aria-labelledby={titleId}
      onClose={handleClose}
      onCancel={(e) => {
        if (busy) {
          e.preventDefault();
        }
      }}
    >
      <div className="p-6">
        <h1 id={titleId} className="text-lg font-bold leading-snug">
          {title}
        </h1>
        <p
          className="mt-2 text-sm leading-relaxed"
          style={{ color: "var(--text-secondary)" }}
        >
          {description}
        </p>
        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            autoFocus={destructive}
            disabled={busy}
            onClick={onCancel}
            className="lk-btn-secondary w-full sm:w-auto"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`${destructive ? "lk-btn-danger" : "lk-btn-primary"} w-full sm:w-auto`}
          >
            {busy ? "Memproses…" : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
