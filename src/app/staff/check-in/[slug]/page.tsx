
import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";

import { db } from "@/db";
import { checkInVerifications, checkIns, events, eventStaff, registrations } from "@/db/schema";
import { getCurrentStaff } from "@/lib/staff-auth";
import StaffCheckInPanel from "../../staff-check-in-panel";
import StaffLogoutButton from "../../staff-logout-button";
import StaffAutoRefresh from "../../auto-refresh";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ slug: string }>;
};

export default async function StaffEventCheckInPage({
  params,
}: PageProps) {
  const staff = await getCurrentStaff();

  if (!staff) {
    redirect("/staff/login");
  }

  const { slug } = await params;

  const [assignment] = await db
    .select({
      id: events.id,
      title: events.title,
      status: events.status,
      slug: events.slug,
    })
    .from(eventStaff)
    .innerJoin(events, eq(eventStaff.eventId, events.id))
    .where(
      and(
        eq(events.slug, slug),
        eq(eventStaff.staffAccountId, staff.id),
        eq(eventStaff.isActive, true)
      )
    )
    .limit(1);

  if (!assignment) {
    redirect("/staff");
  }

  const disputedCheckIns = await db
    .select({
      id: checkInVerifications.id,
      attendeeName: registrations.attendeeName,
      checkedInAt: checkIns.checkedInAt,
      respondedAt: checkInVerifications.respondedAt,
    })
    .from(checkInVerifications)
    .innerJoin(checkIns, eq(checkInVerifications.checkInId, checkIns.id))
    .innerJoin(eventStaff, eq(checkIns.staffMemberId, eventStaff.id))
    .innerJoin(registrations, eq(checkIns.registrationId, registrations.id))
    .where(
      and(
        eq(checkIns.eventId, assignment.id),
        eq(eventStaff.staffAccountId, staff.id),
        eq(checkInVerifications.response, "disputed"),
      ),
    )
    .orderBy(desc(checkInVerifications.respondedAt))
    .limit(10);

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-6">
      <StaffAutoRefresh />
      <div className="mx-auto max-w-3xl">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-5">
          <div>
            <p className="text-sm font-bold tracking-widest text-violet-600">
              CREDENCE · STAFF WORKSPACE
            </p>

            <p className="mt-2 text-sm text-slate-600">
              Signed in as {staff.name}
            </p>
          </div>

          <StaffLogoutButton />
        </header>

        <Link
          href="/staff"
          className="mt-6 inline-flex text-sm font-semibold text-violet-700 hover:text-violet-900"
        >
          ← Back to assigned events
        </Link>

        {disputedCheckIns.length > 0 && (
          <section className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-5" aria-labelledby="event-check-in-alerts">
            <h2 id="event-check-in-alerts" className="font-bold text-amber-950">
              Participant check-in alerts ({disputedCheckIns.length})
            </h2>
            <p className="mt-2 text-sm text-amber-900">
              A participant reported that a check-in processed through your account was not theirs. The attendance record remains unchanged while the organizer reviews it.
            </p>
            <div className="mt-3 space-y-2">
              {disputedCheckIns.map((item) => (
                <article key={item.id} className="rounded-lg border border-amber-200 bg-white p-3">
                  <p className="font-semibold text-slate-900">{item.attendeeName}</p>
                  <p className="mt-1 text-xs text-slate-600">Checked in: {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(item.checkedInAt)}</p>
                  {item.respondedAt && <p className="mt-1 text-xs font-medium text-amber-800">Reported: {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(item.respondedAt)}</p>}
                </article>
              ))}
            </div>
          </section>
        )}

        {assignment.status === "published" ? (
          <StaffCheckInPanel
            eventId={assignment.id}
            eventTitle={assignment.title}
          />
        ) : (
          <div className="mt-8 rounded-xl border border-amber-200 bg-amber-50 p-6">
            <h1 className="text-xl font-bold text-slate-900">
              Check-in unavailable
            </h1>

            <p className="mt-2 text-sm text-slate-700">
              This event is no longer published. Staff check-in is disabled.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
