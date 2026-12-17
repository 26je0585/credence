
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { checkIns, events, registrations } from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";

export const runtime = "nodejs";

const checkInSchema = z.object({
  eventId: z.string().uuid(),
  ticketCode: z
    .string()
    .trim()
    .regex(/^[a-fA-F0-9]{32}$/, "Invalid ticket code."),
});

export async function POST(request: NextRequest) {
  try {
    // Only a logged-in organizer can check in participants.
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401 }
      );
    }

    // Validate the submitted event ID and ticket code.
    const body: unknown = await request.json();
    const parsed = checkInSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Please provide a valid event ID and ticket code." },
        { status: 400 }
      );
    }

    const eventId = parsed.data.eventId;
    const ticketCode = parsed.data.ticketCode.toLowerCase();

    // Confirm that the event belongs to this organizer.
    const [event] = await db
      .select({
        id: events.id,
        status: events.status,
      })
      .from(events)
      .where(
        and(
          eq(events.id, eventId),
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

    // Check-in is allowed only for published events.
    if (event.status !== "published") {
      return NextResponse.json(
        { error: "Check-in is available only for published events." },
        { status: 400 }
      );
    }

    // Find the ticket inside this particular event.
    const [registration] = await db
      .select({
        id: registrations.id,
        attendeeName: registrations.attendeeName,
        attendeeEmail: registrations.attendeeEmail,
        participantType: registrations.participantType,
      })
      .from(registrations)
      .where(
        and(
          eq(registrations.eventId, event.id),
          eq(registrations.ticketCode, ticketCode)
        )
      )
      .limit(1);

    if (!registration) {
      return NextResponse.json(
        { error: "Invalid ticket. No matching registration was found." },
        { status: 404 }
      );
    }

    // Attempt to create the check-in record.
    // The unique database constraint prevents simultaneous duplicates.
    const [createdCheckIn] = await db
      .insert(checkIns)
      .values({
        registrationId: registration.id,
        eventId: event.id,
        checkedInBy: organizer.id,
      })
      .onConflictDoNothing({
        target: checkIns.registrationId,
      })
      .returning({
        id: checkIns.id,
        checkedInAt: checkIns.checkedInAt,
      });

    // No row returned means this registration was already checked in.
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
        message: "Participant checked in successfully.",
        participant: {
          name: registration.attendeeName,
          email: registration.attendeeEmail,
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
