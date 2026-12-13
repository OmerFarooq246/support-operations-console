import { z } from "zod";
import { connection } from "next/server";
import { RequestStatus } from "@/generated/prisma/enums";
import { demoReviewerSubject } from "@/lib/server/demo-reviewer";
import { db } from "@/lib/server/db";
import { ApiError, json, respond } from "@/lib/server/http";
import { requireSession } from "@/lib/server/session";

const query = z.object({
  status: z.enum(RequestStatus).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export async function GET(request: Request) {
  await connection();
  return respond(async () => {
    const reviewer = requireSession(request, "reviewer");
    const customer = reviewer === demoReviewerSubject ? { demo: true } : undefined;
    const parsed = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) throw new ApiError(400, "invalid_queue_query");
    const { status, page, pageSize } = parsed.data;

    const requests = await db().supportRequest.findMany({
      where: { status, customer },
      orderBy: status
        ? [{ createdAt: "desc" }, { id: "desc" }]
        : [{ escalation: { status: "asc" } }, { createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize + 1,
      select: {
        id: true, status: true, reason: true, orderId: true, createdAt: true, updatedAt: true,
        customer: { select: { displayName: true } },
        message: { select: { text: true } },
        escalation: { select: { id: true, status: true, action: true, version: true } },
      },
    });
    return json({
      requests: requests.slice(0, pageSize), page, pageSize, hasNext: requests.length > pageSize,
    });
  });
}
