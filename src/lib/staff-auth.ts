
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { and, eq, gt } from "drizzle-orm";

import { db } from "@/db";
import { staffAccounts, staffSessions } from "@/db/schema";

export const STAFF_SESSION_COOKIE_NAME = "credence_staff_session";

export const STAFF_SESSION_DURATION_SECONDS = 60 * 60 * 24 * 7;

export async function getCurrentStaff() {
  const cookieStore = await cookies();

  const sessionToken = cookieStore.get(
    STAFF_SESSION_COOKIE_NAME
  )?.value;

  if (!sessionToken || !/^[a-f0-9]{64}$/i.test(sessionToken)) {
    return null;
  }

  const tokenHash = createHash("sha256")
    .update(sessionToken)
    .digest("hex");

  const result = await db
    .select({
      id: staffAccounts.id,
      name: staffAccounts.name,
      email: staffAccounts.email,
    })
    .from(staffSessions)
    .innerJoin(
      staffAccounts,
      eq(staffSessions.staffAccountId, staffAccounts.id)
    )
    .where(
      and(
        eq(staffSessions.tokenHash, tokenHash),
        gt(staffSessions.expiresAt, new Date())
      )
    )
    .limit(1);

  return result[0] ?? null;
}
