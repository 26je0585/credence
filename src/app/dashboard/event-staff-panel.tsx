
"use client";

import { useEffect, useState, type FormEvent } from "react";

type StaffMember = {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  assignedAt: string;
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

export default function EventStaffPanel({
  eventId,
  eventStatus,
}: Props) {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyStaffId, setBusyStaffId] = useState<string | null>(null);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadStaff() {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `/api/events/id/staff?eventId=${encodeURIComponent(eventId)}`,
        { cache: "no-store" }
      );

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        throw new Error(data.error || "Unable to load staff.");
      }

      setStaff(data.staff ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load staff."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      try {
        const response = await fetch(
          `/api/events/id/staff?eventId=${encodeURIComponent(eventId)}`,
          { cache: "no-store", signal: controller.signal }
        );

        const data = (await response.json()) as ApiResponse;

        if (!response.ok) {
          throw new Error(data.error || "Unable to load staff.");
        }

        if (!controller.signal.aborted) {
          setStaff(data.staff ?? []);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load staff."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    })();

    return () => controller.abort();
  }, [eventId]);

  async function handleAddStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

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
          name: name.trim() || undefined,
          email: email.trim(),
          password: password || undefined,
        }),
      });

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        throw new Error(data.error || "Unable to assign staff.");
      }

      setName("");
      setEmail("");
      setPassword("");
      setNotice(data.message || "Staff assigned successfully.");

      await loadStaff();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to assign staff."
      );
    } finally {
      setSaving(false);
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

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        throw new Error(data.error || "Unable to update staff access.");
      }

      setNotice(data.message || "Staff access updated.");
      await loadStaff();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to update staff access."
      );
    } finally {
      setBusyStaffId(null);
    }
  }

  return (
    <div className="mt-5 rounded-xl border border-violet-200 bg-violet-50/50 p-5">
      <div>
        <h4 className="font-bold text-slate-900">
          Event staff
        </h4>

        <p className="mt-1 text-sm text-slate-600">
          Appoint people who can scan tickets for this event.
          They cannot manage your other events.
        </p>
      </div>

      {eventStatus === "published" && (
        <form
          onSubmit={handleAddStaff}
          className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-white p-4"
        >
          <div>
            <label
              htmlFor={`staff-name-${eventId}`}
              className="mb-1 block text-sm font-medium text-slate-700"
            >
              Staff name (required for a new account)
            </label>

            <input
              id={`staff-name-${eventId}`}
              value={name}
              onChange={(event) => setName(event.target.value)}
              minLength={2}
              maxLength={120}
              placeholder="Staff member name"
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-violet-500"
            />
          </div>

          <div>
            <label
              htmlFor={`staff-email-${eventId}`}
              className="mb-1 block text-sm font-medium text-slate-700"
            >
              Staff email
            </label>

            <input
              id={`staff-email-${eventId}`}
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              maxLength={255}
              placeholder="staff@example.com"
              autoComplete="off"
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-violet-500"
            />
          </div>

          <div>
            <label
              htmlFor={`staff-password-${eventId}`}
              className="mb-1 block text-sm font-medium text-slate-700"
            >
              Initial password (only for a new account)
            </label>

            <input
              id={`staff-password-${eventId}`}
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={8}
              autoComplete="new-password"
              placeholder="At least 8 characters"
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-violet-500"
            />

            <p className="mt-1 text-xs text-slate-500">
              An existing account keeps its current password.
              Assigning it to another event does not reset it.
            </p>
          </div>

          <button
            type="submit"
            disabled={saving || !email.trim()}
            className="rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? "Assigning..." : "Assign staff"}
          </button>
        </form>
      )}

      {eventStatus !== "published" && (
        <p className="mt-4 rounded-lg bg-white p-3 text-sm text-slate-600">
          New staff assignments are available for published events.
        </p>
      )}

      {notice && (
        <p
          role="status"
          className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700"
        >
          {notice}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}

      <div className="mt-5">
        <div className="flex items-center justify-between gap-3">
          <h5 className="font-semibold text-slate-800">
            Assigned staff
          </h5>

          <button
            type="button"
            onClick={() => void loadStaff()}
            disabled={loading}
            className="text-sm font-semibold text-violet-700 hover:text-violet-900 disabled:opacity-50"
          >
            Refresh
          </button>
        </div>

        {loading && (
          <p className="mt-3 text-sm text-slate-500">
            Loading staff...
          </p>
        )}

        {!loading && staff.length === 0 && (
          <p className="mt-3 rounded-lg bg-white p-4 text-sm text-slate-500">
            No staff members have been assigned yet.
          </p>
        )}

        {!loading && staff.length > 0 && (
          <div className="mt-3 space-y-3">
            {staff.map((member) => (
              <div
                key={member.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">
                    {member.name}
                  </p>

                  <p className="break-all text-sm text-slate-600">
                    {member.email}
                  </p>

                  <p className="mt-1 text-xs text-slate-500">
                    Assigned:{" "}
                    {new Date(member.assignedAt).toLocaleDateString("en-IN")}
                  </p>

                  <span
                    className={`mt-2 inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                      member.isActive
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {member.isActive ? "Active" : "Inactive"}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void changeStaffAccess(member)}
                  disabled={busyStaffId !== null}
                  className={`rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50 ${
                    member.isActive
                      ? "border border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                      : "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                  }`}
                >
                  {busyStaffId === member.id
                    ? "Please wait..."
                    : member.isActive
                      ? "Deactivate"
                      : "Reactivate"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
