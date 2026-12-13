import type { Metadata } from "next";
import { Mona_Sans } from "next/font/google";
import "./globals.css";

const mona = Mona_Sans({ variable: "--font-mona-sans", subsets: ["latin"], weight: "variable" });

export const metadata: Metadata = {
  title: "Support Ops",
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
    <html lang="en" data-type="software" data-radius="soft" className={mona.variable}>
      <body>{children}</body>
    </html>
  );
}
