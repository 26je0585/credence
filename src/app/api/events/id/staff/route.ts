
import { NextRequest, NextResponse } from "next/server";
import {
  and,
  desc,
  eq,
  exists,
  isNull,
  sql,
} from "drizzle-orm";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";

import { db } from "@/db";
import {
  events,
  eventStaff,
  staffAccounts,
  staffInvitations,
  staffSessions,
} from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";
import { sendStaffEmail } from "@/lib/staff-email";
import {
  isAccountEmailRoleConflict,
  isEventNotPublishedError,
} from "@/lib/account-email";

const eventIdSchema = z.string().uuid();

const inviteSchema = z.object({
  eventId: z.string().uuid(),
  email: z.string().trim().email().max(255),
  resend: z.boolean().optional(),
});

const updateStaffSchema = z.object({
  eventId: z.string().uuid(),
  staffMemberId: z.string().uuid(),
  isActive: z.boolean(),
});

const deleteStaffSchema = z.object({
  eventId: z.string().uuid(),
  staffMemberId: z.string().uuid(),
});

// This deliberately invalid email format marks an anonymized account.
// It frees the staff member's original email for a future fresh account.
const DELETED_STAFF_EMAIL_PREFIX = "__deleted_staff__:";

async function getOwnedEvent(eventId: string, organizerId: string) {
  const [event] = await db
    .select({
      id: events.id,
      title: events.title,
      status: events.status,
      startsAt: events.startsAt,
      venue: events.venue,
    })
    .from(events)
    .where(
      and(
        eq(events.id, eventId),
        eq(events.organizerId, organizerId),
      ),
    )
    .limit(1);

  return event ?? null;
}

