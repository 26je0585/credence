import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";

import { splitTextIntoScriptRuns } from "../src/lib/certificate-text.ts";
import { checkInWindowError } from "../src/lib/check-in-window.ts";
import { createRateLimitKey } from "../src/lib/rate-limit-key.ts";
import { createSafeErrorLogEntry } from "../src/lib/safe-logger.ts";
import { getCertificateDisputeBlockReason } from "../src/lib/certificate-dispute-eligibility.ts";

test("certificate text accepts common punctuation and Indic joiners", () => {
  assert.doesNotThrow(() => splitTextIntoScriptRuns("Founder\u2019s Day \u2013 \u201C2026\u201D\u2026"));
  assert.equal(splitTextIntoScriptRuns("\u0C15\u0C4D\u200D\u0C37").length, 1);
  assert.throws(() => splitTextIntoScriptRuns("Party \u{1F389}"));
});

test("check-in is limited to the final event end time", () => {
  const start = new Date("2026-12-28T10:00:00Z");
  const end = new Date("2026-12-28T12:00:00Z");
  const at = (time: string) => checkInWindowError(start, end, new Date(time));

  assert.equal(at("2026-12-28T11:59:59Z"), null);
  assert.match(at("2026-12-28T12:00:00Z")!, /ends/);
  assert.match(at("2026-12-28T12:00:01Z")!, /ends/);
});

test("rate limits use independent account and client-address keys", () => {
  const requestFromFirstAddress = new Request("https://credence.test/login", {
    headers: { "x-forwarded-for": "203.0.113.10" },
  });
  const requestFromSecondAddress = new Request("https://credence.test/login", {
    headers: { "x-forwarded-for": "203.0.113.20" },
  });

  const accountKeyFromFirstAddress = createRateLimitKey(
    requestFromFirstAddress,
    "organizer-login",
    "Person@Example.com",
  );
  const accountKeyFromSecondAddress = createRateLimitKey(
    requestFromSecondAddress,
    "organizer-login",
    "person@example.com",
  );

  assert.equal(
    accountKeyFromFirstAddress,
    accountKeyFromSecondAddress,
    "the same account must share one counter across different IP addresses",
  );

  const addressKeyForFirstAccount = createRateLimitKey(
    requestFromFirstAddress,
    "organizer-login-address",
    "person@example.com",
  );
  const addressKeyForSecondAccount = createRateLimitKey(
    requestFromFirstAddress,
    "organizer-login-address",
    "another@example.com",
  );
  const addressKeyFromSecondAddress = createRateLimitKey(
    requestFromSecondAddress,
    "organizer-login-address",
    "person@example.com",
  );

  assert.equal(
    addressKeyForFirstAccount,
    addressKeyForSecondAccount,
    "the IP counter must be shared by accounts using the same address",
  );
  assert.notEqual(
    addressKeyForFirstAccount,
    addressKeyFromSecondAddress,
    "different IP addresses must have separate address counters",
  );
});

test("admin dashboard keeps the refresh indicator separate from initial loading", async () => {
  const dashboard = await readFile("src/app/admin/admin-dashboard.tsx", "utf8");

  assert.match(dashboard, /const \[refreshing, setRefreshing\] = useState\(false\)/);
  assert.match(dashboard, /async function refreshRequests\(\)/);
  assert.match(dashboard, /setRefreshing\(true\)[\s\S]*?await loadRequests\(\)[\s\S]*?setRefreshing\(false\)/);
  assert.match(dashboard, /disabled=\{loading \|\| refreshing\}/);
  assert.match(dashboard, /Refreshing\.\.\./);
});

test("release checklist includes organizer approval and the latest migration", async () => {
  const checklist = await readFile("docs/RELEASE-VERIFICATION.md", "utf8");

  assert.match(checklist, /migrations through `0018`/);
  assert.match(checklist, /0016_organizer_approval_and_single_admin\.sql/);
  assert.match(checklist, /0018_participant_checkin_verification\.sql/);
  assert.match(checklist, /existing organizer accounts remain approved/i);
  assert.match(checklist, /pending until the administrator approves/i);
});

