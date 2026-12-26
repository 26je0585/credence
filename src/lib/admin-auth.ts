import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { and, eq, gt } from "drizzle-orm";

import { db } from "@/db";
import { adminSessions } from "@/db/schema";
import { getAdminCredentialConfig } from "@/lib/admin-config";

export const ADMIN_COOKIE_NAME = "credence_admin_session";
export const ADMIN_SESSION_DURATION_SECONDS = 60 * 60 * 8;
export const ADMIN_SESSION_ID = "00000000-0000-4000-8000-000000000001";

export function hashAdminSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function getAdminCredentialFingerprint(): string | null {
  const config = getAdminCredentialConfig();
  if (!config) return null;

  return createHash("sha256")
    .update(`${config.email}\u0000${config.passwordHash}`)
    .digest("hex");
}

export async function getCurrentAdmin() {
  const config = getAdminCredentialConfig();
  const fingerprint = getAdminCredentialFingerprint();

  if (!config || !fingerprint) return null;

  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;

  if (!token || !/^[a-f0-9]{64}$/i.test(token)) return null;

  const tokenHash = hashAdminSessionToken(token);
  const [session] = await db
    .select({ id: adminSessions.id })
    .from(adminSessions)
    .where(
      and(
        eq(adminSessions.id, ADMIN_SESSION_ID),
        eq(adminSessions.tokenHash, tokenHash),
        eq(adminSessions.credentialFingerprint, fingerprint),
        gt(adminSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);

  return session ? { email: config.email } : null;
}
