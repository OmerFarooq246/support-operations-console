import { z } from "zod";
import { connection } from "next/server";
import { demoReviewerSubject } from "@/lib/server/demo-reviewer";
import { db } from "@/lib/server/db";
import { ApiError, json, respond } from "@/lib/server/http";
import { requireSession } from "@/lib/server/session";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  await connection();
  return respond(async () => {
    const reviewer = requireSession(request, "reviewer");
    const customer = reviewer === demoReviewerSubject ? { demo: true } : undefined;
    const parsed = z.uuid().safeParse((await context.params).id);
    if (!parsed.success) throw new ApiError(404, "request_unavailable");
    const item = await db().supportRequest.findUnique({
      where: { id: parsed.data, customer },
      select: {
        id: true, status: true, reason: true, actionOutcome: true, reply: true, createdAt: true, updatedAt: true,
        customer: { select: { id: true, displayName: true } },
        message: { select: { text: true, createdAt: true } },
        order: { include: { refund: { select: { id: true, amountMinor: true, createdAt: true } } } },
        escalation: true,
        runs: {
          orderBy: { createdAt: "asc" },
          include: { toolCalls: { orderBy: [{ step: "asc" }, { createdAt: "asc" }] } },
        },
      },
    });
    if (!item) throw new ApiError(404, "request_unavailable");
    return json({ request: item });
  });
}