test("ticket email preserves the separate template and safely escapes HTML", async () => {
  const source = await readFile("google-apps-script/Code.gs", "utf8");
  const sent: Array<Record<string, unknown>> = [];
  const context: Record<string, unknown> = {
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: () => "test-secret" }),
    },
    MailApp: {
      getRemainingDailyQuota: () => 10,
      sendEmail: (message: Record<string, unknown>) => { sent.push(message); },
    },
    Utilities: {
      base64Decode: () => new Uint8Array([1]),
      newBlob: (bytes: Uint8Array, contentType: string, name: string) => ({ bytes, contentType, name }),
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (text: string) => ({
        text,
        setMimeType() { return this; },
      }),
    },
  };
  vm.createContext(context);
  vm.runInContext(source, context);

  const doPost = context.doPost as (event: { postData: { contents: string } }) => { text: string };
  const response = doPost({ postData: { contents: JSON.stringify({
    secret: "test-secret",
    to: "person@example.com",
    attendeeName: "Test Person",
    eventTitle: "Founder's <Day>",
    eventDate: "December 28, 2026",
    venue: "Main Hall",
    ticketCode: "TICKET-123",
    qrBase64: "AQ==",
  }) } });

  assert.equal(JSON.parse(response.text).success, true);
  assert.equal(sent.length, 1);
  assert.ok(String(sent[0].subject).includes("Founder's <Day>"));
  assert.ok(String(sent[0].body).includes("Founder's <Day>"));
  assert.ok(String(sent[0].htmlBody).includes("Founder&#39;s &lt;Day&gt;"));
  assert.ok(!String(sent[0].htmlBody).includes("<Day>"));
});

test("Apps Script exposes remaining daily quota only after shared-secret validation", async () => {
  const source = await readFile("google-apps-script/Code.gs", "utf8");
  const remaining = 42;
  const context: Record<string, unknown> = {
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: () => "test-secret" }),
    },
    MailApp: { getRemainingDailyQuota: () => remaining },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (text: string) => ({
        text,
        setMimeType() { return this; },
      }),
    },
  };
  vm.createContext(context);
  vm.runInContext(source, context);

  const doPost = context.doPost as (event: { postData: { contents: string } }) => { text: string };
  const denied = doPost({ postData: { contents: JSON.stringify({ secret: "wrong", action: "quota_status" }) } });
  assert.equal(JSON.parse(denied.text).success, false);

  const allowed = doPost({ postData: { contents: JSON.stringify({ secret: "test-secret", action: "quota_status" }) } });
  assert.equal(JSON.parse(allowed.text).success, true);
  assert.equal(JSON.parse(allowed.text).remainingRecipients, 42);
});

test("Apps Script refuses email sending when the daily quota is exhausted", async () => {
  const source = await readFile("google-apps-script/Code.gs", "utf8");
  let sendCount = 0;
  const context: Record<string, unknown> = {
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: () => "test-secret" }),
    },
    MailApp: { getRemainingDailyQuota: () => 0, sendEmail: () => { sendCount += 1; } },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (text: string) => ({
        text,
        setMimeType() { return this; },
      }),
    },
  };
  vm.createContext(context);
  vm.runInContext(source, context);

  const doPost = context.doPost as (event: { postData: { contents: string } }) => { text: string };
  const result = doPost({ postData: { contents: JSON.stringify({ secret: "test-secret", to: "person@example.com", eventTitle: "Test" }) } });
  const body = JSON.parse(result.text);

  assert.equal(body.success, false);
  assert.match(body.error, /quota/i);
  assert.equal(sendCount, 0);
});

test("event integrity migration enforces event date ordering", async () => {
  const sql = await readFile("drizzle/0015_event_time_integrity_checks.sql", "utf8");
  assert.match(sql, /events_end_after_start_check/);
  assert.match(sql, /ends_at > starts_at/);
  assert.match(sql, /events_registration_deadline_before_start_check/);
  assert.match(sql, /registration_deadline < starts_at/);
  assert.equal((sql.match(/CHECK \([^;]+\) NOT VALID;/g) || []).length, 2);
});

