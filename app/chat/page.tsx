import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { db } from "@/lib/server/db";
import { CustomerChat } from "../components/customer-chat";
import { CustomerPicker } from "../components/customer-picker";
import { pageSession } from "../components/page-session";
import { Header } from "../components/ui";

export const metadata: Metadata = { title: "Customer Support" };

async function Chat({ searchParams }: { searchParams: Promise<{ choose?: string }> }) {
  const { choose } = await searchParams;
  if (choose !== "1") {
    const id = await pageSession("customer");
    if (id) {
      const profile = await db().customer.findUnique({
        where: { id },
        select: {
          id: true,
          displayName: true,
          requests: {
            where: { conversation: { customerId: id } },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: {
              id: true, conversationId: true, status: true, reply: true,
              message: { select: { text: true } },
            },
          },
        },
      });
      if (profile) {
        const { requests, ...customer } = profile;
        const history = requests.map(({ id: requestId, message, ...result }) => ({
          ...result, requestId, message: message.text,
        }));
        return <CustomerChat key={customer.id} customer={customer} history={history} />;
      }
    }
  }

  return (
    <div className="screen">
      <Header subtitle="Customer Chat">
        <Link className="button compact" href="/">Reviewer sign-in</Link>
      </Header>
      <main className="center">
        <section className="panel auth padded stack spacious">
          <div className="stack tight">
            <h1>Customer chat portal</h1>
            <p className="muted">Choose a demo customer to ask about orders, refunds, or cancellations.</p>
          </div>
          <CustomerPicker />
        </section>
      </main>
    </div>
  );
}

export default function ChatPage({ searchParams }: { searchParams: Promise<{ choose?: string }> }) {
  return (
    <Suspense fallback={<main className="center screen muted">Opening support chat…</main>}>
      <Chat searchParams={searchParams} />
    </Suspense>
  );
}
