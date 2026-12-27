"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ConfirmationDialog from "@/components/confirmation-dialog";

type OrganizerRequest = {
  id: string;
  name: string;
  email: string;
  createdAt: string;
};

type DashboardData = {
  stats: { pending: number; approved: number; rejected: number };
  requests: OrganizerRequest[];
};

export default function AdminDashboard({ administratorEmail }: { administratorEmail: string }) {
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [pendingRejection, setPendingRejection] = useState<OrganizerRequest | null>(null);
  const previousPendingCount = useRef<number | null>(null);

  const loadRequests = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/organizers", { cache: "no-store" });
      const result = await response.json();

      if (response.status === 401) {
        router.replace("/admin/login");
        return;
      }

      if (!response.ok) {
        throw new Error(result.message || "Unable to load requests.");
      }

      const nextData = result as DashboardData;
      const previousCount = previousPendingCount.current;

      if (previousCount !== null && nextData.stats.pending > previousCount) {
        const newRequests = nextData.stats.pending - previousCount;
        setNotice(
          newRequests === 1
            ? "A new organizer approval request has arrived. Review it below."
            : `${newRequests} new organizer approval requests have arrived. Review them below.`,
        );
      }

      previousPendingCount.current = nextData.stats.pending;
      setData(nextData);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load requests.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadRequests();

    const interval = window.setInterval(() => {
      void loadRequests();
    }, 30000);

    return () => window.clearInterval(interval);
  }, [loadRequests]);

  async function refreshRequests() {
    if (loading || refreshing) return;

    setRefreshing(true);
    try {
      await loadRequests();
    } finally {
      setRefreshing(false);
    }
  }

  async function decide(request: OrganizerRequest, decision: "approve" | "reject") {
    if (busyId) return;

    setBusyId(request.id);
    setMessage("");
    setError("");

    try {
      const response = await fetch("/api/admin/organizers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ organizerId: request.id, decision }),
      });

      const result = await response.json();

      if (response.status === 401) {
        router.replace("/admin/login");
        return;
      }

      if (!response.ok) {
        throw new Error(result.message || "Could not update request.");
      }

      setMessage(result.message || "Request updated.");
      await loadRequests();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not update request.");
    } finally {
      setBusyId(null);
    }
  }

  async function confirmReject() {
    const request = pendingRejection;
    if (!request || busyId) return;

    setPendingRejection(null);
    await decide(request, "reject");
  }

  async function signOut() {
    try {
      await fetch("/api/admin/logout", { method: "POST", cache: "no-store" });
    } finally {
      router.replace("/admin/login");
      router.refresh();
    }
  }

  return (
    <main className="min-h-screen bg-[#f7f8fc] px-4 py-8 text-slate-900 sm:px-6 lg:py-10">
      <div className="mx-auto max-w-6xl">
        <header className="flex flex-col gap-5 border-b border-slate-200 pb-7 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-slate-950 text-xl font-black text-white">C</div>
            <div>
              <p className="text-xs font-bold tracking-[0.2em] text-violet-700">CREDENCE · CONTROL CENTRE</p>
              <h1 className="mt-1 text-3xl font-bold tracking-tight">Administrator dashboard</h1>
              <p className="mt-1 text-sm text-slate-500">Private approval workspace · One administrator</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-600">
              Signed in as <span className="font-semibold text-slate-900">{administratorEmail}</span>
            </div>
            <button
              type="button"
              onClick={signOut}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-slate-400 hover:bg-slate-50"
            >
              Sign out
            </button>
          </div>
        </header>

        <section className="mt-8 grid gap-4 sm:grid-cols-3">
          <StatCard label="Pending requests" value={data?.stats.pending ?? "—"} tone="amber" />
          <StatCard label="Approved organizers" value={data?.stats.approved ?? "—"} tone="emerald" />
          <StatCard label="Rejected requests" value={data?.stats.rejected ?? "—"} tone="rose" />
        </section>

        <section className="mt-8 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold tracking-[0.18em] text-blue-700">ACCESS MANAGEMENT</p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight">Organizer approval queue</h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
                Review requests here. Only approved organizers can sign in and use organizer pages or APIs.
                The queue refreshes automatically every 30 seconds.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void refreshRequests()}
              disabled={loading || refreshing}
              className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-60"
            >
              {loading || refreshing ? "Refreshing..." : "Refresh requests"}
            </button>
          </div>

          {notice && (
            <div
              role="status"
              aria-live="polite"
              className="mt-5 flex flex-col gap-3 rounded-xl border border-violet-100 bg-violet-50 px-4 py-3 text-sm text-violet-900 sm:flex-row sm:items-center sm:justify-between"
            >
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice("")}
                className="self-start font-semibold text-violet-700 hover:text-violet-900 sm:self-auto"
              >
                Dismiss
              </button>
            </div>
          )}

          {message && (
            <p role="status" className="mt-5 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {message}
            </p>
          )}

          {error && (
            <p role="alert" className="mt-5 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </p>
          )}

          {loading && !data ? (
            <div className="mt-7 rounded-2xl bg-slate-50 p-8 text-center text-sm text-slate-500">
              Loading organizer requests...
            </div>
          ) : data?.requests.length ? (
            <div className="mt-6 space-y-3">
              {data.requests.map((request) => (
                <article
                  key={request.id}
                  className="rounded-2xl border border-slate-200 p-4 transition hover:border-blue-200 sm:p-5"
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-slate-900">{request.name}</h3>
                        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                          Pending review
                        </span>
                      </div>
                      <p className="mt-1 break-all text-sm text-slate-600">{request.email}</p>
                      <p className="mt-2 text-xs text-slate-400">
                        Requested {new Date(request.createdAt).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void decide(request, "approve")}
                        disabled={busyId !== null}
                        className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {busyId === request.id ? "Saving..." : "Approve"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingRejection(request)}
                        disabled={busyId !== null}
                        className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-12 text-center">
              <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-emerald-100 text-xl text-emerald-700">
                ✓
              </div>
              <h3 className="mt-4 text-lg font-bold text-slate-900">You are all caught up</h3>
              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">
                There are no pending organizer requests. New requests will appear here when someone registers.
              </p>
            </div>
          )}
        </section>

        <footer className="mt-7 flex flex-col gap-2 border-t border-slate-200 pt-5 text-xs text-slate-400 sm:flex-row sm:justify-between">
          <span>Credence administrator workspace</span>
          <span>No approval emails are sent. All reviews happen inside this dashboard.</span>
        </footer>
      </div>
      <ConfirmationDialog
        open={pendingRejection !== null}
        title="Reject organizer request?"
        description={pendingRejection
          ? `Reject the organizer request from ${pendingRejection.name}? This request will be marked as rejected.`
          : ""}
        confirmLabel="Reject request"
        tone="danger"
        onCancel={() => setPendingRejection(null)}
        onConfirm={() => void confirmReject()}
      />
    </main>
  );
}

function StatCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number | string;
  tone: "amber" | "emerald" | "rose";
}) {
  const tones = {
    amber: "bg-amber-50 text-amber-800 border-amber-100",
    emerald: "bg-emerald-50 text-emerald-800 border-emerald-100",
    rose: "bg-rose-50 text-rose-800 border-rose-100",
  };

  return (
    <div className={`rounded-2xl border p-5 ${tones[tone]}`}>
      <p className="text-sm font-semibold opacity-80">{label}</p>
      <p className="mt-3 text-3xl font-bold tabular-nums">{value}</p>
    </div>
  );
}
