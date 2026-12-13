import { z } from "zod";
import { FulfillmentStatus } from "@/generated/prisma/enums";
import { lockRequest, requestAction, verifyClaim } from "./actions";
import { db } from "./db";
import { explain, orderFacts } from "./policy";
import type { ActionOutcome } from "./policy";

export const storeTimeZone = process.env.STORE_TIME_ZONE || "Asia/Karachi";

const orderId = z.string().regex(/^\d{1,12}$/);
const orderInput = z.strictObject({ orderId });
const refundInput = z.strictObject({ orderId, requestedAmountMinor: z.number().finite().optional() });
const listInput = z.strictObject({
  status: z.enum(FulfillmentStatus).optional(),
  relativeDay: z.enum(["today", "yesterday"]).optional(),
  from: z.iso.date().optional(),
  through: z.iso.date().optional(),
}).refine(({ relativeDay, from, through }) => (!relativeDay || (!from && !through))
  && (!from || !through || from <= through));

export const tools = {
  get_order_details: {
    schema: orderInput,
    description: "Get status or details for one order. Use for read-only questions, not as a prerequisite to an action.",
  },
  list_orders: {
    schema: listInput,
    description: "List the customer's orders, optionally filtering by fulfillment status or store-local dates. For a bulk action list matches and ask the customer to pick one.",
  },
  request_cancellation: {
    schema: orderInput,
    description: "Request cancellation for one clearly referenced order. This tool checks the order and handles execution or review.",
  },
  request_refund: {
    schema: refundInput,
    description: "Request a refund for one clearly referenced order. If the customer stated an amount, use integer PKR minor units (PKR 1 = 100 minor units). This tool checks the order and handles execution or review.",
  },
  request_manual_follow_up: {
    schema: z.strictObject({ category: z.enum(["damage_or_replacement", "unsupported_support_action"]) }),
    description: "Queue an unsupported customer support action such as a damaged-item replacement for human follow-up.",
  },
};

export type ToolName = keyof typeof tools;
export type ToolResult = Record<string, unknown>;

export function isToolName(name: string): name is ToolName {
  return Object.hasOwn(tools, name);
}

export function isActionTool(name: ToolName) {
  return name === "request_refund" || name === "request_cancellation";
}

