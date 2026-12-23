
import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";

import { db } from "@/db";
import { events, eventStaff } from "@/db/schema";
import { getCurrentStaff } from "@/lib/staff-auth";
import StaffLogoutButton from "./staff-logout-button";
import StaffAutoRefresh from "./auto-refresh";

export const dynamic = "force-dynamic";

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(value);
}

export default async function StaffDashboardPage() {
  const staff = await getCurrentStaff();

  if (!staff) {
    redirect("/staff/login");
  }

  const assignedEvents = await db
    .select({
      id: events.id,
      title: events.title,
      slug: events.slug,
      startsAt: events.startsAt,
      venue: events.venue,
      status: events.status,
    })
    .from(eventStaff)
    .innerJoin(events, eq(eventStaff.eventId, events.id))
    .where(
      and(
        eq(eventStaff.staffAccountId, staff.id),
        eq(eventStaff.isActive, true)
      )
    )
    .orderBy(desc(events.startsAt));

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-6">
      <StaffAutoRefresh />
      <div className="mx-auto max-w-4xl">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-6">
          <div>
            <p className="text-sm font-bold tracking-widest text-violet-600">
              CREDENCE · STAFF WORKSPACE
            </p>

            <h1 className="mt-2 text-3xl font-bold">
              Staff dashboard
            </h1>

            <p className="mt-2 text-sm text-slate-600">
              Welcome, {staff.name}.
            </p>

            <p className="mt-1 text-sm text-slate-500">
              {staff.email}
            </p>
          </div>

          <StaffLogoutButton />
        </header>

        <section className="mt-8">
          <h2 className="text-xl font-bold">
            Your assigned events
          </h2>

          <p className="mt-2 text-sm text-slate-600">
            You can check in participants only for events assigned to you.
          </p>

          {assignedEvents.length === 0 && (
            <div className="mt-5 rounded-xl border border-slate-200 bg-white p-6 text-center">
              <p className="font-semibold text-slate-800">
                No active event assignments
              </p>

              <p className="mt-2 text-sm text-slate-500">
                Ask the event organizer to assign you to an event.
              </p>
            </div>
          )}

          <div className="mt-5 space-y-4">
            {assignedEvents.map((event) => (
              <article
                key={event.id}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold">
                      {event.title}
                    </h3>

                    <p className="mt-2 text-sm text-slate-600">
                      {formatDate(event.startsAt)}
                    </p>

                    {event.venue && (
                      <p className="mt-1 text-sm text-slate-500">
                        {event.venue}
                      </p>
                    )}
                  </div>

                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${
                      event.status === "published"
                        ? "bg-emerald-50 text-emerald-700"
                        : event.status === "closed"
                          ? "bg-slate-100 text-slate-600"
                          : "bg-amber-50 text-amber-700"
                    }`}
                  >
                    {event.status}
                  </span>
                </div>

                {event.status === "published" ? (
                  <Link
                    href={`/staff/check-in/${encodeURIComponent(event.slug)}`}
                    className="mt-5 inline-flex rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-700"
                  >
                    Open event check-in
                  </Link>
                ) : (
                  <p className="mt-4 text-sm text-slate-500">
                    Check-in is unavailable because this event is not published.
                  </p>
                )}
              </article>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
