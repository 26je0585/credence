
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import {
  checkIns,
  certificates,
  events,
  registrations,
} from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";

export async function GET(request: NextRequest) {
  try {
    // Verify organizer authentication.
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401 },
      );
    }

    // Validate event ID.
    const id = request.nextUrl.searchParams.get("id");

    const parsedId = z.string().uuid().safeParse(id);

    if (!parsedId.success) {
      return NextResponse.json(
        { error: "A valid event ID is required." },
        { status: 400 },
      );
    }

    // Confirm that the event belongs to this organizer.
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

    // Fetch participants, check-in records and certificates.
    const participants = await db
      .select({
        id: registrations.id,
        attendeeName: registrations.attendeeName,
        attendeeEmail: registrations.attendeeEmail,
        participantType: registrations.participantType,
        createdAt: registrations.createdAt,
        ticketRevokedAt: registrations.ticketRevokedAt,

        checkedInAt: checkIns.checkedInAt,

        certificateNumber: certificates.certificateNumber,
        certificateIssuedAt: certificates.issuedAt,
        certificateEmailSentAt: certificates.emailSentAt,
      })
      .from(registrations)
      .leftJoin(
        checkIns,
        eq(checkIns.registrationId, registrations.id),
      )
      .leftJoin(
        certificates,
        eq(certificates.registrationId, registrations.id),
      )
      .where(eq(registrations.eventId, event.id))
      .orderBy(desc(registrations.createdAt));

    return NextResponse.json(
      {
        participants,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error("Get participants error:", error);

    return NextResponse.json(
      {
        error: "Unable to retrieve participants.",
      },
      { status: 500 },
    );
  }
}