function formatEventDate(date: Date) {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

// GET: List assigned staff and pending invitations.
export async function GET(request: NextRequest) {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401 },
      );
    }

    const parsedId = eventIdSchema.safeParse(
      request.nextUrl.searchParams.get("eventId"),
    );

    if (!parsedId.success) {
      return NextResponse.json(
        { error: "A valid event ID is required." },
        { status: 400 },
      );
    }

    const event = await getOwnedEvent(
      parsedId.data,
      organizer.id,
    );

    if (!event) {
      return NextResponse.json(
        { error: "Event not found." },
        { status: 404 },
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
        eq(eventStaff.staffAccountId, staffAccounts.id),
      )
      .where(eq(eventStaff.eventId, event.id))
      .orderBy(desc(eventStaff.assignedAt));

    const invitations = await db
      .select({
        id: staffInvitations.id,
        email: staffInvitations.email,
        createdAt: staffInvitations.createdAt,
        expiresAt: staffInvitations.expiresAt,
      })
      .from(staffInvitations)
      .where(
        and(
          eq(staffInvitations.eventId, event.id),
          isNull(staffInvitations.usedAt),
        ),
      )
      .orderBy(desc(staffInvitations.createdAt));

    const assignedStaff = members.map((member) => {
      const isDeleted = member.email.startsWith(DELETED_STAFF_EMAIL_PREFIX);

      return {
        ...member,
        name: isDeleted ? "Deleted staff account" : member.name,
        email: isDeleted ? "" : member.email,
        isActive: isDeleted ? false : member.isActive,
        status: isDeleted
          ? "deleted"
          : member.isActive
            ? "active"
            : "inactive",
        isDeleted,
        isInvitation: false,
      };
    });

    const pendingInvitations = invitations.map((invitation) => ({
      id: invitation.id,
      name: "Invitation pending",
      email: invitation.email,
      isActive: false,
      assignedAt: invitation.createdAt,
      expiresAt: invitation.expiresAt,
      status:
        invitation.expiresAt > new Date()
          ? "pending"
          : "expired",
      isDeleted: false,
      isInvitation: true,
    }));

    return NextResponse.json(
      {
        staff: [...assignedStaff, ...pendingInvitations],
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error("List event staff error:", error);

    return NextResponse.json(
      { error: "Unable to retrieve event staff." },
      { status: 500 },
    );
  }
}

// POST: Invite a new staff member or assign an existing account.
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
        { error: "Invalid JSON request." },
        { status: 400 },
      );
    }

    const parsed = inviteSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Please provide a valid event ID and email." },
        { status: 400 },
      );
    }

    const data = parsed.data;
    const email = data.email.toLowerCase();

    const event = await getOwnedEvent(
      data.eventId,
      organizer.id,
    );

    if (!event) {
      return NextResponse.json(
        { error: "Event not found." },
        { status: 404 },
      );
    }

    if (event.status !== "published") {
      return NextResponse.json(
        {
          error: "Staff can only be assigned to published events.",
        },
        { status: 400 },
      );
    }

    // Check whether this email already has a staff account.
    const [account] = await db
      .select()
      .from(staffAccounts)
      .where(eq(staffAccounts.email, email))
      .limit(1);

    // Existing staff account: assign it without changing its password.
    if (account) {
      const [existingAssignment] = await db
        .select({ id: eventStaff.id })
        .from(eventStaff)
        .where(
          and(
            eq(eventStaff.eventId, event.id),
            eq(eventStaff.staffAccountId, account.id),
          ),
        )
        .limit(1);

      if (existingAssignment) {
        return NextResponse.json(
          {
            error: "This email is already assigned to this event.",
          },
          { status: 409 },
        );
      }

      const [assignment] = await db
        .insert(eventStaff)
        .values({
          eventId: event.id,
          staffAccountId: account.id,
          isActive: true,
        })
        .onConflictDoNothing()
        .returning({ id: eventStaff.id });

      if (!assignment) {
        return NextResponse.json(
          { error: "This staff member is already assigned." },
          { status: 409 },
        );
      }

      const emailSent = await sendStaffEmail({
        action: "staff_assignment",
        to: email,
        eventTitle: event.title,
        eventDate: formatEventDate(event.startsAt),
        organizerName: organizer.name,
      });

      return NextResponse.json({
        message: emailSent
          ? "Existing staff account assigned. An email notification was sent."
          : "Existing staff account assigned. Email notification could not be sent.",
        emailSent,
      });
    }

    // New staff account: create or resend an invitation.
    const [existingInvitation] = await db
      .select()
      .from(staffInvitations)
      .where(
        and(
          eq(staffInvitations.eventId, event.id),
          eq(staffInvitations.email, email),
          isNull(staffInvitations.usedAt),
        ),
      )
      .limit(1);

    if (existingInvitation && !data.resend) {
      if (existingInvitation.expiresAt > new Date()) {
        return NextResponse.json(
          {
            error:
              "An invitation is already pending. Use Resend invitation to send a fresh link.",
          },
          { status: 409 },
        );
      }
    }

    // Generate a new unpredictable one-time token.
    const token = randomBytes(32).toString("hex");

    const tokenHash = createHash("sha256")
      .update(token)
      .digest("hex");

    const expiresAt = new Date(
      Date.now() + 24 * 60 * 60 * 1000,
    );

    let invitationId: string;

    if (existingInvitation) {
      const [updated] = await db
        .update(staffInvitations)
        .set({
          tokenHash,
          expiresAt,
          createdAt: new Date(),
        })
        .where(eq(staffInvitations.id, existingInvitation.id))
        .returning({ id: staffInvitations.id });

      if (!updated) {
        return NextResponse.json(
          { error: "Unable to update the invitation." },
          { status: 500 },
        );
      }

      invitationId = updated.id;
    } else {
      const [created] = await db
        .insert(staffInvitations)
        .values({
          eventId: event.id,
          organizerId: organizer.id,
          email,
          tokenHash,
          expiresAt,
        })
        .returning({ id: staffInvitations.id });

      if (!created) {
        return NextResponse.json(
          { error: "Unable to create the invitation." },
          { status: 500 },
        );
      }

      invitationId = created.id;
    }

    const appUrl = (
      process.env.CREDENCE_APP_URL || request.nextUrl.origin
    ).replace(/\/+$/, "");

    const invitationLink =
      `${appUrl}/staff/register?token=${token}`;

    const emailSent = await sendStaffEmail({
      action: "staff_invitation",
      to: email,
      eventTitle: event.title,
      eventDate: formatEventDate(event.startsAt),
      organizerName: organizer.name,
      staffInvitationLink: invitationLink,
      invitationExpiresAt: expiresAt.toISOString(),
    });

    if (!emailSent) {
      console.error(
        "Staff invitation email failed for invitation:",
        invitationId,
      );

      return NextResponse.json(
        {
          error:
            "The invitation was saved, but the email could not be sent. Please use Resend invitation.",
        },
        { status: 502 },
      );
    }

    return NextResponse.json(
      {
        message: "Staff invitation email sent successfully.",
        emailSent: true,
      },
      { status: 201 },
    );
  } catch (error) {
    if (isAccountEmailRoleConflict(error)) {
      return NextResponse.json(
        {
          error:
            "This email is already used by an organizer or participant account. Use a different email for staff.",
        },
        { status: 409 },
      );
    }

    if (isEventNotPublishedError(error)) {
      return NextResponse.json(
        { error: "This event has closed. Staff can no longer be assigned." },
        { status: 409 },
      );
    }

    console.error("Invite event staff error:", error);

    return NextResponse.json(
      { error: "Unable to invite staff. Please try again." },
      { status: 500 },
    );
  }
}

