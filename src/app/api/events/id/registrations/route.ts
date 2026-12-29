import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import {
  checkIns,
  checkInVerifications,
  eventStaff,
  staffAccounts,
  certificates,
  events,
  registrations,
} from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";

export async function GET(request: NextRequest) {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401 },
      );
    }

    const id = request.nextUrl.searchParams.get("id");
    const parsedId = z.string().uuid().safeParse(id);

    if (!parsedId.success) {
      return NextResponse.json(
        { error: "A valid event ID is required." },
        { status: 400 },
      );
    }

    const [event] = await db
      .select({
        id: events.id,
      })
      .from(events)
      .where(
        and(
          eq(events.id, parsedId.data),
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

    const participants = await db
      .select({
        id: registrations.id,
        attendeeName: registrations.attendeeName,
        attendeeEmail: registrations.attendeeEmail,
        participantType: registrations.participantType,
        createdAt: registrations.createdAt,
        ticketRevokedAt: registrations.ticketRevokedAt,

        checkedInAt: checkIns.checkedInAt,
        checkInVerificationStatus: checkInVerifications.response,
        checkInVerificationExpiresAt: checkInVerifications.expiresAt,
        checkInVerificationRespondedAt: checkInVerifications.respondedAt,
        checkInDisputeResolution: checkInVerifications.disputeResolution,
        checkInDisputeResolvedAt: checkInVerifications.disputeResolvedAt,
        checkInStaffName: staffAccounts.name,

        certificateNumber: certificates.certificateNumber,
        certificateIssuedAt: certificates.issuedAt,
        certificateEmailSentAt: certificates.emailSentAt,
        certificateRevokedAt: certificates.revokedAt,
      })
      .from(registrations)
      .leftJoin(
        checkIns,
        eq(checkIns.registrationId, registrations.id),
      )
      .leftJoin(
        checkInVerifications,
        eq(checkInVerifications.checkInId, checkIns.id),
      )
      .leftJoin(eventStaff, eq(checkIns.staffMemberId, eventStaff.id))
      .leftJoin(staffAccounts, eq(eventStaff.staffAccountId, staffAccounts.id))
      .leftJoin(
        certificates,
        and(
          eq(certificates.registrationId, registrations.id),
          eq(certificates.eventId, registrations.eventId),
        ),
      )
      .where(eq(registrations.eventId, event.id))
      .orderBy(desc(registrations.createdAt));

    return NextResponse.json(
      { participants },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    logSafeError("Get participants error", error);

    return NextResponse.json(
      { error: "Unable to retrieve participants." },
      { status: 500 },
    );
  }
}