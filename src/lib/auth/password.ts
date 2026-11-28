/**
 * Hashing PIN/password (`BR-15`).
 *
 * Memakai `scrypt` dari `node:crypto` — KDF memory-hard yang sudah ada di
 * Node, jadi tidak menambah dependensi. docs/02 `BR-15` menyebut
 * "Argon2id/bcrypt"; scrypt sekelas untuk keperluan ini dan bisa ditukar ke
 * Argon2id nanti tanpa mengubah pemanggil, karena format hash menyimpan nama
 * algoritma dan parameternya.
 *
 * Format tersimpan: `scrypt$N$r$p$<salt base64>$<hash base64>`
 */
import {
  randomBytes,
  scrypt as scryptCb,
  type ScryptOptions,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";

// promisify memilih overload 3 argumen, jadi tipenya ditegaskan di sini
// supaya opsi N/r/p tetap bisa dikirim.
const scrypt = promisify(scryptCb) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: ScryptOptions
) => Promise<Buffer>;

const PARAMS = { N: 16384, r: 8, p: 1, keyLength: 32, saltLength: 16 } as const;

export async function hashPassword(plain: string): Promise<string> {
  if (!plain) throw new Error("PIN/password tidak boleh kosong");
  const salt = randomBytes(PARAMS.saltLength);
  const derived = (await scrypt(plain.normalize("NFKC"), salt, PARAMS.keyLength, {
    N: PARAMS.N,
    r: PARAMS.r,
    p: PARAMS.p,
  }));

  return [
    "scrypt",
    PARAMS.N,
    PARAMS.r,
    PARAMS.p,
    salt.toString("base64"),
    derived.toString("base64"),
  ].join("$");
}

export async function verifyPassword(
  plain: string,
  stored: string
): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;

  const [, nRaw, rRaw, pRaw, saltB64, hashB64] = parts;
  const N = Number(nRaw);
  const r = Number(rRaw);
  const p = Number(pRaw);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) {
    return false;
  }

  const expected = Buffer.from(String(hashB64), "base64");
  const derived = (await scrypt(
    plain.normalize("NFKC"),
    Buffer.from(String(saltB64), "base64"),
    expected.length,
    // maxmem perlu dinaikkan karena default Node tidak cukup untuk N besar.
    { N, r, p, maxmem: 64 * 1024 * 1024 }
  ));

  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

/** Normalisasi kode login: trim + uppercase (`BR-15`). */
export function normalizeUserCode(input: string): string {
  return input.trim().toUpperCase();
}
