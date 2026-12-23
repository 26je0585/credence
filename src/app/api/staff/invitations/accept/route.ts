import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { createHash } from "node:crypto";
import { hash } from "bcryptjs";
import { z } from "zod";

import { db } from "@/db";
import {
  eventStaff,
  events,
  staffAccounts,
  staffInvitations,
} from "@/db/schema";
import {
  isAccountEmailRoleConflict,
  isEventNotPublishedError,
} from "@/lib/account-email";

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

async function assignExistingAccount(
  invitationId: string,
  eventId: string,
  staffAccountId: string,
) {
  // Add this existing account to the invited event.
  // If already assigned, do not create a duplicate assignment.
  await db
    .insert(eventStaff)
    .values({
      eventId,
      staffAccountId,
      isActive: true,
    })
    .onConflictDoNothing();

  // Mark this invitation as accepted.
  await db
    .update(staffInvitations)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(staffInvitations.id, invitationId),
        isNull(staffInvitations.usedAt),
      ),
    );

  return NextResponse.json({
    message:
      "Your existing staff account has been assigned to this event. Sign in using your existing email and password.",
    outcome: "existing_account_assigned",
  });
}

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

    // A closed event must never gain a new active staff assignment.
    const [event] = await db
      .select({ status: events.status })
      .from(events)
      .where(eq(events.id, invitation.eventId))
      .limit(1);

    if (!event || event.status !== "published") {
      await db
        .update(staffInvitations)
        .set({ usedAt: new Date() })
        .where(
          and(
            eq(staffInvitations.id, invitation.id),
            isNull(staffInvitations.usedAt),
          ),
        );

      return NextResponse.json(
        {
          error:
            "This event is closed. The staff invitation can no longer be used.",
        },
        { status: 409 },
      );
    }

    const email = invitation.email.toLowerCase();

    // FIRST: Check whether this person already has a staff account.
    const [existingAccount] = await db
      .select({
        id: staffAccounts.id,
      })
      .from(staffAccounts)
      .where(eq(staffAccounts.email, email))
      .limit(1);

    if (existingAccount) {
      // Do not create another account or change the existing password.
      return assignExistingAccount(
        invitation.id,
        invitation.eventId,
        existingAccount.id,
      );
    }

    // No account exists. The person must complete new registration.
    if (!name || !password) {
      return NextResponse.json(
        {
          error:
            "No existing staff account was found for this email. Please complete the new staff registration form.",
        },
        { status: 409 },
      );
    }

    const passwordHash = await hash(password, 12);

    const [createdAccount] = await db
      .insert(staffAccounts)
      .values({
        name,
        email,
        passwordHash,
      })
      .onConflictDoNothing({
        target: staffAccounts.email,
      })
      .returning({
        id: staffAccounts.id,
      });

    if (!createdAccount) {
      // Another invitation may have created this account
      // while this registration request was being processed.
      const [accountCreatedElsewhere] = await db
        .select({
          id: staffAccounts.id,
        })
        .from(staffAccounts)
        .where(eq(staffAccounts.email, email))
        .limit(1);

      if (accountCreatedElsewhere) {
        return assignExistingAccount(
          invitation.id,
          invitation.eventId,
          accountCreatedElsewhere.id,
        );
      }

      return NextResponse.json(
        {
          error:
            "Unable to create the staff account. Please try again.",
        },
        { status: 500 },
      );
    }

    // New account: assign the first event.
    await db
      .insert(eventStaff)
      .values({
        eventId: invitation.eventId,
        staffAccountId: createdAccount.id,
        isActive: true,
      })
      .onConflictDoNothing();

    // Mark the invitation as accepted.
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
      outcome: "account_created",
    });
  } catch (error) {
    if (isAccountEmailRoleConflict(error)) {
      return NextResponse.json(
        {
          error:
            "This email is already used by an organizer or participant account. A separate email is required for staff.",
        },
        { status: 409 },
      );
    }

    if (isEventNotPublishedError(error)) {
      return NextResponse.json(
        {
          error:
            "This event has closed. The staff invitation can no longer be used.",
        },
        { status: 409 },
      );
    }

    console.error("Accept staff invitation error:", error);

    return NextResponse.json(
      {
        error:
          "Unable to complete registration. Please try again.",
      },
      { status: 500 },
    );
  }
}