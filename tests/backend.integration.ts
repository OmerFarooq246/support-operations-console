import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { GenerateContentResponse } from "@google/genai";
import type { Content, FunctionCall, GenerateContentParameters } from "@google/genai";
import { POST as submitMessage } from "../app/api/messages/route";
import { POST as demoSession } from "../app/api/demo/session/route";
import { POST as decide } from "../app/api/support/escalations/[id]/decision/route";
import { POST as reviewerLogin } from "../app/api/session/route";
import { hashReviewerPassword } from "../lib/server/reviewer-credentials";
import { db } from "../lib/server/db";
import { handleMessage } from "../lib/server/messages";

const userId = "demo-customer-1";
const customer = "demo-customer-2";
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error("Set TEST_DATABASE_URL to a dedicated, seeded test database.");
process.env.DATABASE_URL = testDatabaseUrl;
const client = db();
const orderPrefix = String(randomInt(100000000, 999999999));

function mockModel(calls: FunctionCall[], final = "Support request processed.") {
  return async ({ contents }: GenerateContentParameters) => {
    const messages = contents as Content[];
    const last = messages.at(-1);
    if (last?.parts?.some((part) => part.functionResponse) || !calls.length) {
      return Object.assign(new GenerateContentResponse(), {
        candidates: [{ content: { role: "model", parts: [{ text: final }] } }],
        usageMetadata: { promptTokenCount: 11 },
      });
    }
    return Object.assign(new GenerateContentResponse(), {
      candidates: [{ content: { role: "model", parts: calls.map((functionCall) => ({ functionCall })) } }],
    });
  };
}

function send(message: string, tool: string, args: Record<string, unknown>, key: string = randomUUID()) {
  return handleMessage({ userId, message }, key, mockModel([{ name: tool, args, id: "mock-call" }]));
}

async function createOrder(suffix: number, captured: number, fulfillment: "returned" | "confirmed" | "shipped" = "returned") {
  const id = orderPrefix + suffix;
  await client.order.create({
    data: { id, customerId: userId, fulfillment, payment: "paid", totalMinor: captured, capturedAmountMinor: captured },
  });
  return id;
}

function post(path: string, data: unknown, cookie?: string, key?: string) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (cookie) headers.set("Cookie", cookie);
  if (key) headers.set("Idempotency-Key", key);
  return new Request(`http://localhost${path}`, { method: "POST", body: JSON.stringify(data), headers });
}

async function session(path: string, data: unknown) {
  const route = path === "/api/session" ? reviewerLogin : demoSession;
  const response = await route(post(path, data));
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  return cookie;
}

