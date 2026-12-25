"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Evidence = {
  feedbackNumber: number;
  quote: string;
};

type Insight = {
  title: string;
  detail: string;
  evidence: Evidence[];
};

type Theme = Insight & {
  sentiment: "positive" | "mixed" | "negative";
};

type ActionItem = {
  priority: "high" | "medium" | "low";
  action: string;
  reason: string;
  evidence: Evidence[];
};

type FeedbackReport = {
  summary: string;
  overallSentiment: "positive" | "mixed" | "negative";
  themes: Theme[];
  strengths: Insight[];
  improvements: Insight[];
  actionItems: ActionItem[];
};

type ClosedEvent = {
  id: string;
  title: string;
  slug: string;
  feedbackCount: number;
  aiAnalysisEligibleCount: number;
  averageRating: number | null;
  analyzedResponseCount: number | null;
  report: FeedbackReport | null;
  generatedAt: string | null;
};

type ApiResponse = {
  error?: string;
  message?: string;
  events?: ClosedEvent[];
  eventId?: string;
  report?: FeedbackReport;
  analyzedResponseCount?: number;
  aiAnalysisEligibleCount?: number;
  generatedAt?: string;
};

function formatDate(value: string | null) {
  if (!value) return "Not generated yet";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Unknown date";
  }

  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

function sentimentStyle(sentiment: FeedbackReport["overallSentiment"]) {
  switch (sentiment) {
    case "positive":
      return "bg-emerald-50 text-emerald-700";
    case "negative":
      return "bg-red-50 text-red-700";
    default:
      return "bg-amber-50 text-amber-700";
  }
}

function EvidenceList({ items }: { items: Evidence[] }) {
  if (items.length === 0) {
    return null;
  }

  return (
    <div className="mt-3 space-y-2">
      {items.map((item) => (
        <blockquote
          key={item.feedbackNumber}
          className="rounded-lg border-l-2 border-blue-300 bg-slate-50 px-3 py-2"
        >
          <p className="text-xs leading-5 text-slate-600">
            “{item.quote}”
          </p>
          <p className="mt-1 text-[10px] font-semibold text-slate-400">
            Feedback response #{item.feedbackNumber}
          </p>
        </blockquote>
      ))}
    </div>
  );
}

function InsightCard({
  item,
  sentiment,
}: {
  item: Insight;
  sentiment?: Theme["sentiment"];
}) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h5 className="font-semibold text-slate-900">{item.title}</h5>

        {sentiment && (
          <span
            className={`rounded-full px-2.5 py-1 text-[10px] font-bold capitalize ${sentimentStyle(
              sentiment,
            )}`}
          >
            {sentiment}
          </span>
        )}
      </div>

      <p className="mt-2 text-sm leading-6 text-slate-600">
        {item.detail}
      </p>

      <EvidenceList items={item.evidence} />
    </article>
  );
}

