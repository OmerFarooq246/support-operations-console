import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, verifyOrigin } from "../lib/server/http";

test("browser writes use the incoming host when Next normalizes the request URL", () => {
  const request = (origin?: string, host?: string) => new Request("https://localhost:3000/api/messages", {
    headers: {
      ...(origin ? { origin } : {}),
      ...(host ? { host } : {}),
    },
  });
  const publicHost = "support.example";
  assert.doesNotThrow(() => verifyOrigin(request(`https://${publicHost}`, publicHost)));
  assert.doesNotThrow(() => verifyOrigin(request("https://localhost:3000")));
  assert.doesNotThrow(() => verifyOrigin(request()));
  for (const origin of ["https://foreign.example", `http://${publicHost}`, "https://localhost:3000", "null"]) {
    assert.throws(() => verifyOrigin(request(origin, publicHost)), (error) =>
      error instanceof ApiError && error.status === 403 && error.code === "invalid_origin");
  }
});