function explicitOrderIds(message: string) {
  const bare = message.trim().match(/^#?(\d{1,12})[.!]?$/)?.[1];
  if (bare) return [bare];
  return [...message.matchAll(/(?:\borders?\s*(?:numbers?\s*|ids?\s*)?#?\s*|#)(\d{1,12}\b(?:(?:,|\s+(?:and|or|through|to)\s+|\s*&\s*)\s*#?\d{1,12}\b)*)/gi)]
    .flatMap((match) => match[1].match(/\d{1,12}/g) ?? []);
}

export function groundedOrder(orderId: string, current: string, priorCustomerMessages: string[]) {
  if (/\b(?:all|every|each|both)\b[^.!?\n]{0,45}\borders\b/i.test(current)) return false;
  const currentIds = explicitOrderIds(current);
  if (!currentIds.length && /\b(?:orders|them|all|every|each|both)\b/i.test(current)) return false;
  const references = new Set(currentIds.length ? currentIds : priorCustomerMessages.flatMap(explicitOrderIds));
  return references.size === 1 && references.has(orderId);
}

function specifiedAmounts(message: string) {
  const matches = message.matchAll(/(?:\b(?:PKR|Rs\.?)\s*([+-]?\d[\d,]*(?:\.\d+)?)(k)?\b|([+-]?\d[\d,]*(?:\.\d+)?)(k)?\s*(?:PKR|rupees|Rs\.?)\b|\brefund\s+(?:amount\s+of\s+)?([+-]?\d[\d,]*(?:\.\d+)?)(k)?\b)/gi);
  return [...new Set([...matches].map((match) => {
    const amount = Number((match[1] ?? match[3] ?? match[5]).replaceAll(",", ""));
    const scaled = amount * (match[2] || match[4] || match[6] ? 100_000 : 100);
    return Math.abs(scaled - Math.round(scaled)) < 1e-7 ? Math.round(scaled) : scaled;
  }))];
}

function customerOrder(order: Parameters<typeof orderFacts>[0], refunded: boolean) {
  const { orderId, fulfillment, payment, totalMinor, currency } = orderFacts(order, refunded);
  return { orderId, fulfillment, payment, totalMinor, currency, refunded, orderedAt: order.orderedAt.toISOString() };
}

async function listOrders(customerId: string, filters: z.infer<typeof listInput>, receivedAt: Date) {
  let bounds: { start: Date | null; end: Date | null } | undefined;
  if (filters.relativeDay || filters.from || filters.through) {
    const offset = filters.relativeDay === "yesterday" ? 1 : 0;
    const [range] = await db().$queryRaw<{ start: Date | null; end: Date | null }[]>`
      WITH local_day AS (
        SELECT (${receivedAt.toISOString()}::timestamptz AT TIME ZONE ${storeTimeZone})::date - ${offset}::int AS today
      )
      SELECT
        (CASE WHEN ${filters.relativeDay ?? null}::text IS NULL THEN ${filters.from ?? null}::date
          ELSE today END)::timestamp AT TIME ZONE ${storeTimeZone} AS start,
        (CASE WHEN ${filters.relativeDay ?? null}::text IS NULL THEN ${filters.through ?? null}::date + 1
          ELSE today + 1 END)::timestamp AT TIME ZONE ${storeTimeZone} AS "end"
      FROM local_day
    `;
    bounds = range;
  }
  const orders = await db().order.findMany({
    where: {
      customerId, fulfillment: filters.status,
      orderedAt: bounds ? { gte: bounds.start ?? undefined, lt: bounds.end ?? undefined } : undefined,
    },
    orderBy: [{ orderedAt: "desc" }, { id: "desc" }],
    include: { refund: { select: { id: true } } },
    take: 11,
  });
  return { orders: orders.slice(0, 10).map((order) => customerOrder(order, !!order.refund)), more: orders.length > 10 };
}

export async function runTool(
  name: ToolName,
  args: unknown,
  context: {
    customerId: string;
    requestId: string;
    claimId: string;
    toolCallId: string;
    message: string;
    receivedAt: Date;
    priorCustomerMessages: string[];
  },
): Promise<{ result: ToolResult; action?: ActionOutcome; followUp?: string }> {
  switch (name) {
    case "get_order_details": {
      const { orderId } = orderInput.parse(args);
      const order = await db().order.findFirst({
        where: { id: orderId, customerId: context.customerId },
        include: { refund: { select: { id: true } } },
      });
      return { result: order ? customerOrder(order, !!order.refund)
        : { reason: "order_unavailable", message: explain("order_unavailable") } };
    }
    case "list_orders":
      return { result: await listOrders(context.customerId, listInput.parse(args), context.receivedAt) };
    case "request_cancellation":
    case "request_refund": {
      const input = name === "request_refund" ? refundInput.parse(args) : orderInput.parse(args);
      const amounts = name === "request_refund" ? specifiedAmounts(context.message) : [];
      if (amounts.length > 1) return { result: { reason: "ambiguous_amount", message: "Please confirm one refund amount." } };
      const requestedAmount = "requestedAmountMinor" in input && typeof input.requestedAmountMinor === "number"
        ? input.requestedAmountMinor : undefined;
      const outcome = await requestAction({
        ...context, orderId: input.orderId,
        grounded: groundedOrder(input.orderId, context.message, context.priorCustomerMessages),
        action: name === "request_refund" ? "refund" : "cancellation",
        requestedAmount: amounts[0] ?? requestedAmount,
      });
      return {
        action: outcome,
        result: { status: outcome.status, reason: outcome.reason, message: explain(outcome.reason),
          amountMinor: outcome.amountMinor, currency: "PKR" },
      };
    }
    case "request_manual_follow_up": {
      const { category } = tools.request_manual_follow_up.schema.parse(args);
      return db().$transaction(async (tx) => {
        const request = await lockRequest(tx, context.requestId);
        verifyClaim(request, context.claimId);
        const result = { status: "needs_follow_up", reason: category };
        await tx.supportRequest.update({
          where: { id: request.id }, data: { status: "needs_follow_up", reason: category },
        });
        await tx.toolCall.update({
          where: { id: context.toolCallId }, data: { result, finishedAt: new Date() },
        });
        return { result, followUp: category };
      });
    }
  }
}
