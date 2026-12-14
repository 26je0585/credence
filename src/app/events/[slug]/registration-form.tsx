
"use client";

import { useState, type FormEvent } from "react";

type Props = {
  slug: string;
  registrationOpen: boolean;
};

type RegistrationResponse = {
  message?: string;
  error?: string;
  registration?: {
    attendeeName: string;
    ticketCode: string;
  };
};

export default function RegistrationForm({
  slug,
  registrationOpen,
}: Props) {
  const [attendeeName, setAttendeeName] = useState("");
  const [attendeeEmail, setAttendeeEmail] = useState("");
  const [participantType, setParticipantType] =
    useState<"student" | "external">("student");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [ticketCode, setTicketCode] = useState("");
  const [registeredName, setRegisteredName] = useState("");

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    setError("");
    setSubmitting(true);

    try {
      const response = await fetch(
        `/api/public/events/${encodeURIComponent(slug)}/registrations`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            attendeeName,
            attendeeEmail,
            participantType,
          }),
        }
      );

      const data =
        (await response.json()) as RegistrationResponse;

      if (!response.ok) {
        throw new Error(
          data.error || "Registration failed."
        );
      }

      if (!data.registration) {
        throw new Error("Registration confirmation was not received.");
      }

      setRegisteredName(data.registration.attendeeName);
      setTicketCode(data.registration.ticketCode);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (ticketCode) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6">
        <div className="grid size-12 place-items-center rounded-full bg-emerald-100 text-2xl text-emerald-700">
          ✓
        </div>

        <h2 className="mt-4 text-2xl font-bold text-emerald-900">
          Registration successful!
        </h2>

        <p className="mt-2 text-sm text-emerald-800">
          Thank you, {registeredName}. Your registration has been
          recorded.
        </p>

        <div className="mt-6 rounded-xl border border-emerald-200 bg-white p-4">
          <p className="text-xs font-bold tracking-widest text-slate-500">
            YOUR TICKET CODE
          </p>

          <p className="mt-3 break-all font-mono text-lg font-bold text-slate-900">
            {ticketCode}
          </p>

          <p className="mt-3 text-xs leading-5 text-slate-500">
            Keep this code safe. It will be used as your ticket
            identifier. QR ticket display and email delivery will
            be added in the next stage.
          </p>
        </div>
      </div>
    );
  }

  if (!registrationOpen) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6">
        <h2 className="text-xl font-bold text-amber-900">
          Registration is closed
        </h2>

        <p className="mt-2 text-sm leading-6 text-amber-800">
          This event is no longer accepting registrations.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <p className="text-sm font-bold tracking-widest text-blue-600">
        JOIN THE EVENT
      </p>

      <h2 className="mt-2 text-2xl font-bold text-slate-900">
        Participant registration
      </h2>

      <p className="mt-2 text-sm leading-6 text-slate-500">
        Enter your details below to reserve your place.
      </p>

      {error && (
        <div
          role="alert"
          className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-6 space-y-5">
        <div>
          <label
            htmlFor="attendeeName"
            className="mb-2 block text-sm font-semibold text-slate-700"
          >
            Full name *
          </label>

          <input
            id="attendeeName"
            value={attendeeName}
            onChange={(event) =>
              setAttendeeName(event.target.value)
            }
            required
            minLength={2}
            maxLength={160}
            placeholder="Enter your full name"
            className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
        </div>

        <div>
          <label
            htmlFor="attendeeEmail"
            className="mb-2 block text-sm font-semibold text-slate-700"
          >
            Email address *
          </label>

          <input
            id="attendeeEmail"
            type="email"
            value={attendeeEmail}
            onChange={(event) =>
              setAttendeeEmail(event.target.value)
            }
            required
            maxLength={255}
            placeholder="you@example.com"
            className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
        </div>

        <div>
          <label
            htmlFor="participantType"
            className="mb-2 block text-sm font-semibold text-slate-700"
          >
            Participant type *
          </label>

          <select
            id="participantType"
            value={participantType}
            onChange={(event) =>
              setParticipantType(
                event.target.value as "student" | "external"
              )
            }
            className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          >
            <option value="student">Student</option>
            <option value="external">External participant</option>
          </select>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-blue-600 px-5 py-3.5 font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? "Registering..." : "Register for event"}
        </button>

        <p className="text-center text-xs leading-5 text-slate-400">
          Your email can only be registered once for this event.
        </p>
      </form>
    </div>
  );
}
