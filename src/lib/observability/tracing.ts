import { SpanStatusCode, trace } from "@opentelemetry/api";
import {
  sanitizeAttributes,
  scrubStringSecrets,
  type SpanAttributeValue,
} from "./pii";

export type LinkkasDomain = "order" | "payment" | "inventory" | "notification";

export interface DomainSpanOptions {
  domain: LinkkasDomain;
  name: string;
  attributes?: Record<string, SpanAttributeValue | undefined | null>;
}

const tracer = trace.getTracer("linkkas-domain", "0.1.0");

/**
 * Pembungkus span bisnis LinkKas (docs/09 bagian 3).
 * Nama span memakai istilah bisnis LinkKas, sedangkan kategori
 * order/payment/inventory/notification disimpan di atribut `linkkas.domain`.
 */
export async function withDomainSpan<T>(
  options: DomainSpanOptions,
  fn: () => Promise<T> | T
): Promise<T> {
  const safeAttrs = sanitizeAttributes({
    "linkkas.domain": options.domain,
    ...options.attributes,
  });

  return tracer.startActiveSpan(
    options.name,
    { attributes: safeAttrs },
    async (span) => {
      try {
        const result = await fn();
        span.setStatus({ code: SpanStatusCode.OK });
        return result;
      } catch (err) {
        const rawMessage = err instanceof Error ? err.message : String(err);
        const safeMessage = scrubStringSecrets(rawMessage);
        const safeError = new Error(safeMessage);
        safeError.name = err instanceof Error ? err.name : "Error";
        span.recordException(safeError);
        span.setStatus({
          code: SpanStatusCode.ERROR,
          message: safeMessage,
        });
        throw err;
      } finally {
        span.end();
      }
    }
  );
}
