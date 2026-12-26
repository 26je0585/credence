import { logSafeError } from "@/lib/safe-logger";

import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { staffSessions } from "@/db/schema";
import { STAFF_SESSION_COOKIE_NAME } from "@/lib/staff-auth";

export async function POST() {
  const cookieStore = await cookies();

  const sessionToken = cookieStore.get(
    STAFF_SESSION_COOKIE_NAME
  )?.value;

  let response: NextResponse;

  try {
    if (sessionToken && /^[a-f0-9]{64}$/i.test(sessionToken)) {
      const tokenHash = createHash("sha256")
        .update(sessionToken)
        .digest("hex");

      await db
        .delete(staffSessions)
        .where(eq(staffSessions.tokenHash, tokenHash));
    }

    response = NextResponse.json({
      message: "Staff logged out successfully.",
    });
  } catch (error) {
    logSafeError("Staff logout error", error);

    response = NextResponse.json(
      { message: "Logout failed. Please try again." },
      { status: 500 }
    );
  }

  response.cookies.set({
    name: STAFF_SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  return response;
}
