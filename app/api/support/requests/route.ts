import { z } from "zod";
import { connection } from "next/server";
import { ActionKind, RequestStatus } from "@/generated/prisma/enums";
import type { ActionOutcome } from "@/lib/server/policy";
import { demoReviewerSubject } from "@/lib/server/demo-reviewer";
import { db } from "@/lib/server/db";
import { ApiError, json, respond } from "@/lib/server/http";
import { requireSession } from "@/lib/server/session";

const query = z.object({
  status: z.enum(RequestStatus).optional(),
  view: z.enum(["pending", "completed", "system", "reviewer", "all"]).optional(),
  action: z.enum(ActionKind).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

const viewStatuses = {
  pending: ["escalated"],
  completed: ["executed"],
  system: ["refused", "blocked"],
  reviewer: ["rejected"],
  all: undefined,
} satisfies Record<string, RequestStatus[] | undefined>;

export async function GET(request: Request) {
  await connection();
  return respond(async () => {
    const reviewer = requireSession(request, "reviewer");
    const customer = reviewer === demoReviewerSubject ? { demo: true } : undefined;
    const parsed = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) throw new ApiError(400, "invalid_queue_query");
    const { status, view, action, page, pageSize } = parsed.data;
    const statuses = view ? viewStatuses[view] : undefined;
    const pending = { status: "pending" } as const;

    const client = db();
    const pendingGroups = client.escalation.groupBy({
      by: ["action"],
      where: { ...pending, request: { customer } },
      _count: { _all: true },
    });
    const [requests, pendingByAction] = await client.$transaction([
      client.supportRequest.findMany({
        where: {
          status: status ?? (statuses ? { in: statuses } : undefined),
          customer,
          escalation: view === "pending" ? { ...pending, action } : action ? { action } : undefined,
        },
        orderBy: status || statuses
          ? [{ createdAt: "desc" }, { id: "desc" }]
          : [{ escalation: { status: "asc" } }, { createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize + 1,
        select: {
          id: true, status: true, reason: true, orderId: true, createdAt: true, updatedAt: true, actionOutcome: true,
          customer: { select: { displayName: true } },
          message: { select: { text: true } },
          escalation: { select: { id: true, status: true, action: true, version: true, amountMinor: true } },
        },
      }),
      pendingGroups,
    ]);
    const pendingCounts = { refund: 0, cancellation: 0 };
    for (const group of pendingByAction) pendingCounts[group.action] = group._count._all;
    return json({
      requests: requests.slice(0, pageSize).map(({ actionOutcome, ...item }) => ({
        ...item,
        action: item.escalation?.action ?? (actionOutcome as ActionOutcome | null)?.action
          ?? (item.reason === "refund_executed" ? "refund" : item.reason === "cancellation_executed" ? "cancellation" : null),
        amountMinor: item.escalation?.amountMinor ?? (actionOutcome as ActionOutcome | null)?.amountMinor ?? null,
      })),
      pendingCounts, page, pageSize, hasNext: requests.length > pageSize,
    });
  });
}
