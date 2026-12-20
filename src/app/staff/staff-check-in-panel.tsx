
"use client";

import { useRef, useState, type FormEvent } from "react";
import QrScanner from "@/app/dashboard/qr-scanner";

type Props = {
  eventId: string;
  eventTitle: string;
};

type CheckInResponse = {
  error?: string;
  message?: string;
  participant?: {
    name: string;
    email: string;
    participantType: "student" | "external";
  };
};

export default function StaffCheckInPanel({
  eventId,
  eventTitle,
}: Props) {
  const [ticketCode, setTicketCode] = useState("");
  const [checkingIn, setCheckingIn] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const checkInLock = useRef(false);

  async function submitTicketCode(code: string) {
    const normalizedCode = code.trim();

    if (!normalizedCode) {
      setError("Please enter or scan a ticket code.");
      return;
    }

    if (checkInLock.current) {
      return;
    }

    checkInLock.current = true;
    setCheckingIn(true);
    setError("");
    setNotice("");

    try {
      const response = await fetch("/api/events/id/check-in", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          eventId,
          ticketCode: normalizedCode,
        }),
      });

      const data = (await response.json()) as CheckInResponse;

      if (!response.ok) {
        throw new Error(data.error || "Check-in failed.");
      }

      setNotice(
        `${data.participant?.name ?? "Participant"} checked in successfully.`
      );

      setTicketCode("");
      setScannerOpen(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to complete check-in."
      );
    } finally {
      checkInLock.current = false;
      setCheckingIn(false);
    }
  }

  async function handleManualCheckIn(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    await submitTicketCode(ticketCode);
  }

  function handleScanDetected(code: string) {
    setScannerOpen(false);
    void submitTicketCode(code);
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
        Scan a participant QR ticket or enter its ticket code manually.
      </p>

      <form
        onSubmit={handleManualCheckIn}
        className="mt-6 flex flex-col gap-3 sm:flex-row"
      >
        <input
          value={ticketCode}
          onChange={(event) => setTicketCode(event.target.value)}
          placeholder="Enter ticket code"
          maxLength={64}
          autoComplete="off"
          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
        />

        <button
          type="submit"
          disabled={checkingIn || !ticketCode.trim()}
          className="rounded-lg bg-violet-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {checkingIn ? "Checking in..." : "Manual check-in"}
        </button>
      </form>

      <button
        type="button"
        onClick={() => {
          setError("");
          setNotice("");
          setScannerOpen((current) => !current);
        }}
        disabled={checkingIn}
        className="mt-4 rounded-lg border border-violet-200 bg-violet-50 px-5 py-3 text-sm font-semibold text-violet-800 transition hover:bg-violet-100 disabled:opacity-50"
      >
        {scannerOpen ? "Close QR scanner" : "Open camera QR scanner"}
      </button>

      {notice && (
        <p
          role="status"
          className="mt-4 rounded-lg bg-emerald-50 p-4 text-sm font-medium text-emerald-800"
        >
          {notice}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-lg bg-red-50 p-4 text-sm text-red-700"
        >
          {error}
        </p>
      )}

      {scannerOpen && (
        <QrScanner
          onCodeDetected={handleScanDetected}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </section>
  );
}
