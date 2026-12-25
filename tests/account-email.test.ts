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
