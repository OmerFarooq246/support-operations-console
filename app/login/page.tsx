import type { Metadata } from "next";
import { ReviewerLogin } from "../components/reviewer-login";

export const metadata: Metadata = { title: "Sign in | Support Ops" };

export default function Page() {
  return <ReviewerLogin />;
}
