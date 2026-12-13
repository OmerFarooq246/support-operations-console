import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { readSession } from "@/lib/server/session";
import { ReviewerConsole } from "../components/reviewer-console";

export const metadata: Metadata = { title: "Reviewer portal | Support Ops" };

async function ReviewerPage() {
  const cookie = (await headers()).get("cookie");
  if (!readSession(cookie, "reviewer")) redirect("/login");
  return <ReviewerConsole />;
}

export default function Page() {
  return <Suspense fallback={<p className="portal-loading" role="status">Checking reviewer session…</p>}><ReviewerPage /></Suspense>;
}
