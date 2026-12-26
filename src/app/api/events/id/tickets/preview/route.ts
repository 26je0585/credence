import { logSafeError } from "@/lib/safe-logger";

import { NextRequest, NextResponse } from "next/server";
import {
  and,
  count,
  eq,
  gte,
  isNull,
} from "drizzle-orm";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

import { db } from "@/db";
import {
  checkIns,
  events,
  eventStaff,
  registrations,
  ticketCheckInPreviews,
  ticketScanAttempts,
} from "@/db/schema";
import { checkInWindowError } from "@/lib/check-in-window";
import { getCurrentStaff } from "@/lib/staff-auth";

export const runtime = "nodejs";

const previewSchema = z.object({
  eventId: z.string().uuid(),
  ticketCode: z.string().regex(/^[a-fA-F0-9]{32}$/),
});

const MAX_SCANS_PER_MINUTE = 60;
const PREVIEW_DURATION_MS = 2 * 60 * 1000;

export async function POST(request: NextRequest) {
  try {
    const staff = await getCurrentStaff();

    if (!staff) {
      return NextResponse.json(
        { error: "Staff login required." },
        { status: 401 },
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request." },
        { status: 400 },
      );
    }

    const parsed = previewSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Please scan a valid Credence QR ticket." },
        { status: 400 },
      );
    }

    const { eventId } = parsed.data;
    const ticketCode = parsed.data.ticketCode.toLowerCase();

    const [event] = await db
      .select({
        id: events.id,
        status: events.status,
        startsAt: events.startsAt,
        endsAt: events.endsAt,
      })
      .from(events)
      .where(eq(events.id, eventId))
      .limit(1);

    if (!event) {
      return NextResponse.json(
        { error: "Event not found." },
        { status: 404 },
      );
    }

    if (event.status !== "published") {
      return NextResponse.json(
        { error: "Check-in is unavailable for this event." },
        { status: 400 },
      );
    }

    const windowError = checkInWindowError(event.startsAt, event.endsAt);

    if (windowError) {
      return NextResponse.json({ error: windowError }, { status: 400 });
    }

    const [assignment] = await db
      .select({ id: eventStaff.id })
      .from(eventStaff)
      .where(
        and(
          eq(eventStaff.eventId, eventId),
          eq(eventStaff.staffAccountId, staff.id),
          eq(eventStaff.isActive, true),
        ),
      )
      .limit(1);

    if (!assignment) {
      return NextResponse.json(
        { error: "You are not authorized for this event." },
        { status: 403 },
      );
    }

    const now = new Date();
    const oneMinuteAgo = new Date(now.getTime() - 60_000);

    const [scanCount] = await db
      .select({ total: count() })
      .from(ticketScanAttempts)
      .where(
        and(
          eq(ticketScanAttempts.staffAccountId, staff.id),
          eq(ticketScanAttempts.eventId, eventId),
          gte(ticketScanAttempts.attemptedAt, oneMinuteAgo),
        ),
      );

    if (Number(scanCount?.total ?? 0) >= MAX_SCANS_PER_MINUTE) {
      return NextResponse.json(
        { error: "The scan limit has been reached. Please pause briefly and try again." },
        { status: 429 },
      );
    }

    await db.insert(ticketScanAttempts).values({
      staffAccountId: staff.id,
      eventId,
      attemptedAt: now,
    });

    const ticketHash = createHash("sha256")
      .update(ticketCode)
      .digest("hex");

    const [registration] = await db
      .select({
        id: registrations.id,
        attendeeName: registrations.attendeeName,
        participantType: registrations.participantType,
        ticketRevokedAt: registrations.ticketRevokedAt,
        checkedInAt: checkIns.checkedInAt,
      })
      .from(registrations)
      .leftJoin(
        checkIns,
        eq(checkIns.registrationId, registrations.id),
      )
      .where(
        and(
          eq(registrations.eventId, eventId),
          eq(registrations.ticketCodeHash, ticketHash),
        ),
      )
      .limit(1);

    if (!registration) {
      return NextResponse.json(
        { error: "Invalid ticket. No matching registration was found." },
        { status: 404 },
      );
    }

    if (registration.ticketRevokedAt) {
      return NextResponse.json(
        { error: "This ticket has been revoked." },
        { status: 410 },
      );
    }

    if (registration.checkedInAt) {
      return NextResponse.json(
        { error: "This participant has already checked in." },
        { status: 409 },
      );
    }

    // Invalidate older unused previews for this staff member and registration.
    await db
      .update(ticketCheckInPreviews)
      .set({ usedAt: now })
      .where(
        and(
          eq(ticketCheckInPreviews.staffAccountId, staff.id),
          eq(ticketCheckInPreviews.eventId, eventId),
          eq(ticketCheckInPreviews.registrationId, registration.id),
          isNull(ticketCheckInPreviews.usedAt),
        ),
      );

    // Generate a separate, short-lived confirmation token.
    const confirmationToken = randomBytes(32).toString("hex");

    const confirmationTokenHash = createHash("sha256")
      .update(confirmationToken)
      .digest("hex");

    const expiresAt = new Date(
      now.getTime() + PREVIEW_DURATION_MS,
    );

    await db.insert(ticketCheckInPreviews).values({
      staffAccountId: staff.id,
      eventId,
      registrationId: registration.id,
      tokenHash: confirmationTokenHash,
      expiresAt,
    });

    return NextResponse.json(
      {
        message: "Ticket verified. Please verify participant identity.",
        participant: {
          name: registration.attendeeName,
          participantType: registration.participantType,
        },
        confirmationToken,
        expiresAt: expiresAt.toISOString(),
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    logSafeError("Ticket preview error", error);

    return NextResponse.json(
      { error: "Unable to verify this ticket." },
      { status: 500 },
    );
  }
}
