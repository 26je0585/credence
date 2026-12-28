
"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import QrScanner from "@/app/dashboard/qr-scanner";

type Props = {
  eventId: string;
  eventTitle: string;
};

type TicketPreview = {
  confirmationToken: string;
  expiresAt: string;
  participant: {
    name: string;
    participantType: "student" | "external";
  };
};

type ApiResponse = {
  error?: string;
  message?: string;
  emailSent?: boolean;
  participant?: TicketPreview["participant"];
  confirmationToken?: string;
  expiresAt?: string;
};

export default function StaffCheckInPanel({
  eventId,
  eventTitle,
}: Props) {
  const [ticketCode, setTicketCode] = useState("");

  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  const [preview, setPreview] = useState<TicketPreview | null>(null);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const requestLock = useRef(false);

  // Keep success feedback visible briefly; verification errors stay until
  // the staff member corrects the input or dismisses them.
  useEffect(() => {
    if (!notice) return;

    const timeout = window.setTimeout(() => setNotice(""), 4500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  async function submitTicketCode(code: string) {
    const normalizedCode = code.trim();

    if (!normalizedCode) {
      setError("Please enter or scan a ticket code.");
      return;
    }

    if (requestLock.current) return;

    requestLock.current = true;

    setChecking(true);
    setError("");
    setNotice("");
    setPreview(null);

    try {
      const response = await fetch(
        "/api/events/id/tickets/preview",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          cache: "no-store",
          body: JSON.stringify({
            eventId,
            ticketCode: normalizedCode,
          }),
        },
      );

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        throw new Error(data.error || "Ticket verification failed.");
      }

      if (
        !data.participant ||
        !data.confirmationToken ||
        !data.expiresAt
      ) {
        throw new Error("Invalid ticket preview response.");
      }

      setPreview({
        participant: data.participant,
        confirmationToken: data.confirmationToken,
        expiresAt: data.expiresAt,
      });

      setTicketCode("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to verify this ticket.",
      );
    } finally {
      requestLock.current = false;
      setChecking(false);
    }
  }

  async function handleManualVerification(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    await submitTicketCode(ticketCode);
  }

  function handleScanDetected(code: string) {
    setScannerOpen(false);
    void submitTicketCode(code);
  }

  async function confirmCheckIn() {
    if (!preview || confirming) return;

    setConfirming(true);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        "/api/events/id/tickets/confirm",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          cache: "no-store",
          body: JSON.stringify({
            eventId,
            confirmationToken: preview.confirmationToken,
          }),
        },
      );

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        throw new Error(data.error || "Check-in failed.");
      }

      setNotice(
        data.message || `${data.participant?.name ?? "Participant"} checked in successfully.`,
      );

      setPreview(null);
      setTicketCode("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to complete check-in.",
      );
    } finally {
      setConfirming(false);
    }
  }

  function cancelPreview() {
    setPreview(null);
    setError("");
    setNotice("Ticket preview cancelled.");
  }

  return (
    <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <p className="text-sm font-bold tracking-widest text-violet-600">
        EVENT CHECK-IN
      </p>

      <h2 className="mt-2 text-2xl font-bold text-slate-900">
        {eventTitle}
      </h2>

      <p className="mt-2 text-sm text-slate-600">
        Scan a participant QR ticket or enter its code manually.
      </p>

      {!preview && (
        <>
          <form
            onSubmit={handleManualVerification}
            className="mt-6 flex flex-col gap-3 sm:flex-row"
          >
            <input
              value={ticketCode}
              onChange={(event) => setTicketCode(event.target.value)}
              placeholder="Enter ticket code"
              maxLength={64}
              autoComplete="off"
              disabled={checking}
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
            />

            <button
              type="submit"
              disabled={checking || !ticketCode.trim()}
              className="rounded-lg bg-violet-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {checking ? "Verifying..." : "Verify ticket"}
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              setError("");
              setNotice("");
              setScannerOpen((current) => !current);
            }}
            disabled={checking}
            className="mt-4 rounded-lg border border-violet-200 bg-violet-50 px-5 py-3 text-sm font-semibold text-violet-800 transition hover:bg-violet-100 disabled:opacity-50"
          >
            {scannerOpen ? "Close QR scanner" : "Open camera QR scanner"}
          </button>

          {scannerOpen && (
            <QrScanner
              onCodeDetected={handleScanDetected}
              onClose={() => setScannerOpen(false)}
            />
          )}
        </>
      )}

      {checking && (
        <p className="mt-4 text-sm text-violet-700">
          Verifying ticket...
        </p>
      )}

      {preview && (
        <div className="mt-6 rounded-xl border border-violet-200 bg-violet-50 p-5">
          <div className="flex items-center gap-2 text-emerald-700">
            <span className="text-xl">✓</span>
            <span className="font-bold">Ticket verified</span>
          </div>

          <h3 className="mt-4 text-lg font-bold text-slate-900">
            Participant details
          </h3>

          <div className="mt-3 rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">
              Participant name
            </p>

            <p className="mt-1 text-lg font-bold text-slate-900">
              {preview.participant.name}
            </p>

            <p className="mt-4 text-xs font-semibold uppercase tracking-widest text-slate-500">
              Participant type
            </p>

            <p className="mt-1 font-semibold capitalize text-slate-900">
              {preview.participant.participantType}
            </p>
          </div>

          <p className="mt-4 rounded-lg bg-amber-100 p-3 text-sm leading-6 text-amber-900">
            Verify the participant photo ID and ensure that the
            person presenting the QR ticket matches the registered name.
          </p>

          <p className="mt-3 text-xs text-slate-500">
            This preview expires at{" "}
            {new Date(preview.expiresAt).toLocaleTimeString("en-IN")}.
          </p>

          <div className="mt-5 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={confirmCheckIn}
              disabled={confirming}
              className="flex-1 rounded-lg bg-emerald-600 px-5 py-3 font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
            >
              {confirming ? "Confirming..." : "Confirm Check-In"}
            </button>

            <button
              type="button"
              onClick={cancelPreview}
              disabled={confirming}
              className="rounded-lg border border-slate-300 bg-white px-5 py-3 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {notice && (
        <p
          role="status"
          className="mt-4 rounded-lg bg-emerald-50 p-4 text-sm font-medium text-emerald-800"
        >
          {notice}
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-start justify-between gap-3 rounded-lg bg-red-50 p-4 text-sm text-red-700"
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={() => setError("")}
            className="shrink-0 font-semibold underline underline-offset-2"
          >
            Dismiss
          </button>
        </div>
      )}
    </section>
  );
}
