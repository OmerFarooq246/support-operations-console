import "dotenv/config";
import type { ActionKind, FulfillmentStatus } from "../generated/prisma/client";
import { decideEscalation } from "../lib/server/actions";
import { db } from "../lib/server/db";
import { demoReviewerSubject } from "../lib/server/demo-reviewer";
import { handleMessage } from "../lib/server/messages";

type Scenario = {
  id: string;
  customer: string;
  action: ActionKind;
  fulfillment: FulfillmentStatus;
  amount: number;
  decision?: "approve" | "reject";
};

const first = "demo-customer-1";
const second = "demo-customer-2";
const scenarios: Scenario[] = [
  { id: "9101", customer: first, action: "refund", fulfillment: "returned", amount: 1_500_000 },
  { id: "9102", customer: second, action: "cancellation", fulfillment: "preparing", amount: 1_900_000 },
  { id: "9103", customer: second, action: "refund", fulfillment: "returned", amount: 2_150_000 },
  { id: "9104", customer: first, action: "cancellation", fulfillment: "confirmed", amount: 1_750_000 },
  { id: "9105", customer: first, action: "cancellation", fulfillment: "preparing", amount: 1_600_000, decision: "approve" },
  { id: "9106", customer: second, action: "refund", fulfillment: "returned", amount: 1_850_000, decision: "reject" },
  { id: "9107", customer: first, action: "cancellation", fulfillment: "shipped", amount: 1_650_000 },
  { id: "9108", customer: second, action: "refund", fulfillment: "delivered", amount: 1_550_000 },
];

async function seedReviewerDemo() {
  const client = db();
  const customers = await client.customer.count({ where: { id: { in: [first, second] }, demo: true } });
  if (customers !== 2) throw new Error("Run pnpm db:seed to create both demo customers first.");
  if (!process.env.GEMINI_API_KEY) throw new Error("Configure GEMINI_API_KEY before generating reviewer demo cases.");

  let unexpected = false;
  for (const { id, customer, action, fulfillment, amount, decision } of scenarios) {
    const key = `reviewer-demo-${id}`;
    let request = await client.supportRequest.findUnique({
      where: { customerId_key: { customerId: customer, key } }, include: { escalation: true },
    });
    if (!request || (request.status === "failed" && !request.actionOutcome)) {
      const order = await client.order.upsert({
        where: { id },
        create: { id, customerId: customer, fulfillment, totalMinor: amount, payment: "paid", capturedAmountMinor: amount },
        update: {},
      });
      if (order.customerId !== customer || order.fulfillment !== fulfillment || order.payment !== "paid"
        || order.capturedAmountMinor !== amount || order.totalMinor !== amount) {
        throw new Error(`Order #${id} conflicts with the reviewer demo fixture.`);
      }
      const message = action === "refund" ? `Please refund order ${id}.` : `Please cancel order ${id}.`;
      const attempt = request ? `${key}-retry` : key;
      await handleMessage({ userId: customer, message }, attempt);
      request = await client.supportRequest.findUniqueOrThrow({
        where: { customerId_key: { customerId: customer, key: attempt } }, include: { escalation: true },
      });
    }
    const escalation = request.escalation;
    const expectsRefusal = fulfillment === "shipped" || fulfillment === "delivered";
    if (request.orderId !== id || (expectsRefusal ? request.status !== "refused" : escalation?.action !== action)) {
      console.error(`#${id} produced ${request.status} (${request.reason ?? "no recorded reason"}).`);
      unexpected = true;
      continue;
    }
    const result = decision && escalation?.status === "pending"
      ? (await decideEscalation(escalation.id, demoReviewerSubject, decision, escalation.version)).escalation.status
      : escalation?.status ?? request.status;
    console.log(`#${id} ${action}: ${result}`);
  }
  if (unexpected) process.exitCode = 1;
}

seedReviewerDemo().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Could not generate the reviewer demo cases.");
  process.exitCode = 1;
}).finally(() => db().$disconnect());
