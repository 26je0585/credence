
"use client";

import { useState } from "react";

type EventStatus = "draft" | "published" | "closed";

type Participant = {
  id: string;
  attendeeName: string;
  attendeeEmail: string;
  participantType: "student" | "external";
  createdAt: string;
};

type ApiResponse = {
  error?: string;
  participants?: Participant[];
};

type Props = {
  eventId: string;
  slug: string;
  eventStatus: EventStatus;
};

function formatRegistrationDate(value: string) {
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

export default function EventParticipantsPanel({
  eventId,
  slug,
  eventStatus,
}: Props) {
  const [copyMessage, setCopyMessage] = useState("");

  const [isOpen, setIsOpen] = useState(false);
  const [participants, setParticipants] =
    useState<Participant[] | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleCopyLink() {
    setCopyMessage("");

    const registrationUrl = new URL(
      `/events/${encodeURIComponent(slug)}`,
      window.location.origin
    ).toString();

    try {
      await navigator.clipboard.writeText(registrationUrl);
      setCopyMessage("Registration link copied successfully!");
    } catch {
      setCopyMessage(
        "Copy was blocked. You can copy the link manually."
      );
    }
  }

  async function loadParticipants() {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `/api/events/id/registrations?id=${encodeURIComponent(eventId)}`,
        {
          cache: "no-store",
        }
      );

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        throw new Error(
          data.error || "Unable to load participants."
        );
      }

      setParticipants(data.participants ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load participants."
      );
    } finally {
      setLoading(false);
    }
  }

  function handleToggleParticipants() {
    const nextState = !isOpen;
    setIsOpen(nextState);

    if (nextState && participants === null && !loading) {
      void loadParticipants();
    }
  }

  if (eventStatus === "draft") {
    return null;
  }

  const registrationPath =
    `/events/${encodeURIComponent(slug)}`;

  return (
    <section className="mt-5 rounded-xl border border-blue-100 bg-blue-50/50 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="font-bold text-slate-900">
            Participant management
          </h4>

          <p className="mt-1 text-sm text-slate-600">
            Share the event link and view registered participants.
          </p>
        </div>

        <button
          type="button"
          onClick={handleToggleParticipants}
          className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700"
        >
          {isOpen ? "Hide participants" : "View participants"}
        </button>
      </div>

      {eventStatus === "published" && (
        <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
          <label
            htmlFor={`registration-link-${eventId}`}
            className="block text-sm font-semibold text-slate-700"
          >
            Public registration link
          </label>

          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              id={`registration-link-${eventId}`}
              type="text"
              readOnly
              value={registrationPath}
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 outline-none"
            />

            <button
              type="button"
              onClick={handleCopyLink}
              className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
            >
              Copy link
            </button>
          </div>

          <p className="mt-2 text-xs leading-5 text-slate-500">
            The Copy link button copies the complete website URL.
            When running locally, the link uses localhost.
            After deployment, it uses your public website address.
          </p>

          {copyMessage && (
            <p
              role="status"
              className="mt-2 text-sm text-emerald-700"
            >
              {copyMessage}
            </p>
          )}
        </div>
      )}

      {eventStatus === "closed" && (
        <p className="mt-4 text-sm text-slate-600">
          This event is closed. New participants cannot register,
          but you can still view existing registrations.
        </p>
      )}

      {isOpen && (
        <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h5 className="font-bold text-slate-900">
                Registered participants
              </h5>

              {participants !== null && (
                <p className="mt-1 text-xs text-slate-500">
                  {participants.length}{" "}
                  {participants.length === 1
                    ? "participant"
                    : "participants"}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => void loadParticipants()}
              disabled={loading}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              {loading ? "Refreshing..." : "Refresh list"}
            </button>
          </div>

          {error && (
            <p
              role="alert"
              className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700"
            >
              {error}
            </p>
          )}

          {loading && participants === null && (
            <p className="mt-4 text-sm text-slate-500">
              Loading participants...
            </p>
          )}

          {participants !== null && participants.length === 0 && (
            <p className="mt-4 rounded-lg bg-slate-50 p-4 text-center text-sm text-slate-500">
              No participants have registered yet.
            </p>
          )}

          {participants !== null && participants.length > 0 && (
            <div className="mt-4 space-y-3">
              {participants.map((participant, index) => (
                <article
                  key={participant.id}
                  className="rounded-lg border border-slate-200 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {index + 1}. {participant.attendeeName}
                      </p>

                      <p className="mt-1 break-all text-sm text-slate-600">
                        {participant.attendeeEmail}
                      </p>
                    </div>

                    <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold capitalize text-blue-700">
                      {participant.participantType}
                    </span>
                  </div>

                  <p className="mt-3 text-xs text-slate-500">
                    Registered:{" "}
                    {formatRegistrationDate(participant.createdAt)}
                  </p>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

