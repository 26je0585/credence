import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { and, eq, gt } from "drizzle-orm";

import { db } from "@/db";
import { organizers, sessions } from "@/db/schema";

export const SESSION_COOKIE_NAME = "credence_session";
export const SESSION_DURATION_SECONDS = 60 * 60 * 24 * 7; // 7 days

export async function getCurrentOrganizer() {
  // Read the session token sent by the browser.
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  // No token, or a token in an unexpected format, means no login.
  if (!sessionToken || !/^[a-f0-9]{64}$/i.test(sessionToken)) {
    return null;
  }

  // Hash the token so we can compare it with the database.
  const tokenHash = createHash("sha256")
    .update(sessionToken)
    .digest("hex");

  // Find a matching session that has not expired.
  const result = await db
    .select({
      id: organizers.id,
      name: organizers.name,
      email: organizers.email,
    })
    .from(sessions)
    .innerJoin(organizers, eq(sessions.organizerId, organizers.id))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        gt(sessions.expiresAt, new Date()),
        eq(organizers.approvalStatus, "approved"),
      )
    )
    .limit(1);

  return result[0] ?? null;
}