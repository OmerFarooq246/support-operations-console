import { connection } from "next/server";
import { demoReviewerCredentials } from "@/lib/server/demo-reviewer";
import { ApiError, json, readJson, respond, verifyOrigin } from "@/lib/server/http";
import { authenticateReviewer, reviewerLoginInput } from "@/lib/server/reviewer-credentials";
import { expiredSessionCookie, readSession, sessionCookie, sessionRole } from "@/lib/server/session";

function requestedRole(request: Request) {
  const role = sessionRole.safeParse(new URL(request.url).searchParams.get("role"));
  if (!role.success) throw new ApiError(400, "invalid_session_role");
  return role.data;
}

export async function GET(request: Request) {
  await connection();
  return respond(async () => {
    const role = requestedRole(request);
    const session = readSession(request.headers.get("cookie"), role);
    return json({
      session: session && { role: session.role, subject: session.subject },
      ...(role === "reviewer" ? { demoReviewer: demoReviewerCredentials() } : {}),
    });
  });
}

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

export async function DELETE(request: Request) {
  return respond(async () => {
    verifyOrigin(request);
    return json({ session: null }, 200, { "Set-Cookie": expiredSessionCookie(requestedRole(request)) });
  });
}
