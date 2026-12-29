"use client";

import EventStaffPanel from "./event-staff-panel";
import ConfirmationDialog from "@/components/confirmation-dialog";
import { getCertificateDisputeBlockReason } from "@/lib/certificate-dispute-eligibility";
import { useCallback, useEffect, useState } from "react";

type EventStatus = "draft" | "published" | "closed";

type Participant = {
  id: string;
  attendeeName: string;
  attendeeEmail: string;
  participantType: "student" | "external";
  createdAt: string;
  checkedInAt: string | null;
  checkInVerificationStatus: "pending" | "confirmed" | "disputed" | null;
  checkInVerificationExpiresAt: string | null;
  checkInVerificationRespondedAt: string | null;
  checkInDisputeResolution: "cleared" | "invalid" | null;
  checkInDisputeResolvedAt: string | null;
  checkInStaffName: string | null;
  ticketRevokedAt: string | null;

  certificateNumber: string | null;
  certificateIssuedAt: string | null;
  certificateEmailSentAt: string | null;
  certificateRevokedAt: string | null;
};

type ApiResponse = {
  error?: string;
  message?: string;
  participants?: Participant[];
  certificateNumber?: string;
  emailSent?: boolean;
};

type TicketMessage = {
  text: string;
  isError: boolean;
};

type DisputeAlert = {
  id: string;
  attendeeName: string;
  checkedInAt: string;
  respondedAt: string | null;
  staffName: string | null;
};

type BulkCertificateProgress = {
  completed: number;
  total: number;
  sent: number;
  failed: number;
  currentName: string;
};

type BulkCertificateSummary = {
  total: number;
  sent: number;
  failed: number;
};

