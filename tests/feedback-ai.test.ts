import assert from "node:assert/strict";
import test from "node:test";

import {
  buildProviderRequest, buildSavedReport, estimateTokens, FEEDBACK_TOKEN_BUDGET,
  FeedbackAiError, MAX_OUTPUT_TOKENS, prepareFeedback, requestFeedbackReport,
} from "../src/lib/feedback-ai.ts";

const good = {
  summary: "Attendees enjoyed the talks overall.",
  summaryFeedbackNumbers: [1, 2],
  overallSentiment: "positive",
  themes: [],
  strengths: [{ title: "Talks", detail: "Talks were clear.", feedbackNumbers: [1, 2] }],
  improvements: [{ title: "Fake", detail: "Unsupported point.", feedbackNumbers: [98, 99] }],
  actionItems: [],
};
const body = buildProviderRequest("test-model", "Demo", [[1, 5, "Great talks"]]);
const reply = (content: unknown, finish = "stop") =>
  new Response(JSON.stringify({ choices: [{ finish_reason: finish, message: { content } }] }));
const call = (response: Response) => requestFeedbackReport("key", body, async () => response);
const fails = (promise: Promise<unknown>, code: string) =>
  assert.rejects(promise, (error) => error instanceof FeedbackAiError && error.code === code);

test("request uses the chosen model, strict schema and token cap", async () => {
  let seen: { url: string; init?: RequestInit } | undefined;
  await requestFeedbackReport("secret", body, async (url, init) => {
    seen = { url: String(url), init };
    return reply(JSON.stringify(good));
  });
  assert.equal(seen?.url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal((seen?.init?.headers as Record<string, string>).Authorization, "Bearer secret");
  assert.equal(body.model, "test-model");
  assert.equal(body.max_completion_tokens, MAX_OUTPUT_TOKENS);
  assert.equal(body.response_format.json_schema.strict, true);
});

test("evidence is rebuilt from stored comments in the existing report format", async () => {
  const raw = await call(reply(JSON.stringify(good)));
  const { items } = prepareFeedback([
    { rating: 5, comment: "Great  talks" },
    { rating: 4, comment: "Clear speakers" },
    { rating: 3, comment: "Room was warm" },
  ]);
  const report = buildSavedReport(raw, new Map(items.map((i) => [i.feedbackNumber, i])));
  assert.deepEqual(Object.keys(report), ["summary", "summaryEvidence", "overallSentiment", "themes", "strengths", "improvements", "actionItems"]);
  assert.deepEqual(report.strengths[0].evidence[0], { feedbackNumber: 1, quote: "Great talks" });
  assert.equal(report.improvements.length, 0);
});

test("large sets stay inside the input budget, including non-Latin text", () => {
  for (const comment of ["x".repeat(1500), "\u0C15".repeat(1500)]) {
    const { payload } = prepareFeedback(Array.from({ length: 300 }, () => ({ rating: 4, comment })));
    assert.ok(estimateTokens(JSON.stringify(payload)) <= FEEDBACK_TOKEN_BUDGET);
    assert.ok(payload.length >= 3 && payload.length <= 100);
  }
});

test("bad output is rejected", async () => {
  await fails(call(reply("")), "empty");
  await fails(call(reply("{oops")), "invalid_json");
  await fails(call(reply('{"summary":"no"}')), "validation");
  await fails(call(reply("{", "length")), "truncated");
});

test("provider failures are classified", async () => {
  const cases: Array<[number, string, string, string?]> = [
    [401, "", "invalid_key"], [402, "", "quota"], [429, "", "rate_limit", "20"],
    [429, "", "quota", "3600"], [404, "model_not_found", "model_unavailable"],
    [400, "", "bad_request"], [400, "json_validate_failed", "invalid_json"],
    [413, "", "too_large"], [500, "", "server"],
  ];
  for (const [status, code, expected, retry] of cases) {
    await fails(call(new Response(JSON.stringify({ error: { code, message: "PRIVATE" } }), {
      status, headers: retry ? { "retry-after": retry } : {},
    })), expected);
  }
  await fails(requestFeedbackReport("key", body, async () => {
    throw new DOMException("late", "TimeoutError");
  }), "timeout");
});

test("prints request size estimate", () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ rating: (i % 5) + 1, comment: "The sessions were useful and well organised, but the venue was crowded and lunch started late." }));
  console.log("estimated input tokens (30 comments):", estimateTokens(JSON.stringify(buildProviderRequest("m", "Demo Event", prepareFeedback(rows).payload))));
});
