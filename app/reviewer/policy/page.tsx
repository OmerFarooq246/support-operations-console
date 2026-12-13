import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { pageSession } from "../../components/page-session";
import { amount } from "../../components/review-format";
import { policyReasons } from "../../components/review-policy";
import { Header, Icon } from "../../components/ui";
import { policyVersion, reviewThreshold } from "@/lib/server/policy";

export const metadata: Metadata = { title: "Support policy" };

async function PolicyReference() {
  if (!await pageSession("reviewer")) redirect("/");
  const threshold = amount(reviewThreshold);

  return (
    <div className="screen">
      <Header subtitle="Reviewer Workspace">
        <Link className="button compact" href="/reviewer"><Icon name="back" />Back to review queue</Link>
      </Header>
      <main className="frame policy-page stack spacious">
        <div className="stack tight">
          <h1>Support policy</h1>
          <p className="muted">Policy version <time dateTime={policyVersion}>{policyVersion}</time></p>
        </div>
        <section className="panel padded stack">
          <h2>Refunds and cancellations</h2>
          <dl className="policy-rules">
            <div>
              <dt>When review is required</dt>
              <dd>Eligible refunds and paid cancellations go to a reviewer at {threshold} in captured payment or more. The action stays pending until approval. At approval, the system rechecks eligibility and the saved terms.</dd>
            </div>
            <div>
              <dt>Cancellation eligibility</dt>
              <dd>An order can be canceled while confirmed or preparing. Cancellation changes fulfillment status. A refund is a separate request.</dd>
            </div>
            <div>
              <dt>Refund eligibility</dt>
              <dd>A paid order must be canceled or returned, with a confirmed captured amount and no prior refund. This workflow records one full refund per eligible order.</dd>
            </div>
          </dl>
        </section>
        <section className="stack" aria-labelledby="reason-codes">
          <h2 id="reason-codes">Reason codes</h2>
          {policyReasons.map(({ heading, entries }) => (
            <section className="panel padded stack" key={heading}>
              <h3>{heading}</h3>
              <dl className="policy-codes">
                {entries.map(({ code, summary, detail }) => (
                  <div className="policy-code" id={code} key={code} tabIndex={-1}>
                    <dt><code>{code}</code></dt>
                    <dd><strong>{summary}</strong><p className="small muted">{detail}</p></dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </section>
      </main>
    </div>
  );
}

export default function PolicyPage() {
  return (
    <Suspense fallback={<main className="center screen muted">Opening support policy…</main>}>
      <PolicyReference />
    </Suspense>
  );
}