// PATCH: Activate or deactivate an existing staff assignment.
export async function PATCH(request: NextRequest) {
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
        { error: "Invalid JSON request." },
        { status: 400 },
      );
    }

    const parsed = updateStaffSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid staff assignment details." },
        { status: 400 },
      );
    }

    const data = parsed.data;

    const event = await getOwnedEvent(
      data.eventId,
      organizer.id,
    );

    if (!event) {
      return NextResponse.json(
        { error: "Event not found." },
        { status: 404 },
      );
    }

    const [assignment] = await db
      .select({
        id: eventStaff.id,
        email: staffAccounts.email,
      })
      .from(eventStaff)
      .innerJoin(
        staffAccounts,
        eq(eventStaff.staffAccountId, staffAccounts.id),
      )
      .where(
        and(
          eq(eventStaff.id, data.staffMemberId),
          eq(eventStaff.eventId, event.id),
        ),
      )
      .limit(1);

    if (!assignment) {
      return NextResponse.json(
        { error: "Staff assignment not found." },
        { status: 404 },
      );
    }

    if (assignment.email.startsWith(DELETED_STAFF_EMAIL_PREFIX)) {
      return NextResponse.json(
        { error: "This staff account has been permanently deleted." },
        { status: 409 },
      );
    }

    // Include the account check in the UPDATE itself. This prevents an old
    // browser tab from reactivating an account while global deletion is running.
    const accountIsNotDeleted = db
      .select({ id: staffAccounts.id })
      .from(staffAccounts)
      .where(
        and(
          eq(staffAccounts.id, eventStaff.staffAccountId),
          sql`NOT starts_with(${staffAccounts.email}, ${DELETED_STAFF_EMAIL_PREFIX})`,
        ),
      );

    const [updatedAssignment] = await db
      .update(eventStaff)
      .set({ isActive: data.isActive })
      .where(
        and(
          eq(eventStaff.id, data.staffMemberId),
          eq(eventStaff.eventId, event.id),
          exists(accountIsNotDeleted),
        ),
      )
      .returning({
        id: eventStaff.id,
        isActive: eventStaff.isActive,
      });

    if (!updatedAssignment) {
      return NextResponse.json(
        { error: "The staff account was deleted or the assignment is unavailable." },
        { status: 409 },
      );
    }

    return NextResponse.json({
      message: data.isActive
        ? "Staff access activated."
        : "Staff access deactivated.",
      staff: updatedAssignment,
    });
  } catch (error) {
    if (isEventNotPublishedError(error)) {
      return NextResponse.json(
        { error: "This event has closed. Staff access cannot be reactivated." },
        { status: 409 },
      );
    }

    console.error("Update event staff error:", error);

    return NextResponse.json(
      { error: "Unable to update staff access." },
      { status: 500 },
    );
  }
}


