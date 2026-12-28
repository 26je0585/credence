"use client";

import { useState } from "react";

type Choice = "confirmed" | "disputed";

type Props = {
  token: string;
  attendeeName: string;
  eventTitle: string;
  checkedInAt: string;
  initialChoice: Choice;
};

export default function CheckInVerificationForm({
  token, attendeeName, eventTitle, checkedInAt, initialChoice,
}: Props) {
  const [choice, setChoice] = useState<Choice>(initialChoice);
  const [submitting, setSubmitting] = useState(false);
  const [savedChoice, setSavedChoice] = useState<Choice | null>(null);
  const [error, setError] = useState("");

  async function submitResponse() {
    if (submitting || savedChoice) return;
    setSubmitting(true);
    setError("");

    try {
      const response = await fetch("/api/public/check-in-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ token, response: choice }),
      });
      const data = await response.json() as { error?: string; success?: boolean };
      if (!response.ok || data.success !== true) {
        throw new Error(data.error || "Unable to save your response.");
      }
      setSavedChoice(choice);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save your response.");
    } finally {
      setSubmitting(false);
    }
  }

  const checkInDate = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
  }).format(new Date(checkedInAt));

  if (savedChoice) {
    return (
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className={`rounded-xl p-4 ${savedChoice === "disputed" ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-900"}`}>
          <h1 className="text-xl font-bold">{savedChoice === "disputed" ? "Your report has been recorded" : "Check-in confirmed"}</h1>
          <p className="mt-2 text-sm leading-6">
            {savedChoice === "disputed"
              ? "The staff member who processed this check-in and the event organizer have been alerted. Your attendance remains recorded while they review the report."
              : "Thank you for confirming. Your attendance remains recorded."}
          </p>
        </div>
        <p className="mt-5 text-sm text-slate-500">You can close this page now.</p>
      </section>
    );
  }

  return (
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <h1 className="text-2xl font-bold text-slate-900">Was this your check-in?</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        Credence recorded a check-in for the participant below. Choose the response that matches what happened.
      </p>

      <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Participant</p>
        <p className="mt-1 font-semibold text-slate-900">{attendeeName}</p>
        <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-slate-500">Event</p>
        <p className="mt-1 font-semibold text-slate-900">{eventTitle}</p>
        <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-slate-500">Recorded check-in time</p>
        <p className="mt-1 text-sm text-slate-800">{checkInDate}</p>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          aria-pressed={choice === "confirmed"}
          onClick={() => setChoice("confirmed")}
          className={`rounded-xl border p-4 text-left transition ${choice === "confirmed" ? "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-100" : "border-slate-200 bg-white hover:bg-slate-50"}`}
        >
          <span className="block font-semibold text-slate-900">Yes, it was me</span>
          <span className="mt-1 block text-xs text-slate-600">I personally checked in.</span>
        </button>
        <button
          type="button"
          aria-pressed={choice === "disputed"}
          onClick={() => setChoice("disputed")}
          className={`rounded-xl border p-4 text-left transition ${choice === "disputed" ? "border-red-400 bg-red-50 ring-2 ring-red-100" : "border-slate-200 bg-white hover:bg-slate-50"}`}
        >
          <span className="block font-semibold text-slate-900">No, it wasn&apos;t me</span>
          <span className="mt-1 block text-xs text-slate-600">I did not personally check in.</span>
        </button>
      </div>

      {choice === "disputed" && (
        <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm leading-6 text-amber-900">
          Staff and the organizer will be alerted to review this. Your attendance will not be automatically removed.
        </p>
      )}

      {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <button
        type="button"
        onClick={() => void submitResponse()}
        disabled={submitting}
        className="mt-6 w-full rounded-xl bg-violet-600 px-5 py-3 font-semibold text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {submitting ? "Recording response..." : "Confirm my response"}
      </button>
      <p className="mt-4 text-center text-xs leading-5 text-slate-500">
        Your response is recorded only when you press the confirmation button. Not responding leaves attendance unchanged.
      </p>
    </section>
  );
}
