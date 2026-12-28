import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, exists, isNull, lte } from "drizzle-orm";

import { db } from "@/db";
import { events, eventStaff, staffInvitations } from "@/db/schema";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    return NextResponse.json(
      { error: "Automatic event closure is not configured." },
      { status: 503 },
    );
  }

  if (request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const now = new Date();

    // These correlated queries see events closed by the first statement in this
    // transaction. They also safely catch any overdue active assignments if a
    // previous scheduled invocation was interrupted.
    const closedEventExistsForStaff = db
      .select({ id: events.id })
      .from(events)
      .where(
        and(
          eq(events.id, eventStaff.eventId),
          eq(events.status, "closed"),
          lte(events.endsAt, now),
        ),
      );

    const closedEventExistsForInvitations = db
      .select({ id: events.id })
      .from(events)
      .where(
        and(
          eq(events.id, staffInvitations.eventId),
          eq(events.status, "closed"),
          lte(events.endsAt, now),
        ),
      );

    const [closedEvents, deactivatedStaff, invalidatedInvitations] = await db.batch([
      db
        .update(events)
        .set({ status: "closed", updatedAt: now })
        .where(and(eq(events.status, "published"), lte(events.endsAt, now)))
        .returning({ id: events.id }),
      db
        .update(eventStaff)
        .set({ isActive: false })
        .where(and(eq(eventStaff.isActive, true), exists(closedEventExistsForStaff)))
        .returning({ id: eventStaff.id }),
      db
        .update(staffInvitations)
        .set({ usedAt: now })
        .where(and(isNull(staffInvitations.usedAt), exists(closedEventExistsForInvitations)))
        .returning({ id: staffInvitations.id }),
    ]);

    return NextResponse.json({
      success: true,
      closedEvents: closedEvents.length,
      deactivatedStaffAssignments: deactivatedStaff.length,
      invalidatedInvitations: invalidatedInvitations.length,
      checkedAt: now.toISOString(),
    });
  } catch (error) {
    logSafeError("Automatic event closure error", error);
    return NextResponse.json({ error: "Unable to close overdue events." }, { status: 500 });
  }
}