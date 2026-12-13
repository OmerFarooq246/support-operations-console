import { createHash, randomUUID } from "node:crypto";
import type { SupportRequest } from "@/generated/prisma/client";
import { lockRequest, verifyClaim } from "./actions";
import { genericFailureReply, modelName, runAgent } from "./agent";
import { db } from "./db";
import { ApiError } from "./http";
import { explain } from "./policy";
import type { ActionOutcome } from "./policy";

const claimDuration = 45_000;

type MessageInput = {
  userId: string;
  conversationId?: string;
  tenantId?: string;
  message: string;
};

function publicRequest(request: SupportRequest) {
  return {
    requestId: request.id,
    conversationId: request.conversationId,
    status: request.status,
    reply: request.reply,
  };
}

export async function handleMessage(input: MessageInput, key: string, generate?: Parameters<typeof runAgent>[1]) {
  const fingerprint = createHash("sha256").update(JSON.stringify([
    input.conversationId ?? null, input.tenantId ?? process.env.DEMO_STORE_ID ?? "demo-store", input.message,
  ])).digest("hex");
  const model = modelName();
  const claimed = await db().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${input.userId}), hashtext(${key}))::text`;
    const existing = await tx.supportRequest.findUnique({
      where: { customerId_key: { customerId: input.userId, key } },
    });
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw new ApiError(409, "idempotency_key_reused");
      const request = await lockRequest(tx, existing.id);
      if (request.reply) return { request, pending: false };
      if (request.claimExpiresAt && request.claimExpiresAt > new Date()) return { request, pending: true };
      await tx.agentRun.updateMany({
        where: { requestId: request.id, status: "running" },
        data: { status: "interrupted", errorCode: "claim_expired", finishedAt: new Date() },
      });
      await tx.toolCall.updateMany({
        where: { run: { requestId: request.id, status: "interrupted" }, finishedAt: null },
        data: { errorCode: "run_interrupted", finishedAt: new Date() },
      });
      const claimId = randomUUID();
      const resumed = await tx.supportRequest.update({
        where: { id: request.id },
        data: { claimId, claimExpiresAt: new Date(Date.now() + claimDuration) },
      });
      const run = await tx.agentRun.create({ data: { requestId: request.id, model } });
      return { request: resumed, run, claimId };
    }

    const conversation = input.conversationId
      ? await tx.conversation.findFirst({ where: { id: input.conversationId, customerId: input.userId } })
      : await tx.conversation.create({ data: { customerId: input.userId } });
    if (!conversation) throw new ApiError(404, "conversation_unavailable");
    const message = await tx.message.create({
      data: { conversationId: conversation.id, role: "customer", text: input.message },
    });
    const claimId = randomUUID();
    const request = await tx.supportRequest.create({
      data: {
        customerId: input.userId, conversationId: conversation.id, messageId: message.id,
        key, fingerprint, claimId, claimExpiresAt: new Date(Date.now() + claimDuration),
      },
    });
    const run = await tx.agentRun.create({ data: { requestId: request.id, model } });
    return { request, run, claimId };
  });

  if (!claimed.run || !claimed.claimId) {
    return { data: publicRequest(claimed.request), httpStatus: claimed.pending ? 202 : 200 };
  }

  const { request, run, claimId } = claimed;
  const savedAction = request.actionOutcome as ActionOutcome | null;
  let result: { reply: string; errorCode?: string };
  if (savedAction || request.status === "needs_follow_up") {
    result = { reply: explain(savedAction?.reason ?? request.reason ?? "") };
  } else {
    const message = await db().message.findUniqueOrThrow({ where: { id: request.messageId } });
    const history = await db().message.findMany({
      where: {
        conversationId: request.conversationId, conversation: { customerId: input.userId },
        createdAt: { lt: message.createdAt },
      },
      select: { role: true, text: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 8,
    });
    result = await runAgent({
      model, runId: run.id, requestId: request.id, claimId, customerId: input.userId,
      message: message.text, history: history.reverse(),
    }, generate);
  }

  const finished = await db().$transaction(async (tx) => {
    const current = await lockRequest(tx, request.id);
    verifyClaim(current, claimId);
    const action = current.actionOutcome as ActionOutcome | null;
    // A committed action or reviewer decision wins over a failure during reply generation.
    const reply = current.reply ?? (result.errorCode && action ? explain(action.reason) : result.reply)
      ?? genericFailureReply;
    const status = current.status === "processing" ? (result.errorCode ? "failed" : "answered") : current.status;
    await tx.agentRun.update({
      where: { id: run.id },
      data: { status: result.errorCode ? "failed" : "completed", errorCode: result.errorCode, finishedAt: new Date() },
    });
    await tx.message.create({ data: { conversationId: request.conversationId, role: "assistant", text: reply } });
    return tx.supportRequest.update({
      where: { id: request.id },
      data: {
        reply, status, reason: current.reason ?? result.errorCode,
        claimId: null, claimExpiresAt: null,
      },
    });
  });
  return { data: publicRequest(finished), httpStatus: 200 };
}
