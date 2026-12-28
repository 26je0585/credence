import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import {
  and,
  eq,
  gt,
  isNull,
} from "drizzle-orm";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

import { db } from "@/db";
import {
  checkIns,
  checkInVerifications,
  events,
  eventStaff,
  registrations,
  ticketCheckInPreviews,
} from "@/db/schema";
import { checkInWindowError } from "@/lib/check-in-window";
import { getCurrentStaff } from "@/lib/staff-auth";
import { sendParticipantCheckInEmail } from "@/lib/ticket-email";
import { isEventNotPublishedError } from "@/lib/account-email";

export const runtime = "nodejs";

const confirmSchema = z.object({
  eventId: z.string().uuid(),
  confirmationToken: z.string().regex(/^[a-f0-9]{64}$/),
});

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
        { error: "Invalid confirmation request." },
        { status: 400 },
      );
    }

    const parsed = confirmSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid confirmation token." },
        { status: 400 },
      );
    }

    const { eventId } = parsed.data;

    const tokenHash = createHash("sha256")
      .update(parsed.data.confirmationToken)
      .digest("hex");

    const [event] = await db
      .select({
        id: events.id,
        status: events.status,
        title: events.title,
        startsAt: events.startsAt,
        endsAt: events.endsAt,
        venue: events.venue,
      })
      .from(events)
      .where(eq(events.id, eventId))
      .limit(1);

    if (!event || event.status !== "published") {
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

    // Atomically consume the confirmation token.
    const [preview] = await db
      .update(ticketCheckInPreviews)
      .set({ usedAt: now })
      .where(
        and(
          eq(ticketCheckInPreviews.tokenHash, tokenHash),
          eq(ticketCheckInPreviews.staffAccountId, staff.id),
          eq(ticketCheckInPreviews.eventId, eventId),
          gt(ticketCheckInPreviews.expiresAt, now),
          isNull(ticketCheckInPreviews.usedAt),
        ),
      )
      .returning({
        registrationId: ticketCheckInPreviews.registrationId,
      });

    if (!preview) {
      return NextResponse.json(
        {
          error:
            "Confirmation expired or already used. Please scan the ticket again.",
        },
        { status: 409 },
      );
    }

    // Confirm that the ticket is still valid.
    const [registration] = await db
      .select({
        id: registrations.id,
        attendeeName: registrations.attendeeName,
        attendeeEmail: registrations.attendeeEmail,
        participantType: registrations.participantType,
        ticketRevokedAt: registrations.ticketRevokedAt,
      })
      .from(registrations)
      .where(
        and(
          eq(registrations.id, preview.registrationId),
          eq(registrations.eventId, eventId),
        ),
      )
      .limit(1);

    if (!registration || registration.ticketRevokedAt) {
      return NextResponse.json(
        { error: "This ticket is no longer valid." },
        { status: 409 },
      );
    }

    // Insert the check-in. The unique constraint prevents duplicates.
    const [createdCheckIn] = await db
      .insert(checkIns)
      .values({
        registrationId: registration.id,
        eventId,
        staffMemberId: assignment.id,
        checkedInBy: null,
      })
      .onConflictDoNothing({
        target: checkIns.registrationId,
      })
      .returning({
        id: checkIns.id,
        checkedInAt: checkIns.checkedInAt,
      });

    if (!createdCheckIn) {
      return NextResponse.json(
        { error: "This participant has already been checked in." },
        { status: 409 },
      );
    }

    // The attendance record is authoritative. Create a separate, one-use
    // participant response token; failure here must never undo check-in.
    const participantToken = randomBytes(32).toString("hex");
    const participantTokenHash = createHash("sha256")
      .update(participantToken)
      .digest("hex");
    const participantTokenExpiresAt = new Date(
      now.getTime() + 30 * 24 * 60 * 60 * 1000,
    );

    let confirmationUrl: string | null = null;
    let disputeUrl: string | null = null;

    try {
      await db.insert(checkInVerifications).values({
        checkInId: createdCheckIn.id,
        tokenHash: participantTokenHash,
        expiresAt: participantTokenExpiresAt,
      });

      const configuredAppUrl =
        process.env.CREDENCE_APP_URL ||
        process.env.NEXT_PUBLIC_CREDENCE_APP_URL ||
        "https://credence-psi.vercel.app";
      let publicOrigin = "https://credence-psi.vercel.app";
      try {
        const configuredUrl = new URL(configuredAppUrl);
        if (configuredUrl.protocol === "https:" && !configuredUrl.username && !configuredUrl.password) {
          publicOrigin = configuredUrl.origin;
        }
      } catch {
        // Use the trusted production fallback when the setting is malformed.
      }
      const verificationPage = new URL("/check-in/verify", publicOrigin);
      verificationPage.searchParams.set("token", participantToken);

      const confirmedLink = new URL(verificationPage.toString());
      confirmedLink.searchParams.set("choice", "confirmed");
      const disputedLink = new URL(verificationPage.toString());
      disputedLink.searchParams.set("choice", "disputed");

      confirmationUrl = confirmedLink.toString();
      disputeUrl = disputedLink.toString();
    } catch (error) {
      logSafeError("Unable to prepare participant check-in verification", error);
    }

    // Reuse the existing single check-in email. No reminder email is sent,
    // and no response leaves the successful attendance record unchanged.
    const emailSent = confirmationUrl && disputeUrl
      ? await sendParticipantCheckInEmail({
          to: registration.attendeeEmail,
          attendeeName: registration.attendeeName,
          eventTitle: event.title,
          eventStartsAt: event.startsAt,
          venue: event.venue,
          checkedInAt: createdCheckIn.checkedInAt,
          confirmationUrl,
          disputeUrl,
        })
      : false;

    return NextResponse.json(
      {
        message: emailSent
          ? "Participant checked in successfully. Confirmation email sent."
          : "Participant checked in successfully, but the confirmation email could not be sent.",
        emailSent,
        participant: {
          name: registration.attendeeName,
          participantType: registration.participantType,
        },
        checkIn: createdCheckIn,
      },
      { status: 200 },
    );
  } catch (error) {
    if (isEventNotPublishedError(error)) {
      return NextResponse.json(
        { error: "This event has closed. Check-in is no longer available." },
        { status: 409 },
      );
    }

    logSafeError("Ticket confirmation error", error);

    return NextResponse.json(
      { error: "Unable to complete check-in." },
      { status: 500 },
    );
  }
}