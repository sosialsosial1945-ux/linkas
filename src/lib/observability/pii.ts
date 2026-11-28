/**
 * Lapis pertama penyaringan PII (UU PDP — AGENTS.md aturan #7).
 * Collector OTel punya lapis kedua (attributes/drop_pii).
 */
export const FORBIDDEN_PII_KEYS = new Set([
  "pin",
  "password",
  "password_hash",
  "passwordhash",
  "passphrase",
  "user.pin",
  "user.password",
  "customer.account_number",
  "customer.card_number",
  "customer.nik",
  "accountnumber",
  "account_number",
  "cardnumber",
  "card_number",
  "nik",
  "ktp",
  "secret",
  "token",
  "access_token",
  "refresh_token",
  "session_secret",
  "sessionid",
  "session_id",
  "apikey",
  "api_key",
  "x-api-key",
  "private_key",
  "authorization",
  "cookie",
  "cookies",
  "set-cookie",
  "db.user",
  "db.statement",
  "http.request.header.authorization",
  "http.request.header.cookie",
  "http.request.header.x_api_key",
  "http.response.header.set_cookie",
]);

export type SpanAttributeValue = string | number | boolean;

/**
 * Menghapus kredensial inline dari string bebas (pesan error, URL koneksi DB/Redis,
 * header Authorization, query string token) sebelum dikirim ke log/trace/Sentry.
 */
export function scrubStringSecrets(input: string): string {
  return input
    // Redact user:password@ di URI (postgresql://, redis://, rediss://, https://, dll.)
    .replace(
      /\b([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]*):([^/\s@]+)@/gi,
      "$1[REDACTED]:[REDACTED]@"
    )
    // Redact Bearer / Basic tokens
    .replace(
      /\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi,
      "$1 [REDACTED]"
    )
    // Redact pola key=value atau key: value untuk secret sensitif di query string / pesan
    .replace(
      /\b(pin|password|passphrase|secret|token|api_?key|authorization|cookie)\s*([=:])\s*([^\s&,;"']+)/gi,
      "$1$2[REDACTED]"
    );
}

export function isForbiddenPiiKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (FORBIDDEN_PII_KEYS.has(lower)) return true;
  return (
    lower.includes("password") ||
    lower.includes("passphrase") ||
    lower.includes("secret") ||
    lower.includes("private_key") ||
    lower.includes("api_key") ||
    lower.includes("apikey") ||
    lower.includes("token") ||
    lower.endsWith(".pin") ||
    lower.endsWith("_pin") ||
    lower.includes("card_number") ||
    lower.includes("cardnumber") ||
    lower.includes("account_number") ||
    lower.includes("accountnumber") ||
    lower.includes("authorization") ||
    lower.includes("cookie") ||
    lower === "db.user" ||
    lower === "db.statement"
  );
}

export function sanitizeAttributes(
  attrs: Record<string, SpanAttributeValue | undefined | null> = {}
): Record<string, SpanAttributeValue> {
  const clean: Record<string, SpanAttributeValue> = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null) continue;
    if (isForbiddenPiiKey(key)) continue;
    clean[key] = typeof value === "string" ? scrubStringSecrets(value) : value;
  }
  return clean;
}

export function scrubObjectPii<T>(input: T): T {
  if (typeof input === "string") {
    return scrubStringSecrets(input) as T;
  }
  if (!input || typeof input !== "object") return input;
  if (Array.isArray(input)) {
    return input.map((item) => scrubObjectPii(item)) as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (isForbiddenPiiKey(k)) {
      out[k] = "[REDACTED]";
    } else if (typeof v === "string") {
      out[k] = scrubStringSecrets(v);
    } else if (v && typeof v === "object") {
      out[k] = scrubObjectPii(v);
    } else {
      out[k] = v;
    }
  }
  return out as T;
}
