import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Support Operations Console", template: "%s | Support Operations Console" },
  description: "Customer support and escalation review for the demo ecommerce store.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