test("Apps Script sends a valid participant ticket through MailApp after checking quota", async () => {
  const source = await readFile("google-apps-script/Code.gs", "utf8");
  let sendCount = 0;
  let remaining = 8;
  const context: Record<string, unknown> = {
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: () => "test-secret" }),
    },
    MailApp: {
      getRemainingDailyQuota: () => remaining,
      sendEmail: () => {
        sendCount += 1;
        remaining -= 1;
      },
    },
    Utilities: {
      base64Decode: () => new Uint8Array([1]),
      newBlob: (bytes: Uint8Array, contentType: string, name: string) => ({ bytes, contentType, name }),
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (text: string) => ({
        text,
        setMimeType() { return this; },
      }),
    },
  };
  vm.createContext(context);
  vm.runInContext(source, context);

  const doPost = context.doPost as (event: { postData: { contents: string } }) => { text: string };
  const result = doPost({ postData: { contents: JSON.stringify({
    secret: "test-secret",
    to: "person@example.com",
    attendeeName: "Test Person",
    eventTitle: "Test Event",
    eventDate: "December 28, 2026",
    venue: "Main Hall",
    ticketCode: "TICKET-123",
    qrBase64: "AQ==",
  }) } });
  const body = JSON.parse(result.text);

  assert.equal(body.success, true);
  assert.equal(remaining, 7);
  assert.equal(sendCount, 1);
});

test("failed-login counters are scoped to account and address", () => {
  const firstAddress = new Request("https://credence.test/login", {
    headers: { "x-forwarded-for": "203.0.113.10" },
  });
  const secondAddress = new Request("https://credence.test/login", {
    headers: { "x-forwarded-for": "203.0.113.20" },
  });

  const firstAccountKey = createRateLimitKey(firstAddress, "admin-login-failure", "admin@example.com");
  const sameAccountSameAddress = createRateLimitKey(firstAddress, "admin-login-failure", "ADMIN@example.com");
  const sameAccountOtherAddress = createRateLimitKey(secondAddress, "admin-login-failure", "admin@example.com");
  const otherAccountSameAddress = createRateLimitKey(firstAddress, "admin-login-failure", "other@example.com");

  assert.equal(firstAccountKey, sameAccountSameAddress);
  assert.notEqual(firstAccountKey, sameAccountOtherAddress);
  assert.notEqual(firstAccountKey, otherAccountSameAddress);

  const firstIpKey = createRateLimitKey(firstAddress, "admin-login-failure-address", "admin@example.com");
  const otherAccountSameIpKey = createRateLimitKey(firstAddress, "admin-login-failure-address", "other@example.com");
  const secondIpKey = createRateLimitKey(secondAddress, "admin-login-failure-address", "admin@example.com");
  assert.equal(firstIpKey, otherAccountSameIpKey);
  assert.notEqual(firstIpKey, secondIpKey);
});

test("safe error log entries exclude exception messages and stacks", () => {
  const error = new Error("email=private@example.com passwordHash=secret sessionToken=secret");
  error.stack = "stack with private@example.com and secret values";
  const entry = createSafeErrorLogEntry("Administrator login error", error, "test-correlation-id");

  assert.deepEqual(entry, {
    context: "Administrator login error",
    correlationId: "test-correlation-id",
    errorType: "Error",
  });
  assert.doesNotMatch(JSON.stringify(entry), /private@example\.com|passwordHash|sessionToken|secret/);
});

test("all login routes count failed attempts only", async () => {
  const loginFiles = [
    "src/app/api/admin/login/route.ts",
    "src/app/api/auth/login/route.ts",
    "src/app/api/staff/login/route.ts",
  ];
  for (const path of loginFiles) {
    const source = await readFile(path, "utf8");
    assert.match(source, /checkFailedLoginRateLimit/);
    assert.match(source, /recordFailedLoginAttempt/);
    assert.match(source, /clearFailedLoginAttempts/);
    assert.doesNotMatch(source, /consumeRateLimit|clearRateLimit/);
    const authCheckStart = path.includes("/api/admin/")
      ? source.indexOf("const passwordMatches")
      : path.includes("/api/staff/")
        ? Math.max(source.indexOf("const [staff]"), source.indexOf("const result"))
        : source.indexOf("const result");
    const loginLimitCalls = [...source.matchAll(/const loginLimit = await checkFailedLoginRateLimit/g)]
      .map((match) => match.index ?? -1);
    assert.ok(authCheckStart >= 0);
    assert.ok(loginLimitCalls.length >= 1);
    assert.ok(loginLimitCalls.every((position) => position > authCheckStart),
      "rate-limit database reads must happen only after credentials have failed");
    assert.doesNotMatch(source.slice(0, authCheckStart), /const (?:loginLimit|failedAttempt) = await (?:checkFailedLoginRateLimit|recordFailedLoginAttempt)/);
  }
});

async function collectTestSourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return collectTestSourceFiles(path);
    return /\.(?:ts|tsx|js|jsx)$/.test(entry.name) ? [path] : [];
  }));
  return nested.flat();
}

