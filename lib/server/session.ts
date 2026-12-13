import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { ApiError } from "./http";

const cookieName = "support_session";
const maxAge = 8 * 60 * 60;
const sessionSchema = z.object({
  role: z.enum(["customer", "reviewer"]),
  subject: z.string().min(1),
  expires: z.number().int(),
});
type Session = z.infer<typeof sessionSchema>;

function signature(payload: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new ApiError(503, "session_unavailable");
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function constantTimeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function sessionCookie(role: Session["role"], subject: string) {
  const payload = Buffer.from(JSON.stringify({
    role, subject, expires: Math.floor(Date.now() / 1000) + maxAge,
  })).toString("base64url");
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${cookieName}=${payload}.${signature(payload)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}

export function requireSession(request: Request, role: Session["role"]) {
  const token = request.headers.get("cookie")?.split(";")
    .map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`))
    ?.slice(cookieName.length + 1);
  const parts = token?.split(".");
  if (!parts || parts.length !== 2 || !constantTimeEqual(parts[1], signature(parts[0]))) {
    throw new ApiError(401, "session_required");
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(parts[0], "base64url").toString());
  } catch {
    throw new ApiError(401, "session_required");
  }
  const session = sessionSchema.safeParse(value);
  if (!session.success || session.data.expires <= Date.now() / 1000) {
    throw new ApiError(401, "session_required");
  }
  if (session.data.role !== role) throw new ApiError(403, "role_required");
  return session.data.subject;
}
