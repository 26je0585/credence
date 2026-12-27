import { logSafeError } from "@/lib/safe-logger";

import { NextRequest, NextResponse } from "next/server";
import { compare } from "bcryptjs";
import { randomBytes, createHash } from "node:crypto";
import { z } from "zod";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { staffAccounts, staffSessions } from "@/db/schema";
import {
  applyFailedLoginDelay,
  checkFailedLoginRateLimit,
  clearFailedLoginAttempts,
  recordFailedLoginAttempt,
} from "@/lib/rate-limit";
import {
  STAFF_SESSION_COOKIE_NAME,
  STAFF_SESSION_DURATION_SECONDS,
} from "@/lib/staff-auth";

const loginSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1),
});

function tooManyFailedSignInAttempts(retryAfterSeconds: number) {
  return NextResponse.json(
    { message: "Too many failed sign-in attempts. Please try again later.", retryAfterSeconds },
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
    return NextResponse.json(
      { message: "Invalid JSON request." },
      { status: 400 }
    );
  }

  const validation = loginSchema.safeParse(body);

  if (!validation.success) {
    return NextResponse.json(
      { message: "Invalid login details." },
      { status: 400 }
    );
  }

  const { email, password } = validation.data;
  const normalizedEmail = email.toLowerCase();

  try {

    await applyFailedLoginDelay(request, "staff-login", normalizedEmail);

    const [staff] = await db
      .select()
      .from(staffAccounts)
      .where(eq(staffAccounts.email, normalizedEmail))
      .limit(1);

    if (!staff) {
      const loginLimit = await checkFailedLoginRateLimit(
        request,
        "staff-login",
        normalizedEmail,
        5,
        300,
        15 * 60 * 1000,
      );

      if (!loginLimit.allowed) {
        return tooManyFailedSignInAttempts(loginLimit.retryAfterSeconds);
      }

      const failedAttempt = await recordFailedLoginAttempt(
        request,
        "staff-login",
        normalizedEmail,
        5,
        300,
        15 * 60 * 1000,
      );

      if (!failedAttempt.allowed) {
        return tooManyFailedSignInAttempts(failedAttempt.retryAfterSeconds);
      }

      return NextResponse.json(
        { message: "Invalid email or password." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }

    const passwordMatches = await compare(
      password,
      staff.passwordHash
    );

    if (!passwordMatches) {
      const loginLimit = await checkFailedLoginRateLimit(
        request,
        "staff-login",
        normalizedEmail,
        5,
        300,
        15 * 60 * 1000,
      );

      if (!loginLimit.allowed) {
        return tooManyFailedSignInAttempts(loginLimit.retryAfterSeconds);
      }

      const failedAttempt = await recordFailedLoginAttempt(
        request,
        "staff-login",
        normalizedEmail,
        5,
        300,
        15 * 60 * 1000,
      );

      if (!failedAttempt.allowed) {
        return tooManyFailedSignInAttempts(failedAttempt.retryAfterSeconds);
      }

      return NextResponse.json(
        { message: "Invalid email or password." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }

    await clearFailedLoginAttempts(request, "staff-login", normalizedEmail);

    const sessionToken = randomBytes(32).toString("hex");

    const tokenHash = createHash("sha256")
      .update(sessionToken)
      .digest("hex");

    const expiresAt = new Date(
      Date.now() + STAFF_SESSION_DURATION_SECONDS * 1000
    );

    await db.insert(staffSessions).values({
      staffAccountId: staff.id,
      tokenHash,
      expiresAt,
    });

    const response = NextResponse.json(
      {
        message: "Staff login successful.",
        staff: {
          id: staff.id,
          name: staff.name,
          email: staff.email,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );

    response.cookies.set({
      name: STAFF_SESSION_COOKIE_NAME,
      value: sessionToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      expires: expiresAt,
      maxAge: STAFF_SESSION_DURATION_SECONDS,
    });

    return response;
  } catch (error) {
    logSafeError("Staff login error", error);

    return NextResponse.json(
      { message: "Login failed. Please try again." },
      { status: 500 }
    );
  }
}
