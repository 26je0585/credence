import assert from "node:assert/strict";
import { register } from "node:module";
import test, { beforeEach, mock } from "node:test";
import { hash } from "bcryptjs";

register("./helpers/login-hooks.mjs", import.meta.url);

const PASSWORD = "correct-horse-battery";
const EMAIL = "person@example.com";
const passwordHash = await hash(PASSWORD, 4);
process.env.CREDENCE_ADMIN_EMAIL = EMAIL;
process.env.CREDENCE_ADMIN_PASSWORD_HASH = passwordHash;

const fakeDbPath: string = "./helpers/fake-db.mjs";
const { state } = await import(fakeDbPath);
const { NextRequest } = await import("next/server.js");

// Record requested delays without actually waiting.
const delays: number[] = [];
const realSetTimeout = globalThis.setTimeout;
mock.method(globalThis, "setTimeout", ((done: () => void, ms?: number) => {
  if (ms && ms >= 1000 && ms <= 4000) {
    delays.push(ms);
    return realSetTimeout(done, 0);
  }
  return realSetTimeout(done, ms);
}) as typeof setTimeout);

const routes = [
  { name: "administrator", path: "../src/app/api/admin/login/route.ts" },
  { name: "organizer", path: "../src/app/api/auth/login/route.ts" },
  { name: "staff", path: "../src/app/api/staff/login/route.ts" },
];

beforeEach(() => {
  const account = { id: "id-1", name: "Person", email: EMAIL, passwordHash, approvalStatus: "approved" };
  state.accounts = { organizers: { [EMAIL]: account }, staff_accounts: { [EMAIL]: account } };
  state.limits.clear();
  state.sessions.length = 0;
  state.failWith = null;
  delays.length = 0;
});

for (const route of routes) {
  const { POST } = await import(route.path);
  const signIn = (password: string, email = EMAIL, address = "203.0.113.10") =>
    POST(new NextRequest("https://credence.test/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": address },
      body: JSON.stringify({ email, password }),
    })) as Promise<Response>;

  test(`${route.name}: repeated correct sign-ins all succeed without delay`, async () => {
    for (let i = 0; i < 12; i += 1) assert.equal((await signIn(PASSWORD)).status, 200);
    assert.equal(state.limits.size, 0);
    assert.deepEqual(delays, []);
  });

  test(`${route.name}: failures are tracked and delayed, and the correct password still works`, async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 8; i += 1) statuses.push((await signIn("wrong-password")).status);
    assert.deepEqual(statuses, [401, 401, 401, 401, 401, 429, 429, 429]);
    assert.deepEqual(delays, [1000, 2000, 4000, 4000, 4000]);
    assert.ok([...state.limits.values()].some((row) => (row as { attempts: number }).attempts === 5));

    delays.length = 0;
    assert.equal((await signIn(PASSWORD)).status, 200);
    assert.deepEqual(delays, [4000]);

    delays.length = 0;
    assert.equal((await signIn(PASSWORD)).status, 200);
    assert.deepEqual(delays, []);
  });

  test(`${route.name}: failures from another address do not delay this one`, async () => {
    for (let i = 0; i < 6; i += 1) await signIn("wrong-password", EMAIL, "198.51.100.9");
    delays.length = 0;
    assert.equal((await signIn(PASSWORD)).status, 200);
    assert.deepEqual(delays, []);
  });

  test(`${route.name}: server errors do not log credential material`, async (t) => {
    const logged = t.mock.method(console, "error", () => {});
    state.failWith = new Error(`db failure ${EMAIL} ${PASSWORD} ${passwordHash}`);
    assert.equal((await signIn(PASSWORD)).status, 500);
    const output = JSON.stringify(logged.mock.calls.map((call) => call.arguments));
    assert.ok(logged.mock.callCount() > 0);
    for (const secret of [EMAIL, PASSWORD, passwordHash]) assert.ok(!output.includes(secret));
  });

  if (route.name === "administrator") {
    test("administrator: unrelated email attempts cannot delay or block the administrator", async () => {
      for (let i = 0; i < 45; i += 1) await signIn("wrong-password", `other${i}@example.com`);
      delays.length = 0;
      assert.equal((await signIn(PASSWORD)).status, 200);
      assert.deepEqual(delays, []);
    });
  }
}
