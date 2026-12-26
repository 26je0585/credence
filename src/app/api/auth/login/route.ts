import { NextRequest, NextResponse } from "next/server";
import { compare } from "bcryptjs";
import { randomBytes, createHash } from "node:crypto";
import { z } from "zod";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { organizers, sessions } from "@/db/schema";
import { clearRateLimit, consumeRateLimit } from "@/lib/rate-limit";
import { organizerApprovalMessage } from "@/lib/organizer-approval";
import {
  SESSION_COOKIE_NAME,
  SESSION_DURATION_SECONDS,
} from "@/lib/auth";

const loginSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1),
});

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
    // Per-address limit: stops one client rotating email addresses.
    const addressLimit = await consumeRateLimit(
      request,
      "organizer-login-address",
      "all",
      300,
      15 * 60 * 1000,
    );

    const rateLimit = addressLimit.allowed
      ? await consumeRateLimit(
        request,
        "organizer-login",
        normalizedEmail,
        5,
        15 * 60 * 1000,
      )
      : addressLimit;

    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          message: "Too many sign-in attempts. Please try again later.",
          retryAfterSeconds: rateLimit.retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateLimit.retryAfterSeconds),
            "Cache-Control": "no-store",
          },
        },
      );
    }

    const result = await db
      .select()
      .from(organizers)
      .where(eq(organizers.email, normalizedEmail))
      .limit(1);

    const organizer = result[0];

    if (!organizer) {
      return NextResponse.json(
        { message: "Invalid email or password" },
        { status: 401 }
      );
    }

    const passwordMatches = await compare(
      password,
      organizer.passwordHash
    );

    if (!passwordMatches) {
      return NextResponse.json(
        { message: "Invalid email or password" },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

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

    await clearRateLimit(request, "organizer-login", normalizedEmail);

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
    console.error("Login error:", error);

    return NextResponse.json(
      { message: "Login failed. Please try again." },
      { status: 500 }
    );
  }
}