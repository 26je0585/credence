import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import { compare } from "bcryptjs";
import { randomBytes, createHash } from "node:crypto";
import { z } from "zod";

import { db } from "@/db";
import { adminSessions } from "@/db/schema";
import {
  applyFailedLoginDelay,
  checkFailedLoginRateLimit,
  clearFailedLoginAttempts,
  recordFailedLoginAttempt,
} from "@/lib/rate-limit";
import { getAdminCredentialConfig } from "@/lib/admin-config";
import {
  ADMIN_COOKIE_NAME,
  ADMIN_SESSION_DURATION_SECONDS,
  ADMIN_SESSION_ID,
} from "@/lib/admin-auth";

const loginSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1).refine((value) => Buffer.byteLength(value, "utf8") <= 72, "Password is too long."),
});

const NO_STORE = { "Cache-Control": "no-store" };

function tooManyFailedSignInAttempts(retryAfterSeconds: number) {
  return NextResponse.json(
    { message: "Too many failed administrator sign-in attempts. Please try again later.", retryAfterSeconds },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfterSeconds),
        "Cache-Control": "no-store",
      },
    },
  );
}

export async function POST(request: NextRequest) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid request." }, { status: 400, headers: NO_STORE });
  }

  const validation = loginSchema.safeParse(body);
  if (!validation.success) {
    return NextResponse.json({ message: "Enter a valid administrator email and password." }, { status: 400, headers: NO_STORE });
  }

  const config = getAdminCredentialConfig();
  if (!config) {
    return NextResponse.json(
      { message: "Administrator sign-in is not configured on this deployment." },
      { status: 503, headers: NO_STORE },
    );
  }

  const email = validation.data.email.toLowerCase();
  const configuredFingerprint = createHash("sha256")
    .update(`${config.email}\u0000${config.passwordHash}`)
    .digest("hex");

  try {

    await applyFailedLoginDelay(
      request,
      "admin-login",
      email === config.email ? config.email : null,
    );

    // Run bcrypt even for an incorrect email so the response does not reveal
    // whether the configured administrator email is correct.
    const passwordMatches = await compare(validation.data.password, config.passwordHash);
    if (email !== config.email || !passwordMatches) {
      const accountIdentityForLimit = email === config.email ? config.email : null;
      const loginLimit = await checkFailedLoginRateLimit(
        request,
        "admin-login",
        accountIdentityForLimit,
        5,
        40,
        15 * 60 * 1000,
      );

      if (!loginLimit.allowed) {
        return tooManyFailedSignInAttempts(loginLimit.retryAfterSeconds);
      }

      const failedAttempt = await recordFailedLoginAttempt(
        request,
        "admin-login",
        accountIdentityForLimit,
        5,
        40,
        15 * 60 * 1000,
      );

      if (!failedAttempt.allowed) {
        return tooManyFailedSignInAttempts(failedAttempt.retryAfterSeconds);
      }

      return NextResponse.json({ message: "Invalid administrator email or password." }, { status: 401, headers: NO_STORE });
    }

    await clearFailedLoginAttempts(request, "admin-login", config.email);

    const sessionToken = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(sessionToken).digest("hex");
    const expiresAt = new Date(Date.now() + ADMIN_SESSION_DURATION_SECONDS * 1000);

    // The fixed primary key means there is exactly one administrator session.
    await db
      .insert(adminSessions)
      .values({
        id: ADMIN_SESSION_ID,
        tokenHash,
        credentialFingerprint: configuredFingerprint,
        expiresAt,
      })
      .onConflictDoUpdate({
        target: adminSessions.id,
        set: {
          tokenHash,
          credentialFingerprint: configuredFingerprint,
          expiresAt,
          createdAt: new Date(),
        },
      });

    const response = NextResponse.json(
      { message: "Administrator sign-in successful.", administrator: { email: config.email } },
      { headers: NO_STORE },
    );

    response.cookies.set({
      name: ADMIN_COOKIE_NAME,
      value: sessionToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      expires: expiresAt,
      maxAge: ADMIN_SESSION_DURATION_SECONDS,
    });

    return response;
  } catch (error) {
    logSafeError("Administrator login error", error);
    return NextResponse.json({ message: "Administrator sign-in failed. Please try again." }, { status: 500, headers: NO_STORE });
  }
}
