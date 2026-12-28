import type { Metadata } from "next";
import { and, eq, gt } from "drizzle-orm";
import { createHash } from "node:crypto";

import { db } from "@/db";
import { checkInVerifications, checkIns, events, registrations } from "@/db/schema";
import CheckInVerificationForm from "./verification-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Confirm event check-in | Credence",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type PageProps = {
  searchParams: Promise<{ token?: string; choice?: string }>;
};

export default async function CheckInVerificationPage({ searchParams }: PageProps) {
  const { token, choice } = await searchParams;

  if (!token || !/^[a-f0-9]{64}$/i.test(token)) {
    return <InvalidLinkPage />;
  }

  const tokenHash = createHash("sha256").update(token.toLowerCase()).digest("hex");
  const now = new Date();

  const [verification] = await db
    .select({
      attendeeName: registrations.attendeeName,
      eventTitle: events.title,
      checkedInAt: checkIns.checkedInAt,
    })
    .from(checkInVerifications)
    .innerJoin(checkIns, eq(checkInVerifications.checkInId, checkIns.id))
    .innerJoin(registrations, eq(checkIns.registrationId, registrations.id))
    .innerJoin(events, eq(checkIns.eventId, events.id))
    .where(
      and(
        eq(checkInVerifications.tokenHash, tokenHash),
        eq(checkInVerifications.response, "pending"),
        gt(checkInVerifications.expiresAt, now),
      ),
    )
    .limit(1);

  if (!verification) {
    return <InvalidLinkPage />;
  }

  const initialChoice = choice === "disputed" ? "disputed" : "confirmed";

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 text-slate-900">
      <div className="w-full max-w-xl">
        <p className="text-center text-sm font-bold tracking-widest text-violet-600">
          CREDENCE · PARTICIPANT CHECK-IN
        </p>
        <CheckInVerificationForm
          token={token}
          attendeeName={verification.attendeeName}
          eventTitle={verification.eventTitle}
          checkedInAt={verification.checkedInAt.toISOString()}
          initialChoice={initialChoice}
        />
      </div>
    </main>
  );
}

function InvalidLinkPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 text-slate-900">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <p className="text-sm font-bold tracking-widest text-violet-600">CREDENCE</p>
        <h1 className="mt-3 text-2xl font-bold">This confirmation link is unavailable</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          The link may have expired, already been used, or be invalid. Your recorded attendance has not been changed by opening this page.
        </p>
      </div>
    </main>
  );
}
