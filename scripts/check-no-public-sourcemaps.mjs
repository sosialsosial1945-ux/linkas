#!/usr/bin/env node
// Gagal (exit 1) bila build production menyisakan source map yang bakal
// diserve publik: file `*.map` di `.next/static` / `public`, atau komentar
// `sourceMappingURL` di chunk JS/CSS klien. Dipakai CI & Dockerfile.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import path from "node:path";

const roots = process.argv.slice(2);
const targets = roots.length > 0 ? roots : [".next/static", "public"];

const leaks = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(full);
    } else if (name.endsWith(".map")) {
      leaks.push(`${full} (file source map)`);
    } else if (/\.(m?js|css)$/.test(name)) {
      const tail = readFileSync(full, "utf8").slice(-512);
      if (/[#@] sourceMappingURL=/.test(tail)) {
        leaks.push(`${full} (komentar sourceMappingURL)`);
      }
    }
  }
}

let scanned = 0;
for (const t of targets) {
  if (!existsSync(t)) continue;
  scanned += 1;
  walk(t);
}

if (scanned === 0) {
  console.error(`Tidak ada folder untuk dicek: ${targets.join(", ")}. Jalankan build dulu.`);
  process.exit(1);
}
if (leaks.length > 0) {
  console.error(`Source map publik terdeteksi (${leaks.length}):`);
  for (const l of leaks.slice(0, 50)) console.error(`  - ${l}`);
  process.exit(1);
}
console.log(`OK: tidak ada source map publik di ${targets.filter(existsSync).join(", ")}.`);
