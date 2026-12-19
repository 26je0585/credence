
import { NextRequest, NextResponse } from "next/server";
import {
  and,
  count,
  eq,
  gt,
  gte,
  isNull,
  lt,
} from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";

import {
  checkIns,
  events,
  eventStaff,
  registrations,
  ticketScanAttempts,
  ticketCheckInPreviews,
} from "@/db/schema";

import { getCurrentStaff } from "@/lib/staff-auth";

import {
  generateConfirmationToken,
  hashTicketCode,
} from "@/lib/ticket-crypto";

export const runtime = "nodejs";

const checkInSchema = z
  .object({
    eventId: z.string().uuid(),

    ticketCode: z
      .string()
      .trim()
      .regex(/^[a-fA-F0-9]{32}$/, "Invalid ticket code."),

    action: z.enum(["preview", "confirm"]),

    confirmationToken: z
      .string()
      .regex(/^[a-f0-9]{64}$/i)
      .optional(),
  })
  .refine(
    (data) =>
      data.action !== "confirm" ||
      Boolean(data.confirmationToken),
    {
      message: "A valid confirmation token is required.",
      path: ["confirmationToken"],
    }
  );

const MAX_INVALID_ATTEMPTS = 10;
const ATTEMPT_WINDOW_MS = 5 * 60 * 1000;
const PREVIEW_VALIDITY_MS = 2 * 60 * 1000;

async function isStaffRateLimited(staffAccountId: string) {
  const now = new Date();

  const windowStart = new Date(
    now.getTime() - ATTEMPT_WINDOW_MS
  );

  const retentionCutoff = new Date(
    now.getTime() - 24 * 60 * 60 * 1000
  );

  // Remove attempts older than 24 hours for this staff member.
  await db
    .delete(ticketScanAttempts)
    .where(
      and(
        eq(ticketScanAttempts.staffAccountId, staffAccountId),
        lt(ticketScanAttempts.attemptedAt, retentionCutoff)
      )
    );

  const [result] = await db
    .select({
      total: count(),
    })
    .from(ticketScanAttempts)
    .where(
      and(
        eq(ticketScanAttempts.staffAccountId, staffAccountId),
        gte(ticketScanAttempts.attemptedAt, windowStart)
      )
    );

  return Number(result?.total ?? 0) >= MAX_INVALID_ATTEMPTS;
}

async function recordInvalidAttempt(
  staffAccountId: string,
  eventId: string
) {
  await db.insert(ticketScanAttempts).values({
    staffAccountId,
    eventId,
  });
}

