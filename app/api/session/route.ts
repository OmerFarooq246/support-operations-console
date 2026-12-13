import { connection } from "next/server";
import { json, respond, verifyOrigin } from "@/lib/server/http";
import { expiredSessionCookie, readSession } from "@/lib/server/session";

export async function GET(request: Request) {
  await connection();
  return respond(async () => {
    const session = readSession(request);
    return json({ session: session && { role: session.role, subject: session.subject } });
  });
}

export async function DELETE(request: Request) {
  return respond(async () => {
    verifyOrigin(request);
    return json({ session: null }, 200, { "Set-Cookie": expiredSessionCookie() });
  });
}
