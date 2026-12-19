
"use client";

import EventStaffPanel from "./event-staff-panel";
import { useState } from "react";

type EventStatus = "draft" | "published" | "closed";

type Participant = {
  id: string;
  attendeeName: string;
  attendeeEmail: string;
  participantType: "student" | "external";
  createdAt: string;
  checkedInAt: string | null;
  ticketRevokedAt: string | null;
};

type ApiResponse = {
  error?: string;
  message?: string;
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

  const [ticketBusyId, setTicketBusyId] =
    useState<string | null>(null);

  const [ticketError, setTicketError] = useState("");
  const [ticketNotice, setTicketNotice] = useState("");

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

  async function manageTicket(
    participant: Participant,
    action: "revoke" | "regenerate"
  ) {
    if (ticketBusyId !== null) return;

    const confirmationMessage =
      action === "revoke"
        ? `Revoke the ticket belonging to ${participant.attendeeName}?`
        : `Generate a new QR ticket and email it to ${participant.attendeeEmail}?`;

    if (!window.confirm(confirmationMessage)) {
      return;
    }

    setTicketBusyId(participant.id);
    setTicketError("");
    setTicketNotice("");

    try {
      const response = await fetch("/api/events/id/tickets", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          eventId,
          registrationId: participant.id,
          action,
        }),
      });

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        throw new Error(
          data.error || "Ticket operation failed."
        );
      }

      setTicketNotice(
        data.message || "Ticket updated successfully."
      );

      await loadParticipants();
    } catch (err) {
      setTicketError(
        err instanceof Error
          ? err.message
          : "Unable to manage the ticket."
      );

      // Refresh in case the ticket was revoked after an email failure.
      await loadParticipants();
    } finally {
      setTicketBusyId(null);
    }
  }

  if (eventStatus === "draft") {
    return null;
  }

  const registrationPath =
    `/events/${encodeURIComponent(slug)}`;

  return (
    <section className="mt-5 rounded-xl border border-blue-100 bg-blue-50/50 p-5">
      <EventStaffPanel
        eventId={eventId}
        eventStatus={eventStatus}
      />

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-blue-100 pb-1 pt-5">
        <div>
          <h4 className="font-bold text-slate-900">
            Participant management
          </h4>

          <p className="mt-1 text-sm text-slate-600">
            Share the event link, view registrations and manage attendance.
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
          This event is closed. New registrations and check-ins are disabled,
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

          {ticketError && (
            <p
              role="alert"
              className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700"
            >
              {ticketError}
            </p>
          )}

          {ticketNotice && (
            <p
              role="status"
              className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700"
            >
              {ticketNotice}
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
              {participants.map((participant, index) => {
                const isCheckedIn =
                  participant.checkedInAt !== null;

                const isRevoked =
                  participant.ticketRevokedAt !== null;

                const isBusy =
                  ticketBusyId === participant.id;

                return (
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

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {isCheckedIn ? (
                        <>
                          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                            Checked in
                          </span>

                          <span className="text-xs text-slate-500">
                            {formatRegistrationDate(
                              participant.checkedInAt!
                            )}
                          </span>
                        </>
                      ) : isRevoked ? (
                        <span className="rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700">
                          Ticket revoked
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
                          Not checked in
                        </span>
                      )}
                    </div>

                    <p className="mt-2 text-xs text-slate-400">
                      Registered:{" "}
                      {formatRegistrationDate(participant.createdAt)}
                    </p>

                    {eventStatus === "published" && !isCheckedIn && (
                      <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                        {!isRevoked && (
                          <button
                            type="button"
                            onClick={() =>
                              void manageTicket(participant, "revoke")
                            }
                            disabled={ticketBusyId !== null}
                            className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-50"
                          >
                            {isBusy
                              ? "Please wait..."
                              : "Revoke ticket"}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            void manageTicket(participant, "regenerate")
                          }
                          disabled={ticketBusyId !== null}
                          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                        >
                          {isBusy
                            ? "Please wait..."
                            : "Regenerate and email QR"}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
