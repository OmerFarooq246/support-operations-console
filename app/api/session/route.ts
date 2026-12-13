import { ApiError, json, readJson, respond } from "@/lib/server/http";
import { authenticateReviewer, reviewerLoginInput } from "@/lib/server/reviewer-credentials";
import { sessionCookie } from "@/lib/server/session";

export async function POST(request: Request) {
  return respond(async () => {
    const input = reviewerLoginInput.safeParse(await readJson(request));
    if (!input.success) throw new ApiError(400, "invalid_login");
    const subject = await authenticateReviewer(input.data);
    return json({ role: "reviewer", subject }, 200, {
      "Set-Cookie": sessionCookie("reviewer", subject),
    });
  });
}
