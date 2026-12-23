
"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

type StaffStatus = "active" | "inactive" | "pending" | "expired" | "deleted";

type StaffMember = {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  assignedAt: string;
  expiresAt?: string;
  status: StaffStatus;
  isInvitation: boolean;
  isDeleted?: boolean;
};

type ApiResponse = {
  error?: string;
  message?: string;
  staff?: StaffMember[];
};

type Props = {
  eventId: string;
  eventStatus: "draft" | "published" | "closed";
};

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Date unavailable";
  }

  return date.toLocaleDateString("en-IN");
}

function getStatusLabel(status: StaffStatus) {
  switch (status) {
    case "active":
      return "Active";
    case "inactive":
      return "Inactive";
    case "pending":
      return "Invitation pending";
    case "expired":
      return "Invitation expired";
    case "deleted":
      return "Deleted account";
  }
}

function getStatusClass(status: StaffStatus) {
  switch (status) {
    case "active":
      return "bg-emerald-50 text-emerald-700";
    case "inactive":
      return "bg-violet-50 text-violet-700";
    case "pending":
      return "bg-amber-50 text-amber-700";
    case "expired":
    case "deleted":
      return "bg-red-50 text-red-700";
  }
}

async function readResponse(response: Response): Promise<ApiResponse> {
  try {
    return (await response.json()) as ApiResponse;
  } catch {
    return {};
  }
}

