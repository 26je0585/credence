import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { checkInVerifications, checkIns, events, eventStaff, registrations, staffAccounts } from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";

export async function GET(request: NextRequest) {
  try {
    const organizer = await getCurrentOrganizer();
    if (!organizer) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 });
    }

    const parsedId = z.string().uuid().safeParse(request.nextUrl.searchParams.get("eventId"));
    if (!parsedId.success) {
      return NextResponse.json({ error: "A valid event ID is required." }, { status: 400 });
    }

    const [event] = await db
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.id, parsedId.data), eq(events.organizerId, organizer.id)))
      .limit(1);

    if (!event) {
      return NextResponse.json({ error: "Event not found." }, { status: 404 });
    }

    const disputes = await db
      .select({
        id: checkInVerifications.id,
        attendeeName: registrations.attendeeName,
        checkedInAt: checkIns.checkedInAt,
        respondedAt: checkInVerifications.respondedAt,
        staffName: staffAccounts.name,
      })
      .from(checkInVerifications)
      .innerJoin(checkIns, eq(checkInVerifications.checkInId, checkIns.id))
      .innerJoin(registrations, eq(checkIns.registrationId, registrations.id))
      .leftJoin(eventStaff, eq(checkIns.staffMemberId, eventStaff.id))
      .leftJoin(staffAccounts, eq(eventStaff.staffAccountId, staffAccounts.id))
      .where(
        and(
          eq(checkIns.eventId, event.id),
          eq(checkInVerifications.response, "disputed"),
          isNull(checkInVerifications.disputeResolution),
        ),
      )
      .orderBy(desc(checkInVerifications.respondedAt))
      .limit(20);

    return NextResponse.json({ disputes }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logSafeError("Get check-in disputes error", error);
    return NextResponse.json({ error: "Unable to retrieve check-in alerts." }, { status: 500 });
  }
}
