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


/** Read login-failure counters without incrementing them. */
async function inspectFailedLoginCounter(
  request: Request,
  scope: string,
  identity: string,
  maxAttempts: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const key = createRateLimitKey(request, scope, identity);
  const now = new Date();
  const expiredBefore = new Date(now.getTime() - windowMs);
  const [record] = await db
    .select({
      attempts: authRateLimits.attempts,
      windowStartedAt: authRateLimits.windowStartedAt,
    })
    .from(authRateLimits)
    .where(eq(authRateLimits.key, key))
    .limit(1);

  let attempts = 0;
  let resetAt = now.getTime() + windowMs;
  if (record && record.windowStartedAt.getTime() > expiredBefore.getTime()) {
    attempts = Number(record.attempts);
    resetAt = record.windowStartedAt.getTime() + windowMs;
  }

  return {
    allowed: attempts < maxAttempts,
    attempts,
    remaining: Math.max(0, maxAttempts - attempts),
    retryAfterSeconds: Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)),
  };
}

/** Check existing failed attempts. Account counters are scoped to account AND IP. */
export async function checkFailedLoginRateLimit(
  request: Request,
  scope: string,
  identity: string | null,
  maxAccountFailures = 5,
  maxAddressFailures = 300,
  windowMs = 15 * 60 * 1000,
): Promise<RateLimitResult> {
  const addressLimit = await inspectFailedLoginCounter(
    request,
    scope + "-failure-address",
    "all",
    maxAddressFailures,
    windowMs,
  );
  if (!addressLimit.allowed || !identity) return addressLimit;

  const accountLimit = await inspectFailedLoginCounter(
    request,
    scope + "-failure",
    identity,
    maxAccountFailures,
    windowMs,
  );
  return accountLimit.allowed ? addressLimit : accountLimit;
}

/** Record a failed credential check. Call this only after credentials fail. */
export async function recordFailedLoginAttempt(
  request: Request,
  scope: string,
  identity: string | null,
  maxAccountFailures = 5,
  maxAddressFailures = 300,
  windowMs = 15 * 60 * 1000,
): Promise<RateLimitResult> {
  const addressLimit = await consumeRateLimit(
    request,
    scope + "-failure-address",
    "all",
    maxAddressFailures,
    windowMs,
  );
  if (!addressLimit.allowed || !identity) return addressLimit;

  const accountLimit = await consumeRateLimit(
    request,
    scope + "-failure",
    identity,
    maxAccountFailures,
    windowMs,
  );
  return accountLimit.allowed ? addressLimit : accountLimit;
}

/** Clear only the account/IP failure counter after valid credentials. */
export async function clearFailedLoginAttempts(
  request: Request,
  scope: string,
  identity: string,
): Promise<void> {
  await clearRateLimit(request, scope + "-failure", identity);
}

/**
 * Delay for a sign-in attempt, based on earlier failures for the same
 * account and client address. It slows guessing but never rejects anyone.
 */
export function failedLoginDelayMs(failures: number): number {
  if (failures < 3) return 0;
  return Math.min(1000 * 2 ** (failures - 3), 4000);
}

/** Call before checking the password. Reads the counter without changing it. */
export async function applyFailedLoginDelay(
  request: Request,
  scope: string,
  identity: string | null,
): Promise<void> {
  if (!identity) return;

  const { attempts } = await inspectFailedLoginCounter(
    request,
    scope + "-failure",
    identity,
    5,
    15 * 60 * 1000,
  );
  const delayMs = failedLoginDelayMs(attempts);

  if (delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}