test("server TypeScript code does not log raw caught exceptions", async () => {
  const sourceFiles = await collectTestSourceFiles("src");
  const rawExceptionLog = /console\.error\(\s*["'][^"']+["']\s*,\s*(?:error|outcome)\s*\)/;
  for (const path of sourceFiles) {
    const source = await readFile(path, "utf8");
    assert.doesNotMatch(source, rawExceptionLog, path + " must not log raw exception or outcome objects");
  }

  const emailScript = await readFile("google-apps-script/Code.gs", "utf8");
  assert.doesNotMatch(emailScript, /console\.error\([^;]*,\s*error\s*\)/);
});


test("destructive dashboard actions use Credence confirmation dialogs", async () => {
  const paths = [
    "src/app/admin/admin-dashboard.tsx",
    "src/app/dashboard/event-staff-panel.tsx",
    "src/app/dashboard/event-participants-panel.tsx",
  ];

  for (const path of paths) {
    const source = await readFile(path, "utf8");
    assert.match(source, /<ConfirmationDialog/, path + " must render the Credence confirmation dialog");
    assert.doesNotMatch(source, /window\.confirm\s*\(/, path + " must not use native browser confirmation popups");
  }
});
test("published events support safe end-time extension and scheduled closure", async () => {
  const extendRoute = await readFile("src/app/api/events/id/extend/route.ts", "utf8");
  const closeRoute = await readFile("src/app/api/cron/close-ended-events/route.ts", "utf8");
  const dashboard = await readFile("src/app/dashboard/events-dashboard.tsx", "utf8");
  const schedule = JSON.parse(await readFile("vercel.json", "utf8"));

  assert.match(extendRoute, /eq\(events\.status, "published"\)/);
  assert.match(extendRoute, /gt\(events\.endsAt, now\)/);
  assert.match(extendRoute, /newEnd <= event\.endsAt/);
  assert.match(closeRoute, /authorization.*Bearer/);
  assert.match(closeRoute, /lte\(events\.endsAt, now\)/);
  assert.match(closeRoute, /update\(eventStaff\)/);
  assert.match(closeRoute, /update\(staffInvitations\)/);
  assert.match(dashboard, /Extend event/);
  assert.match(dashboard, /Close event/);
  assert.equal(schedule.schedules["close-ended-events"].schedule, "*/15 * * * *");
});

test("certificate delivery email includes the feedback URL in the email body", async () => {
  const source = await readFile("google-apps-script/Code.gs", "utf8");
  const sent: Array<Record<string, unknown>> = [];
  const context: Record<string, unknown> = {
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: () => "test-secret" }),
    },
    MailApp: {
      getRemainingDailyQuota: () => 10,
      sendEmail: (message: Record<string, unknown>) => { sent.push(message); },
    },
    Utilities: {
      base64Decode: () => new Uint8Array([1]),
      newBlob: (bytes: Uint8Array, contentType: string, name: string) => ({ bytes, contentType, name }),
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (text: string) => ({
        text,
        setMimeType() { return this; },
      }),
    },
  };
  vm.createContext(context);
  vm.runInContext(source, context);

  const doPost = context.doPost as (event: { postData: { contents: string } }) => { text: string };
  const feedbackUrl = "https://credence-psi.vercel.app/events/sample-event/feedback";
  const result = doPost({ postData: { contents: JSON.stringify({
    secret: "test-secret",
    emailType: "certificate_delivery",
    to: "person@example.com",
    attendeeName: "Test Person",
    eventTitle: "College Tech Fest",
    eventDate: "December 28, 2026",
    venue: "Main Hall",
    certificateNumber: "CRD-123",
    pdfBase64: "AQ==",
    feedbackUrl,
  }) } });

  assert.equal(JSON.parse(result.text).success, true);
  assert.equal(sent.length, 1);
  assert.ok(String(sent[0].body).includes(feedbackUrl));
  assert.ok(String(sent[0].body).includes("ticket code from your original Credence ticket email"));
  assert.ok(String(sent[0].htmlBody).includes("href=\"" + feedbackUrl + "\""));
  assert.ok(String(sent[0].htmlBody).includes("Share feedback"));
  assert.equal((sent[0].attachments as unknown[]).length, 1);
});

