import { logSafeError } from "@/lib/safe-logger";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { sessions } from "@/db/schema";
import { SESSION_COOKIE_NAME } from "@/lib/auth";

export async function POST() {
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  let response: NextResponse;

  try {
    // Remove this session from the database.
    if (sessionToken && /^[a-f0-9]{64}$/i.test(sessionToken)) {
      const tokenHash = createHash("sha256")
        .update(sessionToken)
        .digest("hex");

      await db
        .delete(sessions)
        .where(eq(sessions.tokenHash, tokenHash));
    }

    response = NextResponse.json({
      message: "Logged out successfully",
    });
  } catch (error) {
    logSafeError("Logout error", error);

    response = NextResponse.json(
      { message: "Logout failed. Please try again." },
      { status: 500 }
    );
  }

  // Clear the browser's session cookie.
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  return response;
}