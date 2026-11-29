"use client";

import { useRef, useState } from "react";
import { AlertCircle, Camera, CheckCircle2, FileText, Loader2, Sparkles } from "lucide-react";
import { apiFetch, LinkKasApiError } from "@/lib/api/client";
import { formatRupiah } from "@/lib/utils";
import type { ParseReceiptResponse } from "@/types/api";

interface ReceiptScannerCardProps {
  onParsed: (result: ParseReceiptResponse) => void;
}

const DEMO_RECEIPTS = [
  {
    id: "edc-tarik",
    label: "Struk EDC · Rp500rb",
    rawText: [
      "BRI LINK MINI ATM EDC",
      "TID: 10293844  MID: 00001928374",
      "TARIK TUNAI DEBIT",
      "KARTU: 5221 8400 1234 9876",
      "NO. REF: REF8821",
      "NOMINAL: Rp 500.000",
      "ADMIN: Rp 10.000",
      "STATUS: BERHASIL",
    ].join("\n"),
  },
  {
    id: "mobile-transfer",
    label: "Mobile · Rp1,5jt",
    rawText: [
      "BRILink Mobile",
      "Transaksi Berhasil",
      "Layanan: Transfer Antar Bank BCA",
      "No. Ref: BM991248",
      "Jumlah: Rp1.500.000",
      "Biaya Admin: Rp10.000",
    ].join("\n"),
  },
] as const;

/**
 * Kompres foto struk di sisi browser memakai `<canvas>` agar ukuran upload ringan
 * (~150–300 KB) dan cepat pada jaringan 3G/4G gerai.
 */
async function compressImageToBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Gagal membaca file gambar."));
      el.src = bitmapUrl;
    });

    const maxWidth = 1280;
    const scale = img.width > maxWidth ? maxWidth / img.width : 1;
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas tidak tersedia.");
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    const commaIdx = dataUrl.indexOf(",");
    return {
      base64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
      mimeType: "image/jpeg",
    };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export function ReceiptScannerCard({ onParsed }: ReceiptScannerCardProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [textModeOpen, setTextModeOpen] = useState(false);
  const [rawText, setRawText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ParseReceiptResponse | null>(null);

  const callParseApi = async (body: {
    imageBase64?: string;
    mimeType?: string;
    rawText?: string;
  }) => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<ParseReceiptResponse>("/api/v1/receipts/parse", {
        method: "POST",
        body,
      });
      setLastResult(res);
      onParsed(res);
    } catch (err) {
      setError(
        err instanceof LinkKasApiError
          ? err.message
          : "Gagal membaca struk. Periksa koneksi atau isi nominal secara manual, ya."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setError("Pilih file gambar struk (JPG, PNG, atau WebP).");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const { base64, mimeType } = await compressImageToBase64(file);
      await callParseApi({ imageBase64: base64, mimeType });
    } catch {
      setError("Gagal memproses foto struk. Coba ambil ulang foto atau tempel teks struk.");
      setBusy(false);
    }
  };

  const handleParseText = async () => {
    if (!rawText.trim()) {
      setError("Tempel teks struk atau pilih contoh struk demo terlebih dahulu.");
      return;
    }
    await callParseApi({ rawText: rawText.trim() });
  };

  return (
    <section
      aria-label="Pembaca struk EDC atau BRILink Mobile"
      className="space-y-2.5 rounded-3xl border p-4"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
      }}
    >
      <p className="flex items-center gap-1.5 text-xs font-bold">
        <Sparkles className="h-3.5 w-3.5" style={{ color: "var(--accent-warm)" }} aria-hidden="true" />
        <span>Baca struk otomatis</span>
      </p>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
        aria-label="Foto atau pilih struk transaksi"
      />

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
          className="lk-btn-secondary min-h-[42px] w-full px-3 text-xs"
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Camera className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{busy ? "Membaca…" : "Foto Struk"}</span>
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => setTextModeOpen((v) => !v)}
          className="lk-btn-secondary min-h-[42px] w-full px-3 text-xs"
          style={{
            borderColor: textModeOpen ? "var(--accent-primary)" : undefined,
            color: textModeOpen ? "var(--accent-primary)" : undefined,
          }}
        >
          <FileText className="h-4 w-4" aria-hidden="true" />
          <span>{textModeOpen ? "Tutup Teks" : "Teks / Contoh"}</span>
        </button>
      </div>

      {textModeOpen && (
        <div
          className="space-y-2.5 rounded-2xl border p-3"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
              Contoh:
            </span>
            {DEMO_RECEIPTS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                disabled={busy}
                onClick={() => {
                  setRawText(sample.rawText);
                  void callParseApi({ rawText: sample.rawText });
                }}
                className="min-h-[32px] rounded-xl border px-2.5 text-left text-[11px] font-semibold transition-colors"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-strong)",
                  color: "var(--accent-primary)",
                }}
              >
                {sample.label}
              </button>
            ))}
          </div>

          <textarea
            rows={4}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Tempel teks struk di sini…"
            aria-label="Teks struk transaksi"
            className="lk-input min-h-[84px] font-mono text-xs"
          />
          <button
            type="button"
            disabled={busy}
            onClick={handleParseText}
            className="lk-btn-primary min-h-[40px] w-full text-xs"
          >
            {busy ? "Membaca…" : "Baca Struk"}
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-2xl px-3 py-2.5 text-xs font-medium"
          style={{
            backgroundColor: "var(--status-danger-soft)",
            color: "var(--status-danger)",
          }}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {lastResult && (
        <div
          className="rounded-2xl border px-3.5 py-2.5 text-xs leading-snug"
          style={{
            backgroundColor: lastResult.warning
              ? "var(--status-warning-soft)"
              : "var(--status-success-soft)",
            borderColor: lastResult.warning
              ? "color-mix(in srgb, var(--status-warning) 35%, transparent)"
              : "color-mix(in srgb, var(--status-success) 35%, transparent)",
            color: lastResult.warning ? "var(--status-warning)" : "var(--status-success)",
          }}
        >
          {lastResult.warning ? (
            <p>{lastResult.warning}</p>
          ) : (
            <p className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Terbaca ({lastResult.source === "GEMINI_VISION" ? "AI Vision" : "Otomatis"}):{" "}
                <strong>{lastResult.matchedProductName ?? "Layanan"}</strong>
                {lastResult.principalAmount ? ` · ${formatRupiah(lastResult.principalAmount)}` : ""}
              </span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
