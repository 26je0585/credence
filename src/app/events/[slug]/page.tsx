
import Link from "next/link";
import { and, eq } from "drizzle-orm";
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
  }).format(value);
}

export default async function PublicEventPage({
  params,
}: PageProps) {
  const { slug } = await params;

  const [event] = await db
    .select()
    .from(events)
    .where(
      and(
        eq(events.slug, slug),
        eq(events.status, "published")
      )
    )
    .limit(1);

  if (!event) {
    notFound();
  }

  const now = new Date();

  const registrationOpen =
    event.registrationDeadline !== null &&
    event.startsAt !== null &&
    event.registrationDeadline > now &&
    event.startsAt > now;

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

          <span className="rounded-full bg-blue-50 px-4 py-2 text-xs font-bold tracking-wider text-blue-700">
            PUBLIC EVENT
          </span>
        </header>

        <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="bg-slate-950 px-6 py-10 text-white sm:px-10 sm:py-14">
            <p className="text-sm font-bold tracking-widest text-blue-300">
              YOU ARE INVITED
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
                registrationOpen
                  ? "bg-emerald-400/15 text-emerald-300"
                  : "bg-amber-400/15 text-amber-300"
              }`}
            >
              {registrationOpen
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

            <RegistrationForm
              slug={event.slug}
              registrationOpen={registrationOpen}
            />
          </div>
        </div>

        <footer className="mt-8 text-center text-sm text-slate-400">
          Powered by Credence · Event Check-In & Certificate Verification
        </footer>
      </div>
    </main>
  );
}
