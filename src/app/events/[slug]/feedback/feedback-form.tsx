"use client";

import { useState, type FormEvent } from "react";

type Props = {
  slug: string;
};

type ApiResponse = {
  error?: string;
  message?: string;
};

export default function FeedbackForm({ slug }: Props) {
  const [ticketCode, setTicketCode] = useState("");
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [aiAnalysisConsent, setAiAnalysisConsent] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");

    if (!/^[a-f0-9]{32}$/i.test(ticketCode.trim())) {
      setError("Enter the 32-character ticket code from your ticket email.");
      return;
    }

    if (rating < 1 || rating > 5) {
      setError("Please select a rating from 1 to 5.");
      return;
    }

    if (comment.trim().length < 10) {
      setError("Please write at least 10 characters of feedback.");
      return;
    }

    if (!aiAnalysisConsent) {
      setError("Please confirm the AI analysis notice before submitting.");
      return;
    }

    setSubmitting(true);

    try {
      const response = await fetch(
        `/api/public/events/${encodeURIComponent(slug)}/feedback`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            ticketCode: ticketCode.trim().toLowerCase(),
            rating,
            comment: comment.trim(),
            aiAnalysisConsent,
          }),
        },
      );

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        throw new Error(data.error || "Unable to submit feedback.");
      }

      setSuccess(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to submit feedback. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-7 text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700">
          ✓
        </div>

        <h2 className="mt-4 text-xl font-bold text-slate-900">
          Feedback submitted
        </h2>

        <p className="mt-2 text-sm leading-6 text-slate-600">
          Thank you for sharing your experience. Your feedback will help
          the event organizer understand what went well and what can be
          improved.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div>
        <label
          htmlFor="feedback-ticket-code"
          className="block text-sm font-semibold text-slate-700"
        >
          Ticket code
        </label>

        <input
          id="feedback-ticket-code"
          type="text"
          autoComplete="off"
          value={ticketCode}
          onChange={(event) =>
            setTicketCode(
              event.target.value.replace(/\s/g, "").toLowerCase(),
            )
          }
          maxLength={32}
          placeholder="Enter your 32-character ticket code"
          required
          className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
        />

        <p className="mt-2 text-xs leading-5 text-slate-500">
          You can find this code in the ticket email you received after
          registering.
        </p>
      </div>

      <div>
        <p className="text-sm font-semibold text-slate-700">
          How would you rate this event?
        </p>

        <div className="mt-3 grid grid-cols-5 gap-2">
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={rating === value}
              onClick={() => setRating(value)}
              className={`rounded-xl border px-2 py-3 text-center transition ${
                rating === value
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50"
              }`}
            >
              <span className="block text-lg font-bold">{value}</span>
              <span className="mt-1 block text-[10px]">
                {value === 1
                  ? "Poor"
                  : value === 2
                    ? "Fair"
                    : value === 3
                      ? "Okay"
                      : value === 4
                        ? "Good"
                        : "Excellent"}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div>
        <label
          htmlFor="feedback-comment"
          className="block text-sm font-semibold text-slate-700"
        >
          Tell us about your experience
        </label>

        <textarea
          id="feedback-comment"
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          rows={6}
          maxLength={1500}
          minLength={10}
          required
          placeholder="What did you enjoy? What could be improved?"
          className="mt-2 w-full resize-y rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm leading-6 text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
        />

        <p className="mt-1 text-right text-xs text-slate-400">
          {comment.length}/1500 characters
        </p>
      </div>

      <label className="flex items-start gap-3 rounded-xl border border-blue-100 bg-blue-50 p-4">
        <input
          type="checkbox"
          checked={aiAnalysisConsent}
          onChange={(event) => setAiAnalysisConsent(event.target.checked)}
          className="mt-1 size-4 accent-blue-600"
          required
        />

        <span className="text-xs leading-5 text-slate-600">
          I understand that my written feedback may be processed by AI
          to prepare an event feedback summary for the organizer. My
          name and email address are not included in that AI analysis.
          I will not include sensitive personal information in my
          feedback.
        </span>
      </label>

      {error && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-xl bg-blue-600 px-5 py-3 font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {submitting ? "Submitting feedback..." : "Submit feedback"}
      </button>
    </form>
  );
}