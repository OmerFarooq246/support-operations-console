import type { Metadata } from "next";
import { CustomerChat } from "../components/customer-chat";

export const metadata: Metadata = { title: "Customer portal | Support Ops" };

export default function Page() {
  return <CustomerChat />;
}
