"use client";

import { useEffect, useState } from "react";
import { api, jsonPost, RequestError, type Customer } from "./api";
import { Icon, Notice } from "./ui";

export function CustomerPicker() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [signInError, setSignInError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void api<{ customers: Customer[] }>("/api/demo/session", { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setCustomers(data.customers);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(error instanceof RequestError && error.code === "demo_unavailable"
          ? "Demo customer chat is unavailable in this environment."
          : "Couldn’t load demo customers. Please try again.");
        setLoading(false);
      });
    return () => controller.abort();
  }, [retry]);

  async function startChat(userId: string) {
    setSelected(userId);
    setSignInError("");
    try {
      await api("/api/demo/session", jsonPost({ role: "customer", userId }));
      // Reload the chat route with the newly issued customer cookie.
      window.location.replace("/chat");
    } catch {
      setSelected(null);
      setSignInError("Couldn’t open the chat. Please try again.");
    }
  }

  if (loading) return <p className="muted inline" role="status"><Icon name="loading" size={15} className="spinner" />Loading demo customers…</p>;

  if (loadError) {
    return (
      <div className="stack">
        <Notice tone="warning">{loadError}</Notice>
        <button type="button" className="button" onClick={() => { setLoading(true); setLoadError(""); setRetry((value) => value + 1); }}>
          Check again
        </button>
      </div>
    );
  }

  if (!customers.length) return <Notice>No demo customers are available.</Notice>;

  return (
    <div className="stack">
      {signInError && <Notice tone="error">{signInError}</Notice>}
      {customers.map((customer) => (
        <button key={customer.id} type="button" className="button customer-choice" disabled={selected !== null}
          onClick={() => void startChat(customer.id)}>
          {selected === customer.id ? "Opening chat…" : customer.displayName}
          <Icon name="chevron" size={14} />
        </button>
      ))}
    </div>
  );
}
