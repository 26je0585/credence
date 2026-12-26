import { logSafeError } from "@/lib/safe-logger";

import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

import { db } from "@/db";
import { events, registrations } from "@/db/schema";
import { sendParticipantTicketEmail } from "@/lib/ticket-email";
import {
  isAccountEmailRoleConflict,
  isEventNotPublishedError,
} from "@/lib/account-email";
import { consumeRateLimit } from "@/lib/rate-limit";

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

    // Per-address limit: stops one client rotating email addresses.
    const addressLimit = await consumeRateLimit(
      request,
      "participant-registration-address",
      "all",
      300,
      60 * 60 * 1000,
    );

    const rateLimit = addressLimit.allowed
      ? await consumeRateLimit(
        request,
        "participant-registration",
        `${slug}:${normalizedEmail}`,
        5,
        60 * 60 * 1000,
      )
      : addressLimit;

    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: "Too many registration attempts. Please try again later.",
          retryAfterSeconds: rateLimit.retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateLimit.retryAfterSeconds),
            "Cache-Control": "no-store",
          },
        },
      );
    }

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
      {
        status: 201,
        // The response contains the participant's original ticket credential.
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    if (isEventNotPublishedError(error)) {
      return NextResponse.json(
        { error: "Registration for this event is closed." },
        { status: 409 },
      );
    }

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

    logSafeError("Public registration error", error);

    return NextResponse.json(
      { error: "Unable to complete registration." },
      { status: 500 },
    );
  }
}
