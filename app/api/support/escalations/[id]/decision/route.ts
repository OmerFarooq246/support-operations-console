import { z } from "zod";
import { decideEscalation } from "@/lib/server/actions";
import { ApiError, json, readJson, respond } from "@/lib/server/http";
import { requireSession } from "@/lib/server/session";

const input = z.strictObject({
  decision: z.enum(["approve", "reject"]),
  version: z.number().int().min(1),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const reviewerId = requireSession(request, "reviewer");
    const parsedId = z.uuid().safeParse((await context.params).id);
    if (!parsedId.success) throw new ApiError(404, "escalation_unavailable");
    const parsed = input.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "invalid_review_decision");
    const { escalation, conflict } = await decideEscalation(
      parsedId.data, reviewerId, parsed.data.decision, parsed.data.version,
    );
    return json(conflict ? { error: "review_state_changed", escalation } : { escalation }, conflict ? 409 : 200);
  });
}
