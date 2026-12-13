import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { demoReviewerCredentials } from "@/lib/server/demo-reviewer";
import { reviewerLoginAvailable } from "@/lib/server/reviewer-credentials";
import { pageSession } from "./components/page-session";
import { ReviewerSignIn } from "./components/reviewer-sign-in";
import { Header } from "./components/ui";

export const metadata: Metadata = { title: "Reviewer sign-in" };

async function SignIn({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  if (await pageSession("reviewer")) redirect("/reviewer");
  const { expired } = await searchParams;
  return <ReviewerSignIn available={reviewerLoginAvailable()} demo={demoReviewerCredentials()} expired={expired === "1"} />;
}

export default function HomePage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  return (
    <div className="screen">
      <Header subtitle="Reviewer Access" />
      <main className="center">
        <section className="panel auth padded stack spacious">
          <div className="stack tight">
            <h1>Reviewer sign-in</h1>
            <p className="muted">Sign in to review pending escalations, inspect order details, and approve or reject requests.</p>
          </div>
          <Suspense fallback={<p className="muted" role="status">Checking reviewer access…</p>}>
            <SignIn searchParams={searchParams} />
          </Suspense>
          <Link href="/chat?choose=1" className="portal-link">Use the customer chat portal</Link>
        </section>
      </main>
    </div>
  );
}
