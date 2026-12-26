import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import { and, count, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { organizers } from "@/db/schema";
import { getCurrentAdmin } from "@/lib/admin-auth";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET() {
  try {
    const administrator = await getCurrentAdmin();
    if (!administrator) {
      return NextResponse.json({ message: "Administrator authentication required." }, { status: 401, headers: NO_STORE });
    }

    const [pendingCount] = await db
      .select({ value: count() })
      .from(organizers)
      .where(eq(organizers.approvalStatus, "pending"));
    const [approvedCount] = await db
      .select({ value: count() })
      .from(organizers)
      .where(eq(organizers.approvalStatus, "approved"));
    const [rejectedCount] = await db
      .select({ value: count() })
      .from(organizers)
      .where(eq(organizers.approvalStatus, "rejected"));

    const requests = await db
      .select({
        id: organizers.id,
        name: organizers.name,
        email: organizers.email,
        createdAt: organizers.createdAt,
      })
      .from(organizers)
      .where(eq(organizers.approvalStatus, "pending"))
      .orderBy(desc(organizers.createdAt))
      .limit(100);

    return NextResponse.json(
      {
        administrator,
        stats: {
          pending: Number(pendingCount?.value ?? 0),
          approved: Number(approvedCount?.value ?? 0),
          rejected: Number(rejectedCount?.value ?? 0),
        },
        requests,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    logSafeError("Administrator request-list error", error);
    return NextResponse.json({ message: "Unable to load organizer requests." }, { status: 500, headers: NO_STORE });
  }
}

const decisionSchema = z.object({
  organizerId: z.string().uuid(),
  decision: z.enum(["approve", "reject"]),
});

export async function PATCH(request: NextRequest) {
  const administrator = await getCurrentAdmin();
  if (!administrator) {
    return NextResponse.json({ message: "Administrator authentication required." }, { status: 401, headers: NO_STORE });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid request body." }, { status: 400, headers: NO_STORE });
  }

  const validation = decisionSchema.safeParse(body);
  if (!validation.success) {
    return NextResponse.json({ message: "Choose a valid organizer request and decision." }, { status: 400, headers: NO_STORE });
  }

  const { organizerId, decision } = validation.data;
  const approvalStatus = decision === "approve" ? "approved" : "rejected";

  try {
    const [updated] = await db
      .update(organizers)
      .set({ approvalStatus, reviewedAt: new Date() })
      .where(
        and(
          eq(organizers.id, organizerId),
          eq(organizers.approvalStatus, "pending"),
        ),
      )
      .returning({
        id: organizers.id,
        name: organizers.name,
        email: organizers.email,
        approvalStatus: organizers.approvalStatus,
      });

    if (!updated) {
      return NextResponse.json(
        { message: "This request is no longer pending. Refresh the dashboard and try again." },
        { status: 409, headers: NO_STORE },
      );
    }

    return NextResponse.json(
      {
        message: decision === "approve"
          ? "Organizer approved. They can now sign in."
          : "Organizer request rejected. Their organizer access remains blocked.",
        organizer: updated,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    logSafeError("Administrator decision error", error);
    return NextResponse.json({ message: "Could not update this organizer request." }, { status: 500, headers: NO_STORE });
  }
}
