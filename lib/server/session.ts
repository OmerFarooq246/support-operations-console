import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { demoReviewerCredentials, demoReviewerSubject } from "./demo-reviewer";
import { ApiError } from "./http";

const maxAge = 8 * 60 * 60;
export const sessionRole = z.enum(["customer", "reviewer"]);
const sessionSchema = z.object({
  role: sessionRole,
  subject: z.string().min(1),
  expires: z.number().int(),
});
type Session = z.infer<typeof sessionSchema>;

function signature(payload: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new ApiError(503, "session_unavailable");
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function constantTimeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function sessionCookieName(role: Session["role"]) {
  return `support_${role}_session`;
}

export function sessionCookie(role: Session["role"], subject: string) {
  const payload = Buffer.from(JSON.stringify({
    role, subject, expires: Math.floor(Date.now() / 1000) + maxAge,
  })).toString("base64url");
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${sessionCookieName(role)}=${payload}.${signature(payload)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}

export function readSession(cookieHeader: string | null, role: Session["role"]) {
  const cookieName = sessionCookieName(role);
  const token = cookieHeader?.split(";")
    .map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`))
    ?.slice(cookieName.length + 1);
  const parts = token?.split(".");
  if (!parts || parts.length !== 2 || !constantTimeEqual(parts[1], signature(parts[0]))) {
    return null;
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(parts[0], "base64url").toString());
  } catch {
    return null;
  }
  const session = sessionSchema.safeParse(value);
  if (!session.success || session.data.role !== role || session.data.expires <= Date.now() / 1000) {
    return null;
  }
  if (role === "reviewer" && session.data.subject === demoReviewerSubject && !demoReviewerCredentials()) {
    return null;
  }
  return session.data;
}

export function requireSession(request: Request, role: Session["role"]) {
  const cookieHeader = request.headers.get("cookie");
  const session = readSession(cookieHeader, role);
  if (session) return session.subject;
  const otherRole = role === "customer" ? "reviewer" : "customer";
  if (readSession(cookieHeader, otherRole)) throw new ApiError(403, "role_required");
  throw new ApiError(401, "session_required");
}
