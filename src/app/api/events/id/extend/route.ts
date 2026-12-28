import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, gt } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { events } from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";

const extensionSchema = z.object({
  eventId: z.string().uuid(),
  endsAt: z.string().datetime({ offset: true }),
});

export async function PATCH(request: NextRequest) {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid extension request." }, { status: 400 });
    }

    const parsed = extensionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Provide a valid event and new end time." }, { status: 400 });
    }

    const [event] = await db
      .select({
        id: events.id,
        endsAt: events.endsAt,
        status: events.status,
      })
      .from(events)
      .where(
        and(
          eq(events.id, parsed.data.eventId),
          eq(events.organizerId, organizer.id),
          eq(events.status, "published"),
        ),
      )
      .limit(1);

    if (!event) {
      return NextResponse.json({ error: "Published event not found." }, { status: 404 });
    }

    const now = new Date();
    const newEnd = new Date(parsed.data.endsAt);

    if (event.endsAt <= now) {
      return NextResponse.json(
        { error: "The event has already reached its scheduled end and can no longer be extended." },
        { status: 409 },
      );
    }

    if (newEnd <= event.endsAt || newEnd <= now) {
      return NextResponse.json(
        { error: "The new end time must be later than the current event end time." },
        { status: 400 },
      );
    }

    // The status and old end-time predicates make extension race-safe against
    // automatic or manual closure. A request arriving after the deadline cannot reopen it.
    const [updatedEvent] = await db
      .update(events)
      .set({
        endsAt: newEnd,
        updatedAt: now,
      })
      .where(
        and(
          eq(events.id, event.id),
          eq(events.organizerId, organizer.id),
          eq(events.status, "published"),
          eq(events.endsAt, event.endsAt),
          gt(events.endsAt, now),
        ),
      )
      .returning();

    if (!updatedEvent) {
      return NextResponse.json(
        { error: "The event could not be extended because its end time has already been reached or changed. Refresh and try again." },
        { status: 409 },
      );
    }

    return NextResponse.json({
      message: "Event end time extended successfully. Automatic closure will use the new end time.",
      event: updatedEvent,
    });
  } catch (error) {
    logSafeError("Extend event error", error);
    return NextResponse.json({ error: "Unable to extend the event." }, { status: 500 });
  }
}