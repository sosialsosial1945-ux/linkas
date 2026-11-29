import { CheckCircle2, Clock3, XCircle } from "lucide-react";

export type BadgeTone = "success" | "warning" | "danger";

interface StatusBadgeProps {
  tone: BadgeTone;
  label: string;
}

/**
 * Status badge non-interaktif (docs/04 §4.9 #5):
 * Selalu menggabungkan ikon + teks, tanpa shadow, tanpa interaksi klik.
 */
export function StatusBadge({ tone, label }: StatusBadgeProps) {
  const palette =
    tone === "success"
      ? { color: "var(--status-success)", backgroundColor: "var(--status-success-soft)" }
      : tone === "warning"
        ? { color: "var(--status-warning)", backgroundColor: "var(--status-warning-soft)" }
        : { color: "var(--status-danger)", backgroundColor: "var(--status-danger-soft)" };

  return (
    <span className="lk-status-badge" style={palette}>
      {tone === "success" && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      {tone === "warning" && <Clock3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      {tone === "danger" && <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      <span>{label}</span>
    </span>
  );
}
