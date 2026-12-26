import { logSafeError } from "@/lib/safe-logger";

import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

import { db } from "@/db";
import { checkIns, events, registrations } from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";
import { sendParticipantTicketEmail } from "@/lib/ticket-email";

const ticketActionSchema = z.object({
  eventId: z.string().uuid(),
  registrationId: z.string().uuid(),
  action: z.enum(["revoke", "replace"]),
});

export async function POST(request: NextRequest) {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401 },
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request." },
        { status: 400 },
      );
    }

    const parsed = ticketActionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid ticket management details." },
        { status: 400 },
      );
    }

    const { eventId, registrationId, action } = parsed.data;

    const [event] = await db
      .select({
        id: events.id,
        title: events.title,
        startsAt: events.startsAt,
        venue: events.venue,
      })
      .from(events)
      .where(
        and(
          eq(events.id, eventId),
          eq(events.organizerId, organizer.id),
        ),
      )
      .limit(1);

    if (!event) {
      return NextResponse.json(
        { error: "Event not found." },
        { status: 404 },
      );
    }

    const [registration] = await db
      .select({
        id: registrations.id,
        attendeeName: registrations.attendeeName,
        attendeeEmail: registrations.attendeeEmail,
        ticketRevokedAt: registrations.ticketRevokedAt,
      })
      .from(registrations)
      .where(
        and(
          eq(registrations.id, registrationId),
          eq(registrations.eventId, event.id),
        ),
      )
      .limit(1);

    if (!registration) {
      return NextResponse.json(
        { error: "Participant registration not found." },
        { status: 404 },
      );
    }

    const [existingCheckIn] = await db
      .select({ id: checkIns.id })
      .from(checkIns)
      .where(eq(checkIns.registrationId, registration.id))
      .limit(1);

    if (existingCheckIn) {
      return NextResponse.json(
        {
          error: "A ticket cannot be changed after the participant has checked in.",
        },
        { status: 409 },
      );
    }

    if (action === "revoke") {
      if (registration.ticketRevokedAt) {
        return NextResponse.json(
          { error: "This ticket has already been revoked." },
          { status: 409 },
        );
      }

      const [revoked] = await db
        .update(registrations)
        .set({ ticketRevokedAt: new Date() })
        .where(
          and(
            eq(registrations.id, registration.id),
            isNull(registrations.ticketRevokedAt),
          ),
        )
        .returning({ id: registrations.id });

      if (!revoked) {
        return NextResponse.json(
          { error: "The ticket could not be revoked." },
          { status: 409 },
        );
      }

      return NextResponse.json({
        message: "Participant ticket revoked successfully.",
      });
    }

    // Generate an entirely new credential.
    const newTicketCode = randomBytes(16).toString("hex");

    const newTicketHash = createHash("sha256")
      .update(newTicketCode)
      .digest("hex");

    const [updatedRegistration] = await db
      .update(registrations)
      .set({
        ticketCodeHash: newTicketHash,
        ticketRevokedAt: null,
      })
      .where(
        and(
          eq(registrations.id, registration.id),
          eq(registrations.eventId, event.id),
        ),
      )
      .returning({
        attendeeName: registrations.attendeeName,
        attendeeEmail: registrations.attendeeEmail,
      });

    if (!updatedRegistration) {
      return NextResponse.json(
        { error: "Unable to replace the ticket." },
        { status: 500 },
      );
    }

    const emailSent = await sendParticipantTicketEmail({
      to: updatedRegistration.attendeeEmail,
      attendeeName: updatedRegistration.attendeeName,
      eventTitle: event.title,
      eventStartsAt: event.startsAt,
      venue: event.venue,
      ticketCode: newTicketCode,
    });

    if (!emailSent) {
      // Do not leave a newly issued credential active when its delivery
      // has failed. The organizer can request a fresh replacement.
      await db
        .update(registrations)
        .set({ ticketRevokedAt: new Date() })
        .where(
          and(
            eq(registrations.id, registration.id),
            eq(registrations.ticketCodeHash, newTicketHash),
            isNull(registrations.ticketRevokedAt),
          ),
        );

      return NextResponse.json(
        {
          error:
            "The ticket email could not be sent. The replacement has been disabled. Please try replacing the ticket again.",
        },
        { status: 502 },
      );
    }

    return NextResponse.json({
      message: "A new QR ticket was generated and emailed to the participant.",
      emailSent: true,
    });
  } catch (error) {
    logSafeError("Ticket management error", error);

    return NextResponse.json(
      { error: "Unable to manage this ticket." },
      { status: 500 },
    );
  }
}
