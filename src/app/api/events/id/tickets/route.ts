
import { NextRequest, NextResponse } from "next/server";
import {
  and,
  eq,
  isNull,
  notExists,
} from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import {
  checkIns,
  events,
  registrations,
} from "@/db/schema";

import { getCurrentOrganizer } from "@/lib/auth";

import {
  generateTicketCode,
  hashTicketCode,
} from "@/lib/ticket-crypto";

import { sendParticipantTicketEmail } from "@/lib/participant-ticket-email";

const ticketActionSchema = z.object({
  eventId: z.string().uuid(),
  registrationId: z.string().uuid(),
  action: z.enum(["revoke", "regenerate"]),
});

export async function POST(request: NextRequest) {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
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

    const parsed = ticketActionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid ticket management details." },
        { status: 400 }
      );
    }

    const data = parsed.data;

    const [event] = await db
      .select({
        id: events.id,
        title: events.title,
        startsAt: events.startsAt,
        venue: events.venue,
        status: events.status,
      })
      .from(events)
      .where(
        and(
          eq(events.id, data.eventId),
          eq(events.organizerId, organizer.id)
        )
      )
      .limit(1);

    if (!event) {
      return NextResponse.json(
        { error: "Event not found." },
        { status: 404 }
      );
    }

    if (event.status !== "published") {
      return NextResponse.json(
        {
          error:
            "Ticket management is available only for published events.",
        },
        { status: 400 }
      );
    }

    const [registration] = await db
      .select({
        id: registrations.id,
        attendeeName: registrations.attendeeName,
        attendeeEmail: registrations.attendeeEmail,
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
          eq(registrations.id, data.registrationId),
          eq(registrations.eventId, event.id)
        )
      )
      .limit(1);

    if (!registration) {
      return NextResponse.json(
        { error: "Participant registration not found." },
        { status: 404 }
      );
    }

    if (registration.checkedInAt) {
      return NextResponse.json(
        {
          error:
            "This participant has already checked in. Their attendance record must be preserved.",
        },
        { status: 409 }
      );
    }

    // This subquery ensures that a ticket is not changed
    // after an attendance record has been created.
    const noCheckInExists = db
      .select({ id: checkIns.id })
      .from(checkIns)
      .where(
        eq(checkIns.registrationId, registrations.id)
      );

    if (data.action === "revoke") {
      const [revoked] = await db
        .update(registrations)
        .set({
          ticketRevokedAt: new Date(),
        })
        .where(
          and(
            eq(registrations.id, registration.id),
            isNull(registrations.ticketRevokedAt),
            notExists(noCheckInExists)
          )
        )
        .returning({
          id: registrations.id,
        });

      if (!revoked) {
        return NextResponse.json(
          {
            error:
              "The ticket is already revoked or the participant has checked in.",
          },
          { status: 409 }
        );
      }

      return NextResponse.json({
        message: "Participant ticket revoked successfully.",
      });
    }

    // Generate a replacement ticket credential.
    const newTicketCode = generateTicketCode();
    const newTicketCodeHash = hashTicketCode(newTicketCode);

    const [updatedRegistration] = await db
      .update(registrations)
      .set({
        ticketCodeHash: newTicketCodeHash,
        ticketRevokedAt: null,
      })
      .where(
        and(
          eq(registrations.id, registration.id),
          notExists(noCheckInExists)
        )
      )
      .returning({
        id: registrations.id,
      });

    if (!updatedRegistration) {
      return NextResponse.json(
        {
          error:
            "The ticket could not be regenerated. The participant may already have checked in.",
        },
        { status: 409 }
      );
    }

    // Send the new QR ticket to the participant.
    const emailSent = await sendParticipantTicketEmail({
      to: registration.attendeeEmail,
      attendeeName: registration.attendeeName,
      eventTitle: event.title,
      eventStartsAt: event.startsAt,
      venue: event.venue ?? "To be announced",
      ticketCode: newTicketCode,
    });

    if (!emailSent) {
      // Do not leave an undelivered replacement ticket active.
      await db
        .update(registrations)
        .set({
          ticketRevokedAt: new Date(),
        })
        .where(
          and(
            eq(registrations.id, registration.id),
            eq(
              registrations.ticketCodeHash,
              newTicketCodeHash
            ),
            isNull(registrations.ticketRevokedAt),
            notExists(noCheckInExists)
          )
        );

      return NextResponse.json(
        {
          error:
            "The replacement email could not be confirmed. The replacement ticket has been revoked. Please try again.",
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      message:
        "A new ticket was generated and emailed. The previous QR ticket is no longer valid.",
      emailSent: true,
    });
  } catch (error) {
    console.error("Ticket management error:", error);

    return NextResponse.json(
      { error: "Unable to manage this participant's ticket." },
      { status: 500 }
    );
  }
}
