import type { ActionKind, EscalationStatus, RequestStatus } from "@/generated/prisma/enums";
import type { ActionOutcome } from "@/lib/server/policy";

export class RequestError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

export async function api<T>(url: string, init?: RequestInit) {
  const response = await fetch(url, { ...init, cache: "no-store" });
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new RequestError(response.status, typeof data?.error === "string" ? data.error : "request_failed");
  }
  return { data: data as T, status: response.status };
}

export function jsonPost(body: object, headers?: Record<string, string>): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  };
}

export function sessionRequired(error: unknown) {
  return error instanceof RequestError && (error.status === 401 || error.code === "role_required");
}

export type Customer = { id: string; displayName: string };
export type ChatReply = {
  requestId: string;
  conversationId: string;
  status: RequestStatus;
  reply: string | null;
};
export type Escalation = {
  id: string;
  status: EscalationStatus;
  action: ActionKind;
  version: number;
  amountMinor: number | null;
  snapshot: ActionOutcome;
  decision: string | null;
  reviewerId: string | null;
  reviewedAt: string | null;
  outcome: { reason: string; evidence: ActionOutcome | null } | null;
};
export type QueueItem = {
  id: string;
  status: RequestStatus;
  orderId: string | null;
  updatedAt: string;
  reason: string | null;
  action: ActionKind | null;
  amountMinor: number | null;
  customer: Pick<Customer, "displayName">;
  message: { text: string };
  escalation: Pick<Escalation, "id" | "status" | "action" | "version"> | null;
};
export type ToolCall = {
  id: string;
  step: number;
  name: string;
  args: unknown;
  result: unknown;
  errorCode: string | null;
  createdAt: string;
  finishedAt: string | null;
};
export type CaseDetail = {
  id: string;
  status: RequestStatus;
  customer: Customer;
  message: { text: string; createdAt: string };
  reply: string | null;
  reason: string | null;
  actionOutcome: ActionOutcome | null;
  createdAt: string;
  updatedAt: string;
  order: {
    id: string;
    fulfillment: string;
    payment: string;
    totalMinor: number;
    capturedAmountMinor: number | null;
    refund: { amountMinor: number; createdAt: string } | null;
  } | null;
  escalation: Escalation | null;
  runs: {
    id: string;
    model: string;
    status: string;
    calls: number;
    inputTokens: number;
    outputTokens: number;
    errorCode: string | null;
    createdAt: string;
    finishedAt: string | null;
    toolCalls: ToolCall[];
  }[];
};
