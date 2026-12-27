import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import { compare } from "bcryptjs";
import { randomBytes, createHash } from "node:crypto";
import { z } from "zod";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { organizers, sessions } from "@/db/schema";
import {
  applyFailedLoginDelay,
  checkFailedLoginRateLimit,
  clearFailedLoginAttempts,
  recordFailedLoginAttempt,
} from "@/lib/rate-limit";
import { organizerApprovalMessage } from "@/lib/organizer-approval";
import {
  SESSION_COOKIE_NAME,
  SESSION_DURATION_SECONDS,
} from "@/lib/auth";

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
      { message: "Invalid JSON request" },
      { status: 400 }
    );
  }

  const validation = loginSchema.safeParse(body);

  if (!validation.success) {
    return NextResponse.json(
      {
        message: "Invalid login details",
        errors: validation.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { email, password } = validation.data;
  const normalizedEmail = email.toLowerCase();

  try {

    await applyFailedLoginDelay(request, "organizer-login", normalizedEmail);

    const result = await db
      .select()
      .from(organizers)
      .where(eq(organizers.email, normalizedEmail))
      .limit(1);

    const organizer = result[0];

    if (!organizer) {
      const loginLimit = await checkFailedLoginRateLimit(
        request,
        "organizer-login",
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
        "organizer-login",
        normalizedEmail,
        5,
        300,
        15 * 60 * 1000,
      );

      if (!failedAttempt.allowed) {
        return tooManyFailedSignInAttempts(failedAttempt.retryAfterSeconds);
      }

      return NextResponse.json(
        { message: "Invalid email or password" },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }

    const passwordMatches = await compare(
      password,
      organizer.passwordHash
    );

    if (!passwordMatches) {
      const loginLimit = await checkFailedLoginRateLimit(
        request,
        "organizer-login",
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
        "organizer-login",
        normalizedEmail,
        5,
        300,
        15 * 60 * 1000,
      );

      if (!failedAttempt.allowed) {
        return tooManyFailedSignInAttempts(failedAttempt.retryAfterSeconds);
      }

      return NextResponse.json(
        { message: "Invalid email or password" },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }

    await clearFailedLoginAttempts(request, "organizer-login", normalizedEmail);

    const approvalMessage = organizerApprovalMessage(organizer.approvalStatus);
    if (approvalMessage) {
      return NextResponse.json(
        {
          code: `ORGANIZER_${organizer.approvalStatus.toUpperCase()}`,
          message: approvalMessage,
        },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    // Generate a new random session token.
    const sessionToken = randomBytes(32).toString("hex");

    // Store only the SHA-256 hash in the database.
    const tokenHash = createHash("sha256")
      .update(sessionToken)
      .digest("hex");

    // The session will expire after seven days.
    const expiresAt = new Date(
      Date.now() + SESSION_DURATION_SECONDS * 1000
    );

    await db.insert(sessions).values({
      organizerId: organizer.id,
      tokenHash,
      expiresAt,
    });

    const response = NextResponse.json(
      {
        message: "Login successful",
        organizer: {
          id: organizer.id,
          name: organizer.name,
          email: organizer.email,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );

    // Tell the browser to store the session cookie.
    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: sessionToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      expires: expiresAt,
      maxAge: SESSION_DURATION_SECONDS,
    });

    return response;
  } catch (error) {
    logSafeError("Login error", error);

    return NextResponse.json(
      { message: "Login failed. Please try again." },
      { status: 500 }
    );
  }
}