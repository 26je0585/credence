import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, gt } from "drizzle-orm";
import { createHash } from "node:crypto";
import { z } from "zod";

import { db } from "@/db";
import { checkInVerifications } from "@/db/schema";

export const runtime = "nodejs";

const responseSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/i),
  response: z.enum(["confirmed", "disputed"]),
});

export async function POST(request: NextRequest) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid response." }, { status: 400 });
    }

    const parsed = responseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid response link." }, { status: 400 });
    }

    const tokenHash = createHash("sha256")
      .update(parsed.data.token.toLowerCase())
      .digest("hex");
    const now = new Date();

    // One atomic update consumes the token and prevents duplicate responses
    // or duplicate dispute alerts. Attendance itself is never modified here.
    const [savedResponse] = await db
      .update(checkInVerifications)
      .set({
        response: parsed.data.response,
        respondedAt: now,
        tokenHash: null,
      })
      .where(
        and(
          eq(checkInVerifications.tokenHash, tokenHash),
          eq(checkInVerifications.response, "pending"),
          gt(checkInVerifications.expiresAt, now),
        ),
      )
      .returning({ id: checkInVerifications.id });

    if (!savedResponse) {
      return NextResponse.json(
        { error: "This link has expired or the response has already been recorded." },
        { status: 409 },
      );
    }

    return NextResponse.json(
      {
        success: true,
        response: parsed.data.response,
        message: parsed.data.response === "disputed"
          ? "Your report was recorded. Staff and the event organizer have been alerted. Your attendance remains unchanged while they review it."
          : "Thank you. Your check-in has been confirmed.",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    logSafeError("Participant check-in response error", error);
    return NextResponse.json(
      { error: "Unable to save your response. Please try again." },
      { status: 500 },
    );
  }
}
