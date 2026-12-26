import { logSafeError } from "@/lib/safe-logger";

import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { events } from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";
import { z } from "zod";

export async function POST(request: NextRequest) {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const id = request.nextUrl.searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { error: "Event ID is required" },
        { status: 400 }
      );
    }

    const parsedId = z.string().uuid().safeParse(id);
    if (!parsedId.success) {
      return NextResponse.json(
        { error: "Invalid event ID" },
        { status: 400 }
      );
    }

    const [event] = await db
      .select()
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
        { error: "Event not found" },
        { status: 404 }
      );
    }

    if (event.status !== "draft") {
      return NextResponse.json(
        { error: "Only draft events can be published" },
        { status: 400 }
      );
    }

    if (!event.venue || !event.venue.trim()) {
      return NextResponse.json(
        { error: "Venue is required before publishing this event." },
        { status: 400 }
      );
    }

    if (
      !event.startsAt ||
      !event.endsAt ||
      !event.registrationDeadline
    ) {
      return NextResponse.json(
        {
          error:
            "Start time, end time, and registration deadline are required",
        },
        { status: 400 }
      );
    }

    const now = new Date();

    if (event.startsAt <= now) {
      return NextResponse.json(
        { error: "Event start time must be in the future" },
        { status: 400 }
      );
    }

    if (event.endsAt <= event.startsAt) {
      return NextResponse.json(
        { error: "Event end time must be after start time" },
        { status: 400 }
      );
    }

    if (
      event.registrationDeadline >= event.startsAt ||
      event.registrationDeadline <= now
    ) {
      return NextResponse.json(
        {
          error:
            "Registration deadline must be in the future and before the event starts",
        },
        { status: 400 }
      );
    }

    const [publishedEvent] = await db
      .update(events)
      .set({
        status: "published",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(events.id, parsedId.data),
          eq(events.organizerId, organizer.id),
          eq(events.status, "draft")
        )
      )
      .returning();

    if (!publishedEvent) {
      return NextResponse.json(
        { error: "Event could not be published" },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        message: "Event published successfully",
        event: publishedEvent,
      },
      { status: 200 }
    );
  } catch (error) {
    logSafeError("Publish event error", error);

    return NextResponse.json(
      { error: "Failed to publish event" },
      { status: 500 }
    );
  }
}
