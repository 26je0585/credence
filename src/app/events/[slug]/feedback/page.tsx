import Link from "next/link";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";

import { db } from "@/db";
import { events } from "@/db/schema";
import FeedbackForm from "./feedback-form";

export const dynamic = "force-dynamic";

type FeedbackPageProps = {
  params: Promise<{
    slug: string;
  }>;
};

export default async function EventFeedbackPage({
  params,
}: FeedbackPageProps) {
  const { slug } = await params;

  const [event] = await db
    .select({
      id: events.id,
      title: events.title,
      slug: events.slug,
      status: events.status,
    })
    .from(events)
    .where(eq(events.slug, slug))
    .limit(1);

  // Feedback is available only for existing, closed events.
  if (!event || event.status !== "closed") {
    notFound();
  }

  return (
    <main className="min-h-screen bg-[#f8fafc] px-4 py-10 text-slate-900 sm:px-6">
      <div className="mx-auto max-w-2xl">
        {/* Header */}
        <header className="mb-8 flex items-center justify-between">
          <Link
            href="/"
            className="text-2xl font-bold tracking-tight text-slate-900"
          >
            Credence<span className="text-blue-600">.</span>
          </Link>

          <span className="rounded-full bg-emerald-50 px-4 py-2 text-xs font-bold tracking-wider text-emerald-700">
            EVENT COMPLETED
          </span>
        </header>

        {/* Feedback card */}
        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          {/* Intro section */}
          <div className="bg-slate-950 px-6 py-9 text-white sm:px-9 sm:py-11">
            <p className="text-sm font-bold tracking-widest text-blue-300">
              YOUR EXPERIENCE MATTERS
            </p>

            <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
              Share your feedback
            </h1>

            <p className="mt-4 max-w-lg text-sm leading-7 text-slate-300">
              Thank you for being part of this event. Share your
              experience so the organizer can understand what went
              well and what could be improved in future events.
            </p>

            <div className="mt-7 rounded-xl border border-white/10 bg-white/5 p-4">
              <p className="text-xs font-semibold tracking-widest text-blue-300">
                EVENT NAME
              </p>

              <h2 className="mt-2 text-lg font-semibold text-white">
                {event.title}
              </h2>
            </div>
          </div>

          {/* Feedback form */}
          <div className="p-6 sm:p-9">
            <div className="mb-7">
              <h2 className="text-xl font-bold text-slate-900">
                Tell us about your experience
              </h2>

              <p className="mt-2 text-sm leading-6 text-slate-500">
                Your feedback is limited to registered participants
                who successfully checked in to this event.
              </p>
            </div>

            <FeedbackForm slug={event.slug} />
          </div>
        </section>

        {/* Footer */}
        <footer className="mt-8 text-center text-xs leading-6 text-slate-400">
          Your feedback helps organizers improve future events.
          <br />
          Powered by Credence.
        </footer>
      </div>
    </main>
  );
}