test(
  "feedback requires AI processing and removes the organizer feedback-page action",
  async () => {
    const form = await readFile(
      "src/app/events/[slug]/feedback/feedback-form.tsx",
      "utf8",
    );
    const submissionRoute = await readFile(
      "src/app/api/public/events/[slug]/feedback/route.ts",
      "utf8",
    );
    const organizerOverview = await readFile(
      "src/app/dashboard/event-feedback-overview.tsx",
      "utf8",
    );
    const analysisRoute = await readFile(
      "src/app/api/events/id/feedback-analysis/route.ts",
      "utf8",
    );

    assert.doesNotMatch(form, /type="checkbox"/);
    assert.doesNotMatch(form, /aiAnalysisConsent/);
    assert.match(form, /AI processing notice/);
    assert.match(form, /processed by\s+Groq/);
    assert.match(form, /name and email address are not sent to Groq/);

    assert.match(submissionRoute, /aiAnalysisConsent:\s*true/);
    assert.doesNotMatch(submissionRoute, /parsed\.data\.aiAnalysisConsent/);

    assert.doesNotMatch(organizerOverview, /Open feedback page/);
    assert.doesNotMatch(organizerOverview, /import Link from "next\/link"/);
    assert.match(organizerOverview, /Generate AI insights/);

    assert.match(analysisRoute, /At least 3 eligible feedback responses are required/);
    assert.match(analysisRoute, /eq\(eventFeedback\.aiAnalysisConsent, true\)/);
  },
);


test("participant check-in verification uses explicit one-time POST responses", async () => {
  const route = await readFile("src/app/api/public/check-in-verification/route.ts", "utf8");
  const page = await readFile("src/app/check-in/verify/page.tsx", "utf8");
  const form = await readFile("src/app/check-in/verify/verification-form.tsx", "utf8");

  assert.match(route, /export async function POST/);
  assert.match(route, /eq\(checkInVerifications\.response, "pending"\)/);
  assert.match(route, /tokenHash: null/);
  assert.doesNotMatch(route, /checkIns\.delete|delete\(checkIns\)|certificates\.delete/);
  assert.match(page, /export const dynamic = "force-dynamic"/);
  assert.match(page, /gt\(checkInVerifications\.expiresAt, now\)/);
  assert.match(form, /Confirm my response/);
  assert.match(form, /Not responding leaves attendance unchanged/);
});

test("check-in email contains two escaped participant confirmation links", async () => {
  const source = await readFile("google-apps-script/Code.gs", "utf8");
  assert.match(source, /safeConfirmationUrl = escapeHtml\(confirmationUrl\)/);
  assert.match(source, /safeDisputeUrl = escapeHtml\(disputeUrl\)/);
  assert.match(source, /Yes, it was me/);
  assert.match(source, /No, it wasn't me/);
  assert.match(source, /If you do not respond, your attendance remains recorded as accepted/);
});

test("organizer and responsible staff dashboards surface participant disputes", async () => {
  const organizerApi = await readFile("src/app/api/events/id/check-in-disputes/route.ts", "utf8");
  const staffPage = await readFile("src/app/staff/page.tsx", "utf8");
  const participants = await readFile("src/app/dashboard/event-participants-panel.tsx", "utf8");
  assert.match(organizerApi, /eq\(checkInVerifications\.response, "disputed"\)/);
  assert.match(staffPage, /eq\(eventStaff\.staffAccountId, staff\.id\)/);
  assert.match(staffPage, /Participant check-in alerts/);
  assert.match(participants, /Participant check-in alerts/);
  assert.match(participants, /Participant disputed/);
});

test("ticket status keeps Active and Revoked without redundant technical copy", async () => {
  const source = await readFile("src/app/dashboard/event-participants-panel.tsx", "utf8");
  assert.match(source, /revoked \? "Revoked" : "Active"/);
  assert.doesNotMatch(source, /TICKET STATUS|Ticket management is disabled after check-in|The original QR credential and its database hash/);
});

test("Extend Event opens its form with smooth scrolling", async () => {
  const source = await readFile("src/app/dashboard/events-dashboard.tsx", "utf8");
  assert.match(source, /extensionFormRef\.current\?\.scrollIntoView/);
  assert.match(source, /behavior: "smooth"/);
});

test("Apps Script sends one check-in verification email with both explicit response buttons", async () => {
  const source = await readFile("google-apps-script/Code.gs", "utf8");
  const sent: Array<Record<string, unknown>> = [];
  const context: Record<string, unknown> = {
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: () => "test-secret" }),
    },
    MailApp: {
      getRemainingDailyQuota: () => 10,
      sendEmail: (message: Record<string, unknown>) => { sent.push(message); },
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (text: string) => ({
        text,
        setMimeType() { return this; },
      }),
    },
  };
  vm.createContext(context);
  vm.runInContext(source, context);

  const token = "a".repeat(64);
  const confirmationUrl = `https://credence-psi.vercel.app/check-in/verify?token=${token}&choice=confirmed`;
  const disputeUrl = `https://credence-psi.vercel.app/check-in/verify?token=${token}&choice=disputed`;
  const doPost = context.doPost as (event: { postData: { contents: string } }) => { text: string };
  const result = doPost({ postData: { contents: JSON.stringify({
    secret: "test-secret",
    emailType: "checkin_confirmation",
    to: "person@example.com",
    attendeeName: "Test Person",
    eventTitle: "Founder's Day",
    eventDate: "December 28, 2026",
    venue: "Main Hall",
    checkInTime: "December 28, 2026, 10:00 AM",
    confirmationUrl,
    disputeUrl,
  }) } });

  assert.equal(JSON.parse(result.text).success, true);
  assert.equal(sent.length, 1);
  assert.match(String(sent[0].htmlBody), /Yes, it was me/);
  assert.match(String(sent[0].htmlBody), /No, it wasn't me/);
  assert.match(String(sent[0].htmlBody), /&amp;choice=confirmed/);
  assert.match(String(sent[0].htmlBody), /&amp;choice=disputed/);

  const invalid = doPost({ postData: { contents: JSON.stringify({
    secret: "test-secret",
    emailType: "checkin_confirmation",
    to: "person@example.com",
    attendeeName: "Test Person",
    eventTitle: "Founder's Day",
    checkInTime: "10:00 AM",
    confirmationUrl: "https://evil.example/collect?token=" + token,
    disputeUrl,
  }) } });
  assert.equal(JSON.parse(invalid.text).success, false);
  assert.equal(sent.length, 1, "invalid response links must not send another email");
});

