
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { hash } from "bcryptjs";
import { z } from "zod";

import { db } from "@/db";
import {
  events,
  eventStaff,
  staffAccounts,
} from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";

const eventIdSchema = z.string().uuid();

const addStaffSchema = z.object({
  eventId: z.string().uuid(),
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email().max(255),
  password: z.string().min(8).optional(),
});

const updateStaffSchema = z.object({
  eventId: z.string().uuid(),
  staffMemberId: z.string().uuid(),
  isActive: z.boolean(),
});

async function getOwnedEvent(eventId: string, organizerId: string) {
  const [event] = await db
    .select({
      id: events.id,
      status: events.status,
    })
    .from(events)
    .where(
      and(
        eq(events.id, eventId),
        eq(events.organizerId, organizerId)
      )
    )
    .limit(1);

  return event ?? null;
}

// GET: List staff assigned to one of the organizer's events.
export async function GET(request: NextRequest) {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401 }
      );
    }

    const rawEventId = request.nextUrl.searchParams.get("eventId");
    const parsedId = eventIdSchema.safeParse(rawEventId);

    if (!parsedId.success) {
      return NextResponse.json(
        { error: "A valid event ID is required." },
        { status: 400 }
      );
    }

    const event = await getOwnedEvent(
      parsedId.data,
      organizer.id
    );

    if (!event) {
      return NextResponse.json(
        { error: "Event not found." },
        { status: 404 }
      );
    }

    const members = await db
      .select({
        id: eventStaff.id,
        name: staffAccounts.name,
        email: staffAccounts.email,
        isActive: eventStaff.isActive,
        assignedAt: eventStaff.assignedAt,
      })
      .from(eventStaff)
      .innerJoin(
        staffAccounts,
        eq(eventStaff.staffAccountId, staffAccounts.id)
      )
      .where(eq(eventStaff.eventId, event.id))
      .orderBy(desc(eventStaff.assignedAt));

    return NextResponse.json(
      { staff: members },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    console.error("List event staff error:", error);

    return NextResponse.json(
      { error: "Unable to retrieve event staff." },
      { status: 500 }
    );
  }
}

// POST: Create a staff account if needed, then assign it to the event.
export async function POST(request: NextRequest) {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401 }
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request." },
        { status: 400 }
      );
    }

    const parsed = addStaffSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Please provide a valid event, email, and staff name.",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const email = data.email.toLowerCase();

    if (
      data.password &&
      new TextEncoder().encode(data.password).length > 72
    ) {
      return NextResponse.json(
        { error: "Password must not exceed 72 bytes." },
        { status: 400 }
      );
    }

    const event = await getOwnedEvent(
      data.eventId,
      organizer.id
    );

    if (!event) {
      return NextResponse.json(
        { error: "Event not found." },
        { status: 404 }
      );
    }

    if (event.status !== "published") {
      return NextResponse.json(
        {
          error: "Staff can only be assigned to published events.",
        },
        { status: 400 }
      );
    }

    let [account] = await db
      .select()
      .from(staffAccounts)
      .where(eq(staffAccounts.email, email))
      .limit(1);

    // Create an account only when this email has never been registered.
    if (!account) {
      if (!data.name || !data.password) {
        return NextResponse.json(
          {
            error:
              "A name and password are required when creating a new staff account.",
          },
          { status: 400 }
        );
      }

      const passwordHash = await hash(data.password, 12);

      const [createdAccount] = await db
        .insert(staffAccounts)
        .values({
          name: data.name,
          email,
          passwordHash,
        })
        .onConflictDoNothing({
          target: staffAccounts.email,
        })
        .returning();

      account = createdAccount;

      // Another request may have created the same account concurrently.
      if (!account) {
        const [existingAccount] = await db
          .select()
          .from(staffAccounts)
          .where(eq(staffAccounts.email, email))
          .limit(1);

        account = existingAccount;
      }
    }

    if (!account) {
      return NextResponse.json(
        { error: "Unable to create or find the staff account." },
        { status: 500 }
      );
    }

    const [existingAssignment] = await db
      .select()
      .from(eventStaff)
      .where(
        and(
          eq(eventStaff.eventId, event.id),
          eq(eventStaff.staffAccountId, account.id)
        )
      )
      .limit(1);

    if (existingAssignment) {
      await db
        .update(eventStaff)
        .set({ isActive: true })
        .where(eq(eventStaff.id, existingAssignment.id));

      return NextResponse.json({
        message: "Staff access is active for this event.",
      });
    }

    const [assignment] = await db
      .insert(eventStaff)
      .values({
        eventId: event.id,
        staffAccountId: account.id,
        isActive: true,
      })
      .onConflictDoNothing()
      .returning({
        id: eventStaff.id,
      });

    if (!assignment) {
      return NextResponse.json(
        { error: "Unable to assign staff to this event." },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        message: "Staff member assigned successfully.",
        staffMemberId: assignment.id,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Assign event staff error:", error);

    return NextResponse.json(
      { error: "Unable to assign staff. Please try again." },
      { status: 500 }
    );
  }
}

// PATCH: Activate or deactivate an event staff assignment.
export async function PATCH(request: NextRequest) {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401 }
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request." },
        { status: 400 }
      );
    }

    const parsed = updateStaffSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid staff assignment details." },
        { status: 400 }
      );
    }

    const data = parsed.data;

    const event = await getOwnedEvent(
      data.eventId,
      organizer.id
    );

    if (!event) {
      return NextResponse.json(
        { error: "Event not found." },
        { status: 404 }
      );
    }

    const [updatedAssignment] = await db
      .update(eventStaff)
      .set({ isActive: data.isActive })
      .where(
        and(
          eq(eventStaff.id, data.staffMemberId),
          eq(eventStaff.eventId, event.id)
        )
      )
      .returning({
        id: eventStaff.id,
        isActive: eventStaff.isActive,
      });

    if (!updatedAssignment) {
      return NextResponse.json(
        { error: "Staff assignment not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({
      message: data.isActive
        ? "Staff access activated."
        : "Staff access deactivated.",
      staff: updatedAssignment,
    });
  } catch (error) {
    console.error("Update event staff error:", error);

    return NextResponse.json(
      { error: "Unable to update staff access." },
      { status: 500 }
    );
  }
}
