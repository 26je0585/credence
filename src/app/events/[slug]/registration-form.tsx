
"use client";

import { useEffect, useState, type SubmitEvent } from "react";
import Image from "next/image";
import QRCode from "qrcode";

type Props = {
  slug: string;
  registrationOpen: boolean;
};

type RegistrationResponse = {
  message?: string;
  error?: string;
  emailSent?: boolean;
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
  const [qrCodeUrl, setQrCodeUrl] = useState("");

  const [qrError, setQrError] = useState("");
  const [emailSent, setEmailSent] = useState(false);

  useEffect(() => {
    if (!ticketCode) return;

    let cancelled = false;

    async function generateQRCode() {
      try {
        const url = await QRCode.toDataURL(ticketCode, {
          width: 280,
          margin: 2,
          errorCorrectionLevel: "H",
          color: {
            dark: "#0f172a",
            light: "#ffffff",
          },
        });

        if (!cancelled) {
          setQrCodeUrl(url);
          setQrError("");
        }
      } catch {
        if (!cancelled) {
          setQrError("Could not generate your QR ticket.");
        }
      }
    }

    void generateQRCode();

    return () => {
      cancelled = true;
    };
  }, [ticketCode]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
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
        },
      );

      const data = (await response.json()) as RegistrationResponse;

      if (!response.ok) {
        throw new Error(data.error || "Registration failed.");
      }

      if (!data.registration) {
        throw new Error("Registration confirmation was not received.");
      }

      setRegisteredName(data.registration.attendeeName);
      setTicketCode(data.registration.ticketCode);
      setEmailSent(data.emailSent === true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again.",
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
          Thank you, {registeredName}. Your registration has been recorded.
        </p>

        {emailSent ? (
          <p className="mt-3 rounded-lg bg-emerald-100 p-3 text-sm text-emerald-800">
            Your QR ticket has also been sent to your email address.
          </p>
        ) : (
          <p className="mt-3 rounded-lg bg-amber-100 p-3 text-sm text-amber-900">
            Your registration is saved, but the confirmation email could
            not be sent. Please download your QR ticket below.
          </p>
        )}

        <div className="mt-6 rounded-xl border border-emerald-200 bg-white p-4">
          <p className="text-center text-xs font-bold tracking-widest text-slate-500">
            YOUR QR TICKET
          </p>

          {qrCodeUrl ? (
            <div className="mt-4 flex flex-col items-center">
              <Image
                src={qrCodeUrl}
                alt="Your event ticket QR code"
                width={280}
                height={280}
                unoptimized
              />

              <a
                href={qrCodeUrl}
                download={`credence-ticket-${slug}.png`}
                className="mt-4 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700"
              >
                Download QR Ticket
              </a>
            </div>
          ) : qrError ? (
            <p role="alert" className="mt-4 text-sm text-red-600">
              {qrError}
            </p>
          ) : (
            <p className="mt-4 text-center text-sm text-slate-500">
              Generating your QR ticket...
            </p>
          )}

          <p className="mt-6 text-center text-xs leading-5 text-slate-500">
            Keep your QR ticket private. Present it to the authorized
            event staff during check-in.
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
            onChange={(event) => setAttendeeName(event.target.value)}
            required
            minLength={2}
            maxLength={160}
            placeholder="Enter your full name"
            className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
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
            onChange={(event) => setAttendeeEmail(event.target.value)}
            required
            maxLength={255}
            placeholder="you@example.com"
            className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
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
                event.target.value as "student" | "external",
              )
            }
            className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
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
