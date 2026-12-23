import Link from "next/link";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";

import { db } from "@/db";
import { events } from "@/db/schema";
import RegistrationForm from "./registration-form";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ slug: string }>;
};

function formatDate(value: Date | null) {
  if (!value) return "Not specified";

  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(value);
}

export default async function PublicEventPage({ params }: PageProps) {
  const { slug } = await params;

  const [event] = await db
    .select()
    .from(events)
    .where(eq(events.slug, slug))
    .limit(1);

  if (!event || event.status === "draft") {
    notFound();
  }

  const now = new Date();

  const registrationOpen =
    event.status === "published" &&
    event.registrationDeadline > now &&
    event.startsAt > now;

  const eventClosed = event.status === "closed";

  return (
    <main className="min-h-screen bg-[#f8fafc] px-4 py-10 text-slate-900 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <header className="mb-10 flex items-center justify-between">
          <Link
            href="/"
            className="text-2xl font-bold tracking-tight"
          >
            Credence<span className="text-blue-600">.</span>
          </Link>

          <span
            className={`rounded-full px-4 py-2 text-xs font-bold tracking-wider ${
              eventClosed
                ? "bg-emerald-50 text-emerald-700"
                : "bg-blue-50 text-blue-700"
            }`}
          >
            {eventClosed ? "EVENT COMPLETED" : "PUBLIC EVENT"}
          </span>
        </header>

        <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="bg-slate-950 px-6 py-10 text-white sm:px-10 sm:py-14">
            <p className="text-sm font-bold tracking-widest text-blue-300">
              {eventClosed ? "THANK YOU FOR PARTICIPATING" : "YOU ARE INVITED"}
            </p>

            <h1 className="mt-4 max-w-3xl text-3xl font-bold tracking-tight sm:text-5xl">
              {event.title}
            </h1>

            <p className="mt-5 max-w-2xl leading-7 text-slate-300">
              {event.description ||
                "Join us for this event. Complete the registration form to participate."}
            </p>

            <span
              className={`mt-7 inline-flex rounded-full px-4 py-2 text-xs font-bold ${
                eventClosed
                  ? "bg-emerald-400/15 text-emerald-300"
                  : registrationOpen
                    ? "bg-emerald-400/15 text-emerald-300"
                    : "bg-amber-400/15 text-amber-300"
              }`}
            >
              {eventClosed
                ? "EVENT CLOSED"
                : registrationOpen
                  ? "REGISTRATION OPEN"
                  : "REGISTRATION CLOSED"}
            </span>
          </div>

          <div className="grid gap-10 p-6 sm:p-10 lg:grid-cols-[1fr_1fr]">
            <section>
              <p className="text-sm font-bold tracking-widest text-blue-600">
                EVENT INFORMATION
              </p>

              <h2 className="mt-3 text-2xl font-bold">
                Event details
              </h2>

              <div className="mt-7 space-y-6">
                <div>
                  <p className="text-xs font-bold tracking-wider text-slate-400">
                    VENUE
                  </p>
                  <p className="mt-2 font-semibold text-slate-800">
                    {event.venue || "Venue to be announced"}
                  </p>
                </div>

                <div>
                  <p className="text-xs font-bold tracking-wider text-slate-400">
                    STARTS
                  </p>
                  <p className="mt-2 font-semibold text-slate-800">
                    {formatDate(event.startsAt)}
                  </p>
                </div>

                <div>
                  <p className="text-xs font-bold tracking-wider text-slate-400">
                    ENDS
                  </p>
                  <p className="mt-2 font-semibold text-slate-800">
                    {formatDate(event.endsAt)}
                  </p>
                </div>

                <div>
                  <p className="text-xs font-bold tracking-wider text-slate-400">
                    REGISTRATION DEADLINE
                  </p>
                  <p className="mt-2 font-semibold text-slate-800">
                    {formatDate(event.registrationDeadline)}
                  </p>
                </div>
              </div>
            </section>

            {eventClosed ? (
              <section className="flex flex-col justify-center rounded-2xl border border-blue-100 bg-blue-50/60 p-6 sm:p-8">
                <p className="text-sm font-bold tracking-widest text-blue-600">
                  SHARE YOUR EXPERIENCE
                </p>

                <h2 className="mt-3 text-2xl font-bold text-slate-900">
                  Help improve future events
                </h2>

                <p className="mt-3 text-sm leading-6 text-slate-600">
                  Attended this event? Submit your rating and feedback
                  using the ticket code from your registration email.
                </p>

                <Link
                  href={`/events/${encodeURIComponent(event.slug)}/feedback`}
                  className="mt-6 inline-flex items-center justify-center rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700"
                >
                  Submit event feedback
                </Link>

                <p className="mt-3 text-xs leading-5 text-slate-500">
                  Feedback is limited to registered participants who
                  successfully checked in.
                </p>
              </section>
            ) : (
              <RegistrationForm
                slug={event.slug}
                registrationOpen={registrationOpen}
              />
            )}
          </div>
        </div>

        <footer className="mt-8 text-center text-sm text-slate-400">
          Powered by Credence · Event Check-In & Certificate Platform
        </footer>
      </div>
    </main>
  );
}