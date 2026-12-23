import { redirect } from "next/navigation";

import { getCurrentOrganizer } from "@/lib/auth";
import LogoutButton from "./logout-button";
import EventsDashboard from "./events-dashboard";
import EventFeedbackOverview from "./event-feedback-overview";

export default async function DashboardPage() {
  const organizer = await getCurrentOrganizer();

  if (!organizer) {
    redirect("/login");
  }

  return (
    <main className="min-h-screen bg-[#f8fafc] px-4 py-8 text-slate-900 sm:px-6">
      <div className="mx-auto max-w-7xl">
        <header className="flex flex-col justify-between gap-5 border-b border-slate-200 pb-7 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-bold tracking-widest text-blue-600">
              CREDENCE · ORGANIZER WORKSPACE
            </p>

            <h1 className="mt-2 text-3xl font-bold tracking-tight">
              Organizer Dashboard
            </h1>

            <p className="mt-2 text-slate-600">
              Manage your events from one place.
            </p>
          </div>

          <LogoutButton />
        </header>

        <section className="mt-7 rounded-2xl border border-blue-100 bg-blue-50 p-6">
          <h2 className="text-xl font-semibold">
            Welcome, {organizer.name}!
          </h2>

          <p className="mt-2 text-sm text-slate-600">
            Manage your events, registrations and attendance here.
          </p>
        </section>

        <EventsDashboard />

        <EventFeedbackOverview />
      </div>
    </main>
  );
}