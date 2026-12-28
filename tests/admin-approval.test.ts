import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  canAccessOrganizerWorkspace,
  organizerApprovalMessage,
} from "../src/lib/organizer-approval.ts";

const read = (path: string) => readFile(path, "utf8");

test("only approved organizers can enter the organizer workspace", () => {
  assert.equal(canAccessOrganizerWorkspace("approved"), true);
  assert.equal(canAccessOrganizerWorkspace("pending"), false);
  assert.equal(canAccessOrganizerWorkspace("rejected"), false);
});

test("pending and rejected organizers receive distinct sign-in explanations", () => {
  assert.match(organizerApprovalMessage("pending") ?? "", /awaiting administrator approval/i);
  assert.match(organizerApprovalMessage("rejected") ?? "", /not approved/i);
  assert.equal(organizerApprovalMessage("approved"), null);
});

test("legacy organizers stay approved while future registrations default to pending", async () => {
  const migration = await read("drizzle/0016_organizer_approval_and_single_admin.sql");
  assert.match(migration, /SET approval_status = 'approved'\s+WHERE approval_status IS NULL/i);
  assert.match(migration, /ALTER COLUMN approval_status SET DEFAULT 'pending'/i);
  assert.match(migration, /ALTER COLUMN approval_status SET NOT NULL/i);
});

test("organizer registration assigns pending status and permits the administrator email", async () => {
  const route = await read("src/app/api/auth/register/route.ts");
  assert.match(route, /approvalStatus:\s*"pending"/);
  assert.doesNotMatch(route, /getConfiguredAdminEmail|reserved for administrator sign-in/i);
  assert.doesNotMatch(route, /isAdmin\s*:/i);
});

test("organizer sessions are rechecked against the approved database status", async () => {
  const auth = await read("src/lib/auth.ts");
  assert.match(auth, /eq\(organizers\.approvalStatus, "approved"\)/);
});

test("admin organizer API protects listing and review operations", async () => {
  const route = await read("src/app/api/admin/organizers/route.ts");
  assert.equal((route.match(/getCurrentAdmin\(\)/g) ?? []).length, 2);
  assert.match(route, /approvalStatus, "pending"/);
  assert.match(route, /decision: z\.enum\(\["approve", "reject"\]\)/);
});

test("administrator dashboard polls for new requests and announces them in-page", async () => {
  const dashboard = await read("src/app/admin/admin-dashboard.tsx");
  assert.match(dashboard, /setInterval[\s\S]*?30000/);
  assert.match(dashboard, /new organizer approval request has arrived/i);
  assert.match(dashboard, /role="status"\s+aria-live="polite"/);
});

test("administrator identity is server-configured with one fixed session row", async () => {
  const auth = await read("src/lib/admin-auth.ts");
  const route = await read("src/app/api/admin/login/route.ts");
  assert.match(auth, /CREDENCE_ADMIN_EMAIL|admin-config/);
  assert.match(auth, /ADMIN_SESSION_ID/);
  assert.match(route, /onConflictDoUpdate/);
  const migration = await read("drizzle/0016_organizer_approval_and_single_admin.sql");
  assert.match(migration, /CHECK \(id = '00000000-0000-4000-8000-000000000001'::uuid\)/i);
  assert.doesNotMatch(route, /sendEmail|Gmail|MailApp/i);
});

test("participant registration remains independent of administrator approval", async () => {
  const route = await read("src/app/api/public/events/[slug]/registrations/route.ts");
  assert.doesNotMatch(route, /getCurrentAdmin/);
  assert.match(route, /export async function POST/);
});
