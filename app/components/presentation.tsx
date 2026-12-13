import type { ReactNode } from "react";
import type { RequestStatus } from "@/generated/prisma/enums";
import type { Escalation } from "./api";

export const statuses: Record<RequestStatus, string> = {
  escalated: "Needs review",
  executed: "Executed",
  refused: "Refused by policy",
  needs_follow_up: "Follow-up needed",
  answered: "Answered",
  processing: "Processing",
  failed: "Failed",
  rejected: "Rejected",
  blocked: "Blocked",
};

const reasons: Record<string, string> = {
  review_threshold: "The captured payment is PKR 15,000 or more. This action requires reviewer approval.",
  refund_executed: "The full refund was recorded.",
  cancellation_executed: "The order was canceled. Payment was left unchanged.",
  order_unavailable: "No matching order was verified for this customer.",
  order_reference_required: "The customer needs to confirm a single order reference.",
  order_already_shipped: "The order has already shipped.",
  order_not_cancellable: "The order is outside the cancellation window.",
  order_not_refundable: "Refunds require a paid order that was canceled or returned.",
  payment_unpaid: "The order has no captured payment to refund.",
  payment_facts_missing: "The payment details could not be verified.",
  invalid_amount: "The requested refund amount is invalid.",
  amount_exceeds_payment: "The requested refund exceeds the captured payment.",
  partial_refund_unsupported: "Partial refunds require manual follow-up.",
  already_refunded: "The order already has a refund.",
  proposal_changed: "The policy or payment details changed after the proposal was created.",
  reviewer_rejected: "A reviewer declined the proposed action.",
  damage_or_replacement: "The customer reported damage or asked for a replacement. This requires manual follow-up.",
  unsupported_support_action: "This action requires manual follow-up.",
};

export function label(value: string) {
  return value.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());
}

export function rationale(reason: string | null) {
  return reason ? (reasons[reason] ?? label(reason)) : null;
}

export function money(minor: number | null | undefined) {
  if (minor == null) return "—";
  return `PKR ${new Intl.NumberFormat("en-PK", {
    minimumFractionDigits: minor % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(minor / 100)}`;
}

const dateTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC",
});
export function Timestamp({ value }: { value: string }) {
  return <time dateTime={value}>{dateTime.format(new Date(value))} UTC</time>;
}

export function Badge({ status, escalation, showOrigin }: {
  status: RequestStatus;
  escalation?: Pick<Escalation, "status"> | null;
  showOrigin?: boolean;
}) {
  const state = escalation && escalation.status !== "pending" ? escalation.status : status;
  const text = state === "approved" ? "Approved · executed"
    : state === "executed" && showOrigin ? "Auto-executed" : statuses[state];
  return <span className={`badge badge-${state}`}><i aria-hidden="true" />{text}</span>;
}

export function Mark({ variant = "brand" }: { variant?: "brand" | "inbox" | "chat" | "lock" | "file" }) {
  return <span aria-hidden="true" className={`mark mark-${variant}`}><i /><i /><i /></span>;
}

export function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <p className={`notice${error ? " notice-error" : ""}`} role={error ? "alert" : "status"}>{children}</p>;
}
