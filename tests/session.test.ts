import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { ApiError } from "../lib/server/http";
import { expiredSessionCookie, requireSession, sessionCookie } from "../lib/server/session";

function request(cookie?: string) {
  return new Request("http://localhost/api/messages", { headers: cookie ? { Cookie: cookie } : undefined });
}

test("validates signed sessions and enforces their role", (t) => {
  const originalSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = randomBytes(32).toString("hex");
  t.after(() => {
    if (originalSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = originalSecret;
  });

  const cookie = sessionCookie("customer", "demo-customer-1");
  assert.match(cookie, /HttpOnly; SameSite=Strict; Path=\//);
  const token = cookie.split(";")[0];
  const reviewer = sessionCookie("reviewer", "reviewer@example.test").split(";")[0];
  const both = request(`${token}; ${reviewer}`);
  assert.equal(requireSession(both, "customer"), "demo-customer-1");
  assert.equal(requireSession(both, "reviewer"), "reviewer@example.test");
  assert.match(expiredSessionCookie("reviewer"), /^support_reviewer_session=;/);
  assert.match(expiredSessionCookie("reviewer"), /Max-Age=0/);
  assert.throws(() => requireSession(request(token.replace("customer", "reviewer")), "reviewer"), {
    message: "session_required",
  });
  assert.equal(requireSession(request(token), "customer"), "demo-customer-1");
  assert.throws(() => requireSession(request(token), "reviewer"), { name: "Error", message: "role_required" });
  assert.throws(() => requireSession(request(), "customer"), { name: "Error", message: "session_required" });

  const separator = token.lastIndexOf(".");
  const firstSignatureCharacter = token[separator + 1] === "a" ? "b" : "a";
  const tampered = token.slice(0, separator + 1) + firstSignatureCharacter + token.slice(separator + 2);
  assert.throws(() => requireSession(request(tampered), "customer"),
    (error) => error instanceof ApiError && error.status === 401);
});
