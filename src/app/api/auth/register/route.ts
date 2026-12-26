import { logSafeError } from "@/lib/safe-logger";

import { NextRequest, NextResponse } from "next/server";
import { hash } from "bcryptjs";
import { z } from "zod";
import { db } from "@/db";
import { organizers } from "@/db/schema";
import { isAccountEmailRoleConflict } from "@/lib/account-email";
import { consumeRateLimit } from "@/lib/rate-limit";
import { getConfiguredAdminEmail } from "@/lib/admin-config";

// Validate the registration data
const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(255),
  password: z
    .string()
    .min(8)
    .refine(
      (password) => new TextEncoder().encode(password).length <= 72,
      "Password is too long"
    ),
});

export async function POST(request: NextRequest) {
  // Read the JSON sent by the frontend
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { message: "Invalid JSON request" },
      { status: 400 }
    );
  }

  // Check whether the submitted data is valid
  const validation = registerSchema.safeParse(body);

  if (!validation.success) {
    return NextResponse.json(
      {
        message: "Invalid registration details",
        errors: validation.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { name, email, password } = validation.data;
  const normalizedEmail = email.toLowerCase();

  if (normalizedEmail === getConfiguredAdminEmail()) {
    return NextResponse.json(
      { message: "This email address is reserved for administrator sign-in." },
      { status: 409, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    // Per-address limit: stops one client rotating email addresses.
    const addressLimit = await consumeRateLimit(
      request,
      "organizer-register-address",
      "all",
      100,
      60 * 60 * 1000,
    );

    const rateLimit = addressLimit.allowed
      ? await consumeRateLimit(
        request,
        "organizer-register",
        normalizedEmail,
        5,
        60 * 60 * 1000,
      )
      : addressLimit;

    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          message: "Too many registration attempts. Please try again later.",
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

    // Convert the password into a secure hash
    const passwordHash = await hash(password, 12);

    // Create the organizer account
    const result = await db
      .insert(organizers)
      .values({
        name,
        email: normalizedEmail,
        passwordHash,
        approvalStatus: "pending",
      })
      .onConflictDoNothing({
        target: organizers.email,
      })
      .returning({
        id: organizers.id,
        name: organizers.name,
        email: organizers.email,
      });

    // Check whether the email already exists
    if (result.length === 0) {
      return NextResponse.json(
        { message: "An account with this email already exists" },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        message: "Your organizer request has been submitted and is awaiting administrator approval.",
        status: "pending",
        organizer: result[0],
      },
      { status: 201 }
    );
  } catch (error) {
    if (isAccountEmailRoleConflict(error)) {
      return NextResponse.json(
        {
          message:
            "This email is already reserved for a staff account. Please use a different email.",
        },
        { status: 409 },
      );
    }

    logSafeError("Registration error", error);

    return NextResponse.json(
      { message: "Registration failed. Please try again." },
      { status: 500 }
    );
  }
}
