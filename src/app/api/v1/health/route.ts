import { NextResponse } from "next/server";
import { logger, withDomainSpan } from "@/lib/observability";

export const dynamic = "force-dynamic";

export async function GET() {
  return withDomainSpan(
    {
      domain: "notification",
      name: "system.health_check",
    },
    async () => {
      const payload = {
        status: "ok",
        timestamp: new Date().toISOString(),
      };
      logger.debug("Health check served", { domain: "notification" });
      return NextResponse.json(payload, {
        headers: {
          "Cache-Control": "no-store",
        },
      });
    }
  );
}
