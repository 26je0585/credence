
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { events } from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";

export async function POST(request: NextRequest) {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const id = request.nextUrl.searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { error: "Event ID is required" },
        { status: 400 }
      );
    }

    const [closedEvent] = await db
      .update(events)
      .set({
        status: "closed",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(events.id, id),
          eq(events.organizerId, organizer.id),
          eq(events.status, "published")
        )
      )
      .returning();

    if (!closedEvent) {
      return NextResponse.json(
        {
          error:
            "Event not found, or event is not currently published",
        },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        message: "Event closed successfully",
        event: closedEvent,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Close event error:", error);

    return NextResponse.json(
      { error: "Failed to close event" },
      { status: 500 }
    );
  }
}
