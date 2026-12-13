import { z } from "zod";
import { connection } from "next/server";
import { db } from "@/lib/server/db";
import { ApiError, json, readJson, respond } from "@/lib/server/http";
import { constantTimeEqual, sessionCookie } from "@/lib/server/session";

const input = z.discriminatedUnion("role", [
  z.strictObject({ role: z.literal("customer"), userId: z.string().min(1).max(80) }),
  z.strictObject({ role: z.literal("reviewer"), accessSecret: z.string().min(1).max(256) }),
]);

function requireDemo() {
  if (process.env.ENABLE_DEMO_SESSIONS !== "true") throw new ApiError(404, "demo_unavailable");
}

export async function GET() {
  await connection();
  return respond(async () => {
    requireDemo();
    const customers = await db().customer.findMany({
      where: { demo: true }, select: { id: true, displayName: true }, orderBy: { id: "asc" },
    });
    return json({ customers });
  });
}

export async function POST(request: Request) {
  return respond(async () => {
    requireDemo();
    const parsed = input.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiError(400, "invalid_demo_session");
    const data = parsed.data;
    const role = data.role;
    let subject: string;
    if (data.role === "customer") {
      const customer = await db().customer.findFirst({ where: { id: data.userId, demo: true } });
      if (!customer) throw new ApiError(404, "demo_customer_unavailable");
      subject = customer.id;
    } else {
      const secret = process.env.DEMO_REVIEWER_SECRET;
      if (!secret || !constantTimeEqual(data.accessSecret, secret)) throw new ApiError(403, "reviewer_access_denied");
      subject = "demo-reviewer";
    }
    return json({ role, subject }, 200, { "Set-Cookie": sessionCookie(role, subject) });
  });
}
