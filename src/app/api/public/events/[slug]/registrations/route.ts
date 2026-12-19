
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { events, registrations } from "@/db/schema";

import {
  generateTicketCode,
  hashTicketCode,
} from "@/lib/ticket-crypto";

import { sendParticipantTicketEmail } from "@/lib/participant-ticket-email";

export const runtime = "nodejs";

const registrationSchema = z.object({
  attendeeName: z.string().trim().min(2).max(160),
  attendeeEmail: z.string().trim().email().max(255),
  participantType: z.enum(["student", "external"]),
});

type RouteContext = {
  params: Promise<{ slug: string }>;
};

function isUniqueViolation(error: unknown): boolean {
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
        { error: "Please enter valid registration details." },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const normalizedEmail = data.attendeeEmail.toLowerCase();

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
      event.registrationDeadline <= now ||
      event.startsAt <= now
    ) {
      return NextResponse.json(
        { error: "Registration for this event is closed." },
        { status: 400 }
      );
    }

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

    // Keep the original credential only in server memory.
    const ticketCode = generateTicketCode();

    // Store only its SHA-256 hash.
    const ticketCodeHash = hashTicketCode(ticketCode);

    const [createdRegistration] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        attendeeName: data.attendeeName,
        attendeeEmail: normalizedEmail,
        participantType: data.participantType,
        ticketCodeHash,
      })
      .returning({
        attendeeName: registrations.attendeeName,
      });

    // Send the original ticket credential to the participant.
    // Email failure does not cancel the saved registration.
    const emailSent = await sendParticipantTicketEmail({
      to: normalizedEmail,
      attendeeName: createdRegistration.attendeeName,
      eventTitle: event.title,
      eventStartsAt: event.startsAt,
      venue: event.venue ?? "To be announced",
      ticketCode,
    });

    return NextResponse.json(
      {
        message: "Registration successful.",
        emailSent,
        registration: {
          attendeeName: createdRegistration.attendeeName,
          ticketCode,
        },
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
