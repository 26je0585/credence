import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { createHash } from "node:crypto";
import { z } from "zod";

import { db } from "@/db";
import {
  checkIns,
  eventFeedback,
  events,
  registrations,
} from "@/db/schema";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ slug: string }>;
};

const feedbackSchema = z.object({
  ticketCode: z.string().trim().regex(/^[a-f0-9]{32}$/i),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(10).max(1500),
});

export async function POST(
  request: NextRequest,
  context: RouteContext,
) {
  try {
    const { slug } = await context.params;

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid feedback request." },
        { status: 400 },
      );
    }

    const parsed = feedbackSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            "Enter a valid ticket code, rating and feedback comment.",
        },
        { status: 400 },
      );
    }

    const [event] = await db
      .select({
        id: events.id,
        status: events.status,
      })
      .from(events)
      .where(eq(events.slug, slug))
      .limit(1);

    if (!event || event.status !== "closed") {
      return NextResponse.json(
        {
          error:
            "Feedback is available only after an event is closed.",
        },
        { status: 400 },
      );
    }

    const ticketCodeHash = createHash("sha256")
      .update(parsed.data.ticketCode.toLowerCase())
      .digest("hex");

    const [participant] = await db
      .select({
        id: registrations.id,
      })
      .from(registrations)
      .innerJoin(
        checkIns,
        and(
          eq(checkIns.registrationId, registrations.id),
          eq(checkIns.eventId, event.id),
        ),
      )
      .where(
        and(
          eq(registrations.eventId, event.id),
          eq(registrations.ticketCodeHash, ticketCodeHash),
          isNull(registrations.ticketRevokedAt),
        ),
      )
      .limit(1);

    if (!participant) {
      return NextResponse.json(
        {
          error:
            "We could not verify this ticket for a checked-in participant of this event.",
        },
        { status: 403 },
      );
    }

    const [savedFeedback] = await db
      .insert(eventFeedback)
      .values({
        eventId: event.id,
        registrationId: participant.id,
        rating: parsed.data.rating,
        comment: parsed.data.comment,
        // All new submissions follow the required AI-processing notice.
        // Keep the column so historical submissions without consent remain excluded.
        aiAnalysisConsent: true,
      })
      .onConflictDoNothing()
      .returning({
        id: eventFeedback.id,
      });

    if (!savedFeedback) {
      return NextResponse.json(
        {
          error:
            "Feedback has already been submitted using this ticket.",
        },
        { status: 409 },
      );
    }

    return NextResponse.json(
      {
        message: "Thank you. Your feedback has been submitted.",
      },
      { status: 201 },
    );
  } catch (error) {
    logSafeError("Participant feedback submission error", error);

    return NextResponse.json(
      {
        error: "Unable to submit feedback right now. Please try again.",
      },
      { status: 500 },
    );
  }
}