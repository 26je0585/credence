
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import {
  checkIns,
  events,
  eventStaff,
  registrations,
} from "@/db/schema";

import { getCurrentOrganizer } from "@/lib/auth";
import { getCurrentStaff } from "@/lib/staff-auth";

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
    // A user must have either an organizer or staff session.
    const [organizer, staff] = await Promise.all([
      getCurrentOrganizer(),
      getCurrentStaff(),
    ]);

    if (!organizer && !staff) {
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

    const parsed = checkInSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Please provide a valid event ID and ticket code." },
        { status: 400 }
      );
    }

    const eventId = parsed.data.eventId;
    const ticketCode = parsed.data.ticketCode.toLowerCase();

    // Find the event.
    const [event] = await db
      .select({
        id: events.id,
        organizerId: events.organizerId,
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

    // Decide who is performing this check-in.
    let checkedInBy: string | null = null;
    let staffMemberId: string | null = null;

    if (organizer && organizer.id === event.organizerId) {
      checkedInBy = organizer.id;
    } else if (staff) {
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

      staffMemberId = assignment.id;
    } else {
      return NextResponse.json(
        { error: "You do not have permission to access this event." },
        { status: 403 }
      );
    }

    // Check-in is allowed only for published events.
    if (event.status !== "published") {
      return NextResponse.json(
        {
          error: "Check-in is available only for published events.",
        },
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
        {
          error: "Invalid ticket. No matching registration was found.",
        },
        { status: 404 }
      );
    }

    // The database prevents duplicate check-ins, including simultaneous scans.
    const [createdCheckIn] = await db
      .insert(checkIns)
      .values({
        registrationId: registration.id,
        eventId: event.id,
        checkedInBy,
        staffMemberId,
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
