import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
} from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import {
  eventFeedback,
  eventFeedbackAnalyses,
  events,
  type EventFeedbackReport,
} from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";
import { consumeRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import {
  buildProviderRequest,
  buildSavedReport,
  DEFAULT_MODEL,
  FeedbackAiError,
  prepareFeedback,
  requestFeedbackReport,
} from "@/lib/feedback-ai";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = process.env.GROQ_FEEDBACK_MODEL || DEFAULT_MODEL;

function hasMinimumDistinctEvidence(
  report: EventFeedbackReport,
): boolean {
  // Older saved reports may not contain summaryEvidence. Treat those as
  // unverified and hide them rather than throwing during the overview GET.
  const summaryEvidence = Array.isArray(report.summaryEvidence)
    ? report.summaryEvidence
    : [];
  const summaryNumbers = new Set(
    summaryEvidence.map((item) => item.feedbackNumber),
  );

  if (summaryNumbers.size < 2) {
    return false;
  }

  const entries = [
    ...report.themes,
    ...report.strengths,
    ...report.improvements,
    ...report.actionItems,
  ];

  return entries.every((entry) => {
    const numbers = new Set(
      entry.evidence.map((item) => item.feedbackNumber),
    );

    return numbers.size >= 2;
  });
}

export async function GET() {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401 },
      );
    }

    const closedEvents = await db
      .select({
        id: events.id,
        title: events.title,
        slug: events.slug,
      })
      .from(events)
      .where(
        and(
          eq(events.organizerId, organizer.id),
          eq(events.status, "closed"),
        ),
      )
      .orderBy(desc(events.createdAt));

    if (closedEvents.length === 0) {
      return NextResponse.json({ events: [] });
    }

    const eventIds = closedEvents.map((event) => event.id);

    const feedbackRows = await db
      .select({
        eventId: eventFeedback.eventId,
        rating: eventFeedback.rating,
        aiAnalysisConsent: eventFeedback.aiAnalysisConsent,
      })
      .from(eventFeedback)
      .where(inArray(eventFeedback.eventId, eventIds));

    const analysisRows = await db
      .select({
        eventId: eventFeedbackAnalyses.eventId,
        responseCount: eventFeedbackAnalyses.responseCount,
        report: eventFeedbackAnalyses.report,
        generatedAt: eventFeedbackAnalyses.generatedAt,
      })
      .from(eventFeedbackAnalyses)
      .where(inArray(eventFeedbackAnalyses.eventId, eventIds));

    const feedbackByEvent = new Map<string, number[]>();
    const aiEligibleByEvent = new Map<string, number>();

    for (const feedback of feedbackRows) {
      const current = feedbackByEvent.get(feedback.eventId) ?? [];
      current.push(feedback.rating);
      feedbackByEvent.set(feedback.eventId, current);

      if (feedback.aiAnalysisConsent) {
        aiEligibleByEvent.set(
          feedback.eventId,
          (aiEligibleByEvent.get(feedback.eventId) ?? 0) + 1,
        );
      }
    }

    const analysesByEvent = new Map(
      analysisRows.map((analysis) => [
        analysis.eventId,
        analysis,
      ]),
    );

    const result = closedEvents.map((event) => {
      const ratings = feedbackByEvent.get(event.id) ?? [];
      const analysis = analysesByEvent.get(event.id);

      const averageRating =
        ratings.length > 0
          ? Number(
              (
                ratings.reduce((sum, rating) => sum + rating, 0) /
                ratings.length
              ).toFixed(1),
            )
          : null;

      const savedReport = analysis?.report ?? null;
      const report = savedReport && hasMinimumDistinctEvidence(savedReport)
        ? savedReport
        : null;

      return {
        ...event,
        feedbackCount: ratings.length,
        aiAnalysisEligibleCount: aiEligibleByEvent.get(event.id) ?? 0,
        averageRating,
        analyzedResponseCount: analysis?.responseCount ?? null,
        report,
        generatedAt: report ? analysis?.generatedAt ?? null : null,
      };
    });

    return NextResponse.json(
      { events: result },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    logSafeError("Organizer feedback overview error", error);

    return NextResponse.json(
      { error: "Unable to load event feedback." },
      { status: 500 },
    );
  }
}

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
        { error: "Invalid analysis request." },
        { status: 400 },
      );
    }

    const parsedBody = z
      .object({
        eventId: z.string().uuid(),
      })
      .safeParse(body);

    if (!parsedBody.success) {
      return NextResponse.json(
        { error: "A valid event ID is required." },
        { status: 400 },
      );
    }

    const [event] = await db
      .select({
        id: events.id,
        title: events.title,
        status: events.status,
      })
      .from(events)
      .where(
        and(
          eq(events.id, parsedBody.data.eventId),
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

    if (event.status !== "closed") {
      return NextResponse.json(
        { error: "Feedback can only be analyzed after event closure." },
        { status: 400 },
      );
    }

    const analysisLimit = await consumeRateLimit(
      request,
      "ai-feedback-analysis",
      `${organizer.id}:${event.id}`,
      3,
      60 * 60 * 1000,
    );

    if (!analysisLimit.allowed) {
      return rateLimitResponse(analysisLimit.retryAfterSeconds);
    }

    const [feedbackStats] = await db
      .select({
        total: count(),
      })
      .from(eventFeedback)
      .where(
        and(
          eq(eventFeedback.eventId, event.id),
          eq(eventFeedback.aiAnalysisConsent, true),
        ),
      );

    const aiAnalysisEligibleCount = Number(feedbackStats?.total ?? 0);

    if (aiAnalysisEligibleCount < 3) {
      return NextResponse.json(
        {
          error:
            "At least 3 eligible feedback responses are required before AI insights can be generated.",
          aiAnalysisEligibleCount,
        },
        { status: 400 },
      );
    }

    // Participant names and email addresses are never selected or sent.
    const readStartedAt = new Date();
    const feedbackRows = await db
      .select({
        rating: eventFeedback.rating,
        comment: eventFeedback.comment,
        createdAt: eventFeedback.createdAt,
      })
      .from(eventFeedback)
      .where(
        and(
          eq(eventFeedback.eventId, event.id),
          eq(eventFeedback.aiAnalysisConsent, true),
        ),
      )
      .orderBy(asc(eventFeedback.createdAt));

    const { items, payload } = prepareFeedback(feedbackRows);

    // Nothing new since the saved report: return it without spending tokens.
    const [saved] = await db
      .select()
      .from(eventFeedbackAnalyses)
      .where(eq(eventFeedbackAnalyses.eventId, event.id))
      .limit(1);
    const latest = feedbackRows[feedbackRows.length - 1]?.createdAt;

    if (
      saved &&
      latest &&
      saved.model === MODEL &&
      saved.responseCount === items.length &&
      saved.generatedAt >= latest &&
      hasMinimumDistinctEvidence(saved.report)
    ) {
      return NextResponse.json({
        message: "The saved AI report is already up to date.",
        eventId: event.id,
        report: saved.report,
        analyzedResponseCount: saved.responseCount,
        aiAnalysisEligibleCount,
        generatedAt: saved.generatedAt,
      });
    }

    const apiKey = process.env.GROQ_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        { error: "AI analysis is not configured. Set GROQ_API_KEY on the server." },
        { status: 503 },
      );
    }

    let rawReport;

    try {
      rawReport = await requestFeedbackReport(
        apiKey,
        buildProviderRequest(MODEL, event.title, payload),
      );
    } catch (error) {
      if (!(error instanceof FeedbackAiError)) throw error;

      logSafeError(`AI feedback ${error.code}`, error);

      return NextResponse.json(
        { error: error.message },
        {
          status: error.status,
          headers: error.retryAfterSeconds
            ? { "Retry-After": String(error.retryAfterSeconds) }
            : undefined,
        },
      );
    }

    const report = buildSavedReport(
      rawReport,
      new Map(items.map((item) => [item.feedbackNumber, item])),
    );

    if (
      report.summaryEvidence.length < 2 ||
      (
        report.themes.length === 0 &&
        report.strengths.length === 0 &&
        report.improvements.length === 0 &&
        report.actionItems.length === 0
      )
    ) {
      return NextResponse.json(
        {
          error:
            "The AI report did not contain enough traceable evidence. Please regenerate it.",
        },
        { status: 502 },
      );
    }

    const generatedAt = readStartedAt;

    await db
      .insert(eventFeedbackAnalyses)
      .values({
        eventId: event.id,
        responseCount: items.length,
        model: MODEL,
        report,
        generatedAt,
      })
      .onConflictDoUpdate({
        target: eventFeedbackAnalyses.eventId,
        set: {
          responseCount: items.length,
          model: MODEL,
          report,
          generatedAt,
        },
      });

    return NextResponse.json({
      message: "AI feedback analysis generated successfully.",
      eventId: event.id,
      report,
      analyzedResponseCount: items.length,
      aiAnalysisEligibleCount,
      generatedAt,
    });
  } catch (error) {
    logSafeError("AI feedback analysis error", error);

    return NextResponse.json(
      { error: "Unable to generate AI feedback analysis." },
      { status: 500 },
    );
  }
}