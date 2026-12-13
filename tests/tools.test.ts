import assert from "node:assert/strict";
import { test } from "node:test";
import { groundedOrder, tools } from "../lib/server/tools";

test("an explicit current order reference takes precedence over customer history", () => {
  assert.equal(groundedOrder("1043", "Cancel order #1043", ["Order 1042 is late"]), true);
  assert.equal(groundedOrder("1042", "Cancel order #1043", ["Order 1042 is late"]), false);
});

test("a follow-up can use a single unambiguous customer-supplied order reference", () => {
  assert.equal(groundedOrder("1043", "Refund it", ["Where is order 1043?"]), true);
  assert.equal(groundedOrder("1043", "Refund it", ["Order 1043", "Order 2041"]), false);
  assert.equal(groundedOrder("1043", "Please refund PKR 1043", []), false);
  assert.equal(groundedOrder("1043", "#1043", ["Order 2041"]), true);
});

test("bulk requests do not authorize a single inferred target", () => {
  assert.equal(groundedOrder("1043", "Cancel orders 1043 and 1044", []), false);
  assert.equal(groundedOrder("1043", "Cancel all orders from yesterday", ["Order 1043"]), false);
  assert.equal(groundedOrder("1043", "Cancel them", ["Order 1043"]), false);
});

test("tools reject model-supplied identity and invalid date filters", () => {
  const details = tools.get_order_details.schema;
  assert.equal(details.safeParse({ orderId: "1043" }).success, true);
  assert.equal(details.safeParse({ orderId: "1043", userId: "demo-customer-2" }).success, false);

  const list = tools.list_orders.schema;
  assert.equal(list.safeParse({ relativeDay: "yesterday" }).success, true);
  assert.equal(list.safeParse({ relativeDay: "yesterday", from: "2026-12-12" }).success, false);
  assert.equal(list.safeParse({ from: "2026-12-13", through: "2026-12-12" }).success, false);
});
