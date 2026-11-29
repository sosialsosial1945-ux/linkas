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
  "otp",
  "otp_code",
  "otpcode",
  "verification_code",
  "verificationcode",
  "auth.otp",
  "wa",
  "whatsapp",
  "no_wa",
  "nowa",
  "no_hp",
  "nohp",
  "hp",
  "phone",
  "phone_number",
  "phonenumber",
  "mobile",
  "msisdn",
  "customer.phone",
  "customer.wa",
  "customer.account_number",
  "customer.card_number",
  "customer.nik",
  "accountnumber",
  "account_number",
  "cardnumber",
  "card_number",
  "nik",
  "ktp",
  "qris_payload",
  "qrispayload",
  "qris_raw",
  "qrisraw",
  "qris_data",
  "qris_string",
  "qr_payload",
  "qr_string",
  "emv_payload",
  "emvpayload",
  "payment.qris_payload",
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
 * Menghapus kredensial & data sensitif inline dari string bebas (pesan error,
 * URL koneksi DB/Redis, header Authorization, query string token/OTP, nomor WA,
 * dan payload EMV QRIS) sebelum dikirim ke log/trace/Sentry.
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
    // Redact payload EMVCo QRIS mentah (diawali 000201 + >=24 karakter non-spasi)
    .replace(/\b000201[^\s"'&,;]{24,}/g, "[REDACTED_QRIS]")
    // Redact pola key=value atau key: value untuk secret/OTP/WA sensitif di query string / pesan
    .replace(
      /\b(pin|otp|otp_?code|password|passphrase|secret|token|api_?key|authorization|cookie|wa|whatsapp|no_?wa|no_?hp|phone|qris_?payload|qris_?raw)\s*([=:])\s*([^\s&,;"']+)/gi,
      "$1$2[REDACTED]"
    )
    // Redact nomor HP / WhatsApp Indonesia (+628..., 628..., 08...)
    .replace(
      /(?<![A-Za-z0-9])(?:\+?62[\s-]?|0)8[1-9](?:[\s-]?\d){7,11}(?![A-Za-z0-9])/g,
      "[REDACTED_PHONE]"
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
    lower === "otp" ||
    lower.endsWith(".otp") ||
    lower.endsWith("_otp") ||
    lower.includes("otp_code") ||
    lower.includes("otpcode") ||
    lower.includes("verification_code") ||
    lower.includes("whatsapp") ||
    lower.includes("phone") ||
    lower.endsWith(".wa") ||
    lower.endsWith("_wa") ||
    lower.endsWith(".hp") ||
    lower.endsWith("_hp") ||
    lower.includes("qris_payload") ||
    lower.includes("qrispayload") ||
    lower.includes("qris_raw") ||
    lower.includes("qrisraw") ||
    lower.includes("qris_data") ||
    lower.includes("qris_string") ||
    lower.includes("qr_payload") ||
    lower.includes("qr_string") ||
    lower.includes("emv_payload") ||
    lower.includes("emvpayload") ||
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

/**
 * Label yang DILARANG keras muncul pada metrik Prometheus/Grafana
 * (password/secret/PII, identitas admin/owner/user, serta label kardinalitas tinggi).
 */
export const FORBIDDEN_METRIC_LABEL_KEYS = new Set([
  "admin_id",
  "admin.id",
  "adminid",
  "owner_id",
  "owner.id",
  "ownerid",
  "user_id",
  "user.id",
  "userid",
  "user_code",
  "user.code",
  "usercode",
  "username",
  "user.name",
  "email",
  "phone",
  "process.owner",
  "process.command_args",
  "server.address",
  "server.port",
  "client.address",
  "client.port",
  "network.peer.address",
  "network.peer.port",
  "network.local.address",
  "network.local.port",
  "net.peer.ip",
  "net.peer.name",
  "net.host.ip",
  "net.host.name",
  "host.ip",
  "host.name",
  "ip",
  "ip_address",
  "transaction_id",
  "transaction.id",
  "nominal",
  "amount",
]);

export function isForbiddenMetricLabel(key: string): boolean {
  if (isForbiddenPiiKey(key)) return true;
  const lower = key.toLowerCase();
  if (FORBIDDEN_METRIC_LABEL_KEYS.has(lower)) return true;
  return (
    lower.includes("admin") ||
    lower.includes("owner") ||
    lower.includes("user_id") ||
    lower.includes("user.id") ||
    lower.includes("user_code") ||
    lower.includes("username") ||
    lower.includes("email") ||
    lower.endsWith(".ip") ||
    lower.endsWith("_ip") ||
    lower.endsWith(".address")
  );
}

export function sanitizeMetricAttributes(
  attrs: Record<string, SpanAttributeValue | undefined | null> = {}
): Record<string, SpanAttributeValue> {
  const clean: Record<string, SpanAttributeValue> = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null) continue;
    if (isForbiddenMetricLabel(key)) continue;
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
