import test from "node:test";
import assert from "node:assert/strict";
import { paidProduct, PRODUCTS } from "../lib/catalog.js";
const s = (servizio, amount, extra = {}) => ({ mode: "payment", payment_status: "paid", currency: "eur", amount_total: amount, metadata: { servizio }, ...extra });
test("every catalog product is accepted only at its exact price", () => {
  for (const [id, p] of Object.entries(PRODUCTS)) {
    assert.equal(paidProduct(s(id, p.amount)).credits, p.credits);
    assert.equal(paidProduct(s(id, p.amount - 1)), null);
  }
});
test("unknown, unpaid or subscription sessions are rejected", () => {
  assert.equal(paidProduct(s("gratis", 0)), null);
  assert.equal(paidProduct(s("consulto_singolo_30", 3000, { payment_status: "unpaid" })), null);
  assert.equal(paidProduct(s("consulto_singolo_30", 3000, { mode: "subscription" })), null);
  assert.equal(paidProduct(s("__proto__", 3000)), null);
});
