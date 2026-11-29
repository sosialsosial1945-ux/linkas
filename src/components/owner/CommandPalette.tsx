"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  FileSpreadsheet,
  LayoutDashboard,
  ReceiptText,
  Search,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import type { OutletDto } from "@/types/api";

interface CommandItem {
  id: string;
  label: string;
  hint: string;
  href: string;
  group: "Navigasi" | "Gerai";
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

const STATIC_COMMANDS: CommandItem[] = [
  {
    id: "nav-dashboard",
    label: "Ringkasan 6 gerai & AI insights",
    hint: "SCR-06 · Dashboard Owner",
    href: "/owner/dashboard",
    group: "Navigasi",
  },
  {
    id: "nav-transaksi",
    label: "Detail transaksi & ekspor CSV",
    hint: "SCR-07 · Filter multi-dimensi",
    href: "/owner/transaksi",
    group: "Navigasi",
  },
  {
    id: "nav-pembatalan",
    label: "Antrean persetujuan pembatalan",
    hint: "SCR-08 · Approve / Tolak & Arsip",
    href: "/owner/pembatalan",
    group: "Navigasi",
  },
  {
    id: "nav-pengeluaran",
    label: "Pengeluaran, P&L & uang belum kembali",
    hint: "SCR-09 · OpEx Gerai/Pusat & Piutang",
    href: "/owner/pengeluaran",
    group: "Navigasi",
  },
  {
    id: "nav-pengaturan",
    label: "Pengaturan master, tarif 3 mode & audit log",
    hint: "SCR-10 · Gerai, Pegawai, Produk, Tarif",
    href: "/owner/pengaturan",
    group: "Navigasi",
  },
];

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const [query, setQuery] = useState("");
  const [outlets, setOutlets] = useState<OutletDto[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setQuery("");
      setActiveIdx(0);
      dialog.showModal();
      window.setTimeout(() => inputRef.current?.focus(), 20);
      if (outlets.length === 0) {
        apiFetch<OutletDto[]>("/api/v1/outlets")
          .then(setOutlets)
          .catch(() => {});
      }
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, outlets.length]);

  const items = useMemo<CommandItem[]>(() => {
    const outletCommands: CommandItem[] = outlets.map((o) => ({
      id: `outlet-${o.id}`,
      label: `${o.code} · ${o.name}`,
      hint: "Lihat detail transaksi gerai ini",
      href: `/owner/transaksi?outletId=${o.id}`,
      group: "Gerai",
    }));
    const all = [...STATIC_COMMANDS, ...outletCommands];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (i) => i.label.toLowerCase().includes(q) || i.hint.toLowerCase().includes(q)
    );
  }, [outlets, query]);

  const handleClose = () => {
    if (dialogRef.current) dialogRef.current.returnValue = "";
    onClose();
  };

  const selectItem = (item: CommandItem) => {
    handleClose();
    router.push(item.href);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" && items[activeIdx]) {
      e.preventDefault();
      selectItem(items[activeIdx]);
    }
  };

  const iconFor = (item: CommandItem) => {
    if (item.group === "Gerai") return <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />;
    if (item.id === "nav-dashboard") return <LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden="true" />;
    if (item.id === "nav-transaksi") return <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />;
    if (item.id === "nav-pembatalan") return <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />;
    if (item.id === "nav-pengeluaran") return <ReceiptText className="h-4 w-4 shrink-0" aria-hidden="true" />;
    return <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />;
  };

  return (
    <dialog
      ref={dialogRef}
      className="lk-dialog"
      style={{ width: "min(540px, calc(100dvw - 24px))" }}
      aria-labelledby={titleId}
      onClose={handleClose}
    >
      <div className="p-4" onKeyDown={handleKeyDown}>
        <h1 id={titleId} className="visually-hidden">
          Pencarian cepat Portal Owner LinKas
        </h1>
        <div
          className="flex items-center gap-2.5 border-b pb-3"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <Search className="h-4 w-4 shrink-0" style={{ color: "var(--text-muted)" }} aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            placeholder="Lompat ke halaman atau gerai (G1–G6)…"
            aria-label="Cari menu atau gerai"
            className="w-full bg-transparent text-sm outline-none"
          />
          <button
            type="button"
            onClick={handleClose}
            aria-label="Tutup pencarian cepat"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg"
            style={{ color: "var(--text-muted)" }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <ul className="mt-2 max-h-80 space-y-1 overflow-y-auto" role="listbox">
          {items.length === 0 ? (
            <li className="px-3 py-6 text-center text-xs" style={{ color: "var(--text-muted)" }}>
              Menu atau gerai tidak ditemukan.
            </li>
          ) : (
            items.map((item, idx) => {
              const selected = idx === activeIdx;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => selectItem(item)}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors"
                    style={{
                      backgroundColor: selected ? "var(--accent-primary-soft)" : "transparent",
                      color: selected ? "var(--accent-primary)" : "var(--text-primary)",
                    }}
                  >
                    {iconFor(item)}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{item.label}</span>
                      <span className="block truncate text-xs" style={{ color: "var(--text-muted)" }}>
                        {item.hint}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </dialog>
  );
}