export default function EventStaffPanel({ eventId, eventStatus }: Props) {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [email, setEmail] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyStaffId, setBusyStaffId] = useState<string | null>(null);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [pendingDeleteMember, setPendingDeleteMember] =
    useState<StaffMember | null>(null);
  const [deleteError, setDeleteError] = useState("");

  const loadStaff = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const response = await fetch(
          `/api/events/id/staff?eventId=${encodeURIComponent(eventId)}`,
          {
            cache: "no-store",
            signal,
          },
        );

        const data = await readResponse(response);

        if (!response.ok) {
          throw new Error(data.error || "Unable to load staff.");
        }

        if (!signal?.aborted) {
          setStaff(data.staff ?? []);
        }
      } catch (err) {
        if (!signal?.aborted) {
          setError(
            err instanceof Error ? err.message : "Unable to load staff.",
          );
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [eventId],
  );

  useEffect(() => {
    const controller = new AbortController();

    queueMicrotask(() => {
      void loadStaff(controller.signal);
    });

    return () => controller.abort();
  }, [loadStaff]);

  // Keep staff assignments and invitation statuses current while this
  // organizer dashboard is open. Silent refreshes do not show a loading state.
  useEffect(() => {
    let inFlight = false;

    const refresh = async () => {
      if (document.visibilityState !== "visible" || inFlight) {
        return;
      }

      inFlight = true;

      try {
        await loadStaff();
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
  }, [loadStaff]);

  // Successful staff actions disappear after a short time; errors remain.
  useEffect(() => {
    if (!notice) return;

    const timeout = window.setTimeout(() => setNotice(""), 4500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const cleanEmail = email.trim();

    if (!cleanEmail) {
      setError("Please enter a staff email address.");
      return;
    }

    setError("");
    setNotice("");
    setSaving(true);

    try {
      const response = await fetch("/api/events/id/staff", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          eventId,
          email: cleanEmail,
        }),
      });

      const data = await readResponse(response);

      if (!response.ok) {
        throw new Error(data.error || "Unable to invite staff.");
      }

      setEmail("");
      setNotice(data.message || "Staff invitation sent successfully.");

      await loadStaff();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to invite staff.");
    } finally {
      setSaving(false);
    }
  }

  async function resendInvitation(member: StaffMember) {
    setError("");
    setNotice("");
    setBusyStaffId(member.id);

    try {
      const response = await fetch("/api/events/id/staff", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          eventId,
          email: member.email,
          resend: true,
        }),
      });

      const data = await readResponse(response);

      if (!response.ok) {
        throw new Error(data.error || "Unable to resend invitation.");
      }

      setNotice(data.message || "Invitation email sent again.");

      await loadStaff();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to resend invitation.",
      );
    } finally {
      setBusyStaffId(null);
    }
  }

  async function changeStaffAccess(member: StaffMember) {
    setError("");
    setNotice("");
    setBusyStaffId(member.id);

    try {
      const response = await fetch("/api/events/id/staff", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          eventId,
          staffMemberId: member.id,
          isActive: !member.isActive,
        }),
      });

      const data = await readResponse(response);

      if (!response.ok) {
        throw new Error(data.error || "Unable to update staff access.");
      }

      setNotice(
        data.message ||
          (member.isActive
            ? "Staff access deactivated for this event."
            : "Staff access reactivated for this event."),
      );

      await loadStaff();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update staff access.",
      );
    } finally {
      setBusyStaffId(null);
    }
  }

  function openDeleteConfirmation(member: StaffMember) {
    setDeleteError("");
    setPendingDeleteMember(member);
  }

  async function confirmDeleteStaffAccount() {
    const member = pendingDeleteMember;

    if (!member) {
      return;
    }

    setDeleteError("");
    setBusyStaffId(member.id);

    try {
      const response = await fetch("/api/events/id/staff", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          eventId,
          staffMemberId: member.id,
        }),
      });

      const data = await readResponse(response);

      if (!response.ok) {
        throw new Error(data.error || "Unable to delete staff account.");
      }

      setPendingDeleteMember(null);
      setNotice(data.message || "Staff account deleted from all events.");

      await loadStaff();
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Unable to delete staff account.",
      );
    } finally {
      setBusyStaffId(null);
    }
  }

  async function refreshStaff() {
    setLoading(true);
    await loadStaff();
  }

  const deletingStaff =
    pendingDeleteMember !== null &&
    busyStaffId === pendingDeleteMember.id;

  return (
    <section className="mt-6 rounded-2xl border border-violet-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="text-lg font-bold text-slate-900">
            Event staff
          </h4>

          <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
            Invite staff members to scan participant tickets. Deactivating
            access affects this event only. Deleting an account removes access
            to every event.
          </p>
        </div>

        <span className="rounded-full bg-violet-50 px-3 py-1 text-xs font-semibold text-violet-700">
          STAFF MANAGEMENT
        </span>
      </div>

      {eventStatus === "published" && (
        <form
          onSubmit={handleInvite}
          className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4"
        >
          <label
            htmlFor={`staff-email-${eventId}`}
            className="mb-2 block text-sm font-semibold text-slate-800"
          >
            Staff email address
          </label>

          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              id={`staff-email-${eventId}`}
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              maxLength={255}
              placeholder="staff@example.com"
              autoComplete="off"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
            />

            <button
              type="submit"
              disabled={saving || busyStaffId !== null || !email.trim()}
              className="rounded-lg bg-violet-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? "Sending..." : "Invite staff"}
            </button>
          </div>

          <p className="mt-2 text-xs text-slate-500">
            The staff member will receive an email with a registration link.
          </p>
        </form>
      )}

      {eventStatus !== "published" && (
        <p className="mt-5 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
          Staff invitations are available when this event is published.
        </p>
      )}

      {notice && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"
        >
          {notice}
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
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

      <div className="mt-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h5 className="font-bold text-slate-900">
              Staff and invitations
            </h5>

            <p className="mt-1 text-xs text-slate-500">
              Manage access for this event.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void refreshStaff()}
            disabled={loading || busyStaffId !== null || saving}
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-violet-700 transition hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Refresh
          </button>
        </div>

        {loading && (
          <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
            Loading staff members...
          </p>
        )}

        {!loading && staff.length === 0 && (
          <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
            <p className="font-semibold text-slate-700">
              No staff members yet
            </p>

            <p className="mt-1 text-sm text-slate-500">
              Invite someone using their email address above.
            </p>
          </div>
        )}

        {!loading && staff.length > 0 && (
          <div className="mt-4 space-y-3">
            {staff.map((member) => {
              const isDeleted =
                member.isDeleted || member.status === "deleted";

              const isBusy = busyStaffId === member.id;

              return (
                <article
                  key={member.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-violet-200 hover:shadow-sm"
                >
                  <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h6 className="font-semibold text-slate-900">
                          {isDeleted ? "Deleted staff account" : member.name}
                        </h6>

                        <span
                          className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${getStatusClass(
                            isDeleted ? "deleted" : member.status,
                          )}`}
                        >
                          {getStatusLabel(
                            isDeleted ? "deleted" : member.status,
                          )}
                        </span>
                      </div>

                      {!isDeleted && (
                        <p className="mt-1 break-all text-sm text-slate-600">
                          {member.email}
                        </p>
                      )}

                      {isDeleted && (
                        <p className="mt-1 text-sm text-slate-500">
                          Access removed from all events.
                        </p>
                      )}

                      <p className="mt-2 text-xs text-slate-500">
                        {member.isInvitation ? "Invited" : "Assigned"}:{" "}
                        {formatDate(member.assignedAt)}
                      </p>

                      {member.isInvitation && member.expiresAt && (
                        <p className="mt-1 text-xs text-slate-500">
                          Expires:{" "}
                          {new Date(member.expiresAt).toLocaleString("en-IN")}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {member.isInvitation ? (
                        <button
                          type="button"
                          onClick={() => void resendInvitation(member)}
                          disabled={
                            busyStaffId !== null ||
                            saving ||
                            eventStatus !== "published"
                          }
                          className="rounded-lg border border-violet-200 bg-violet-50 px-4 py-2.5 text-sm font-semibold text-violet-700 transition hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isBusy ? "Sending..." : "Resend invitation"}
                        </button>
                      ) : isDeleted ? (
                        <span className="text-sm font-medium text-slate-500">
                          No access
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => void changeStaffAccess(member)}
                            disabled={busyStaffId !== null || saving}
                            className={`rounded-lg px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                              member.isActive
                                ? "border border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                                : "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            }`}
                          >
                            {isBusy
                              ? "Please wait..."
                              : member.isActive
                                ? "Deactivate"
                                : "Reactivate"}
                          </button>

                          <button
                            type="button"
                            onClick={() => openDeleteConfirmation(member)}
                            disabled={busyStaffId !== null || saving}
                            className="rounded-lg border border-red-300 bg-white px-4 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Delete account
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Credence-styled account deletion confirmation */}
      {pendingDeleteMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="staff-delete-title"
            aria-describedby="staff-delete-description"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-5">
              <h2
                id="staff-delete-title"
                className="text-lg font-bold text-slate-900"
              >
                Delete staff account
              </h2>

              <button
                type="button"
                onClick={() => {
                  if (!deletingStaff) {
                    setPendingDeleteMember(null);
                    setDeleteError("");
                  }
                }}
                disabled={deletingStaff}
                aria-label="Close confirmation"
                className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <span className="text-2xl leading-none">×</span>
              </button>
            </div>

            <div className="px-6 py-7 text-center">
              <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-red-50">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  className="size-8 text-red-600"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M3 6h18M8 6V4h8v2m-11 0 1 14h12l1-14M10 10v6m4-6v6"
                  />
                </svg>
              </div>

              <h3 className="mt-5 text-xl font-bold text-slate-900">
                Permanently delete this account?
              </h3>

              <p
                id="staff-delete-description"
                className="mx-auto mt-3 max-w-sm text-sm leading-6 text-slate-500"
              >
                You are about to permanently delete the staff account of{" "}
                <span className="font-semibold text-slate-800">
                  {pendingDeleteMember.name}
                </span>
                . Their access will be removed from every event in Credence,
                all login sessions will be revoked, and pending invitations
                will be invalidated.
              </p>

              <p className="mt-3 text-sm font-medium text-emerald-700">
                Historical attendance records will be preserved.
              </p>

              <p className="mt-2 text-xs font-semibold text-red-600">
                This action cannot be undone.
              </p>

              {deleteError && (
                <p
                  role="alert"
                  className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700"
                >
                  {deleteError}
                </p>
              )}
            </div>

            <div className="flex flex-col-reverse gap-3 border-t border-slate-100 bg-slate-50 px-6 py-5 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={deletingStaff}
                onClick={() => {
                  setPendingDeleteMember(null);
                  setDeleteError("");
                }}
                className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={deletingStaff}
                onClick={() => void confirmDeleteStaffAccount()}
                className="rounded-xl bg-red-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {deletingStaff
                  ? "Deleting account..."
                  : "Delete staff account"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