export default function EventFeedbackOverview() {
  const [events, setEvents] = useState<ClosedEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Record<string, string>>({});

  const loadEvents = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
    }

    try {
      const response = await fetch(
        "/api/events/id/feedback-analysis",
        { cache: "no-store" },
      );

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        throw new Error(data.error || "Unable to load feedback.");
      }

      setEvents(data.events ?? []);
      setLoadError("");
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : "Unable to load feedback.",
      );
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  // Keep post-event feedback up to date without interrupting the dashboard.
  useEffect(() => {
    let inFlight = false;

    const refresh = async () => {
      if (document.visibilityState !== "visible" || inFlight) {
        return;
      }

      inFlight = true;

      try {
        await loadEvents(true);
      } finally {
        inFlight = false;
      }
    };

    void loadEvents();

    const interval = window.setInterval(() => {
      void refresh();
    }, 20000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [loadEvents]);

  // Successful AI-generation messages disappear after a few seconds.
  // Error messages stay visible until the user dismisses them.
  useEffect(() => {
    const timeouts: number[] = [];

    for (const [eventId, message] of Object.entries(messages)) {
      if (message.includes("successfully")) {
        const timeout = window.setTimeout(() => {
          setMessages((current) =>
            current[eventId] === message
              ? { ...current, [eventId]: "" }
              : current,
          );
        }, 4500);

        timeouts.push(timeout);
      }
    }

    return () => timeouts.forEach((timeout) => window.clearTimeout(timeout));
  }, [messages]);

  async function handleGenerate(eventId: string) {
    setBusyEventId(eventId);

    setMessages((current) => ({
      ...current,
      [eventId]: "",
    }));

    try {
      const response = await fetch(
        "/api/events/id/feedback-analysis",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ eventId }),
        },
      );

      const data = (await response.json()) as ApiResponse;

      if (!response.ok || !data.report) {
        throw new Error(
          data.error || "Unable to generate AI insights.",
        );
      }

      setEvents((current) =>
        current.map((event) =>
          event.id === eventId
            ? {
                ...event,
                report: data.report!,
                analyzedResponseCount:
                  data.analyzedResponseCount ?? event.aiAnalysisEligibleCount,
                generatedAt: data.generatedAt ?? new Date().toISOString(),
              }
            : event,
        ),
      );

      setMessages((current) => ({
        ...current,
        [eventId]: "AI feedback report generated successfully.",
      }));
    } catch (error) {
      setMessages((current) => ({
        ...current,
        [eventId]:
          error instanceof Error
            ? error.message
            : "Unable to generate AI insights.",
      }));
    } finally {
      setBusyEventId(null);
    }
  }

  if (loading) {
    return (
      <section className="mt-10 rounded-2xl border border-slate-200 bg-white p-6">
        <p className="text-sm text-slate-500">
          Loading post-event feedback...
        </p>
      </section>
    );
  }

  if (!loadError && events.length === 0) {
    return null;
  }

  return (
    <section className="mt-10">
      <div className="mb-5">
        <p className="text-sm font-bold tracking-widest text-violet-600">
          POST-EVENT REVIEW
        </p>

        <h2 className="mt-2 text-2xl font-bold text-slate-900">
          Feedback and AI insights
        </h2>

        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
          Review participant ratings and generate an evidence-based
          summary of what worked well and what can be improved.
        </p>
      </div>

      {loadError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          <p>{loadError}</p>
          <button
            type="button"
            onClick={() => setLoadError("")}
            className="shrink-0 font-semibold underline underline-offset-2"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="space-y-5">
        {events.map((event) => {
          const busy = busyEventId === event.id;
          const report = event.report;

          return (
            <article
              key={event.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
            >
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                <div>
                  <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                    Closed event
                  </span>

                  <h3 className="mt-3 text-xl font-bold text-slate-900">
                    {event.title}
                  </h3>

                  <p className="mt-1 text-sm text-slate-500">
                    {event.feedbackCount}{" "}
                    {event.feedbackCount === 1
                      ? "feedback response"
                      : "feedback responses"}
                    {event.averageRating !== null
                      ? ` · Average rating ${event.averageRating}/5`
                      : ""}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Link
                    href={`/events/${encodeURIComponent(event.slug)}/feedback`}
                    target="_blank"
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    Open feedback page
                  </Link>

                  <button
                    type="button"
                    onClick={() => void handleGenerate(event.id)}
                    disabled={busy || event.aiAnalysisEligibleCount < 3}
                    className="rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy
                      ? "Analyzing feedback..."
                      : report
                        ? "Regenerate AI insights"
                        : "Generate AI insights"}
                  </button>
                </div>
              </div>

              {event.aiAnalysisEligibleCount < 3 && (
                <p className="mt-4 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                  At least 3 participants must opt in before their written
                  comments can be used for AI insights. So far, {event.aiAnalysisEligibleCount}{" "}
                  AI-consented {event.aiAnalysisEligibleCount === 1 ? "response is" : "responses are"} available.
                  Feedback submitted without AI consent still contributes to the event&apos;s
                  response total and average rating, but is not sent for AI analysis.
                </p>
              )}

              {messages[event.id] && (
                <div
                  role={messages[event.id].includes("successfully") ? "status" : "alert"}
                  className={`mt-4 flex items-start justify-between gap-3 rounded-lg p-3 text-sm ${
                    messages[event.id].includes("successfully")
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-red-50 text-red-700"
                  }`}
                >
                  <p>{messages[event.id]}</p>
                  {!messages[event.id].includes("successfully") && (
                    <button
                      type="button"
                      onClick={() =>
                        setMessages((current) => ({ ...current, [event.id]: "" }))
                      }
                      className="shrink-0 font-semibold underline underline-offset-2"
                    >
                      Dismiss
                    </button>
                  )}
                </div>
              )}

              {report && (
                <div className="mt-6 space-y-6 border-t border-slate-100 pt-6">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h4 className="font-bold text-slate-900">
                        AI event summary
                      </h4>

                      <span
                        className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${sentimentStyle(
                          report.overallSentiment,
                        )}`}
                      >
                        {report.overallSentiment} feedback
                      </span>
                    </div>

                    <p className="mt-3 text-sm leading-7 text-slate-700">
                      {report.summary}
                    </p>

                    <p className="mt-3 text-xs text-slate-400">
                      Generated {formatDate(event.generatedAt)} ·
                      Analyzed {event.analyzedResponseCount ?? 0} responses
                    </p>
                  </div>

                  {report.themes.length > 0 && (
                    <div>
                      <h4 className="mb-3 font-bold text-slate-900">
                        Common themes
                      </h4>

                      <div className="grid gap-3 lg:grid-cols-2">
                        {report.themes.map((item, index) => (
                          <InsightCard
                            key={`${item.title}-${index}`}
                            item={item}
                            sentiment={item.sentiment}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {report.strengths.length > 0 && (
                    <div>
                      <h4 className="mb-3 font-bold text-slate-900">
                        What participants appreciated
                      </h4>

                      <div className="grid gap-3 lg:grid-cols-2">
                        {report.strengths.map((item, index) => (
                          <InsightCard
                            key={`${item.title}-${index}`}
                            item={item}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {report.improvements.length > 0 && (
                    <div>
                      <h4 className="mb-3 font-bold text-slate-900">
                        Areas to improve
                      </h4>

                      <div className="grid gap-3 lg:grid-cols-2">
                        {report.improvements.map((item, index) => (
                          <InsightCard
                            key={`${item.title}-${index}`}
                            item={item}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {report.actionItems.length > 0 && (
                    <div>
                      <h4 className="mb-3 font-bold text-slate-900">
                        Recommended next steps
                      </h4>

                      <div className="space-y-3">
                        {report.actionItems.map((item, index) => (
                          <article
                            key={`${item.action}-${index}`}
                            className="rounded-xl border border-slate-200 p-4"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${
                                  item.priority === "high"
                                    ? "bg-red-50 text-red-700"
                                    : item.priority === "medium"
                                      ? "bg-amber-50 text-amber-700"
                                      : "bg-slate-100 text-slate-600"
                                }`}
                              >
                                {item.priority} priority
                              </span>

                              <h5 className="font-semibold text-slate-900">
                                {item.action}
                              </h5>
                            </div>

                            <p className="mt-2 text-sm leading-6 text-slate-600">
                              {item.reason}
                            </p>

                            <EvidenceList items={item.evidence} />
                          </article>
                        ))}
                      </div>
                    </div>
                  )}

                  <p className="rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-500">
                    AI-generated analysis is a decision-support summary,
                    not a replacement for reviewing participant feedback.
                    Evidence quotes are taken from the submitted responses.
                  </p>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}