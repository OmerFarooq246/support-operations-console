import "dotenv/config";
import type { FulfillmentStatus, PaymentStatus } from "../generated/prisma/client";
import { db } from "../lib/server/db";

const customers = [
  { id: "demo-customer-1", displayName: "Demo Customer One", demo: true },
  { id: "demo-customer-2", displayName: "Demo Customer Two", demo: true },
];
const scenarios: [string, FulfillmentStatus, PaymentStatus, number][] = [
  ["1041", "confirmed", "unpaid", 500_000],
  ["1042", "preparing", "paid", 350_000],
  ["1043", "returned", "paid", 450_000],
  ["1044", "shipped", "paid", 130_000],
  ["1045", "returned", "paid", 1_500_000],
  ["1046", "confirmed", "paid", 1_900_000],
  ["1047", "canceled", "unpaid", 210_000],
  ["1048", "returned", "paid", 950_000],
  ["1049", "returned", "paid", 1_800_000],
  ["1050", "delivered", "paid", 125_000],
  ["2041", "returned", "paid", 700_000],
];

async function seed() {
  const client = db();
  await client.$transaction(async (tx) => {
    for (const customer of customers) {
      await tx.customer.upsert({ where: { id: customer.id }, create: customer, update: {} });
    }
    for (const [id, fulfillment, payment, totalMinor] of scenarios) {
      await tx.order.upsert({
        where: { id },
        create: {
          id, fulfillment, payment, totalMinor,
          customerId: id.startsWith("2") ? customers[1].id : customers[0].id,
          capturedAmountMinor: payment === "paid" ? totalMinor : null,
          orderedAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        },
        update: {},
      });
    }
    const customerId = customers[0].id;
    const key = "seed-refund-1048";
    const existing = await tx.supportRequest.findUnique({ where: { customerId_key: { customerId, key } } });
    if (!existing) {
      const conversation = await tx.conversation.create({ data: { customerId } });
      const message = await tx.message.create({
        data: { conversationId: conversation.id, role: "customer", text: "Refund order 1048." },
      });
      const request = await tx.supportRequest.create({
        data: {
          customerId, conversationId: conversation.id, messageId: message.id, orderId: "1048",
          key, fingerprint: key, status: "executed", reason: "refund_executed", reply: "Your refund was recorded.",
        },
      });
      await tx.refund.create({ data: { requestId: request.id, orderId: "1048", amountMinor: 950_000 } });
    }
  });
}

seed().catch(() => {
  console.error("Could not seed the support console database.");
  process.exitCode = 1;
}).finally(() => db().$disconnect());
