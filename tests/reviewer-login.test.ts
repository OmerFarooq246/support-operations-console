import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { POST as demoSession } from "../app/api/demo/session/route";
import { POST as reviewerLogin } from "../app/api/session/route";
import { hashReviewerPassword } from "../lib/server/reviewer-credentials";
import { readSession, requireSession } from "../lib/server/session";

function post(path: string, body: unknown) {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("reviewer credentials issue a reviewer session independently of demo access", async (t) => {
  const email = "reviewer@example.test";
  const password = randomBytes(24).toString("hex");
  const hash = await hashReviewerPassword(password);
  const environment = {
    SESSION_SECRET: randomBytes(32).toString("hex"),
    REVIEWER_EMAIL: email,
    REVIEWER_PASSWORD_HASH: hash,
    ENABLE_DEMO_SESSIONS: "false",
    ENABLE_DEMO_CUSTOMER_SESSIONS: "false",
  };
  for (const [key, value] of Object.entries(environment)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }

  const session = await reviewerLogin(post("/api/session", { email: email.toUpperCase(), password }));
  assert.equal(session.status, 200);
  const cookie = session.headers.get("Set-Cookie");
  assert.ok(cookie);
  assert.match(cookie, /^support_reviewer_session=/);
  assert.equal(requireSession(new Request("http://localhost", { headers: { Cookie: cookie } }), "reviewer"), email);

  const invalid = await Promise.all([
    reviewerLogin(post("/api/session", { email, password: "wrong password" })),
    reviewerLogin(post("/api/session", { email: "unknown@example.test", password })),
  ]);
  for (const response of invalid) {
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "invalid_credentials" });
    assert.equal(response.headers.has("Set-Cookie"), false);
  }

  process.env.ENABLE_DEMO_SESSIONS = "true";
  const disabledCustomerSession = await demoSession(post("/api/demo/session", {
    role: "customer", userId: "demo-customer-1",
  }));
  assert.equal(disabledCustomerSession.status, 404);
  process.env.ENABLE_DEMO_CUSTOMER_SESSIONS = "true";
  const oldReviewerLogin = await demoSession(post("/api/demo/session", { role: "reviewer", accessSecret: password }));
  assert.equal(oldReviewerLogin.status, 400);
  assert.equal(oldReviewerLogin.headers.has("Set-Cookie"), false);
});

test("the public reviewer is available only in demo mode without a configured reviewer", async (t) => {
  const requested = { email: "reviewer@email.com", password: "password" };
  for (const key of ["ENABLE_DEMO_SESSIONS", "REVIEWER_EMAIL", "REVIEWER_PASSWORD_HASH", "SESSION_SECRET"]) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  delete process.env.REVIEWER_EMAIL;
  delete process.env.REVIEWER_PASSWORD_HASH;
  process.env.ENABLE_DEMO_SESSIONS = "true";
  process.env.SESSION_SECRET = randomBytes(32).toString("hex");

  const invalid = await reviewerLogin(post("/api/session", { ...requested, password: "incorrect" }));
  assert.equal(invalid.status, 401);
  const valid = await reviewerLogin(post("/api/session", requested));
  assert.equal(valid.status, 200);
  const cookie = valid.headers.get("Set-Cookie");
  assert.equal(readSession(cookie, "reviewer")?.subject, "demo-reviewer");

  process.env.ENABLE_DEMO_SESSIONS = "false";
  assert.equal((await reviewerLogin(post("/api/session", requested))).status, 503);
  assert.equal(readSession(cookie, "reviewer"), null);

  process.env.ENABLE_DEMO_SESSIONS = "true";
  process.env.REVIEWER_EMAIL = "private@example.test";
  assert.equal((await reviewerLogin(post("/api/session", requested))).status, 503);
  assert.equal(readSession(cookie, "reviewer"), null);
});
