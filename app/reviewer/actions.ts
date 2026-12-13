"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sessionCookieName } from "@/lib/server/session";
import { pageSession } from "../components/page-session";

export async function signOutReviewer() {
  if (await pageSession("reviewer")) {
    (await cookies()).delete(sessionCookieName("reviewer"));
  }
  redirect("/");
}
