"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ActionKind, EscalationStatus, FulfillmentStatus, PaymentStatus, RequestStatus } from "@/generated/prisma/enums";
import type { ActionOutcome } from "@/lib/server/policy";

export type Session = { role: "customer" | "reviewer"; subject: string };
export type Customer = { id: string; displayName: string };
export type Decision = "approve" | "reject";

export type Escalation = {
  id: string;
  status: EscalationStatus;
  action: ActionKind;
  version: number;
  amountMinor: number | null;
  snapshot: ActionOutcome;
  reviewedAt: string | null;
  reviewerId: string | null;
  outcome: { reason: string; evidence: ActionOutcome | null } | null;
};

export type QueueItem = {
  id: string;
  status: RequestStatus;
  reason: string | null;
  orderId: string | null;
  updatedAt: string;
  customer: { displayName: string };
  message: { text: string };
  escalation: Pick<Escalation, "id" | "status" | "action" | "version"> | null;
};

export type Queue = { requests: QueueItem[]; page: number; hasNext: boolean };

export type RequestDetail = Omit<QueueItem, "orderId" | "escalation" | "message"> & {
  message: { text: string; createdAt: string };
  actionOutcome: ActionOutcome | null;
  reply: string | null;
  order: {
    id: string;
    fulfillment: FulfillmentStatus;
    payment: PaymentStatus;
    totalMinor: number;
    capturedAmountMinor: number | null;
    orderedAt: string;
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
    toolCalls: {
      id: string;
      name: string;
      step: number;
      args: unknown;
      result: unknown;
      errorCode: string | null;
    }[];
  }[];
};

export type MessageResult = {
  requestId: string;
  conversationId: string;
  status: RequestStatus;
  reply: string | null;
};

export class RequestError extends Error {
  constructor(public status: number, public body: { error?: string; escalation?: Escalation }) {
    super(body.error ?? "request_failed");
  }

  get accessLost() {
    return this.status === 401 || this.body.error === "role_required" || this.body.error === "identity_mismatch";
  }
}

async function fetchJson<T>(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new RequestError(response.status, body ?? {});
  return { data: body as T, status: response.status };
}

export async function request<T>(path: string, init?: RequestInit) {
  return (await fetchJson<T>(path, init)).data;
}

export function post<T>(path: string, body: unknown, headers?: Record<string, string>) {
  return fetchJson<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

type Resource<T> = { path: string; data?: T; error?: unknown };

export function useResource<T>(path: string | null, interval = 0) {
  const [resource, setResource] = useState<Resource<T>>();
  const controller = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (!path) return;
    controller.current?.abort();
    const active = new AbortController();
    controller.current = active;
    try {
      const data = await request<T>(path, { signal: active.signal });
      if (!active.signal.aborted) setResource({ path, data });
    } catch (error) {
      if (!active.signal.aborted) {
        setResource((previous) => ({
          path,
          data: previous?.path === path && !(error instanceof RequestError && error.accessLost) ? previous.data : undefined,
          error,
        }));
      }
    }
  }, [path]);

  useEffect(() => {
    if (!path) return;
    void refresh();
    if (!interval) return () => controller.current?.abort();
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(refreshWhenVisible, interval);
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      controller.current?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [interval, path, refresh]);

  const update = (transform: (data: T) => T) => {
    controller.current?.abort();
    setResource((previous) => previous?.path === path && previous.data
      ? { path, data: transform(previous.data) }
      : previous);
  };

  return { ...(path && resource?.path === path ? resource : {}), refresh, update };
}

export function errorMessage(error: unknown, fallback: string) {
  if (!(error instanceof RequestError)) return fallback;
  switch (error.body.error) {
    case "demo_unavailable": return "Demo sign-in is disabled for this environment.";
    case "invalid_credentials": return "The email or password is incorrect.";
    case "invalid_login": return "Enter a valid email and password.";
    case "reviewer_login_unavailable": return "Reviewer sign-in hasn’t been configured.";
    case "session_unavailable": return "Sign-in is temporarily unavailable.";
    case "demo_customer_unavailable": return "That demo customer is unavailable. Choose another customer.";
    case "request_unavailable": return "This request is no longer available.";
    case "run_claim_lost": return "This message is still being processed. Check its status again.";
    default: return error.accessLost ? "Your session changed or expired. Sign in again to continue." : fallback;
  }
}
