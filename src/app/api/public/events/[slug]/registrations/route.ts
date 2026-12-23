
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

import { db } from "@/db";
import { events, registrations } from "@/db/schema";
import { sendParticipantTicketEmail } from "@/lib/ticket-email";
import { isAccountEmailRoleConflict } from "@/lib/account-email";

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
      "registrations_event_email_unique",
    ) ||
    String(candidate.cause?.message ?? "").includes(
      "registrations_event_email_unique",
    )
  );
}

export async function POST(
  request: NextRequest,
  context: RouteContext,
) {
  try {
    const { slug } = await context.params;

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid registration request." },
        { status: 400 },
      );
    }

    const parsed = registrationSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Please enter valid registration details." },
        { status: 400 },
      );
    }

    const data = parsed.data;
    const normalizedEmail = data.attendeeEmail.toLowerCase();

    const [event] = await db
      .select({
        id: events.id,
        title: events.title,
        venue: events.venue,
        startsAt: events.startsAt,
        registrationDeadline: events.registrationDeadline,
      })
      .from(events)
      .where(
        and(
          eq(events.slug, slug),
          eq(events.status, "published"),
        ),
      )
      .limit(1);

    if (!event) {
      return NextResponse.json(
        { error: "This event is not available for registration." },
        { status: 404 },
      );
    }

    const now = new Date();

    if (
      event.registrationDeadline <= now ||
      event.startsAt <= now
    ) {
      return NextResponse.json(
        { error: "Registration for this event is closed." },
        { status: 400 },
      );
    }

    const [existingRegistration] = await db
      .select({ id: registrations.id })
      .from(registrations)
      .where(
        and(
          eq(registrations.eventId, event.id),
          eq(registrations.attendeeEmail, normalizedEmail),
        ),
      )
      .limit(1);

    if (existingRegistration) {
      return NextResponse.json(
        { error: "This email is already registered for this event." },
        { status: 409 },
      );
    }

    // Generate a cryptographically secure 128-bit ticket.
    const ticketCode = randomBytes(16).toString("hex");

    // Store only the SHA-256 hash of the ticket.
    const ticketCodeHash = createHash("sha256")
      .update(ticketCode)
      .digest("hex");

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

    if (!createdRegistration) {
      throw new Error("Registration was not saved.");
    }

    // Email failure does not delete an already saved registration.
    const emailSent = await sendParticipantTicketEmail({
      to: normalizedEmail,
      attendeeName: createdRegistration.attendeeName,
      eventTitle: event.title,
      eventStartsAt: event.startsAt,
      venue: event.venue,
      ticketCode,
    });

    // Return the original ticket only to the participant.
    return NextResponse.json(
      {
        message: "Registration successful.",
        emailSent,
        registration: {
          attendeeName: createdRegistration.attendeeName,
          ticketCode,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (isAccountEmailRoleConflict(error)) {
      return NextResponse.json(
        {
          error:
            "This email is already used by an organizer or staff account. Please use a different email.",
        },
        { status: 409 },
      );
    }

    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: "This email is already registered for this event." },
        { status: 409 },
      );
    }

    console.error("Public registration error:", error);

    return NextResponse.json(
      { error: "Unable to complete registration." },
      { status: 500 },
    );
  }
}
