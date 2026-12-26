import { logSafeError } from "@/lib/safe-logger";

import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { events } from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";

const updateEventSchema = z.object({
  title: z.string().trim().min(3).max(180).optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  venue: z.string().trim().min(1).max(255).optional(),
  startsAt: z.string().datetime({ offset: true }).nullable().optional(),
  endsAt: z.string().datetime({ offset: true }).nullable().optional(),
  registrationDeadline: z
    .string()
    .datetime({ offset: true })
    .nullable()
    .optional(),
});

export async function GET(request: NextRequest) {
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

    return NextResponse.json({ event }, { status: 200 });
  } catch (error) {
    logSafeError("Get event error", error);

    return NextResponse.json(
      { error: "Failed to fetch event" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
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

    const body: unknown = await request.json();
    const parsed = updateEventSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid event data",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const data = parsed.data;

    if (Object.keys(data).length === 0) {
      return NextResponse.json(
        { error: "At least one field must be provided" },
        { status: 400 }
      );
    }

    const [existingEvent] = await db
      .select()
      .from(events)
      .where(
        and(
          eq(events.id, parsedId.data),
          eq(events.organizerId, organizer.id)
        )
      )
      .limit(1);

    if (!existingEvent) {
      return NextResponse.json(
        { error: "Event not found" },
        { status: 404 }
      );
    }

    if (existingEvent.status !== "draft") {
      return NextResponse.json(
        { error: "Only draft events can be edited" },
        { status: 400 }
      );
    }

    // Venue is mandatory, even when this update does not change it.
    // An older draft without a venue can be repaired by supplying one.
    const venue = data.venue ?? existingEvent.venue;

    if (!venue || !venue.trim()) {
      return NextResponse.json(
        {
          error:
            "Venue is required. Please provide a venue before saving the event.",
        },
        { status: 400 }
      );
    }

    const startsAt =
      data.startsAt !== undefined
        ? data.startsAt
          ? new Date(data.startsAt)
          : null
        : existingEvent.startsAt;

    const endsAt =
      data.endsAt !== undefined
        ? data.endsAt
          ? new Date(data.endsAt)
          : null
        : existingEvent.endsAt;

    const registrationDeadline =
      data.registrationDeadline !== undefined
        ? data.registrationDeadline
          ? new Date(data.registrationDeadline)
          : null
        : existingEvent.registrationDeadline;

    if (startsAt && startsAt <= new Date()) {
      return NextResponse.json(
        { error: "Event start time must be in the future" },
        { status: 400 }
      );
    }

    if (startsAt && endsAt && endsAt <= startsAt) {
      return NextResponse.json(
        { error: "Event end time must be after start time" },
        { status: 400 }
      );
    }

    if (
      registrationDeadline &&
      startsAt &&
      (
        registrationDeadline <= new Date() ||
        registrationDeadline >= startsAt
      )
    ) {
      return NextResponse.json(
        {
          error:
            "Registration deadline must be in the future and before event start",
        },
        { status: 400 }
      );
    }

    if (!startsAt || !endsAt || !registrationDeadline) {
      return NextResponse.json(
        {
          error:
            "Event start, event end, and registration deadline are required",
        },
        { status: 400 }
      );
    }

    const [updatedEvent] = await db
      .update(events)
      .set({
        ...data,
        venue,
        startsAt,
        endsAt,
        registrationDeadline,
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

    if (!updatedEvent) {
      return NextResponse.json(
        { error: "Event could not be updated" },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        message: "Event updated successfully",
        event: updatedEvent,
      },
      { status: 200 }
    );
  } catch (error) {
    logSafeError("Update event error", error);

    return NextResponse.json(
      { error: "Failed to update event" },
      { status: 500 }
    );
  }
}

// Delete an event only if it belongs to the logged-in organizer
// and is still a draft.
export async function DELETE(request: NextRequest) {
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

    const [deletedEvent] = await db
      .delete(events)
      .where(
        and(
          eq(events.id, parsedId.data),
          eq(events.organizerId, organizer.id),
          eq(events.status, "draft")
        )
      )
      .returning({
        id: events.id,
      });

    if (!deletedEvent) {
      return NextResponse.json(
        {
          error:
            "Draft event not found, or this event has already been published or closed.",
        },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        message: "Draft event deleted successfully.",
        eventId: deletedEvent.id,
      },
      { status: 200 }
    );
  } catch (error) {
    logSafeError("Delete event error", error);

    return NextResponse.json(
      { error: "Unable to delete event." },
      { status: 500 }
    );
  }
}
