import { logSafeError } from "@/lib/safe-logger";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { and, eq } from "drizzle-orm";

import { db } from "@/db";
import { adminSessions } from "@/db/schema";
import {
  ADMIN_COOKIE_NAME,
  ADMIN_SESSION_ID,
  hashAdminSessionToken,
} from "@/lib/admin-auth";

export async function POST() {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  const response = NextResponse.json(
    { message: "Administrator signed out." },
    { headers: { "Cache-Control": "no-store" } },
  );

  try {
    if (token && /^[a-f0-9]{64}$/i.test(token)) {
      await db
        .delete(adminSessions)
        .where(
          and(
            eq(adminSessions.id, ADMIN_SESSION_ID),
            eq(adminSessions.tokenHash, hashAdminSessionToken(token)),
          ),
        );
    }
  } catch (error) {
    logSafeError("Administrator logout error", error);
    return NextResponse.json(
      { message: "Could not complete administrator sign-out." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  response.cookies.set({
    name: ADMIN_COOKIE_NAME,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });

  return response;
}