test("verification migration stores token hashes and constrains the one-time response state", async () => {
  const migration = await readFile("drizzle/0018_participant_checkin_verification.sql", "utf8");
  const schema = await readFile("src/db/schema.ts", "utf8");
  assert.match(migration, /CREATE TABLE "check_in_verifications"/);
  assert.match(migration, /UNIQUE \("check_in_id"\)/);
  assert.match(migration, /response[\s\S]*IN \('pending', 'confirmed', 'disputed'\)/);
  assert.match(schema, /tokenHash: varchar\("token_hash", \{ length: 64 \}\)/);
  assert.match(schema, /check_in_verifications_state_check/);
});


test("disputed check-ins block certificate issuance until organizer clearance", () => {
  assert.equal(getCertificateDisputeBlockReason(null, null), null);
  assert.equal(getCertificateDisputeBlockReason("confirmed", null), null);
  assert.equal(getCertificateDisputeBlockReason("pending", null), null);
  assert.equal(getCertificateDisputeBlockReason("disputed", null), "review-required");
  assert.equal(getCertificateDisputeBlockReason("disputed", "invalid"), "invalid");
  assert.equal(getCertificateDisputeBlockReason("disputed", "cleared"), null);
});

test("certificate API and organizer dashboard enforce dispute review", async () => {
  const certificateApi = await readFile("src/app/api/events/id/certificates/route.ts", "utf8");
  const resolveApi = await readFile("src/app/api/events/id/check-in-disputes/resolve/route.ts", "utf8");
  const participantPanel = await readFile("src/app/dashboard/event-participants-panel.tsx", "utf8");
  const migration = await readFile("drizzle/0019_checkin_dispute_review.sql", "utf8");

  assert.match(certificateApi, /getCertificateDisputeBlockReason/);
  assert.match(certificateApi, /status: 409/);
  assert.match(resolveApi, /getCurrentOrganizer/);
  assert.match(resolveApi, /disputeResolvedBy: organizer\.id/);
  assert.match(resolveApi, /resolution === "invalid"/);
  assert.match(resolveApi, /certificates/);
  assert.match(participantPanel, /Clear dispute and allow certificate/);
  assert.match(participantPanel, /Mark check-in invalid/);
  assert.match(migration, /certificates_disputed_checkin_guard/);
});
