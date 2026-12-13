"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Mark } from "./presentation";

export function Shell({ mode, sessionLabel, onSignOut, children }: {
  mode: "reviewer" | "customer";
  sessionLabel?: string;
  onSignOut?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="workspace">
      <a className="skip-link" href="#main">Skip to content</a>
      <aside className="rail">
        <Link className="brand" href="/">
          <Mark />
          <span>Support Ops<small>OPERATIONS CONSOLE</small></span>
        </Link>
        <nav aria-label="Workspace" className="navigation">
          <span className="nav-label">Workspace</span>
          <Link href="/" aria-current={mode === "reviewer" ? "page" : undefined}>
            <Mark variant="inbox" /> Review queue
          </Link>
          <Link href="/chat" aria-current={mode === "customer" ? "page" : undefined}>
            <Mark variant="chat" /> Customer chat
          </Link>
        </nav>
        <div className="rail-footer">
          <span className="environment-dot" />
          <span>Assessment workspace</span>
        </div>
      </aside>
      <div className="work-area">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><span aria-hidden="true">/</span><strong>{mode === "reviewer" ? "Review queue" : "Customer chat"}</strong></div>
          {sessionLabel && <div className="identity"><span>{sessionLabel}</span>{onSignOut && <button className="text-button" onClick={onSignOut}>Sign out</button>}</div>}
        </header>
        <main id="main" className="main-content app-frame" tabIndex={-1}>{children}</main>
      </div>
    </div>
  );
}
