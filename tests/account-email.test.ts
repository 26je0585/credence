import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";

import {
  isAccountEmailRoleConflict,
  isEventNotPublishedError,
} from "../src/lib/account-email.ts";

test("recognizes the account email role-conflict trigger", () => {
  assert.equal(
    isAccountEmailRoleConflict({
      message: "duplicate key",
      constraint: "account_email_registry_role_conflict",
    }),
    true,
  );
});

test("recognizes role-conflict errors nested by the Neon driver", () => {
  assert.equal(
    isAccountEmailRoleConflict({
      message: "Query failed",
      cause: { message: "CREDENCE_EMAIL_ROLE_CONFLICT" },
    }),
    true,
  );
});

test("does not label unrelated database errors as role conflicts", () => {
  assert.equal(
    isAccountEmailRoleConflict({ message: "connection timeout" }),
    false,
  );
});

test("recognizes the registration-after-close database guard", () => {
  assert.equal(
    isEventNotPublishedError({
      constraint: "registration_requires_published_event",
    }),
    true,
  );
});

test("recognizes the check-in-after-close database guard", () => {
  assert.equal(
    isEventNotPublishedError({
      cause: { message: "check_in_requires_published_event" },
    }),
    true,
  );
});

test("does not label unrelated errors as an event-state conflict", () => {
  assert.equal(
    isEventNotPublishedError({ message: "database unavailable" }),
    false,
  );
});
test("allows the configured administrator email to register as an organizer", async () => {
  const source = await readFile(
    new URL("../src/app/api/auth/register/route.ts", import.meta.url),
    "utf8",
  );

  assert.doesNotMatch(
    source,
    /getConfiguredAdminEmail|reserved for administrator sign-in/,
  );
  assert.match(source, /approvalStatus:\s*"pending"/);
});

test("allows an organizer email to be invited as event staff", async () => {
  const route = await readFile(
    new URL("../src/app/api/events/id/staff/route.ts", import.meta.url),
    "utf8",
  );
  const migration = await readFile(
    new URL("../drizzle/0017_allow_organizer_staff_dual_role.sql", import.meta.url),
    "utf8",
  );

  assert.doesNotMatch(
    route,
    /accountEmailRegistry|emailRole|belongs to an organizer account/,
  );
  assert.match(
    migration,
    /account_email_registry\.account_type IN \('organizer', 'staff'\)/,
  );
  assert.match(migration, /TG_TABLE_NAME = 'staff_invitations'/);
  assert.match(migration, /SELECT min\(account_type\)/);
});