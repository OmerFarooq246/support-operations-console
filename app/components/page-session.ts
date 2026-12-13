import { headers } from "next/headers";
import { ApiError } from "@/lib/server/http";
import { requireSession } from "@/lib/server/session";

export async function pageSession(role: "customer" | "reviewer") {
  const cookie = (await headers()).get("cookie") ?? "";
  try {
    return requireSession(new Request("http://localhost", { headers: { cookie } }), role);
  } catch (error) {
    if (error instanceof ApiError && [401, 403, 503].includes(error.status)) return null;
    throw error;
  }
}