// DELETE: Permanently revoke one staff account across every Credence event.
// The account row is anonymized instead of physically removed because historical
// check-ins reference event_staff, and event_staff references staff_accounts.
export async function DELETE(request: NextRequest) {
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
        { error: "Invalid JSON request." },
        { status: 400 },
      );
    }

    const parsed = deleteStaffSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid staff account deletion details." },
        { status: 400 },
      );
    }

    const data = parsed.data;
    const event = await getOwnedEvent(data.eventId, organizer.id);

    if (!event) {
      return NextResponse.json(
        { error: "Event not found." },
        { status: 404 },
      );
    }

    // The organizer must be able to manage the event containing this staff row.
    const [member] = await db
      .select({
        staffAccountId: eventStaff.staffAccountId,
        email: staffAccounts.email,
      })
      .from(eventStaff)
      .innerJoin(
        staffAccounts,
        eq(eventStaff.staffAccountId, staffAccounts.id),
      )
      .where(
        and(
          eq(eventStaff.id, data.staffMemberId),
          eq(eventStaff.eventId, event.id),
        ),
      )
      .limit(1);

    if (!member) {
      return NextResponse.json(
        { error: "Staff assignment not found." },
        { status: 404 },
      );
    }

    if (member.email.startsWith(DELETED_STAFF_EMAIL_PREFIX)) {
      return NextResponse.json(
        { error: "This staff account has already been deleted." },
        { status: 409 },
      );
    }

    const deletedAt = new Date();
    const anonymizedEmail =
      `${DELETED_STAFF_EMAIL_PREFIX}${member.staffAccountId}:${randomUUID()}`;

    // First disable every assignment. Even if a later step fails, the staff
    // member cannot scan for any event while the organizer retries deletion.
    await db
      .update(eventStaff)
      .set({ isActive: false })
      .where(eq(eventStaff.staffAccountId, member.staffAccountId));

    // Make every outstanding invitation for the old email unusable.
    await db
      .update(staffInvitations)
      .set({ usedAt: deletedAt })
      .where(
        and(
          eq(staffInvitations.email, member.email),
          isNull(staffInvitations.usedAt),
        ),
      );

    // Anonymize the account row to preserve historical check-in references.
    // The original email becomes available for a completely new registration.
    await db
      .update(staffAccounts)
      .set({
        name: "Deleted staff account",
        email: anonymizedEmail,
        passwordHash: randomBytes(64).toString("hex"),
      })
      .where(eq(staffAccounts.id, member.staffAccountId));

    // Ensure every assignment is inactive after the account has been tombstoned.
    // The PATCH route also checks the tombstone atomically before reactivation.
    await db
      .update(eventStaff)
      .set({ isActive: false })
      .where(eq(eventStaff.staffAccountId, member.staffAccountId));

    // Revoke sessions on all devices, including a session created during deletion.
    await db
      .delete(staffSessions)
      .where(eq(staffSessions.staffAccountId, member.staffAccountId));

    return NextResponse.json({
      message:
        "Staff account permanently deleted. Access to all events has been revoked, and historical attendance records have been preserved.",
    });
  } catch (error) {
    console.error("Delete staff account error:", error);

    return NextResponse.json(
      {
        error:
          "Unable to complete staff account deletion. All completed access revocations remain in effect; please refresh and try again.",
      },
      { status: 500 },
    );
  }
}
