"use client";

import Link from "next/link";
import { useState } from "react";
import type { FormEvent } from "react";
import { errorMessage, post, useResource } from "./api";
import type { Session } from "./api";
import { Mark, Notice } from "./presentation";

export function ReviewerLogin() {
  const session = useResource<{
    session: Session | null;
    demoReviewer: { email: string; password: string } | null;
  }>("/api/session?role=reviewer");
  const demo = session.data?.demoReviewer;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setError("");
    setBusy(true);
    try {
      await post("/api/session", { email: values.get("email"), password: values.get("password") });
      form.reset();
      window.location.replace("/reviewer");
    } catch (error) {
      setError(errorMessage(error, "Couldn’t sign in. Try again."));
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <div className="login-layout" data-enter>
        <section className="login-intro" aria-labelledby="product-title">
          <div className="brand"><Mark /><span>Support Ops</span></div>
          <div className="login-story">
            <h1 id="product-title">Support for orders, refunds, and cancellations</h1>
            <p>The support agent answers order questions and handles routine requests. Reviewers decide which escalated actions can proceed.</p>
          </div>
          <div className="login-capabilities" aria-label="Support workflow">
            <span><Mark variant="chat" /> Customer requests</span>
            <span><Mark variant="file" /> Order evidence</span>
            <span><Mark variant="inbox" /> Reviewer decisions</span>
          </div>
        </section>
        <section className="login-access" aria-labelledby="reviewer-login-heading">
          <div className="login-access-inner">
            <h2 id="reviewer-login-heading">Reviewer portal</h2>
            {session.data?.session ? (
              <Link href="/reviewer" className="button primary login-primary">Open reviewer portal <span aria-hidden="true">→</span></Link>
            ) : (
              <>
                <p>Sign in to review refunds and cancellations.</p>
                <form className="entry-form" method="post" onSubmit={signIn}>
                  <label htmlFor="reviewer-email">Email</label>
                  <input id="reviewer-email" name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} required />
                  <label htmlFor="reviewer-password">Password</label>
                  <input id="reviewer-password" name="password" type="password" autoComplete="current-password" maxLength={256} required />
                  {error && <Notice error>{error}</Notice>}
                  <button className="button primary login-primary" disabled={busy || (!session.data && !session.error)}>{busy ? "Signing in…" : "Sign in"} <span aria-hidden="true">→</span></button>
                </form>
              </>
            )}
            {demo && !session.data?.session && (
              <section className="demo-account" aria-labelledby="demo-account-title">
                <h3 id="demo-account-title">Demo reviewer account</h3>
                <dl>
                  <div><dt>Email</dt><dd>{demo.email}</dd></div>
                  <div><dt>Password</dt><dd>{demo.password}</dd></div>
                </dl>
              </section>
            )}
            <div className="login-alternate">
              <h3>Customer portal</h3>
              <p>Get help with an order or try the demo chat.</p>
              <Link className="button secondary" href="/customer"><Mark variant="chat" /> Open customer portal <span aria-hidden="true">↗</span></Link>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
