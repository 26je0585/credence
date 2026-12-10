
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { events } from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";

const updateEventSchema = z.object({
  title: z.string().trim().min(3).max(180).optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  venue: z.string().trim().max(255).nullable().optional(),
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

    const [event] = await db
      .select()
      .from(events)
      .where(
        and(
          eq(events.id, id),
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
    console.error("Get event error:", error);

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
          eq(events.id, id),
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

    if (startsAt && endsAt && endsAt <= startsAt) {
      return NextResponse.json(
        { error: "Event end time must be after start time" },
        { status: 400 }
      );
    }

    if (
      registrationDeadline &&
      startsAt &&
      registrationDeadline >= startsAt
    ) {
      return NextResponse.json(
        { error: "Registration deadline must be before event start" },
        { status: 400 }
      );
    }

    const [updatedEvent] = await db
      .update(events)
      .set({
        ...data,
        startsAt,
        endsAt,
        registrationDeadline,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(events.id, id),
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
      { message: "Event updated successfully", event: updatedEvent },
      { status: 200 }
    );
  } catch (error) {
    console.error("Update event error:", error);

    return NextResponse.json(
      { error: "Failed to update event" },
      { status: 500 }
    );
  }
}
