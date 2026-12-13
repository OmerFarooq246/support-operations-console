import type { ActionKind, Order } from "@/generated/prisma/client";

export const policyVersion = "2026-12-13";
export const reviewThreshold = 1_500_000;

const explanations: Record<string, string> = {
  order_unavailable: "I couldn’t find that order for your account. Please check the order number.",
  order_reference_required: "Which order should I use? Please provide one order number.",
  order_already_shipped: "This order has already shipped and can’t be canceled.",
  order_not_cancellable: "This order can’t be canceled in its current state.",
  order_not_refundable: "A refund is available after a paid order is canceled or returned.",
  payment_unpaid: "There is no payment to refund for this order.",
  payment_facts_missing: "We need to check the payment details before taking this action.",
  invalid_amount: "Please provide a valid positive refund amount.",
  amount_exceeds_payment: "The refund amount exceeds the payment received for this order.",
  partial_refund_unsupported: "This workflow supports a full refund. A partial refund requires manual follow-up.",
  already_refunded: "This order has already been refunded.",
  review_threshold: "Your request was sent to a reviewer. The action is pending approval.",
  cancellation_executed: "Your order was canceled. Any refund is handled separately.",
  refund_executed: "Your refund was recorded.",
  proposal_changed: "The order or payment details changed. This proposal needs a new review.",
};

export function explain(code: string) {
  return explanations[code] ?? "Your request needs follow-up from support.";
}

export function orderFacts(order: Order, refunded: boolean) {
  return {
    orderId: order.id,
    fulfillment: order.fulfillment,
    payment: order.payment,
    totalMinor: order.totalMinor,
    capturedAmountMinor: order.capturedAmountMinor,
    refunded,
    currency: "PKR",
  };
}

type Facts = ReturnType<typeof orderFacts>;
export type ActionOutcome = {
  action: ActionKind;
  status: "executed" | "escalated" | "refused" | "needs_follow_up";
  reason: string;
  risk: "low" | "review_required" | "ineligible" | "unknown";
  amountMinor: number | null;
  facts: Facts | null;
  policyVersion: string;
};

export function actionOutcome(
  action: ActionKind,
  status: ActionOutcome["status"],
  reason: string,
  facts: Facts | null = null,
  amountMinor: number | null = null,
): ActionOutcome {
  const risks = {
    executed: "low", escalated: "review_required", refused: "ineligible", needs_follow_up: "unknown",
  } as const;
  return { action, status, reason, facts, amountMinor, risk: risks[status], policyVersion };
}

export function evaluateAction(
  action: ActionKind,
  order: Order,
  refunded: boolean,
  requestedAmount?: number,
) {
  const facts = orderFacts(order, refunded);
  const refuse = (reason: string) => actionOutcome(action, "refused", reason, facts);
  const paymentUnknown = () => actionOutcome(action, "needs_follow_up", "payment_facts_missing", facts);
  const captured = order.capturedAmountMinor;

  if (action === "cancellation") {
    if (["shipped", "out_for_delivery", "delivered", "return_requested", "return_in_transit", "returned"]
      .includes(order.fulfillment)) return refuse("order_already_shipped");
    if (order.fulfillment !== "confirmed" && order.fulfillment !== "preparing") {
      return refuse("order_not_cancellable");
    }
    if (order.payment === "paid" && (captured === null || captured <= 0)) return paymentUnknown();
    if (order.payment === "unpaid" && captured !== null && captured !== 0) return paymentUnknown();
    return order.payment === "paid" && captured !== null && captured >= reviewThreshold
      ? actionOutcome(action, "escalated", "review_threshold", facts)
      : actionOutcome(action, "executed", "cancellation_executed", facts);
  }

  if (refunded) return refuse("already_refunded");
  if (order.payment === "unpaid") return refuse("payment_unpaid");
  if (captured === null || captured <= 0) return paymentUnknown();
  if (requestedAmount !== undefined) {
    if (!Number.isSafeInteger(requestedAmount) || requestedAmount <= 0) return refuse("invalid_amount");
    if (requestedAmount > captured) return refuse("amount_exceeds_payment");
    if (requestedAmount < captured) return refuse("partial_refund_unsupported");
  }
  if (order.fulfillment !== "canceled" && order.fulfillment !== "returned") {
    return refuse("order_not_refundable");
  }
  return captured >= reviewThreshold
    ? actionOutcome(action, "escalated", "review_threshold", facts, captured)
    : actionOutcome(action, "executed", "refund_executed", facts, captured);
}
