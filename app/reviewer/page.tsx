import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { pageSession } from "../components/page-session";
import { ReviewerWorkspace } from "../components/reviewer-workspace";
import { Header, Icon } from "../components/ui";
import { signOutReviewer } from "./actions";

export const metadata: Metadata = { title: "Reviewer workspace" };

async function Workspace() {
  if (!await pageSession("reviewer")) redirect("/");
  return (
    <div className="screen">
      <Header subtitle="Reviewer Workspace" wide>
        <nav className="inline" aria-label="Account actions">
          <Link className="button compact" href="/reviewer/policy">Support policy</Link>
          <form action={signOutReviewer}>
            <button className="button compact" type="submit"><Icon name="logout" />Sign out</button>
          </form>
        </nav>
      </Header>
      <ReviewerWorkspace />
    </div>
  );
}

export default function ReviewerPage() {
  return (
    <Suspense fallback={<main className="center screen muted">Opening reviewer workspace…</main>}>
      <Workspace />
    </Suspense>
  );
}
