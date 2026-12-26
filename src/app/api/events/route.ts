import { logSafeError } from "@/lib/safe-logger";

import { NextRequest, NextResponse } from "next/server";
import { eq, desc } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { events } from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";
import { randomBytes } from "node:crypto";

const createEventSchema = z.object({
  title: z.string().trim().min(3).max(180),
  description: z.string().trim().max(5000).optional(),
  venue: z.string().trim().min(1).max(255),

  // All three date fields are compulsory.
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  registrationDeadline: z.string().datetime({ offset: true }),
});

function makeSlug(title: string) {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 150);

  return `${base}-${randomBytes(4).toString("hex")}`;
}

export async function POST(request: NextRequest) {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401 }
      );
    }

    const body: unknown = await request.json();
    const parsed = createEventSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            "Invalid event details. Title, venue, and all date and time fields are required.",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const data = parsed.data;

    const startsAt = new Date(data.startsAt);
    const endsAt = new Date(data.endsAt);
    const registrationDeadline = new Date(
      data.registrationDeadline
    );

    const now = new Date();

    if (startsAt <= now) {
      return NextResponse.json(
        { error: "Event start time must be in the future." },
        { status: 400 }
      );
    }

    if (endsAt <= startsAt) {
      return NextResponse.json(
        { error: "Event end must be after its start." },
        { status: 400 }
      );
    }

    if (
      registrationDeadline <= now ||
      registrationDeadline >= startsAt
    ) {
      return NextResponse.json(
        {
          error:
            "Registration deadline must be in the future and before the event starts.",
        },
        { status: 400 }
      );
    }

    const [createdEvent] = await db
      .insert(events)
      .values({
        organizerId: organizer.id,
        title: data.title,
        slug: makeSlug(data.title),
        description: data.description || null,
        venue: data.venue,
        startsAt,
        endsAt,
        registrationDeadline,
        status: "draft",
      })
      .returning();

    return NextResponse.json(
      {
        message: "Event created successfully.",
        event: createdEvent,
      },
      { status: 201 }
    );
  } catch (error) {
    logSafeError("Create event error", error);

    return NextResponse.json(
      { error: "Unable to create event." },
      { status: 500 }
    );
  }
}

export async function GET() {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401 }
      );
    }

    const organizerEvents = await db
      .select()
      .from(events)
      .where(eq(events.organizerId, organizer.id))
      .orderBy(desc(events.createdAt));

    return NextResponse.json({ events: organizerEvents });
  } catch (error) {
    logSafeError("List events error", error);

    return NextResponse.json(
      { error: "Unable to retrieve events." },
      { status: 500 }
    );
  }
}
