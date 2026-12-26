import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { hash } from "bcryptjs";
import { sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { isAccountEmailRoleConflict } from "@/lib/account-email";

export const runtime = "nodejs";

const acceptSchema = z
  .object({
    token: z.string().regex(/^[a-f0-9]{64}$/i),
    name: z.string().trim().min(2).max(120).optional(),
    password: z.string().min(8).optional(),
  })
  .refine(
    (data) =>
      (data.name === undefined && data.password === undefined) ||
      (data.name !== undefined && data.password !== undefined),
    {
      message: "Enter both name and password to create a new account.",
    },
  );

export async function POST(request: NextRequest) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request." },
      { status: 400 },
    );
  }

  const parsed = acceptSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          "Enter your name and a password with at least 8 characters, or use the existing-account option.",
      },
      { status: 400 },
    );
  }

  const { token, name, password } = parsed.data;

  if (
    password &&
    new TextEncoder().encode(password).length > 72
  ) {
    return NextResponse.json(
      { error: "Password must not exceed 72 bytes." },
      { status: 400 },
    );
  }

  const tokenHash = createHash("sha256")
    .update(token)
    .digest("hex");

  try {
    const passwordHash = password
      ? await hash(password, 12)
      : null;

    // One SQL function call makes invitation acceptance atomic. If the
    // organizer cancels first, no assignment is created. If acceptance wins,
    // cancellation sees the invitation as already used and cannot undo it.
    const result = await db.execute<{ outcome: string }>(sql`
      SELECT outcome
      FROM credence_accept_staff_invitation(
        ${tokenHash},
        ${name ?? null},
        ${passwordHash}
      )
    `);

    const outcome = result.rows[0]?.outcome;

    switch (outcome) {
      case "account_created":
        return NextResponse.json({
          message: "Your staff account has been created. You can now sign in.",
          outcome,
        });

      case "existing_account_assigned":
        return NextResponse.json({
          message:
            "Your existing staff account has been assigned to this event. Sign in using your existing email and password.",
          outcome,
        });

      case "new_account_required":
        return NextResponse.json(
          {
            error:
              "No existing staff account was found for this email. Please complete the new staff registration form.",
          },
          { status: 409 },
        );

      case "invitation_expired":
        return NextResponse.json(
          {
            error:
              "This invitation has expired. Ask the organizer to resend it.",
          },
          { status: 400 },
        );

      case "event_closed":
        return NextResponse.json(
          {
            error:
              "This event is closed. The staff invitation can no longer be used.",
          },
          { status: 409 },
        );

      case "invitation_invalid":
        return NextResponse.json(
          {
            error:
              "This invitation is invalid, was cancelled, or has already been used.",
          },
          { status: 400 },
        );

      default:
        logSafeError("Unexpected invitation acceptance outcome", new Error("Unexpected outcome"));
        return NextResponse.json(
          { error: "Unable to complete registration. Please try again." },
          { status: 500 },
        );
    }
  } catch (error) {
    if (isAccountEmailRoleConflict(error)) {
      return NextResponse.json(
        {
          error:
            "This email is already reserved for an organizer account. A separate email is required for staff.",
        },
        { status: 409 },
      );
    }

    logSafeError("Accept staff invitation error", error);

    return NextResponse.json(
      {
        error:
          "Unable to complete registration. Please try again.",
      },
      { status: 500 },
    );
  }
}