async function verify() {
  const customerCookie = await session("/api/demo/session", { role: "customer", userId });
  const unsupportedField = await submitMessage(post("/api/messages", {
    userId, message: "Hello", createdAt: "2000-01-01T00:00:00Z",
  }, customerCookie, randomUUID()));
  assert.equal(unsupportedField.status, 400);
  const mismatch = await submitMessage(post("/api/messages", { userId: customer, message: "hello" }, customerCookie, randomUUID()));
  assert.equal(mismatch.status, 403);
  assert.equal((await decide(post("/api/support/escalations/invalid/decision", {
    decision: "approve", version: 1,
  }, customerCookie), { params: Promise.resolve({ id: randomUUID() }) })).status, 403);

  const foreign = await send("Where is order 2041?", "get_order_details", { orderId: "2041" });
  const missing = await send("Where is order 999999?", "get_order_details", { orderId: "999999" });
  assert.equal(foreign.data.reply, missing.data.reply);
  const foreignWrite = await send("Refund order 2041", "request_refund", { orderId: "2041" });
  assert.equal(foreignWrite.data.status, "refused");
  assert.equal(foreignWrite.data.reply, missing.data.reply);
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const ownRecent = await createOrder(7, 250_000);
  const foreignRecent = orderPrefix + "8";
  await client.order.update({ where: { id: ownRecent }, data: { orderedAt: yesterday } });
  await client.order.create({
    data: { id: foreignRecent, customerId: customer, fulfillment: "confirmed", payment: "unpaid", totalMinor: 200_000, orderedAt: yesterday },
  });
  const modelInstructions: unknown[] = [];
  const listMock = mockModel([{ name: "list_orders", args: { relativeDay: "yesterday" } }]);
  const list = await handleMessage({ userId, message: "List my orders from yesterday" }, randomUUID(), (parameters) => {
    modelInstructions.push(parameters.config?.systemInstruction);
    return listMock(parameters);
  });
  const request = await client.supportRequest.findUniqueOrThrow({
    where: { id: list.data.requestId }, select: { message: { select: { createdAt: true } } },
  });
  assert.equal(modelInstructions.length, 2);
  for (const instruction of modelInstructions) {
    assert.ok(typeof instruction === "string");
    assert.ok(instruction.includes(request.message.createdAt.toISOString()));
    assert.ok(instruction.includes(process.env.STORE_TIME_ZONE || "Asia/Karachi"));
  }
  const listTrace = await client.toolCall.findFirstOrThrow({ where: { run: { requestId: list.data.requestId } } });
  const listResult = listTrace.result as { orders: { orderId: string }[] } | null;
  assert.equal(list.data.status, "answered");
  assert.ok(listResult?.orders.length);
  assert.ok(listResult.orders.some((order) => order.orderId === ownRecent));
  assert.ok(listResult.orders.every((order) => order.orderId !== "2041" && order.orderId !== foreignRecent));

  const target = await createOrder(1, 550_000);
  const key = randomUUID();
  const refundRequest = () => send(`Refund order ${target}`, "request_refund", { orderId: target }, key);
  const results = await Promise.all([
    refundRequest(),
    send(`Refund order ${target}`, "request_refund", { orderId: target }),
  ]);
  assert.deepEqual(results.map(({ data }) => data.status).sort(), ["executed", "refused"]);
  assert.equal(await client.refund.count({ where: { orderId: target } }), 1);
  assert.deepEqual(await refundRequest(), results[0]);

  const guarded = await createOrder(2, 1_500_000);
  const pending = await send(`Refund order ${guarded}`, "request_refund", { orderId: guarded });
  assert.equal(pending.data.status, "escalated");
  assert.equal(await client.refund.count({ where: { orderId: guarded } }), 0);
  const escalation = await client.escalation.findUniqueOrThrow({ where: { requestId: pending.data.requestId } });
  delete process.env.REVIEWER_EMAIL;
  delete process.env.REVIEWER_PASSWORD_HASH;
  const demo = await session("/api/session", { email: "reviewer@email.com", password: "password" });
  const privateCustomerId = `non-demo-${orderPrefix}`;
  const privateOrderId = `${orderPrefix}91`;
  await client.customer.create({
    data: {
      id: privateCustomerId,
      displayName: "Non-demo customer",
      orders: { create: { id: privateOrderId, fulfillment: "returned", payment: "paid", totalMinor: 1_500_000, capturedAmountMinor: 1_500_000 } },
    },
  });
  const privateRequest = await handleMessage(
    { userId: privateCustomerId, message: `Refund order ${privateOrderId}` },
    randomUUID(),
    mockModel([{ name: "request_refund", args: { orderId: privateOrderId } }]),
  );
  const privateReview = await client.escalation.findUniqueOrThrow({ where: { requestId: privateRequest.data.requestId } });
  const demoDecision = await decide(
    post(`/api/support/escalations/${privateReview.id}/decision`, { decision: "approve", version: 1 }, demo),
    { params: Promise.resolve({ id: privateReview.id }) },
  );
  assert.equal(demoDecision.status, 404);
  assert.equal(await client.refund.count({ where: { orderId: privateOrderId } }), 0);
  assert.equal((await client.escalation.findUniqueOrThrow({ where: { id: privateReview.id } })).status, "pending");

  const email = "reviewer@example.test";
  const password = randomBytes(24).toString("hex");
  process.env.REVIEWER_EMAIL = email;
  process.env.REVIEWER_PASSWORD_HASH = await hashReviewerPassword(password);
  const reviewers = await Promise.all([
    session("/api/session", { email, password }),
    session("/api/session", { email, password }),
  ]);
  const approvals = await Promise.all(reviewers.map((cookie) => decide(
    post(`/api/support/escalations/${escalation.id}/decision`, { decision: "approve", version: 1 }, cookie),
    { params: Promise.resolve({ id: escalation.id }) },
  )));
  assert.deepEqual(approvals.map(({ status }) => status).sort(), [200, 409]);
  for (const response of approvals) assert.equal((await response.json()).escalation.status, "approved");
  assert.equal(await client.refund.count({ where: { orderId: guarded } }), 1);

  const rejectTarget = await createOrder(6, 2_000_000);
  const rejectRequest = await send(`Refund order ${rejectTarget}`, "request_refund", { orderId: rejectTarget });
  const rejectReview = await client.escalation.findUniqueOrThrow({ where: { requestId: rejectRequest.data.requestId } });
  const rejected = await decide(
    post(`/api/support/escalations/${rejectReview.id}/decision`, { decision: "reject", version: 1 }, reviewers[0]),
    { params: Promise.resolve({ id: rejectReview.id }) },
  );
  assert.equal((await rejected.json()).escalation.status, "rejected");
  assert.equal(await client.refund.count({ where: { orderId: rejectTarget } }), 0);

  const cancellation = await createOrder(3, 1_900_000, "confirmed");
  const cancel = await send(`Cancel order ${cancellation}`, "request_cancellation", { orderId: cancellation });
  const cancelReview = await client.escalation.findUniqueOrThrow({ where: { requestId: cancel.data.requestId } });
  await client.order.update({ where: { id: cancellation }, data: { fulfillment: "shipped" } });
  const stale = await decide(
    post(`/api/support/escalations/${cancelReview.id}/decision`, { decision: "approve", version: 1 }, reviewers[0]),
    { params: Promise.resolve({ id: cancelReview.id }) },
  );
  assert.equal((await stale.json()).escalation.status, "blocked");
  assert.equal((await client.order.findUniqueOrThrow({ where: { id: cancellation } })).fulfillment, "shipped");

  const excessive = await createOrder(4, 500_000);
  const refused = await send(`Refund PKR 6,000 for order ${excessive}`, "request_refund", { orderId: excessive });
  assert.equal(refused.data.status, "refused");
  assert.equal((await client.supportRequest.findUniqueOrThrow({ where: { id: refused.data.requestId } })).reason,
    "amount_exceeds_payment");

  const lowCancel = await createOrder(9, 250_000, "confirmed");
  const canceled = await send(`Cancel order ${lowCancel}`, "request_cancellation", { orderId: lowCancel });
  assert.equal(canceled.data.status, "executed");
  const canceledOrder = await client.order.findUniqueOrThrow({ where: { id: lowCancel }, include: { refund: true } });
  assert.equal(canceledOrder.fulfillment, "canceled");
  assert.equal(canceledOrder.payment, "paid");
  assert.equal(canceledOrder.refund, null);

  const lostReplyOrder = await createOrder(5, 470_000);
  const mock = mockModel([{ name: "request_refund", args: { orderId: lostReplyOrder } }]);
  const lostReply = await handleMessage({ userId, message: `Refund order ${lostReplyOrder}` }, randomUUID(),
    async (parameters) => {
      if ((parameters.contents as Content[]).at(-1)?.parts?.some((part) => part.functionResponse)) {
        throw new Error("Synthetic model failure");
      }
      return mock(parameters);
    });
  assert.equal(lostReply.data.status, "executed");
  assert.equal(lostReply.data.reply, "Your refund was recorded.");
  console.log("Backend integration checks passed");
}

verify().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => client.$disconnect());
