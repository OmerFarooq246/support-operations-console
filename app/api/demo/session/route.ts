import { z } from "zod";
import { connection } from "next/server";
import { db } from "@/lib/server/db";
import { ApiError, json, readJson, respond } from "@/lib/server/http";
import { sessionCookie } from "@/lib/server/session";

const input = z.strictObject({ role: z.literal("customer"), userId: z.string().min(1).max(80) });

function requireDemo() {
  if (process.env.ENABLE_DEMO_CUSTOMER_SESSIONS !== "true") throw new ApiError(404, "demo_unavailable");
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
    const customer = await db().customer.findFirst({ where: { id: parsed.data.userId, demo: true } });
    if (!customer) throw new ApiError(404, "demo_customer_unavailable");
    return json({ role: "customer", subject: customer.id }, 200, {
      "Set-Cookie": sessionCookie("customer", customer.id),
    });
  });
}
