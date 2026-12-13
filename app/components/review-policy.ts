export const policyReasons = [
  {
    heading: "Escalations and reviewer decisions",
    entries: [
      { code: "review_threshold", summary: "The captured payment meets the review threshold.", detail: "An eligible refund or paid cancellation requires reviewer approval when the captured payment reaches the threshold." },
      { code: "reviewer_rejected", summary: "The reviewer declined the request.", detail: "The order and refund ledger stay as they were before the decision." },
      { code: "proposal_changed", summary: "The proposal needs a new review.", detail: "Approval was blocked because the refund amount, payment facts, or policy version no longer matched the saved proposal." },
      { code: "refund_executed", summary: "Refund recorded.", detail: "A full refund was recorded in the ledger for this order." },
      { code: "cancellation_executed", summary: "Order canceled.", detail: "The order was canceled. Any refund is handled separately." },
    ],
  },
  {
    heading: "Order and payment eligibility",
    entries: [
      { code: "order_unavailable", summary: "The linked order is unavailable.", detail: "The order could not be verified for this customer. Check the order reference." },
      { code: "order_already_shipped", summary: "The order has already shipped.", detail: "Orders that have shipped or progressed past shipment are ineligible for cancellation." },
      { code: "order_not_cancellable", summary: "The order can’t be canceled in its current state.", detail: "Only confirmed or preparing orders are eligible for cancellation." },
      { code: "order_not_refundable", summary: "A refund is available after a paid order is canceled or returned.", detail: "The current fulfillment status failed the refund eligibility check." },
      { code: "payment_unpaid", summary: "There is no payment to refund.", detail: "The order is recorded as unpaid." },
      { code: "payment_facts_missing", summary: "The payment details need verification.", detail: "The payment status and captured amount are missing or inconsistent. Verify them before proceeding." },
      { code: "already_refunded", summary: "The order has already been refunded.", detail: "The refund ledger already contains a refund for the order." },
      { code: "invalid_amount", summary: "The requested refund amount is invalid.", detail: "A specified amount must be a positive whole number of minor currency units." },
      { code: "amount_exceeds_payment", summary: "The refund amount exceeds the captured payment.", detail: "A refund is limited to the amount actually captured for the order." },
      { code: "partial_refund_unsupported", summary: "Partial refunds require manual follow-up.", detail: "This workflow supports a full refund of the captured payment." },
    ],
  },
  {
    heading: "Clarification and manual follow-up",
    entries: [
      { code: "order_reference_required", summary: "One verified order reference is required.", detail: "Ask the customer to identify a single order before running a refund or cancellation." },
      { code: "choose_one_order", summary: "Ask the customer to choose one order.", detail: "The workflow handles a single order action per customer message." },
      { code: "ambiguous_amount", summary: "Confirm a single refund amount.", detail: "The available amounts conflict. Ask the customer to clarify the amount." },
      { code: "damage_or_replacement", summary: "A damaged item or replacement request needs manual follow-up.", detail: "Support handles the damage claim or replacement outside the approval flow." },
      { code: "unsupported_support_action", summary: "This request needs manual follow-up.", detail: "Support handles the requested action outside the refund and cancellation flow." },
    ],
  },
];

export const reasonReference = new Map(policyReasons.flatMap(({ entries }) =>
  entries.map((entry) => [entry.code, entry] as const)));
