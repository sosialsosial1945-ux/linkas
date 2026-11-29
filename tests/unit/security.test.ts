import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  sanitizeSentryEvent,
  scrubStringSecrets,
} from "@/lib/observability";
import {
  extractClientIp,
  RATE_LIMIT_POLICIES,
  RateLimiter,
} from "@/lib/reliability";
import { middleware } from "@/middleware";
import { GET as healthGet } from "@/app/api/v1/health/route";

describe("Security Hardening: Rate Limiter & Client IP", () => {
  it("bounds in-memory fallback map size to prevent OOM DoS under random IP floods", async () => {
    const limiter = new RateLimiter({
      useRedis: false,
      maxMemoryEntries: 5,
    });

    for (let i = 0; i < 50; i++) {
      const res = await limiter.check(RATE_LIMIT_POLICIES.login, `10.0.0.${i}`);
      expect(res.allowed).toBe(true);
    }

    expect(limiter.memoryEntryCount).toBeLessThanOrEqual(5);
  });

  it("ignores spoofed X-Forwarded-For unless TRUST_PROXY is enabled, and picks rightmost trusted hop", () => {
    const spoofedHeaders = new Headers({
      "x-forwarded-for": "1.2.3.4, 203.0.113.55",
      "x-real-ip": "9.9.9.9",
    });

    // Tanpa TRUST_PROXY, header proxy harus diabaikan
    expect(extractClientIp(spoofedHeaders, "127.0.0.1", false)).toBe("127.0.0.1");

    // Dengan TRUST_PROXY=true, ambil hop paling kanan yang ditambahkan trusted reverse proxy
    expect(extractClientIp(spoofedHeaders, "127.0.0.1", true)).toBe("203.0.113.55");
  });

  it("keeps Prometheus brute-force alert route label aligned with RATE_LIMIT_POLICIES.login", () => {
    const alertRulesPath = path.resolve(
      process.cwd(),
      "infra/prometheus/alert-rules.yml"
    );
    const content = fs.readFileSync(alertRulesPath, "utf8");
    expect(content).toContain(`route="${RATE_LIMIT_POLICIES.login.route}"`);
  });
});

describe("Security Hardening: Secret & PII Scrubbing", () => {
  it("redacts database/redis URI credentials, Bearer/Basic headers, and inline secrets", () => {
    const raw =
      "connect failed postgresql://admin:supersecret@db.local:5432/app and rediss://default:tok123@redis.local:6379 Bearer eyJhbGciOiJIUzI1NiJ9.abc.def pin=123456";
    const scrubbed = scrubStringSecrets(raw);

    expect(scrubbed).not.toContain("supersecret");
    expect(scrubbed).not.toContain("tok123");
    expect(scrubbed).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(scrubbed).not.toContain("123456");
    expect(scrubbed).toContain("[REDACTED]");
  });

  it("scrubs Sentry request body, cookies, query string, breadcrumbs, and exception messages", () => {
    const sanitized = sanitizeSentryEvent({
      type: undefined,
      message: "Auth failed Bearer secret-token-xyz",
      request: {
        headers: {
          authorization: "Bearer secret-token-xyz",
          "user-agent": "LinkKas-Test",
        },
        cookies: { sid: "raw-session-cookie" },
        data: { userCode: "PEG-G1-01", pin: "654321" },
        query_string: "token=abc123&outlet=G1",
      },
      breadcrumbs: [
        {
          message: "Connected redis://default:pass123@localhost:6379",
          data: { password: "secret", ok: true },
        },
      ],
      exception: {
        values: [
          {
            type: "Error",
            value: "postgresql://owner:dbpass@host/db refused",
          },
        ],
      },
    });

    expect(sanitized.request?.headers?.authorization).toBe("[REDACTED]");
    expect(sanitized.request?.headers?.["user-agent"]).toBe("LinkKas-Test");
    expect(sanitized.request?.cookies).toEqual({ redacted: "[REDACTED]" });
    expect(sanitized.request?.data).toEqual({
      userCode: "PEG-G1-01",
      pin: "[REDACTED]",
    });
    expect(String(sanitized.request?.query_string)).not.toContain("abc123");
    expect(sanitized.breadcrumbs?.[0]?.message).not.toContain("pass123");
    expect(sanitized.breadcrumbs?.[0]?.data).toEqual({
      password: "[REDACTED]",
      ok: true,
    });
    expect(sanitized.exception?.values?.[0]?.value).not.toContain("dbpass");
    expect(sanitized.message).not.toContain("secret-token-xyz");
  });
});

