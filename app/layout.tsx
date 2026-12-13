import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geist = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Support Ops | Review queue",
  description: "Review refund and cancellation requests, inspect order evidence, and record support decisions.",
  openGraph: {
    type: "website",
    title: "Support Ops",
    description: "Review refund and cancellation requests, inspect order evidence, and record support decisions.",
  },
  other: { "page-type": "software", "site-kind": "software" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-type="software" data-radius="soft" className={`${geist.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
