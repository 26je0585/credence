
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { checkIns, events, registrations } from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";

export async function GET(request: NextRequest) {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401 }
      );
    }

    const id = request.nextUrl.searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { error: "Event ID is required." },
        { status: 400 }
      );
    }

    const parsedId = z.string().uuid().safeParse(id);

    if (!parsedId.success) {
      return NextResponse.json(
        { error: "Invalid event ID." },
        { status: 400 }
      );
    }

    // Confirm that this event belongs to the logged-in organizer.
    const [event] = await db
      .select({ id: events.id })
      .from(events)
      .where(
        and(
          eq(events.id, parsedId.data),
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

    // Retrieve registrations and their attendance status.
    const participants = await db
      .select({
        id: registrations.id,
        attendeeName: registrations.attendeeName,
        attendeeEmail: registrations.attendeeEmail,
        participantType: registrations.participantType,
        createdAt: registrations.createdAt,
        checkedInAt: checkIns.checkedInAt,
      })
      .from(registrations)
      .leftJoin(
        checkIns,
        eq(checkIns.registrationId, registrations.id)
      )
      .where(eq(registrations.eventId, event.id))
      .orderBy(desc(registrations.createdAt));

    return NextResponse.json(
      { participants },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    console.error("Get participants error:", error);

    return NextResponse.json(
      { error: "Unable to retrieve participants." },
      { status: 500 }
    );
  }
}