type PendingConfirmation =
  | { kind: "ticket"; participant: Participant; action: "revoke" | "replace" }
  | { kind: "certificate"; participant: Participant }
  | { kind: "dispute-resolution"; participant: Participant; resolution: "cleared" | "invalid" }
  | { kind: "bulk-certificates"; participants: Participant[] };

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
  const [disputeAlerts, setDisputeAlerts] = useState<DisputeAlert[]>([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [ticketActionLoadingId, setTicketActionLoadingId] =
    useState<string | null>(null);

  const [ticketMessages, setTicketMessages] =
    useState<Record<string, TicketMessage>>({});

  const [certificateActionLoadingId, setCertificateActionLoadingId] =
    useState<string | null>(null);
  const [bulkSending, setBulkSending] = useState(false);
  const [bulkProgress, setBulkProgress] =
    useState<BulkCertificateProgress | null>(null);
  const [bulkSummary, setBulkSummary] =
    useState<BulkCertificateSummary | null>(null);
  const [emailQuotaRemaining, setEmailQuotaRemaining] =
    useState<number | null>(null);
  const [emailQuotaError, setEmailQuotaError] = useState("");

  const [certificateMessages, setCertificateMessages] =
    useState<Record<string, TicketMessage>>({});

  const [disputeReviewLoadingId, setDisputeReviewLoadingId] =
    useState<string | null>(null);
  const [disputeReviewMessages, setDisputeReviewMessages] =
    useState<Record<string, TicketMessage>>({});

  const [lastUpdatedAt, setLastUpdatedAt] =
    useState<Date | null>(null);
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);

  async function handleCopyLink() {
    setCopyMessage("");

    const publicOrigin =
      process.env.NEXT_PUBLIC_CREDENCE_APP_URL || "https://credence-psi.vercel.app";
    const registrationUrl = new URL(
      `/events/${encodeURIComponent(slug)}`,
      publicOrigin,
    ).toString();

    try {
      await navigator.clipboard.writeText(registrationUrl);
      setCopyMessage("Registration link copied successfully!");
    } catch {
      setCopyMessage("Copy was blocked. You can copy the link manually.");
    }
  }

  const loadDisputeAlerts = useCallback(async () => {
    try {
      const response = await fetch(
        `/api/events/id/check-in-disputes?eventId=${encodeURIComponent(eventId)}`,
        { cache: "no-store" },
      );
      if (!response.ok) return;
      const data = await response.json() as { disputes?: DisputeAlert[] };
      setDisputeAlerts(data.disputes ?? []);
    } catch {
      // The normal participant list and other dashboard actions remain usable
      // if this optional alert refresh is temporarily unavailable.
    }
  }, [eventId]);

  const loadParticipants = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
      }

      try {
        const response = await fetch(
          `/api/events/id/registrations?id=${encodeURIComponent(eventId)}`,
          { cache: "no-store" },
        );

        const data = (await response.json()) as ApiResponse;

        if (!response.ok) {
          throw new Error(
            data.error || "Unable to load participants.",
          );
        }

        setParticipants(data.participants ?? []);
        setLastUpdatedAt(new Date());
        setError("");
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load participants.",
        );
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [eventId],
  );

  const loadEmailQuota = useCallback(async () => {
    try {
      const response = await fetch("/api/events/id/email-quota", {
        cache: "no-store",
      });
      const data = (await response.json()) as {
        remainingRecipients?: number;
        error?: string;
      };

      if (!response.ok || typeof data.remainingRecipients !== "number") {
        throw new Error(data.error || "Email quota status is unavailable.");
      }

      setEmailQuotaRemaining(data.remainingRecipients);
      setEmailQuotaError("");
    } catch (err) {
      setEmailQuotaRemaining(null);
      setEmailQuotaError(
        err instanceof Error
          ? err.message
          : "Email quota status is unavailable.",
      );
    }
  }, []);

  // Dispute alerts refresh independently of the collapsed participant list,
  // so the organizer can see reports without opening participant management.
  useEffect(() => {
    if (eventStatus === "draft") return;

    let inFlight = false;
    const refresh = async () => {
      if (document.visibilityState !== "visible" || inFlight) return;
      inFlight = true;
      try { await loadDisputeAlerts(); } finally { inFlight = false; }
    };
    void loadDisputeAlerts();
    const interval = window.setInterval(() => { void refresh(); }, 15000);
    const onVisibilityChange = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [eventStatus, loadDisputeAlerts]);

  // Refresh only while the participant panel is open. Background requests
  // never replace the loading UI, so the list does not flicker.
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    let inFlight = false;

    const refresh = async () => {
      if (document.visibilityState !== "visible" || inFlight) {
        return;
      }

      inFlight = true;

      try {
        await loadParticipants(true);
      } finally {
        inFlight = false;
      }
    };

    const interval = window.setInterval(() => {
      void refresh();
    }, 15000);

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
  }, [isOpen, loadParticipants]);

  // Copy confirmations are brief; errors remain visible.
  useEffect(() => {
    if (!copyMessage) return;

    const timeout = window.setTimeout(() => setCopyMessage(""), 4500);
    return () => window.clearTimeout(timeout);
  }, [copyMessage]);

  useEffect(() => {
    const timeouts: number[] = [];

    for (const [participantId, message] of Object.entries(ticketMessages)) {
      if (message.text && !message.isError) {
        const timeout = window.setTimeout(() => {
          setTicketMessages((current) =>
            current[participantId]?.text === message.text
              ? { ...current, [participantId]: { text: "", isError: false } }
              : current,
          );
        }, 4500);
        timeouts.push(timeout);
      }
    }

    for (const [participantId, message] of Object.entries(certificateMessages)) {
      if (message.text && !message.isError) {
        const timeout = window.setTimeout(() => {
          setCertificateMessages((current) =>
            current[participantId]?.text === message.text
              ? { ...current, [participantId]: { text: "", isError: false } }
              : current,
          );
        }, 4500);
        timeouts.push(timeout);
      }
    }

    return () => timeouts.forEach((timeout) => window.clearTimeout(timeout));
  }, [ticketMessages, certificateMessages]);

  function handleToggleParticipants() {
    const nextState = !isOpen;

    setIsOpen(nextState);

    if (nextState) {
      void loadParticipants(participants !== null);
      if (eventStatus === "closed") {
        void loadEmailQuota();
      }
    }
  }

  function handleTicketAction(
    participant: Participant,
    action: "revoke" | "replace",
  ) {
    setPendingConfirmation({ kind: "ticket", participant, action });
  }

  async function performTicketAction(
    participant: Participant,
    action: "revoke" | "replace",
  ) {
    setTicketActionLoadingId(participant.id);

    setTicketMessages((current) => ({
      ...current,
      [participant.id]: {
        text: "",
        isError: false,
      },
    }));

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
        throw new Error(data.error || "Unable to update the ticket.");
      }

      setTicketMessages((current) => ({
        ...current,
        [participant.id]: {
          text: data.message || "Ticket updated successfully.",
          isError: false,
        },
      }));

      await loadParticipants(true);
    } catch (err) {
      setTicketMessages((current) => ({
        ...current,
        [participant.id]: {
          text: err instanceof Error ? err.message : "Unable to update the ticket.",
          isError: true,
        },
      }));
    } finally {
      setTicketActionLoadingId(null);
    }
  }

  async function performDisputeResolution(
    participant: Participant,
    resolution: "cleared" | "invalid",
  ) {
    setDisputeReviewLoadingId(participant.id);
    setDisputeReviewMessages((current) => ({
      ...current,
      [participant.id]: { text: "", isError: false },
    }));

    try {
      const response = await fetch("/api/events/id/check-in-disputes/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId,
          registrationId: participant.id,
          resolution,
        }),
      });
      const data = (await response.json()) as ApiResponse;
      if (!response.ok) {
        throw new Error(data.error || "Unable to review this dispute.");
      }

      setDisputeReviewMessages((current) => ({
        ...current,
        [participant.id]: {
          text: data.message || "Dispute review saved.",
          isError: false,
        },
      }));
      await Promise.all([loadParticipants(true), loadDisputeAlerts()]);
    } catch (err) {
      setDisputeReviewMessages((current) => ({
        ...current,
        [participant.id]: {
          text: err instanceof Error ? err.message : "Unable to review this dispute.",
          isError: true,
        },
      }));
      await loadParticipants(true);
    } finally {
      setDisputeReviewLoadingId(null);
    }
  }

  async function handleCertificateAction(
    participant: Participant,
    refreshAfterAction = true,
  ): Promise<boolean> {
    setCertificateActionLoadingId(participant.id);

    setCertificateMessages((current) => ({
      ...current,
      [participant.id]: {
        text: "",
        isError: false,
      },
    }));

    try {
      const response = await fetch(
        "/api/events/id/certificates",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            eventId,
            registrationId: participant.id,
          }),
        },
      );

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        throw new Error(
          data.error || "Unable to generate the certificate.",
        );
      }

      setCertificateMessages((current) => ({
        ...current,
        [participant.id]: {
          text:
            data.message ||
            "Certificate emailed successfully.",
          isError: false,
        },
      }));

      if (refreshAfterAction) {
        await loadParticipants(true);
      }

      return true;
    } catch (err) {
      setCertificateMessages((current) => ({
        ...current,
        [participant.id]: {
          text:
            err instanceof Error
              ? err.message
              : "Unable to generate the certificate.",
          isError: true,
        },
      }));

      if (refreshAfterAction) {
        await loadParticipants(true);
      }

      return false;
    } finally {
      setCertificateActionLoadingId(null);
    }
  }

  function handleCertificateRevocation(participant: Participant) {
    if (!participant.certificateNumber || participant.certificateRevokedAt) {
      return;
    }

    setPendingConfirmation({ kind: "certificate", participant });
  }

  async function performCertificateRevocation(participant: Participant) {
    setCertificateActionLoadingId(participant.id);
    setCertificateMessages((current) => ({
      ...current,
      [participant.id]: { text: "", isError: false },
    }));

    try {
      const response = await fetch("/api/events/id/certificates", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          eventId,
          registrationId: participant.id,
        }),
      });

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        throw new Error(data.error || "Unable to revoke the certificate.");
      }

      setCertificateMessages((current) => ({
        ...current,
        [participant.id]: {
          text: data.message || "Certificate revoked successfully.",
          isError: false,
        },
      }));

      await loadParticipants(true);
    } catch (err) {
      setCertificateMessages((current) => ({
        ...current,
        [participant.id]: {
          text: err instanceof Error ? err.message : "Unable to revoke the certificate.",
          isError: true,
        },
      }));
    } finally {
      setCertificateActionLoadingId(null);
    }
  }


  if (eventStatus === "draft") {
    return null;
  }

  const registrationPath = `/events/${encodeURIComponent(slug)}`;

  const pendingCertificates =
    participants?.filter(
      (p) =>
        p.checkedInAt &&
        !p.certificateEmailSentAt &&
        !p.certificateRevokedAt &&
        getCertificateDisputeBlockReason(
          p.checkInVerificationStatus,
          p.checkInDisputeResolution,
        ) === null,
    ) ?? [];

  // Send sequentially to respect Gmail quotas and isolate individual failures.
  function handleSendAllCertificates() {
    if (
      bulkSending ||
      certificateActionLoadingId !== null ||
      pendingCertificates.length === 0
    ) {
      return;
    }

    setPendingConfirmation({
      kind: "bulk-certificates",
      participants: [...pendingCertificates],
    });
  }

  async function sendAllCertificates(selectedParticipants: Participant[]) {
    if (
      bulkSending ||
      certificateActionLoadingId !== null ||
      selectedParticipants.length === 0
    ) {
      return;
    }

    const total = selectedParticipants.length;
    setBulkSending(true);
    setBulkSummary(null);
    setBulkProgress({
      completed: 0,
      total,
      sent: 0,
      failed: 0,
      currentName: selectedParticipants[0].attendeeName,
    });

    let sent = 0;
    let failed = 0;

    try {
      for (let index = 0; index < selectedParticipants.length; index += 1) {
        const participant = selectedParticipants[index];
        setBulkProgress({
          completed: index,
          total,
          sent,
          failed,
          currentName: participant.attendeeName,
        });

        const delivered = await handleCertificateAction(participant, false);
        if (delivered) sent += 1;
        else failed += 1;

        setBulkProgress({
          completed: index + 1,
          total,
          sent,
          failed,
          currentName: participant.attendeeName,
        });
      }

      setBulkSummary({ total, sent, failed });
      await Promise.all([loadParticipants(true), loadEmailQuota()]);
    } finally {
      setBulkSending(false);
      setBulkProgress(null);
    }
  }

  async function confirmPendingAction() {
    const pending = pendingConfirmation;
    if (!pending) return;

    setPendingConfirmation(null);

    if (pending.kind === "ticket") {
      await performTicketAction(pending.participant, pending.action);
      return;
    }

    if (pending.kind === "certificate") {
      await performCertificateRevocation(pending.participant);
      return;
    }

    if (pending.kind === "dispute-resolution") {
      await performDisputeResolution(pending.participant, pending.resolution);
      return;
    }

    await sendAllCertificates(pending.participants);
  }



  const checkedInCount =
    participants?.filter((p) => Boolean(p.checkedInAt)).length ?? 0;

  const notArrivedCount =
    (participants?.length ?? 0) - checkedInCount;

  const studentCount =
    participants?.filter(
      (p) => p.participantType === "student",
    ).length ?? 0;

  const externalCount =
    participants?.filter(
      (p) => p.participantType === "external",
    ).length ?? 0;

  const attendanceRate =
    !participants || participants.length === 0
      ? 0
      : Math.round(
          (checkedInCount / participants.length) * 100,
        );

  return (
    <section className="mt-5 rounded-xl border border-blue-100 bg-blue-50/50 p-5">
      <EventStaffPanel
        eventId={eventId}
        eventStatus={eventStatus}
      />

      {disputeAlerts.length > 0 && (
        <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4" role="status" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold text-amber-950">Participant check-in alerts</h4>
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
              {disputeAlerts.length} {disputeAlerts.length === 1 ? "report" : "reports"}
            </span>
          </div>
          <p className="mt-1 text-sm text-amber-900">These participants reported that their check-in was not theirs. Attendance has not been cancelled.</p>
          <div className="mt-3 space-y-2">
            {disputeAlerts.map((alert) => (
              <div key={alert.id} className="rounded-lg border border-amber-200 bg-white p-3">
                <p className="font-semibold text-slate-900">{alert.attendeeName}</p>
                <p className="mt-1 text-xs text-slate-600">Checked in: {formatRegistrationDate(alert.checkedInAt)}</p>
                <p className="mt-1 text-xs text-slate-600">Staff: {alert.staffName || "Organizer check-in"}</p>
                {alert.respondedAt && <p className="mt-1 text-xs font-medium text-amber-800">Reported: {formatRegistrationDate(alert.respondedAt)}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-blue-100 pt-5 pb-1">
        <div>
          <h4 className="font-bold text-slate-900">
            Participant management
          </h4>

          <p className="mt-1 text-sm text-slate-600">
            Share the event link, view registrations and manage tickets.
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
              value={new URL(
                registrationPath,
                process.env.NEXT_PUBLIC_CREDENCE_APP_URL || "https://credence-psi.vercel.app",
              ).toString()}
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
            <p role="status" className="mt-2 text-sm text-emerald-700">
              {copyMessage}
            </p>
          )}
        </div>
      )}

      {eventStatus === "closed" && pendingCertificates.length > 0 && (
        <div className="mt-3 space-y-2">
          <button
            type="button"
            onClick={() => void handleSendAllCertificates()}
            disabled={bulkSending || certificateActionLoadingId !== null}
            className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {bulkSending
              ? "Sending certificates..."
              : `Email pending certificates (${pendingCertificates.length})`}
          </button>

          {emailQuotaRemaining !== null && (
            <p
              role="status"
              className={`text-xs ${emailQuotaRemaining < pendingCertificates.length ? "font-semibold text-amber-700" : "text-slate-500"}`}
            >
              Gmail recipients remaining today: {emailQuotaRemaining}
              {emailQuotaRemaining < pendingCertificates.length
                ? ". There may not be enough quota to email every pending certificate today."
                : "."}
            </p>
          )}

          {emailQuotaError && (
            <p role="status" className="text-xs text-amber-700">
              {emailQuotaError}
            </p>
          )}

          {bulkSending && bulkProgress && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-lg border border-blue-100 bg-white p-3 text-sm text-slate-700"
            >
              <p className="font-semibold">
                Sending {bulkProgress.completed + (bulkProgress.completed < bulkProgress.total ? 1 : 0)} of {bulkProgress.total}
              </p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-blue-600 transition-all"
                  style={{ width: `${(bulkProgress.completed / bulkProgress.total) * 100}%` }}
                />
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Sent: {bulkProgress.sent} · Failed: {bulkProgress.failed}
                {bulkProgress.currentName ? ` · Current: ${bulkProgress.currentName}` : ""}
              </p>
            </div>
          )}

          {bulkSummary && (
            <p
              role="status"
              className={`rounded-lg p-3 text-sm ${bulkSummary.failed > 0 ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800"}`}
            >
              Bulk email finished: {bulkSummary.sent} of {bulkSummary.total} sent successfully and {bulkSummary.failed} failed.
              {bulkSummary.failed > 0
                ? " Failed deliveries remain pending and can be retried."
                : " All pending certificates were emailed."}
            </p>
          )}
        </div>
      )}

      {eventStatus === "closed" && (
        <p className="mt-4 text-sm text-slate-600">
          This event is closed. New registrations and check-ins are disabled,
          but you can still view existing registrations and issue certificates
          to eligible participants.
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

          {participants !== null && (
            <>
              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {[
                  {
                    label: "Registered",
                    value: participants.length,
                  },
                  {
                    label: "Checked in",
                    value: checkedInCount,
                  },
                  {
                    label: "Not arrived",
                    value: notArrivedCount,
                  },
                  {
                    label: "Students",
                    value: studentCount,
                  },
                  {
                    label: "External",
                    value: externalCount,
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-4"
                  >
                    <p className="text-xs font-medium text-slate-500">
                      {item.label}
                    </p>

                    <p className="mt-2 text-2xl font-bold text-slate-900">
                      {item.value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="mt-3 rounded-lg bg-blue-50 px-4 py-3 text-sm text-blue-800">
                Attendance rate:{" "}
                <strong>{attendanceRate}%</strong>

                <span className="ml-3 text-xs text-blue-600">
                  Auto-refreshes every 15 seconds
                  {lastUpdatedAt
                    ? ` · Updated ${lastUpdatedAt.toLocaleTimeString("en-IN")}`
                    : ""}
                </span>
              </div>
            </>
          )}

          {error && (
            <div
              role="alert"
              className="mt-4 flex items-start justify-between gap-3 rounded-lg bg-red-50 p-3 text-sm text-red-700"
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
                const revoked = Boolean(participant.ticketRevokedAt);
                const checkedIn = Boolean(participant.checkedInAt);

                const actionLoading =
                  ticketActionLoadingId === participant.id;

                const ticketMessage =
                  ticketMessages[participant.id];

                const certificateMessage =
                  certificateMessages[participant.id];

                const certificateLoading =
                  certificateActionLoadingId === participant.id;
                const disputeReviewLoading =
                  disputeReviewLoadingId === participant.id;
                const disputeReviewMessage =
                  disputeReviewMessages[participant.id];
                const certificateDisputeBlockReason =
                  getCertificateDisputeBlockReason(
                    participant.checkInVerificationStatus,
                    participant.checkInDisputeResolution,
                  );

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
                      {checkedIn ? (
                        <>
                          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                            Checked in
                          </span>

                          <span className="text-xs text-slate-500">
                            {formatRegistrationDate(
                              participant.checkedInAt!,
                            )}
                          </span>
                        </>
                      ) : (
                        <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
                          Not checked in
                        </span>
                      )}
                      {checkedIn && participant.checkInVerificationStatus === "confirmed" && (
                        <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">Participant confirmed</span>
                      )}
                      {checkedIn && participant.checkInVerificationStatus === "disputed" && (
                        <span className="rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700">Participant disputed</span>
                      )}
                      {checkedIn && participant.checkInVerificationStatus === "pending" && participant.checkInVerificationExpiresAt && new Date(participant.checkInVerificationExpiresAt).getTime() > Date.now() && (
                        <span className="text-xs text-slate-500">Awaiting participant response</span>
                      )}
                      {checkedIn && participant.checkInVerificationStatus === "pending" && participant.checkInVerificationExpiresAt && new Date(participant.checkInVerificationExpiresAt).getTime() <= Date.now() && (
                        <span className="text-xs text-slate-500">No response · attendance unchanged</span>
                      )}
                    </div>

                    <p className="mt-2 text-xs text-slate-400">
                      Registered:{" "}
                      {formatRegistrationDate(participant.createdAt)}
                    </p>

                    {checkedIn && participant.checkInVerificationStatus === "disputed" && (
                      <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
                        <p className="text-xs font-bold text-amber-950">CHECK-IN DISPUTE REVIEW</p>
                        {participant.checkInDisputeResolution === "cleared" ? (
                          <p className="mt-1 text-sm text-emerald-800">
                            Organizer review cleared this dispute. Certificate issuance is allowed.
                            {participant.checkInDisputeResolvedAt ? ` Reviewed ${formatRegistrationDate(participant.checkInDisputeResolvedAt)}.` : ""}
                          </p>
                        ) : participant.checkInDisputeResolution === "invalid" ? (
                          <p className="mt-1 text-sm text-red-800">
                            Organizer marked this check-in invalid. Certificate issuance is blocked.
                            {participant.checkInDisputeResolvedAt ? ` Reviewed ${formatRegistrationDate(participant.checkInDisputeResolvedAt)}.` : ""}
                          </p>
                        ) : (
                          <>
                            <p className="mt-1 text-sm text-amber-900">
                              Certificate issuance is blocked until you review the participant&apos;s report.
                            </p>
                            <div className="mt-3 flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => setPendingConfirmation({
                                  kind: "dispute-resolution",
                                  participant,
                                  resolution: "cleared",
                                })}
                                disabled={disputeReviewLoading}
                                className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                              >
                                Clear dispute and allow certificate
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingConfirmation({
                                  kind: "dispute-resolution",
                                  participant,
                                  resolution: "invalid",
                                })}
                                disabled={disputeReviewLoading}
                                className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                              >
                                Mark check-in invalid
                              </button>
                            </div>
                          </>
                        )}
                        {disputeReviewMessage?.text && (
                          <p
                            role={disputeReviewMessage.isError ? "alert" : "status"}
                            className={`mt-3 text-xs ${disputeReviewMessage.isError ? "text-red-700" : "text-emerald-800"}`}
                          >
                            {disputeReviewMessage.text}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="mt-4 border-t border-slate-100 pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span
                            className={`mt-1 inline-block rounded-full px-3 py-1 text-xs font-semibold ${
                              revoked
                                ? "bg-red-50 text-red-700"
                                : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {revoked ? "Revoked" : "Active"}
                          </span>
                        </div>

                        {!checkedIn && (
                          <div className="flex flex-wrap gap-2">
                            {!revoked && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleTicketAction(
                                    participant,
                                    "revoke",
                                  )
                                }
                                disabled={actionLoading}
                                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                              >
                                Revoke ticket
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() =>
                                void handleTicketAction(
                                  participant,
                                  "replace",
                                )
                              }
                              disabled={actionLoading}
                              className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                            >
                              {actionLoading
                                ? "Processing..."
                                : "Replace ticket"}
                            </button>
                          </div>
                        )}
                      </div>

                      {ticketMessage?.text && (
                        <div
                          role={ticketMessage.isError ? "alert" : "status"}
                          className={`mt-3 flex items-start justify-between gap-3 rounded-lg p-3 text-sm ${
                            ticketMessage.isError
                              ? "bg-red-50 text-red-700"
                              : "bg-emerald-50 text-emerald-700"
                          }`}
                        >
                          <p>{ticketMessage.text}</p>
                          {ticketMessage.isError && (
                            <button
                              type="button"
                              onClick={() =>
                                setTicketMessages((current) => ({
                                  ...current,
                                  [participant.id]: { text: "", isError: false },
                                }))
                              }
                              className="shrink-0 font-semibold underline underline-offset-2"
                            >
                              Dismiss
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {eventStatus === "closed" && checkedIn && (
                      <div className="mt-4 rounded-lg border border-blue-100 bg-blue-50/50 p-4">
                        <p className="text-xs font-semibold text-slate-500">
                          CERTIFICATE
                        </p>

                        {participant.certificateNumber && (
                          <p className="mt-2 text-xs text-slate-600">
                            Certificate ID:{" "}
                            {participant.certificateNumber}
                          </p>
                        )}

                        {participant.certificateEmailSentAt && (
                          <p className="mt-1 text-xs font-medium text-emerald-700">
                            Emailed on:{" "}
                            {formatRegistrationDate(
                              participant.certificateEmailSentAt,
                            )}
                          </p>
                        )}

                        {participant.certificateRevokedAt && (
                          <p className="mt-2 rounded-lg bg-red-50 p-3 text-xs font-semibold text-red-700">
                            Revoked on:{" "}
                            {formatRegistrationDate(
                              participant.certificateRevokedAt,
                            )}. This certificate is no longer valid.
                          </p>
                        )}

                        {certificateDisputeBlockReason && (
                          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs font-semibold text-amber-900">
                            {certificateDisputeBlockReason === "review-required"
                              ? "Certificate issuance is blocked until the organizer reviews this dispute."
                              : "The organizer marked this check-in invalid. Certificate issuance is blocked."}
                          </p>
                        )}

                        {!participant.certificateRevokedAt ? (
                          <div className="mt-3 flex flex-wrap gap-2">
                            {!certificateDisputeBlockReason && (
                              <button
                                type="button"
                                onClick={() => void handleCertificateAction(participant)}
                                disabled={certificateLoading || bulkSending}
                                className="rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                              >
                                {certificateLoading
                                  ? "Generating PDF..."
                                  : participant.certificateEmailSentAt
                                    ? "Resend certificate"
                                    : participant.certificateNumber
                                      ? "Retry certificate email"
                                      : "Generate and email certificate"}
                              </button>
                            )}

                            {participant.certificateNumber && (
                              <button
                                type="button"
                                onClick={() => void handleCertificateRevocation(participant)}
                                disabled={certificateLoading || bulkSending}
                                className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-50"
                              >
                                Revoke certificate
                              </button>
                            )}
                          </div>
                        ) : (
                          <p className="mt-3 text-xs font-semibold text-red-700">
                            Certificate actions are disabled after revocation.
                          </p>
                        )}

                        {certificateMessage?.text && (
                          <div
                            role={certificateMessage.isError ? "alert" : "status"}
                            className={`mt-3 flex items-start justify-between gap-3 rounded-lg p-3 text-sm ${
                              certificateMessage.isError
                                ? "bg-red-50 text-red-700"
                                : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            <p>{certificateMessage.text}</p>
                            {certificateMessage.isError && (
                              <button
                                type="button"
                                onClick={() =>
                                  setCertificateMessages((current) => ({
                                    ...current,
                                    [participant.id]: { text: "", isError: false },
                                  }))
                                }
                                className="shrink-0 font-semibold underline underline-offset-2"
                              >
                                Dismiss
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
      <ConfirmationDialog
        open={pendingConfirmation !== null}
        title={pendingConfirmation?.kind === "ticket"
          ? pendingConfirmation.action === "revoke" ? "Revoke participant ticket?" : "Replace participant ticket?"
          : pendingConfirmation?.kind === "certificate"
            ? "Revoke certificate?"
            : pendingConfirmation?.kind === "dispute-resolution"
              ? pendingConfirmation.resolution === "cleared" ? "Clear participant dispute?" : "Mark check-in invalid?"
              : "Send pending certificates?"}
        description={pendingConfirmation?.kind === "ticket"
          ? pendingConfirmation.action === "revoke"
            ? `Revoke the QR ticket for ${pendingConfirmation.participant.attendeeName}? The current QR will stop working.`
            : `Generate a new QR ticket for ${pendingConfirmation.participant.attendeeName}? The old QR will stop working and the new ticket will be emailed to the participant.`
          : pendingConfirmation?.kind === "certificate"
            ? `Revoke certificate ${pendingConfirmation.participant.certificateNumber} for ${pendingConfirmation.participant.attendeeName}? The public verification page will show it as revoked.`
            : pendingConfirmation?.kind === "dispute-resolution"
            ? pendingConfirmation.resolution === "cleared"
              ? `Clear the dispute for ${pendingConfirmation.participant.attendeeName} and allow certificate issuance? The original participant response will remain recorded as disputed.`
              : `Mark the check-in for ${pendingConfirmation.participant.attendeeName} as invalid? Certificate issuance will remain blocked, and any existing certificate will be revoked.`
            : pendingConfirmation?.kind === "bulk-certificates"
              ? `Email certificates to ${pendingConfirmation.participants.length} checked-in participant${pendingConfirmation.participants.length === 1 ? "" : "s"}? Emails are sent one at a time. Failed deliveries remain pending and can be retried.`
              : ""}
        confirmLabel={pendingConfirmation?.kind === "ticket"
          ? pendingConfirmation.action === "revoke" ? "Revoke ticket" : "Replace ticket"
          : pendingConfirmation?.kind === "certificate"
            ? "Revoke certificate"
            : pendingConfirmation?.kind === "dispute-resolution"
              ? pendingConfirmation.resolution === "cleared" ? "Clear dispute" : "Mark invalid"
              : "Send certificates"}
        tone={
          pendingConfirmation?.kind === "bulk-certificates" ||
          (pendingConfirmation?.kind === "dispute-resolution" && pendingConfirmation.resolution === "cleared")
            ? "primary"
            : "danger"
        }
        busy={
          ticketActionLoadingId !== null ||
          certificateActionLoadingId !== null ||
          disputeReviewLoadingId !== null ||
          bulkSending
        }
        onCancel={() => setPendingConfirmation(null)}
        onConfirm={() => void confirmPendingAction()}
      />
    </section>
  );
}