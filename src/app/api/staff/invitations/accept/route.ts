
import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { createHash } from "node:crypto";
import { hash } from "bcryptjs";
import { z } from "zod";

import { db } from "@/db";
import {
  eventStaff,
  staffAccounts,
  staffInvitations,
} from "@/db/schema";

export const runtime = "nodejs";

const acceptSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/i),
  name: z.string().trim().min(2).max(120),
  password: z.string().min(8),
});

export async function POST(request: NextRequest) {
  try {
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
            "Enter your name and a password with at least 8 characters.",
        },
        { status: 400 },
      );
    }

    const { token, name, password } = parsed.data;

    if (new TextEncoder().encode(password).length > 72) {
      return NextResponse.json(
        { error: "Password must not exceed 72 bytes." },
        { status: 400 },
      );
    }

    const tokenHash = createHash("sha256")
      .update(token)
      .digest("hex");

    const [invitation] = await db
      .select()
      .from(staffInvitations)
      .where(
        and(
          eq(staffInvitations.tokenHash, tokenHash),
          isNull(staffInvitations.usedAt),
        ),
      )
      .limit(1);

    if (!invitation) {
      return NextResponse.json(
        {
          error:
            "This invitation is invalid or has already been used.",
        },
        { status: 400 },
      );
    }

    if (invitation.expiresAt <= new Date()) {
      return NextResponse.json(
        {
          error:
            "This invitation has expired. Ask the organizer to resend it.",
        },
        { status: 400 },
      );
    }

    // Do not allow an invitation to reset an existing account password.
    const [existingAccount] = await db
      .select({ id: staffAccounts.id })
      .from(staffAccounts)
      .where(eq(staffAccounts.email, invitation.email))
      .limit(1);

    if (existingAccount) {
      return NextResponse.json(
        {
          error:
            "A staff account already exists for this email. Please sign in instead.",
        },
        { status: 409 },
      );
    }

    const passwordHash = await hash(password, 12);

    const [createdAccount] = await db
      .insert(staffAccounts)
      .values({
        name,
        email: invitation.email,
        passwordHash,
      })
      .onConflictDoNothing({
        target: staffAccounts.email,
      })
      .returning({
        id: staffAccounts.id,
      });

    if (!createdAccount) {
      return NextResponse.json(
        {
          error:
            "A staff account already exists for this email. Please sign in instead.",
        },
        { status: 409 },
      );
    }

    await db
      .insert(eventStaff)
      .values({
        eventId: invitation.eventId,
        staffAccountId: createdAccount.id,
        isActive: true,
      })
      .onConflictDoNothing();

    await db
      .update(staffInvitations)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(staffInvitations.id, invitation.id),
          isNull(staffInvitations.usedAt),
        ),
      );

    return NextResponse.json({
      message:
        "Your staff account has been created. You can now sign in.",
    });
  } catch (error) {
    console.error("Accept staff invitation error:", error);

    return NextResponse.json(
      { error: "Unable to complete registration. Please try again." },
      { status: 500 },
    );
  }
}
