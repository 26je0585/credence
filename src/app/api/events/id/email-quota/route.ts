import { logSafeError } from "@/lib/safe-logger";
import { NextResponse } from "next/server";

import { getCurrentOrganizer } from "@/lib/auth";
import { getDailyEmailQuota } from "@/lib/ticket-email";

export const runtime = "nodejs";

export async function GET() {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }

    const remainingRecipients = await getDailyEmailQuota();

    if (remainingRecipients === null) {
      return NextResponse.json(
        { error: "Email quota status is unavailable. Check the Gmail integration." },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json(
      { remainingRecipients },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    logSafeError("Email quota status error", error);
    return NextResponse.json(
      { error: "Unable to retrieve email quota status." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
