import Link from "next/link";
import type { ReactNode } from "react";
import { Mark } from "./presentation";

export function ReviewerShell({ signedIn, onSignOut, children }: {
  signedIn: boolean;
  onSignOut: () => void;
  children: ReactNode;
}) {
  return (
    <div className="workspace">
      <a className="skip-link" href="#main">Skip to content</a>
      <aside className="rail">
        <Link className="brand" href="/login"><Mark /><span>Support Ops</span></Link>
        <nav aria-label="Portals" className="navigation">
          <Link href="/reviewer" aria-current="page"><Mark variant="inbox" /> Reviewer portal</Link>
          <Link href="/customer"><Mark variant="chat" /> Customer portal</Link>
        </nav>
      </aside>
      <div className="work-area">
        <header className="topbar">
          <div className="breadcrumb"><span>Reviewer portal</span><span aria-hidden="true">/</span><strong>Requests</strong></div>
          {signedIn && <button className="text-button" onClick={onSignOut}>Sign out</button>}
        </header>
        <main id="main" className="main-content" tabIndex={-1}>{children}</main>
      </div>
    </div>
  );
}

export function CustomerShell({ customer, onSignOut, children }: {
  customer?: string;
  onSignOut: () => void;
  children: ReactNode;
}) {
  return (
    <div className="customer-workspace">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="customer-topbar">
        <div className="customer-brand">
          <Link className="brand" href="/login"><Mark /><span>Support Ops</span></Link>
          <span className="customer-portal-label">Customer portal</span>
        </div>
        <nav className="customer-nav" aria-label="Customer portal">
          <Link className="text-button" href="/reviewer">Reviewer portal <span aria-hidden="true">↗</span></Link>
          {customer && <div className="identity"><span>{customer}</span><button className="text-button" onClick={onSignOut}>End session</button></div>}
        </nav>
      </header>
      <main id="main" className="customer-content" tabIndex={-1}>{children}</main>
    </div>
  );
}
