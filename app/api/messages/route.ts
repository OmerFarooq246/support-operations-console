import { z } from "zod";
import { ApiError, json, readJson, respond } from "@/lib/server/http";
import { handleMessage } from "@/lib/server/messages";
import { requireSession } from "@/lib/server/session";

export const maxDuration = 35;

const messageInput = z.strictObject({
  userId: z.string().min(1).max(80),
  message: z.string().trim().min(1).max(4000),
  conversationId: z.uuid().optional(),
  tenantId: z.string().min(1).max(80).optional(),
});
const keyInput = z.string().regex(/^[a-zA-Z0-9._:-]{1,128}$/);

export async function POST(request: Request) {
  return respond(async () => {
    const userId = requireSession(request, "customer");
    const parsed = messageInput.safeParse(await readJson(request));
    const key = keyInput.safeParse(request.headers.get("idempotency-key"));
    if (!parsed.success || !key.success) throw new ApiError(400, "invalid_message_request");
    if (parsed.data.userId !== userId) throw new ApiError(403, "identity_mismatch");
    if (parsed.data.tenantId && parsed.data.tenantId !== (process.env.DEMO_STORE_ID || "demo-store")) {
      throw new ApiError(403, "store_unavailable");
    }
    const { data, httpStatus } = await handleMessage(parsed.data, key.data);
    return json(data, httpStatus);
  });
}
