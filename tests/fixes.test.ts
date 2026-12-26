import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

import { splitTextIntoScriptRuns } from "../src/lib/certificate-text.ts";
import { checkInWindowError } from "../src/lib/check-in-window.ts";

test("certificate text accepts common punctuation and Indic joiners", () => {
  assert.doesNotThrow(() =>
    splitTextIntoScriptRuns("Founder\u2019s Day \u2013 \u201C2026\u201D\u2026"),
  );

  assert.equal(splitTextIntoScriptRuns("\u0C15\u0C4D\u200D\u0C37").length, 1);

  assert.throws(() => splitTextIntoScriptRuns("Party \u{1F389}"));
});

test("check-in is limited to the event window", () => {
  const start = new Date("2026-12-28T10:00:00Z");
  const end = new Date("2026-12-28T12:00:00Z");

  const at = (time: string) =>
    checkInWindowError(start, end, new Date(time));

  assert.match(at("2026-12-28T07:59:00Z")!, /opens/);
  assert.equal(at("2026-12-28T08:00:00Z"), null);
  assert.equal(at("2026-12-28T14:00:00Z"), null);
  assert.match(at("2026-12-28T14:01:00Z")!, /closed/);
});

test("ticket email escapes HTML but not the subject or plain text", async () => {
  const source = await readFile("google-apps-script/Code.gs", "utf8");
  const context: Record<string, unknown> = {};

  vm.createContext(context);
  vm.runInContext(source, context);

  const build = context.buildEmail as (
    type: string,
    payload: object,
  ) => {
    subject: string;
    textBody: string;
    htmlBody: string;
  };

  const email = build("participant_ticket", {
    eventTitle: "Founder's <Day>",
  });

  assert.ok(email.subject.endsWith("Founder's <Day>"));
  assert.ok(email.textBody.includes("Founder's <Day>"));
  assert.ok(email.htmlBody.includes("Founder&#39;s &lt;Day&gt;"));
  assert.ok(!email.htmlBody.includes("<Day>"));
});

test("Apps Script exposes remaining daily quota only after shared-secret validation", async () => {
  const source = await readFile("google-apps-script/Code.gs", "utf8");
  const remaining = 42;

  const context: Record<string, unknown> = {
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: () => "test-secret",
      }),
    },
    MailApp: {
      getRemainingDailyQuota: () => remaining,
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (text: string) => ({
        text,
        setMimeType() {
          return this;
        },
      }),
    },
  };

  vm.createContext(context);
  vm.runInContext(source, context);

  const doPost = context.doPost as (
    event: { postData: { contents: string } },
  ) => { text: string };

  const denied = doPost({
    postData: {
      contents: JSON.stringify({
        secret: "wrong",
        action: "quota_status",
      }),
    },
  });

  assert.equal(JSON.parse(denied.text).success, false);

  const allowed = doPost({
    postData: {
      contents: JSON.stringify({
        secret: "test-secret",
        action: "quota_status",
      }),
    },
  });

  assert.equal(JSON.parse(allowed.text).success, true);
  assert.equal(JSON.parse(allowed.text).remainingRecipients, 42);
});

test("Apps Script refuses email sending when the daily quota is exhausted", async () => {
  const source = await readFile("google-apps-script/Code.gs", "utf8");
  let sendCount = 0;

  const context: Record<string, unknown> = {
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: () => "test-secret",
      }),
    },
    MailApp: {
      getRemainingDailyQuota: () => 0,
      sendEmail: () => {
        sendCount += 1;
      },
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (text: string) => ({
        text,
        setMimeType() {
          return this;
        },
      }),
    },
  };

  vm.createContext(context);
  vm.runInContext(source, context);

  const doPost = context.doPost as (
    event: { postData: { contents: string } },
  ) => { text: string };

  const result = doPost({
    postData: {
      contents: JSON.stringify({
        secret: "test-secret",
        to: "person@example.com",
        eventTitle: "Test",
      }),
    },
  });

  const body = JSON.parse(result.text);

  assert.equal(body.success, false);
  assert.match(body.error, /quota/i);
  assert.equal(sendCount, 0);
});

test("event integrity migration enforces event date ordering", async () => {
  const sql = await readFile(
    "drizzle/0015_event_time_integrity_checks.sql",
    "utf8",
  );

  assert.match(sql, /events_end_after_start_check/);
  assert.match(sql, /ends_at > starts_at/);
  assert.match(sql, /events_registration_deadline_before_start_check/);
  assert.match(sql, /registration_deadline < starts_at/);
  assert.equal((sql.match(/NOT VALID;/g) || []).length, 2);
});

test("Apps Script sends through MailApp after checking daily quota", async () => {
  const source = await readFile("google-apps-script/Code.gs", "utf8");
  let sendCount = 0;
  let remaining = 8;

  const context: Record<string, unknown> = {
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: () => "test-secret",
      }),
    },
    MailApp: {
      getRemainingDailyQuota: () => remaining,
      sendEmail: () => {
        sendCount += 1;
        remaining -= 1;
      },
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (text: string) => ({
        text,
        setMimeType() {
          return this;
        },
      }),
    },
  };

  vm.createContext(context);
  vm.runInContext(source, context);

  const doPost = context.doPost as (
    event: { postData: { contents: string } },
  ) => { text: string };

  const result = doPost({
    postData: {
      contents: JSON.stringify({
        secret: "test-secret",
        to: "person@example.com",
        eventTitle: "Test",
      }),
    },
  });

  const body = JSON.parse(result.text);

  assert.equal(body.success, true);
  assert.equal(body.remainingRecipients, 7);
  assert.equal(sendCount, 1);
});