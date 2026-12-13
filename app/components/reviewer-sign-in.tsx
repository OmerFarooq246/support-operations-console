"use client";

import { useState, type FormEvent } from "react";
import { api, jsonPost, RequestError } from "./api";
import { Notice } from "./ui";

export function ReviewerSignIn({ available, demo, expired }: {
  available: boolean;
  demo: { email: string; password: string } | null;
  expired: boolean;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/session", jsonPost({ email, password }));
      window.location.replace("/reviewer");
    } catch (failure) {
      setError(failure instanceof RequestError && [400, 401].includes(failure.status)
        ? "Invalid email or password. Check your credentials and try again."
        : "Reviewer sign-in is unavailable. Please try again shortly.");
      setBusy(false);
    }
  }

  if (!available) return <Notice tone="warning">Reviewer sign-in is unavailable in this environment.</Notice>;

  return (
    <>
      <form className="stack" method="post" onSubmit={signIn}>
        {expired && <Notice tone="warning">Your reviewer session ended. Sign in again to continue.</Notice>}
        {error && <Notice tone="error">{error}</Notice>}
        <label className="field">
          <span>Email address</span>
          <input type="email" name="email" required maxLength={254} autoComplete="username"
            value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label className="field">
          <span>Password</span>
          <input type="password" name="password" required maxLength={256} autoComplete="current-password"
            value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <button type="submit" className="button primary" disabled={busy}>{busy ? "Signing in…" : "Sign in to console"}</button>
      </form>
      {demo && (
        <section className="demo-sign-in stack" aria-labelledby="demo-reviewer-heading">
          <h2 id="demo-reviewer-heading" className="demo-sign-in-title">Demo reviewer sign-in</h2>
          <dl>
            <div><dt>Email</dt><dd>{demo.email}</dd></div>
            <div><dt>Password</dt><dd>{demo.password}</dd></div>
          </dl>
          <button type="button" className="button" disabled={busy} onClick={() => {
            setEmail(demo.email);
            setPassword(demo.password);
            setError("");
          }}>Use demo credentials</button>
        </section>
      )}
    </>
  );
}
