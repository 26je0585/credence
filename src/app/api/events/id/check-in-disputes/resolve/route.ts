import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import {
  certificates,
  checkInVerifications,
  checkIns,
  events,
  registrations,
} from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";

const resolutionSchema = z.object({
  eventId: z.string().uuid(),
  registrationId: z.string().uuid(),
  resolution: z.enum(["cleared", "invalid"]),
});

export async function POST(request: NextRequest) {
  try {
    const organizer = await getCurrentOrganizer();
    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401 },
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid dispute review request." },
        { status: 400 },
      );
    }

    const parsed = resolutionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid dispute review details." },
        { status: 400 },
      );
    }

    const { eventId, registrationId, resolution } = parsed.data;

    const [event] = await db
      .select({ id: events.id })
      .from(events)
      .where(
        and(
          eq(events.id, eventId),
          eq(events.organizerId, organizer.id),
        ),
      )
      .limit(1);

    if (!event) {
      return NextResponse.json(
        { error: "Event not found." },
        { status: 404 },
      );
    }

    const [verification] = await db
      .select({
        id: checkInVerifications.id,
        disputeResolution: checkInVerifications.disputeResolution,
      })
      .from(checkInVerifications)
      .innerJoin(
        checkIns,
        eq(checkInVerifications.checkInId, checkIns.id),
      )
      .innerJoin(
        registrations,
        eq(checkIns.registrationId, registrations.id),
      )
      .where(
        and(
          eq(checkIns.eventId, event.id),
          eq(registrations.eventId, event.id),
          eq(registrations.id, registrationId),
          eq(checkInVerifications.response, "disputed"),
        ),
      )
      .limit(1);

    if (!verification) {
      return NextResponse.json(
        { error: "A disputed check-in for this participant was not found." },
        { status: 404 },
      );
    }

    if (
      verification.disputeResolution !== null &&
      verification.disputeResolution !== resolution
    ) {
      return NextResponse.json(
        { error: "This dispute has already been reviewed with a different decision." },
        { status: 409 },
      );
    }

    if (verification.disputeResolution === null) {
      const [saved] = await db
        .update(checkInVerifications)
        .set({
          disputeResolution: resolution,
          disputeResolvedAt: new Date(),
          disputeResolvedBy: organizer.id,
        })
        .where(
          and(
            eq(checkInVerifications.id, verification.id),
            isNull(checkInVerifications.disputeResolution),
            eq(checkInVerifications.response, "disputed"),
          ),
        )
        .returning({ id: checkInVerifications.id });

      if (!saved) {
        return NextResponse.json(
          { error: "This dispute was reviewed by another request. Refresh the participant list." },
          { status: 409 },
        );
      }
    }

    // Marking the check-in invalid also revokes any certificate already issued.
    // Repeating the same decision is allowed so a failed revocation can be retried.
    let certificateRevoked = false;
    if (resolution === "invalid") {
      const [revoked] = await db
        .update(certificates)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(certificates.eventId, event.id),
            eq(certificates.registrationId, registrationId),
            isNull(certificates.revokedAt),
          ),
        )
        .returning({ id: certificates.id });

      certificateRevoked = Boolean(revoked);
    }

    return NextResponse.json(
      {
        success: true,
        resolution,
        certificateRevoked,
        message:
          resolution === "cleared"
            ? "The dispute was cleared. Certificate issuance is now allowed."
            : certificateRevoked
              ? "The check-in was marked invalid and the existing certificate was revoked. Certificate issuance remains blocked."
              : "The check-in was marked invalid. Certificate issuance remains blocked.",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    logSafeError("Resolve check-in dispute error", error);
    return NextResponse.json(
      { error: "Unable to save the dispute review. Please refresh and try again." },
      { status: 500 },
    );
  }
}
