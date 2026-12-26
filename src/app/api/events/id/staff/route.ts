import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import {
  and,
  desc,
  eq,
  exists,
  isNull,
  sql,
} from "drizzle-orm";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

import { db } from "@/db";
import {
  accountEmailRegistry,
  events,
  eventStaff,
  staffAccounts,
  staffInvitations,
} from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";
import { sendStaffEmail } from "@/lib/staff-email";
import { consumeRateLimit } from "@/lib/rate-limit";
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

const removeStaffSchema = z
  .object({
    eventId: z.string().uuid(),
    staffMemberId: z.string().uuid().optional(),
    invitationId: z.string().uuid().optional(),
  })
  .refine(
    (data) =>
      Boolean(data.staffMemberId) !== Boolean(data.invitationId),
    {
      message:
        "Provide either a staff assignment ID or an invitation ID.",
    },
  );

const DELETED_STAFF_EMAIL_PREFIX = "__deleted_staff__:";

async function getOwnedEvent(
  eventId: string,
  organizerId: string,
) {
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

// GET: Return staff assignments and pending invitations for one event.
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
      const isDeleted = member.email.startsWith(
        DELETED_STAFF_EMAIL_PREFIX,
      );

      return {
        ...member,
        name: isDeleted
          ? "Deleted staff account"
          : member.name,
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
    logSafeError("List event staff error", error);

    return NextResponse.json(
      { error: "Unable to retrieve event staff." },
      { status: 500 },
    );
  }
}

// POST: Every new event assignment starts with an invitation.
// Existing staff members retain their original account and password.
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

    const rateLimit = await consumeRateLimit(
      request,
      "staff-invitation",
      `${organizer.id}:${data.eventId}:${email}`,
      20,
      60 * 60 * 1000,
    );

    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: "Too many invitation attempts. Please try again later.",
          retryAfterSeconds: rateLimit.retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateLimit.retryAfterSeconds),
          },
        },
      );
    }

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

    // An organizer email cannot be silently converted into a staff account.
    // Participant-only email addresses are no longer reserved globally.
    const [emailRole] = await db
      .select({
        accountType: accountEmailRegistry.accountType,
      })
      .from(accountEmailRegistry)
      .where(eq(accountEmailRegistry.email, email))
      .limit(1);

    if (
      emailRole?.accountType === "organizer" ||
      emailRole?.accountType === "conflict"
    ) {
      return NextResponse.json(
        {
          error:
            "This email belongs to an organizer account. Please use a separate staff email address.",
        },
        { status: 409 },
      );
    }

    // Do not create another invitation if this staff account already has
    // an assignment in this event. The organizer can manage that assignment.
    const [existingAssignment] = await db
      .select({
        id: eventStaff.id,
      })
      .from(eventStaff)
      .innerJoin(
        staffAccounts,
        eq(eventStaff.staffAccountId, staffAccounts.id),
      )
      .where(
        and(
          eq(eventStaff.eventId, event.id),
          eq(staffAccounts.email, email),
        ),
      )
      .limit(1);

    if (existingAssignment) {
      return NextResponse.json(
        {
          error:
            "This staff account is already assigned to this event. Manage its existing assignment instead.",
        },
        { status: 409 },
      );
    }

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

    if (
      existingInvitation &&
      !data.resend &&
      existingInvitation.expiresAt > new Date()
    ) {
      return NextResponse.json(
        {
          error:
            "An invitation is already pending. Use Resend invitation to send a fresh link.",
        },
        { status: 409 },
      );
    }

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
        .returning({
          id: staffInvitations.id,
        });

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
        .returning({
          id: staffInvitations.id,
        });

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
            "The invitation was saved, but the email could not be sent. Use Resend invitation to try again.",
        },
        { status: 502 },
      );
    }

    return NextResponse.json(
      {
        message: "Staff invitation email sent successfully.",
        emailSent: true,
      },
      { status: existingInvitation ? 200 : 201 },
    );
  } catch (error) {
    if (isAccountEmailRoleConflict(error)) {
      return NextResponse.json(
        {
          error:
            "This email is already reserved by another account type. Please use a different email.",
        },
        { status: 409 },
      );
    }

    if (isEventNotPublishedError(error)) {
      return NextResponse.json(
        {
          error: "This event has closed. Staff can no longer be assigned.",
        },
        { status: 409 },
      );
    }

    logSafeError("Invite event staff error", error);

    return NextResponse.json(
      { error: "Unable to invite staff. Please try again." },
      { status: 500 },
    );
  }
}

// PATCH: Activate or deactivate one event assignment.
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

    if (
      assignment.email.startsWith(DELETED_STAFF_EMAIL_PREFIX)
    ) {
      return NextResponse.json(
        { error: "This staff account has been deleted." },
        { status: 409 },
      );
    }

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
      .set({
        isActive: data.isActive,
      })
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
        {
          error:
            "The staff account or assignment is no longer available.",
        },
        { status: 409 },
      );
    }

    return NextResponse.json({
      message: data.isActive
        ? "Staff access activated for this event."
        : "Staff access deactivated for this event.",
      staff: updatedAssignment,
    });
  } catch (error) {
    if (isEventNotPublishedError(error)) {
      return NextResponse.json(
        {
          error:
            "This event has closed. Staff access cannot be reactivated.",
        },
        { status: 409 },
      );
    }

    logSafeError("Update event staff error", error);

    return NextResponse.json(
      { error: "Unable to update staff access." },
      { status: 500 },
    );
  }
}

// DELETE: Remove only the assignment or pending invitation belonging
// to the event owned by the requesting organizer. Never delete the account.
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

    const parsed = removeStaffSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid staff removal details." },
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

    if (data.invitationId) {
      const [cancelledInvitation] = await db
        .delete(staffInvitations)
        .where(
          and(
            eq(staffInvitations.id, data.invitationId),
            eq(staffInvitations.eventId, event.id),
            eq(staffInvitations.organizerId, organizer.id),
            isNull(staffInvitations.usedAt),
          ),
        )
        .returning({
          id: staffInvitations.id,
        });

      if (!cancelledInvitation) {
        return NextResponse.json(
          {
            error:
              "The pending invitation was not found or has already been accepted.",
          },
          { status: 404 },
        );
      }

      return NextResponse.json({
        message: "The pending invitation was cancelled.",
      });
    }

    const [removedAssignment] = await db
      .update(eventStaff)
      .set({
        isActive: false,
      })
      .where(
        and(
          eq(eventStaff.id, data.staffMemberId!),
          eq(eventStaff.eventId, event.id),
        ),
      )
      .returning({
        id: eventStaff.id,
        isActive: eventStaff.isActive,
      });

    if (!removedAssignment) {
      return NextResponse.json(
        { error: "Staff assignment not found." },
        { status: 404 },
      );
    }

    return NextResponse.json({
      message:
        "Staff access was removed from this event. The global staff account and assignments for other events were not changed.",
      staff: removedAssignment,
    });
  } catch (error) {
    logSafeError("Remove event staff error", error);

    return NextResponse.json(
      { error: "Unable to remove staff access from this event." },
      { status: 500 },
    );
  }
}