export async function POST(request: NextRequest) {
  try {
    // Only authenticated staff members can use this endpoint.
    const staff = await getCurrentStaff();

    if (!staff) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in as staff." },
        { status: 401 }
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request." },
        { status: 400 }
      );
    }

    const parsed = checkInSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Please provide valid check-in details." },
        { status: 400 }
      );
    }

    const {
      eventId,
      ticketCode: submittedCode,
      action,
      confirmationToken,
    } = parsed.data;

    const ticketCode = submittedCode.toLowerCase();
    const ticketCodeHash = hashTicketCode(ticketCode);

    const [event] = await db
      .select({
        id: events.id,
        title: events.title,
        status: events.status,
      })
      .from(events)
      .where(eq(events.id, eventId))
      .limit(1);

    if (!event) {
      return NextResponse.json(
        { error: "Event not found." },
        { status: 404 }
      );
    }

    // Staff must have an active assignment to this exact event.
    const [assignment] = await db
      .select({
        id: eventStaff.id,
      })
      .from(eventStaff)
      .where(
        and(
          eq(eventStaff.eventId, event.id),
          eq(eventStaff.staffAccountId, staff.id),
          eq(eventStaff.isActive, true)
        )
      )
      .limit(1);

    if (!assignment) {
      return NextResponse.json(
        {
          error:
            "You do not have permission to check in participants for this event.",
        },
        { status: 403 }
      );
    }

    if (event.status !== "published") {
      return NextResponse.json(
        {
          error: "Check-in is available only for published events.",
        },
        { status: 400 }
      );
    }

    if (await isStaffRateLimited(staff.id)) {
      return NextResponse.json(
        {
          error:
            "Too many invalid ticket attempts. Please try again after five minutes.",
        },
        { status: 429 }
      );
    }

    // Look up the submitted ticket using its hash.
    const [registration] = await db
      .select({
        id: registrations.id,
        attendeeName: registrations.attendeeName,
        participantType: registrations.participantType,
        ticketRevokedAt: registrations.ticketRevokedAt,
        checkedInAt: checkIns.checkedInAt,
      })
      .from(registrations)
      .leftJoin(
        checkIns,
        eq(checkIns.registrationId, registrations.id)
      )
      .where(
        and(
          eq(registrations.eventId, event.id),
          eq(registrations.ticketCodeHash, ticketCodeHash)
        )
      )
      .limit(1);

    if (!registration) {
      // Record invalid credentials in both preview and confirm actions.
      await recordInvalidAttempt(staff.id, event.id);

      return NextResponse.json(
        {
          error: "Invalid ticket. No matching registration was found.",
        },
        { status: 404 }
      );
    }

    if (registration.ticketRevokedAt) {
      return NextResponse.json(
        {
          error:
            "This ticket has been revoked. Ask the organizer to issue a new ticket.",
        },
        { status: 410 }
      );
    }

    if (registration.checkedInAt) {
      return NextResponse.json(
        {
          error: "This participant has already been checked in.",
        },
        { status: 409 }
      );
    }

    // STEP 1: PREVIEW
    // No attendance record is created here.
    if (action === "preview") {
      const now = new Date();

      // Clean up expired preview tokens.
      await db
        .delete(ticketCheckInPreviews)
        .where(
          lt(ticketCheckInPreviews.expiresAt, now)
        );

      const confirmationToken = generateConfirmationToken();

      const confirmationTokenHash =
        hashTicketCode(confirmationToken);

      const expiresAt = new Date(
        now.getTime() + PREVIEW_VALIDITY_MS
      );

      await db.insert(ticketCheckInPreviews).values({
        staffAccountId: staff.id,
        eventId: event.id,
        registrationId: registration.id,
        tokenHash: confirmationTokenHash,
        expiresAt,
      });

      return NextResponse.json(
        {
          status: "ready_for_confirmation",
          message:
            "Ticket verified. Check the participant's identity before confirming attendance.",
          eventTitle: event.title,
          participant: {
            name: registration.attendeeName,
            participantType: registration.participantType,
          },
          confirmationToken,
          expiresAt: expiresAt.toISOString(),
        },
        { status: 200 }
      );
    }

    // STEP 2: CONFIRM
    // The confirmation token is tied to this staff member,
    // this event and this specific registration.

    const confirmationTokenHash =
      hashTicketCode(confirmationToken!);

    const now = new Date();

    const [preview] = await db
      .select({
        id: ticketCheckInPreviews.id,
      })
      .from(ticketCheckInPreviews)
      .where(
        and(
          eq(
            ticketCheckInPreviews.tokenHash,
            confirmationTokenHash
          ),
          eq(ticketCheckInPreviews.staffAccountId, staff.id),
          eq(ticketCheckInPreviews.eventId, event.id),
          eq(
            ticketCheckInPreviews.registrationId,
            registration.id
          ),
          isNull(ticketCheckInPreviews.usedAt),
          gt(ticketCheckInPreviews.expiresAt, now)
        )
      )
      .limit(1);

    if (!preview) {
      return NextResponse.json(
        {
          error:
            "The confirmation has expired or is invalid. Please scan the ticket again.",
        },
        { status: 409 }
      );
    }

    // Consume the token exactly once.
    const [claimedPreview] = await db
      .update(ticketCheckInPreviews)
      .set({
        usedAt: now,
      })
      .where(
        and(
          eq(ticketCheckInPreviews.id, preview.id),
          isNull(ticketCheckInPreviews.usedAt),
          gt(ticketCheckInPreviews.expiresAt, now)
        )
      )
      .returning({
        id: ticketCheckInPreviews.id,
      });

    if (!claimedPreview) {
      return NextResponse.json(
        {
          error:
            "This confirmation has already been used. Please scan the ticket again.",
        },
        { status: 409 }
      );
    }

    // Verify the ticket has not been revoked since preview.
    const [currentRegistration] = await db
      .select({
        id: registrations.id,
        ticketRevokedAt: registrations.ticketRevokedAt,
      })
      .from(registrations)
      .where(
        and(
          eq(registrations.id, registration.id),
          eq(registrations.eventId, event.id),
          eq(registrations.ticketCodeHash, ticketCodeHash),
          isNull(registrations.ticketRevokedAt)
        )
      )
      .limit(1);

    if (!currentRegistration) {
      return NextResponse.json(
        {
          error:
            "This ticket was revoked or replaced. Please scan the current ticket.",
        },
        { status: 410 }
      );
    }

    // Database uniqueness prevents duplicate check-ins,
    // including simultaneous confirmation requests.
    const [createdCheckIn] = await db
      .insert(checkIns)
      .values({
        registrationId: registration.id,
        eventId: event.id,
        checkedInBy: null,
        staffMemberId: assignment.id,
      })
      .onConflictDoNothing({
        target: checkIns.registrationId,
      })
      .returning({
        id: checkIns.id,
        checkedInAt: checkIns.checkedInAt,
      });

    if (!createdCheckIn) {
      return NextResponse.json(
        {
          error: "This participant has already been checked in.",
        },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        status: "checked_in",
        message: "Participant checked in successfully.",
        participant: {
          name: registration.attendeeName,
          participantType: registration.participantType,
        },
        checkIn: createdCheckIn,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Check-in error:", error);

    return NextResponse.json(
      { error: "Unable to complete check-in." },
      { status: 500 }
    );
  }
}
