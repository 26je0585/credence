
"use client";

import { useRef, useState, type FormEvent } from "react";
import QrScanner from "@/app/dashboard/qr-scanner";

type Props = {
  eventId: string;
  eventTitle: string;
};

type ParticipantDetails = {
  name: string;
  participantType: "student" | "external";
};

type CheckInResponse = {
  error?: string;
  message?: string;
  status?: string;
  eventTitle?: string;
  participant?: ParticipantDetails;
  confirmationToken?: string;
};

export default function StaffCheckInPanel({
  eventId,
  eventTitle,
}: Props) {
  const [ticketCode, setTicketCode] = useState("");

  const [pendingTicketCode, setPendingTicketCode] = useState("");
  const [confirmationToken, setConfirmationToken] = useState("");

  const [pendingParticipant, setPendingParticipant] =
    useState<ParticipantDetails | null>(null);

  const [checkingIn, setCheckingIn] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const requestLock = useRef(false);

  // STEP 1: Preview the ticket without recording attendance.
  async function previewTicket(code: string) {
    const normalizedCode = code.trim();

    if (!normalizedCode) {
      setError("Please enter or scan a ticket code.");
      return;
    }

    if (requestLock.current || pendingParticipant) {
      return;
    }

    requestLock.current = true;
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
          action: "preview",
        }),
      });

      const data = (await response.json()) as CheckInResponse;

      if (!response.ok) {
        throw new Error(
          data.error || "Ticket verification failed."
        );
      }

      if (!data.participant || !data.confirmationToken) {
        throw new Error(
          "The ticket preview could not be completed."
        );
      }

      setPendingTicketCode(normalizedCode);
      setConfirmationToken(data.confirmationToken);
      setPendingParticipant(data.participant);
      setTicketCode("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to verify this ticket."
      );
    } finally {
      requestLock.current = false;
      setCheckingIn(false);
    }
  }

  // STEP 2: Confirm attendance using the one-time server token.
  async function confirmCheckIn() {
    if (
      !pendingTicketCode ||
      !confirmationToken ||
      !pendingParticipant
    ) {
      return;
    }

    if (requestLock.current) {
      return;
    }

    requestLock.current = true;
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
          ticketCode: pendingTicketCode,
          action: "confirm",
          confirmationToken,
        }),
      });

      const data = (await response.json()) as CheckInResponse;

      if (!response.ok) {
        throw new Error(data.error || "Check-in failed.");
      }

      setNotice(
        `${pendingParticipant.name} checked in successfully.`
      );

      setPendingTicketCode("");
      setConfirmationToken("");
      setPendingParticipant(null);
      setTicketCode("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to complete check-in."
      );
    } finally {
      requestLock.current = false;
      setCheckingIn(false);
    }
  }

  async function handleManualCheckIn(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    await previewTicket(ticketCode);
  }

  function handleScanDetected(code: string) {
    setScannerOpen(false);
    void previewTicket(code);
  }

  function cancelPreview() {
    if (checkingIn) return;

    setPendingParticipant(null);
    setPendingTicketCode("");
    setConfirmationToken("");
    setError("");
    setNotice("");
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
          disabled={checkingIn || pendingParticipant !== null}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100 disabled:bg-slate-100"
        />

        <button
          type="submit"
          disabled={
            checkingIn ||
            !ticketCode.trim() ||
            pendingParticipant !== null
          }
          className="rounded-lg bg-violet-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {checkingIn ? "Verifying..." : "Preview ticket"}
        </button>
      </form>

      <button
        type="button"
        onClick={() => {
          setError("");
          setNotice("");
          setScannerOpen((current) => !current);
        }}
        disabled={checkingIn || pendingParticipant !== null}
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

      {pendingParticipant && (
        <div className="mt-6 rounded-2xl border border-blue-200 bg-blue-50/60 p-5">
          <div className="flex items-center gap-2">
            <span className="grid size-9 place-items-center rounded-full bg-emerald-100 font-bold text-emerald-700">
              ✓
            </span>

            <div>
              <h3 className="font-bold text-slate-900">
                Valid ticket found
              </h3>

              <p className="text-xs text-emerald-700">
                Not checked in yet
              </p>
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-bold tracking-widest text-slate-400">
              PARTICIPANT DETAILS
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <p className="text-xs text-slate-500">Full name</p>

                <p className="mt-1 font-semibold text-slate-900">
                  {pendingParticipant.name}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">
                  Participant type
                </p>

                <p className="mt-1 font-medium capitalize text-slate-800">
                  {pendingParticipant.participantType}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="text-sm font-semibold text-amber-900">
              Verify the participant identity
            </p>

            <p className="mt-1 text-sm leading-6 text-amber-800">
              Compare the person presenting the ticket with an
              appropriate photo ID. Confirm that the identity
              matches the registered participant before proceeding.
            </p>
          </div>

          <div className="mt-5 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => void confirmCheckIn()}
              disabled={checkingIn}
              className="flex-1 rounded-xl bg-emerald-600 px-5 py-3 font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {checkingIn ? "Confirming..." : "Confirm check-in"}
            </button>

            <button
              type="button"
              onClick={cancelPreview}
              disabled={checkingIn}
              className="rounded-xl border border-slate-300 bg-white px-5 py-3 font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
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
        <p
          role="alert"
          className="mt-4 rounded-lg bg-red-50 p-4 text-sm text-red-700"
        >
          {error}
        </p>
      )}
    </section>
  );
}
