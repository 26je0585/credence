
import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";

import { db } from "@/db";
import { events, eventStaff } from "@/db/schema";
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