describe("Security Hardening: Baseline Middleware & Health Endpoint", () => {
  it("blocks TRACE requests with 405", () => {
    const req = new NextRequest("https://linkkas.example/api/v1/health");
    Object.defineProperty(req, "method", { value: "TRACE" });
    const res = middleware(req);
    expect(res.status).toBe(405);
  });

  it("returns minimal public health response without leaking Redis/service topology", async () => {
    const res = await healthGet();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe("ok");
    expect(typeof body.timestamp).toBe("string");
    expect(body).not.toHaveProperty("redis");
    expect(body).not.toHaveProperty("service");
    expect(body).not.toHaveProperty("timezone");
  });

  it("rejects cross-origin state-changing API requests with 403 (CSRF protection)", () => {
    const req = new NextRequest("https://linkkas.example/api/v1/transactions", {
      method: "POST",
      headers: {
        host: "linkkas.example",
        origin: "https://evil-attacker.example",
      },
    });
    const res = middleware(req);
    expect(res.status).toBe(403);
  });

  it("allows same-origin state-changing API requests", () => {
    const req = new NextRequest("https://linkkas.example/api/v1/transactions", {
      method: "POST",
      headers: {
        host: "linkkas.example",
        origin: "https://linkkas.example",
      },
    });
    const res = middleware(req);
    expect(res.status).toBe(200);
  });

  it("rejects oversized JSON API payloads with 413", () => {
    const req = new NextRequest("https://linkkas.example/api/v1/transactions", {
      method: "POST",
      headers: {
        host: "linkkas.example",
        origin: "https://linkkas.example",
        "content-length": String(2 * 1024 * 1024),
      },
    });
    const res = middleware(req);
    expect(res.status).toBe(413);
  });

  it("blocks public access to metrics, internal logs, debug, and internal endpoints with 404", () => {
    const blockedPaths = [
      "/metrics",
      "/api/metrics",
      "/api/v1/metrics",
      "/logs",
      "/api/logs",
      "/api/v1/logs",
      "/debug/vars",
      "/internal/status",
    ];

    for (const p of blockedPaths) {
      const req = new NextRequest(`https://linkkas.example${p}`);
      const res = middleware(req);
      expect(res.status, `path ${p} harus diblokir 404`).toBe(404);
    }
  });

  it("keeps Loki, Prometheus, and Jaeger unpublished and disables Grafana public dashboards", () => {
    const compose = fs.readFileSync(
      path.resolve(process.cwd(), "docker-compose.yml"),
      "utf8"
    );
    expect(compose).not.toContain(":3100");
    expect(compose).not.toContain(":9090");
    expect(compose).not.toContain(":16686");
    expect(compose).toContain('GF_PUBLIC_DASHBOARDS_ENABLED: "false"');
    expect(compose).toContain('GF_AUTH_ANONYMOUS_ENABLED: "false"');
    expect(compose).toContain('GF_SECURITY_ALLOW_EMBEDDING: "false"');
    expect(compose).toContain('GF_USERS_AUTO_ASSIGN_ORG: "false"');
    expect(compose).toContain('GF_AUTH_GENERIC_OAUTH_ROLE_ATTRIBUTE_STRICT: "true"');
    expect(compose).toContain('GF_LOG_FILTERS: "auth:info"');

    const caddy = fs.readFileSync(
      path.resolve(process.cwd(), "infra/prod/Caddyfile"),
      "utf8"
    );
    expect(caddy).toContain("@blocked_internal");
    expect(caddy).toContain("/api/metrics");
    expect(caddy).toContain("/api/logs");

    const vpsHarden = fs.readFileSync(
      path.resolve(process.cwd(), "infra/prod/vps-harden.sh"),
      "utf8"
    );
    expect(vpsHarden).toContain("/etc/logrotate.d/linkkas");
    expect(vpsHarden).toContain("rotate 90");
    expect(vpsHarden).toContain("create 0600 root root");
  });
});
