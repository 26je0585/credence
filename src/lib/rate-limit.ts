import { eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { authRateLimits } from "@/db/schema";
import { createRateLimitKey } from "@/lib/rate-limit-key";

export type RateLimitResult = {
  allowed: boolean;
  attempts: number;
  remaining: number;
  retryAfterSeconds: number;
};

export async function consumeRateLimit(
  request: Request,
  scope: string,
  identity: string,
  maxAttempts = 5,
  windowMs = 15 * 60 * 1000,
): Promise<RateLimitResult> {
  const key = createRateLimitKey(request, scope, identity);
  const now = new Date();
  const expiredBefore = new Date(now.getTime() - windowMs);

  const [record] = await db
    .insert(authRateLimits)
    .values({
      key,
      attempts: 1,
      windowStartedAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: authRateLimits.key,
      set: {
        attempts: sql<number>`
          CASE
            WHEN ${authRateLimits.windowStartedAt} <= ${expiredBefore}
            THEN 1
            ELSE ${authRateLimits.attempts} + 1
          END
        `,
        windowStartedAt: sql<Date>`
          CASE
            WHEN ${authRateLimits.windowStartedAt} <= ${expiredBefore}
            THEN ${now}
            ELSE ${authRateLimits.windowStartedAt}
          END
        `,
        updatedAt: now,
      },
    })
    .returning({
      attempts: authRateLimits.attempts,
      windowStartedAt: authRateLimits.windowStartedAt,
    });

  if (!record) {
    throw new Error("Unable to record rate-limit attempt.");
  }

  const attempts = Number(record.attempts);
  const resetAt = record.windowStartedAt.getTime() + windowMs;
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((resetAt - Date.now()) / 1000),
  );

  return {
    allowed: attempts <= maxAttempts,
    attempts,
    remaining: Math.max(0, maxAttempts - attempts),
    retryAfterSeconds,
  };
}

export async function clearRateLimit(
  request: Request,
  scope: string,
  identity: string,
) {
  const key = createRateLimitKey(request, scope, identity);

  await db
    .delete(authRateLimits)
    .where(eq(authRateLimits.key, key));
}

export function rateLimitResponse(retryAfterSeconds: number) {
  return new Response(
    JSON.stringify({
      error: "Too many attempts. Please try again later.",
      retryAfterSeconds,
    }),
    {
      status: 429,
      headers: {
        "Content-Type": "application/json",
        "Retry-After": String(retryAfterSeconds),
        "Cache-Control": "no-store",
      },
    },
  );
}
