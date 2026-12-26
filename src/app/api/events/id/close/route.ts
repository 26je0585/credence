import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, exists, isNull } from "drizzle-orm";

import { db } from "@/db";
import { events, eventStaff, staffInvitations } from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";
import { z } from "zod";

export async function POST(request: NextRequest) {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 },
      );
    }

    const id = request.nextUrl.searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { error: "Event ID is required" },
        { status: 400 },
      );
    }

    const parsedId = z.string().uuid().safeParse(id);
    if (!parsedId.success) {
      return NextResponse.json(
        { error: "Invalid event ID" },
        { status: 400 },
      );
    }

    // Neon HTTP supports db.batch(): all three statements run in one transaction.
    // The staff and invitation updates only match after the event is closed.
    const closedEventExistsForStaff = db
      .select({ id: events.id })
      .from(events)
      .where(
        and(
          eq(events.id, eventStaff.eventId),
          eq(events.organizerId, organizer.id),
          eq(events.status, "closed"),
        ),
      );

    const closedEventExistsForInvitations = db
      .select({ id: events.id })
      .from(events)
      .where(
        and(
          eq(events.id, staffInvitations.eventId),
          eq(events.organizerId, organizer.id),
          eq(events.status, "closed"),
        ),
      );

    const closedAt = new Date();

    const [closedEvents] = await db.batch([
      db
        .update(events)
        .set({
          status: "closed",
          updatedAt: closedAt,
        })
        .where(
          and(
            eq(events.id, parsedId.data),
            eq(events.organizerId, organizer.id),
            eq(events.status, "published"),
          ),
        )
        .returning(),

      db
        .update(eventStaff)
        .set({ isActive: false })
        .where(
          and(
            eq(eventStaff.eventId, parsedId.data),
            eq(eventStaff.isActive, true),
            exists(closedEventExistsForStaff),
          ),
        )
        .returning({ id: eventStaff.id }),

      db
        .update(staffInvitations)
        .set({ usedAt: closedAt })
        .where(
          and(
            eq(staffInvitations.eventId, parsedId.data),
            isNull(staffInvitations.usedAt),
            exists(closedEventExistsForInvitations),
          ),
        )
        .returning({ id: staffInvitations.id }),
    ]);

    const closedEvent = closedEvents[0];

    if (!closedEvent) {
      return NextResponse.json(
        {
          error:
            "Event not found, or event is not currently published",
        },
        { status: 404 },
      );
    }

    return NextResponse.json(
      {
        message:
          "Event closed successfully. Staff assignments were deactivated and pending invitations were invalidated for this event.",
        event: closedEvent,
      },
      { status: 200 },
    );
  } catch (error) {
    logSafeError("Close event error", error);

    return NextResponse.json(
      { error: "Failed to close event" },
      { status: 500 },
    );
  }
}