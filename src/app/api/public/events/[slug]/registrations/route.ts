
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { randomBytes } from "node:crypto";

import { db } from "@/db";
import { events, registrations } from "@/db/schema";

const registrationSchema = z.object({
  attendeeName: z.string().trim().min(2).max(160),
  attendeeEmail: z.string().trim().email().max(255),
  participantType: z.enum(["student", "external"]),
});

type RouteContext = {
  params: Promise<{ slug: string }>;
};

function isUniqueViolation(error: unknown) {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const candidate = error as {
    code?: unknown;
    message?: unknown;
    cause?: {
      code?: unknown;
      message?: unknown;
    };
  };

  return (
    candidate.code === "23505" ||
    candidate.cause?.code === "23505" ||
    String(candidate.message ?? "").includes(
      "registrations_event_email_unique"
    ) ||
    String(candidate.cause?.message ?? "").includes(
      "registrations_event_email_unique"
    )
  );
}

export async function POST(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { slug } = await context.params;

    const body: unknown = await request.json();
    const parsed = registrationSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Please enter valid registration details.",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const normalizedEmail = data.attendeeEmail.toLowerCase();

    // Find the event using its public slug.
    const [event] = await db
      .select()
      .from(events)
      .where(
        and(
          eq(events.slug, slug),
          eq(events.status, "published")
        )
      )
      .limit(1);

    if (!event) {
      return NextResponse.json(
        { error: "This event is not available for registration." },
        { status: 404 }
      );
    }

    const now = new Date();

    if (
      !event.registrationDeadline ||
      !event.startsAt ||
      event.registrationDeadline <= now ||
      event.startsAt <= now
    ) {
      return NextResponse.json(
        { error: "Registration for this event is closed." },
        { status: 400 }
      );
    }

    // Check whether this email has already registered.
    const [existingRegistration] = await db
      .select({ id: registrations.id })
      .from(registrations)
      .where(
        and(
          eq(registrations.eventId, event.id),
          eq(registrations.attendeeEmail, normalizedEmail)
        )
      )
      .limit(1);

    if (existingRegistration) {
      return NextResponse.json(
        {
          error: "This email is already registered for this event.",
        },
        { status: 409 }
      );
    }

    // Generate a unique ticket code.
    const ticketCode = randomBytes(16).toString("hex");

    const [createdRegistration] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        attendeeName: data.attendeeName,
        attendeeEmail: normalizedEmail,
        participantType: data.participantType,
        ticketCode,
      })
      .returning({
        attendeeName: registrations.attendeeName,
        ticketCode: registrations.ticketCode,
      });

    return NextResponse.json(
      {
        message: "Registration successful.",
        registration: createdRegistration,
      },
      { status: 201 }
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        {
          error: "This email is already registered for this event.",
        },
        { status: 409 }
      );
    }

    console.error("Public registration error:", error);

    return NextResponse.json(
      { error: "Unable to complete registration." },
      { status: 500 }
    );
  }
}
