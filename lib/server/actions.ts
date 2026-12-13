import { Prisma } from "@/generated/prisma/client";
import type { ActionKind, Order, SupportRequest } from "@/generated/prisma/client";
import { db } from "./db";
import { demoReviewerSubject } from "./demo-reviewer";
import { ApiError } from "./http";
import { actionOutcome, evaluateAction, explain } from "./policy";
import type { ActionOutcome } from "./policy";

export async function lockRequest(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM support_requests WHERE id = ${id} FOR UPDATE`;
  return tx.supportRequest.findUniqueOrThrow({ where: { id } });
}

export function verifyClaim(request: SupportRequest, claimId: string) {
  if (request.claimId !== claimId || !request.claimExpiresAt || request.claimExpiresAt <= new Date()) {
    throw new ApiError(409, "run_claim_lost");
  }
}

async function lockOwnedOrder(tx: Prisma.TransactionClient, orderId: string, customerId: string) {
  const [order] = await tx.$queryRaw<Order[]>`
    SELECT * FROM orders WHERE id = ${orderId} AND "customerId" = ${customerId} FOR UPDATE
  `;
  return order;
}

async function execute(
  tx: Prisma.TransactionClient,
  request: SupportRequest,
  order: Order,
  outcome: ActionOutcome,
  escalationId?: string,
) {
  if (outcome.action === "cancellation") {
    await tx.order.update({ where: { id: order.id }, data: { fulfillment: "canceled" } });
    return;
  }
  if (outcome.amountMinor === null) throw new Error("Missing refund amount");
  await tx.refund.create({
    data: { orderId: order.id, requestId: request.id, amountMinor: outcome.amountMinor, escalationId },
  });
}

export async function requestAction(input: {
  requestId: string;
  claimId: string;
  toolCallId: string;
  action: ActionKind;
  orderId: string;
  grounded: boolean;
  requestedAmount?: number;
}) {
  try {
    return await db().$transaction(async (tx) => {
      const request = await lockRequest(tx, input.requestId);
      verifyClaim(request, input.claimId);
      if (request.actionOutcome) throw new ApiError(409, "action_already_recorded");
      const order = input.grounded ? await lockOwnedOrder(tx, input.orderId, request.customerId) : undefined;
      const refund = order && await tx.refund.findUnique({ where: { orderId: order.id } });
      const outcome = order
        ? evaluateAction(input.action, order, !!refund, input.requestedAmount)
        : actionOutcome(input.action, "refused", input.grounded ? "order_unavailable" : "order_reference_required");

      if (order && outcome.status === "executed") await execute(tx, request, order, outcome);
      if (order && outcome.status === "escalated") {
        await tx.escalation.create({
          data: {
            requestId: request.id, action: outcome.action, amountMinor: outcome.amountMinor, snapshot: outcome,
          },
        });
      }
      await recordAction(tx, request.id, input.toolCallId, outcome, order?.id);
      return outcome;
    });
  } catch (error) {
    if (input.action !== "refund" || !(error instanceof Prisma.PrismaClientKnownRequestError)
      || error.code !== "P2002") throw error;
    return db().$transaction(async (tx) => {
      const request = await lockRequest(tx, input.requestId);
      verifyClaim(request, input.claimId);
      const order = await lockOwnedOrder(tx, input.orderId, request.customerId);
      const refund = order && await tx.refund.findUnique({ where: { orderId: order.id } });
      if (!order || !refund || request.actionOutcome) throw error;
      const outcome = evaluateAction("refund", order, true, input.requestedAmount);
      await recordAction(tx, request.id, input.toolCallId, outcome, order.id);
      return outcome;
    });
  }
}

async function recordAction(
  tx: Prisma.TransactionClient,
  requestId: string,
  toolCallId: string,
  outcome: ActionOutcome,
  orderId?: string,
) {
  await tx.supportRequest.update({
    where: { id: requestId },
    data: { orderId, status: outcome.status, reason: outcome.reason, actionOutcome: outcome },
  });
  await tx.toolCall.update({ where: { id: toolCallId }, data: { result: outcome, finishedAt: new Date() } });
}

export async function decideEscalation(
  id: string,
  reviewerId: string,
  decision: "approve" | "reject",
  version: number,
) {
  const parent = await db().escalation.findUnique({ where: { id }, select: { requestId: true } });
  if (!parent) throw new ApiError(404, "escalation_unavailable");
  return db().$transaction(async (tx) => {
    const request = await lockRequest(tx, parent.requestId);
    if (reviewerId === demoReviewerSubject) {
      const customer = await tx.customer.findUnique({
        where: { id: request.customerId, demo: true },
        select: { id: true },
      });
      if (!customer) throw new ApiError(404, "escalation_unavailable");
    }
    await tx.$queryRaw`SELECT id FROM escalations WHERE id = ${id} FOR UPDATE`;
    const escalation = await tx.escalation.findUniqueOrThrow({ where: { id } });
    if (escalation.status !== "pending" || escalation.version !== version) {
      return { conflict: true, escalation };
    }

    let status: "approved" | "rejected" | "blocked" = "rejected";
    let reason = "reviewer_rejected";
    let evidence: ActionOutcome | null = null;
    if (decision === "approve") {
      const order = request.orderId ? await lockOwnedOrder(tx, request.orderId, request.customerId) : undefined;
      if (!order) {
        status = "blocked";
        reason = "order_unavailable";
      } else {
        const refund = await tx.refund.findUnique({ where: { orderId: order.id } });
        evidence = evaluateAction(escalation.action, order, !!refund);
        const original = escalation.snapshot as ActionOutcome;
        const materialChange = evidence.policyVersion !== original.policyVersion
          || evidence.amountMinor !== escalation.amountMinor
          || evidence.facts?.payment !== original.facts?.payment
          || evidence.facts?.capturedAmountMinor !== original.facts?.capturedAmountMinor;
        if (evidence.status === "refused" || evidence.status === "needs_follow_up") {
          status = "blocked";
          reason = evidence.reason;
        } else if (materialChange) {
          status = "blocked";
          reason = "proposal_changed";
        } else {
          reason = evidence.action === "refund" ? "refund_executed" : "cancellation_executed";
          await execute(tx, request, order, evidence, id);
          status = "approved";
        }
      }
    }

    const saved = await tx.escalation.update({
      where: { id },
      data: {
        status, decision, reviewerId, reviewedAt: new Date(), version: { increment: 1 },
        outcome: { reason, evidence },
      },
    });
    await tx.supportRequest.update({
      where: { id: request.id },
      data: {
        status: status === "approved" ? "executed" : status,
        reason,
        reply: status === "rejected" ? "A reviewer declined your request." : explain(reason),
      },
    });
    return { conflict: false, escalation: saved };
  });
}
