import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import {
  and,
  eq,
  gt,
  isNull,
} from "drizzle-orm";
import { createHash } from "node:crypto";
import { z } from "zod";

import { db } from "@/db";
import {
  checkIns,
  events,
  eventStaff,
  registrations,
  ticketCheckInPreviews,
} from "@/db/schema";
import { checkInWindowError } from "@/lib/check-in-window";
import { getCurrentStaff } from "@/lib/staff-auth";
import { sendParticipantCheckInEmail } from "@/lib/ticket-email";
import { isEventNotPublishedError } from "@/lib/account-email";

export const runtime = "nodejs";

const confirmSchema = z.object({
  eventId: z.string().uuid(),
  confirmationToken: z.string().regex(/^[a-f0-9]{64}$/),
});

export async function POST(request: NextRequest) {
  try {
    const staff = await getCurrentStaff();

    if (!staff) {
      return NextResponse.json(
        { error: "Staff login required." },
        { status: 401 },
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid confirmation request." },
        { status: 400 },
      );
    }

    const parsed = confirmSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid confirmation token." },
        { status: 400 },
      );
    }

    const { eventId } = parsed.data;

    const tokenHash = createHash("sha256")
      .update(parsed.data.confirmationToken)
      .digest("hex");

    const [event] = await db
      .select({
        id: events.id,
        status: events.status,
        title: events.title,
        startsAt: events.startsAt,
        endsAt: events.endsAt,
        venue: events.venue,
      })
      .from(events)
      .where(eq(events.id, eventId))
      .limit(1);

    if (!event || event.status !== "published") {
      return NextResponse.json(
        { error: "Check-in is unavailable for this event." },
        { status: 400 },
      );
    }

    const windowError = checkInWindowError(event.startsAt, event.endsAt);

    if (windowError) {
      return NextResponse.json({ error: windowError }, { status: 400 });
    }

    const [assignment] = await db
      .select({ id: eventStaff.id })
      .from(eventStaff)
      .where(
        and(
          eq(eventStaff.eventId, eventId),
          eq(eventStaff.staffAccountId, staff.id),
          eq(eventStaff.isActive, true),
        ),
      )
      .limit(1);

    if (!assignment) {
      return NextResponse.json(
        { error: "You are not authorized for this event." },
        { status: 403 },
      );
    }

    const now = new Date();

    // Atomically consume the confirmation token.
    const [preview] = await db
      .update(ticketCheckInPreviews)
      .set({ usedAt: now })
      .where(
        and(
          eq(ticketCheckInPreviews.tokenHash, tokenHash),
          eq(ticketCheckInPreviews.staffAccountId, staff.id),
          eq(ticketCheckInPreviews.eventId, eventId),
          gt(ticketCheckInPreviews.expiresAt, now),
          isNull(ticketCheckInPreviews.usedAt),
        ),
      )
      .returning({
        registrationId: ticketCheckInPreviews.registrationId,
      });

    if (!preview) {
      return NextResponse.json(
        {
          error:
            "Confirmation expired or already used. Please scan the ticket again.",
        },
        { status: 409 },
      );
    }

    // Confirm that the ticket is still valid.
    const [registration] = await db
      .select({
        id: registrations.id,
        attendeeName: registrations.attendeeName,
        attendeeEmail: registrations.attendeeEmail,
        participantType: registrations.participantType,
        ticketRevokedAt: registrations.ticketRevokedAt,
      })
      .from(registrations)
      .where(
        and(
          eq(registrations.id, preview.registrationId),
          eq(registrations.eventId, eventId),
        ),
      )
      .limit(1);

    if (!registration || registration.ticketRevokedAt) {
      return NextResponse.json(
        { error: "This ticket is no longer valid." },
        { status: 409 },
      );
    }

    // Insert the check-in. The unique constraint prevents duplicates.
    const [createdCheckIn] = await db
      .insert(checkIns)
      .values({
        registrationId: registration.id,
        eventId,
        staffMemberId: assignment.id,
        checkedInBy: null,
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
        { error: "This participant has already been checked in." },
        { status: 409 },
      );
    }

    // Send the email only after the database confirms successful check-in.
    // Email failure does not undo the successful check-in.
    const emailSent = await sendParticipantCheckInEmail({
      to: registration.attendeeEmail,
      attendeeName: registration.attendeeName,
      eventTitle: event.title,
      eventStartsAt: event.startsAt,
      venue: event.venue,
      checkedInAt: createdCheckIn.checkedInAt,
    });

    return NextResponse.json(
      {
        message: "Participant checked in successfully.",
        emailSent,
        participant: {
          name: registration.attendeeName,
          participantType: registration.participantType,
        },
        checkIn: createdCheckIn,
      },
      { status: 200 },
    );
  } catch (error) {
    if (isEventNotPublishedError(error)) {
      return NextResponse.json(
        { error: "This event has closed. Check-in is no longer available." },
        { status: 409 },
      );
    }

    logSafeError("Ticket confirmation error", error);

    return NextResponse.json(
      { error: "Unable to complete check-in." },
      { status: 500 },
    );
  }
}