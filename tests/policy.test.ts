import assert from "node:assert/strict";
import { test } from "node:test";
import type { Order } from "../generated/prisma/client";
import { evaluateAction } from "../lib/server/policy";

function order(overrides: Partial<Order> = {}): Order {
  return {
    id: "1043",
    customerId: "demo-customer-1",
    fulfillment: "returned",
    payment: "paid",
    totalMinor: 500_000,
    capturedAmountMinor: 500_000,
    orderedAt: new Date("2026-12-12T00:00:00Z"),
    ...overrides,
  };
}

test("eligible cancellations execute below the threshold and escalate at it", () => {
  const unpaid = order({ fulfillment: "confirmed", payment: "unpaid", capturedAmountMinor: null });
  const preparing = order({ fulfillment: "preparing", capturedAmountMinor: 1_499_999 });
  const threshold = order({ fulfillment: "preparing", capturedAmountMinor: 1_500_000 });
  const high = order({ fulfillment: "confirmed", capturedAmountMinor: 1_500_001 });

  assert.equal(evaluateAction("cancellation", unpaid, false).status, "executed");
  assert.equal(evaluateAction("cancellation", preparing, false).status, "executed");
  assert.equal(evaluateAction("cancellation", threshold, false).status, "escalated");
  assert.equal(evaluateAction("cancellation", high, false).status, "escalated");
});

test("shipped, delivered, and returned orders cannot be canceled even when the amount would require approval", () => {
  for (const fulfillment of ["shipped", "out_for_delivery", "delivered", "returned"] as const) {
    const outcome = evaluateAction("cancellation", order({ fulfillment, capturedAmountMinor: 2_000_000 }), false);
    assert.equal(outcome.status, "refused", fulfillment);
    assert.equal(outcome.reason, "order_already_shipped", fulfillment);
  }
  const canceled = evaluateAction("cancellation", order({ fulfillment: "canceled" }), false);
  assert.equal(canceled.reason, "order_not_cancellable");
});

test("refunds use the captured amount and review starts at PKR 15,000", () => {
  const low = evaluateAction("refund", order({ fulfillment: "canceled", capturedAmountMinor: 1_499_999 }), false);
  const exact = evaluateAction("refund", order({ capturedAmountMinor: 1_500_000 }), false, 1_500_000);
  const high = evaluateAction("refund", order({ capturedAmountMinor: 1_500_001 }), false);

  assert.equal(low.amountMinor, 1_499_999);
  assert.equal(low.status, "executed");
  assert.equal(exact.amountMinor, 1_500_000);
  assert.equal(exact.status, "escalated");
  assert.equal(high.status, "escalated");
});

test("invalid, excessive, and partial refund amounts are refused", () => {
  for (const amount of [0, -1, 1.25, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
    const result = evaluateAction("refund", order(), false, amount);
    assert.equal(result.status, "refused", String(amount));
    assert.equal(result.reason, "invalid_amount", String(amount));
  }
  assert.equal(evaluateAction("refund", order(), false, 500_001).reason, "amount_exceeds_payment");
  assert.equal(evaluateAction("refund", order(), false, 499_999).reason, "partial_refund_unsupported");
});

test("existing refunds, unpaid orders, and ineligible fulfillment prevent refund execution", () => {
  assert.equal(evaluateAction("refund", order(), true).reason, "already_refunded");
  assert.equal(evaluateAction("refund", order({ payment: "unpaid", capturedAmountMinor: null }), false).reason, "payment_unpaid");
  assert.equal(evaluateAction("refund", order({ fulfillment: "delivered" }), false).reason, "order_not_refundable");
});

test("missing or contradictory payment facts require follow-up", () => {
  const refund = evaluateAction("refund", order({ capturedAmountMinor: null }), false);
  const cancel = evaluateAction("cancellation", order({ payment: "unpaid", fulfillment: "confirmed" }), false);

  for (const result of [refund, cancel]) {
    assert.equal(result.status, "needs_follow_up");
    assert.equal(result.reason, "payment_facts_missing");
  }
});
