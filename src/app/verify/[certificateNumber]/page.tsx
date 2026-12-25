import Link from "next/link";
import { and, eq } from "drizzle-orm";

import { db } from "@/db";
import {
  certificates,
  checkIns,
  events,
  registrations,
} from "@/db/schema";

export const dynamic = "force-dynamic";

type VerificationPageProps = {
  params: Promise<{
    certificateNumber: string;
  }>;
};

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "long",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

export default async function CertificateVerificationPage({
  params,
}: VerificationPageProps) {
  const { certificateNumber } = await params;
  const normalizedNumber = certificateNumber.trim().toUpperCase();

  const hasValidFormat =
    /^CRD-[A-F0-9]{24}$/.test(normalizedNumber) ||
    /^CRD-[A-F0-9]{12}$/.test(normalizedNumber);

  const [certificate] = hasValidFormat
    ? await db
        .select({
          certificateNumber: certificates.certificateNumber,
          issuedAt: certificates.issuedAt,
          revokedAt: certificates.revokedAt,
          attendeeName: registrations.attendeeName,
          eventTitle: events.title,
          eventStartsAt: events.startsAt,
          venue: events.venue,
          eventStatus: events.status,
        })
        .from(certificates)
        .innerJoin(
          registrations,
          and(
            eq(registrations.id, certificates.registrationId),
            eq(registrations.eventId, certificates.eventId),
          ),
        )
        .innerJoin(
          events,
          eq(events.id, certificates.eventId),
        )
        .innerJoin(
          checkIns,
          and(
            eq(checkIns.registrationId, registrations.id),
            eq(checkIns.eventId, events.id),
          ),
        )
        .where(
          eq(certificates.certificateNumber, normalizedNumber),
        )
        .limit(1)
    : [];

  const isRevoked = Boolean(certificate?.revokedAt);

  const isVerified = Boolean(
    certificate &&
      certificate.eventStatus === "closed" &&
      !certificate.revokedAt,
  );

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12 text-slate-900">
      <section className="w-full max-w-2xl rounded-3xl border border-slate-200 bg-white p-7 shadow-sm sm:p-10">
        <Link
          href="/"
          className="text-2xl font-bold tracking-tight text-slate-950"
        >
          Credence<span className="text-blue-600">.</span>
        </Link>

        <p className="mt-8 text-sm font-bold tracking-[0.18em] text-violet-700">
          CERTIFICATE VERIFICATION
        </p>

        {isVerified && certificate ? (
          <>
            <div className="mt-5 flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-xl font-bold text-white">
                ✓
              </span>
              <div>
                <h1 className="text-xl font-bold text-emerald-950">
                  Certificate verified
                </h1>
                <p className="mt-1 text-sm text-emerald-800">
                  This certificate matches an authentic Credence record.
                </p>
              </div>
            </div>

            <div className="mt-7 rounded-2xl border border-slate-200 p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Awarded to
              </p>

              <h2 className="mt-2 break-words text-2xl font-bold text-slate-950">
                {certificate.attendeeName}
              </h2>

              <dl className="mt-6 grid gap-5 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Event
                  </dt>
                  <dd className="mt-1 font-semibold text-slate-900">
                    {certificate.eventTitle}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Event date
                  </dt>
                  <dd className="mt-1 font-semibold text-slate-900">
                    {formatDate(certificate.eventStartsAt)}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Venue
                  </dt>
                  <dd className="mt-1 font-semibold text-slate-900">
                    {certificate.venue || "Not specified"}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Date issued
                  </dt>
                  <dd className="mt-1 font-semibold text-slate-900">
                    {formatDate(certificate.issuedAt)}
                  </dd>
                </div>
              </dl>

              <div className="mt-6 border-t border-slate-200 pt-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Certificate ID
                </p>
                <p className="mt-1 break-all font-mono text-sm font-semibold text-slate-800">
                  {certificate.certificateNumber}
                </p>
              </div>
            </div>
          </>
        ) : isRevoked && certificate ? (
          <div className="mt-5 rounded-2xl border border-red-300 bg-red-50 p-5">
            <h1 className="text-xl font-bold text-red-950">
              Certificate revoked
            </h1>

            <p className="mt-2 text-sm leading-6 text-red-800">
              This certificate was previously issued but has since been
              revoked by the event organizer. It is no longer valid.
            </p>

            <p className="mt-4 break-all font-mono text-sm text-red-900">
              {certificate.certificateNumber}
            </p>
          </div>
        ) : (
          <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-5">
            <h1 className="text-xl font-bold text-red-950">
              Certificate not verified
            </h1>

            <p className="mt-2 text-sm leading-6 text-red-800">
              We could not find a matching certificate record. Check the
              certificate ID or contact the event organizer.
            </p>

            <p className="mt-4 break-all font-mono text-sm text-red-900">
              {normalizedNumber || "No certificate ID provided"}
            </p>
          </div>
        )}

        <p className="mt-7 text-center text-xs leading-5 text-slate-500">
          This page checks the certificate against Credence&apos;s stored
          event, attendance and certificate records. No participant email
          address is displayed.
        </p>

        <div className="mt-7 text-center">
          <Link
            href="/"
            className="text-sm font-semibold text-violet-700 hover:text-violet-900"
          >
            Return to Credence
          </Link>
        </div>
      </section>
    </main>
  );
}