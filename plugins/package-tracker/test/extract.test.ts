import assert from "node:assert/strict";
import test from "node:test";

import { extract, firstDate, htmlToText } from "../src/extract.ts";
import { parseMessage } from "../src/mail.ts";
import * as F from "./fixtures.ts";

const run = (m: { uri: string; content: string }) => extract(parseMessage(m.uri, m.content));
const facts = (m: { uri: string; content: string }) => {
  const r = run(m);
  assert.equal(r.kind, "package", JSON.stringify(r));
  return (r as Extract<typeof r, { kind: "package" }>).facts;
};

test("Shopify shipped email: store, order, UPS number and link, wrapped item, arrival date", () => {
  const f = facts(F.SHOPIFY_SHIPPED);
  assert.equal(f.status, "shipped");
  assert.equal(f.store, "Fern & Kettle");
  assert.equal(f.storeSource, "sender");
  assert.equal(f.orderNumber, "88412");
  assert.deepEqual(f.trackingNumbers, ["1Z999AA10123456784"]);
  assert.equal(f.carrier, "UPS");
  assert.match(f.trackingUrl ?? "", /ups\.com/);
  assert.equal(f.item, "Cast iron kettle, matte black");
  assert.equal(f.expected, "2026-12-29");
  assert.equal(f.emailDate, "2026-12-01T15:02:00.000Z");
});

test("carrier email names the shipper from the body and the delivery date", () => {
  const f = facts(F.UPS_DELIVERED_OTHER);
  assert.equal(f.status, "delivered");
  assert.equal(f.store, "The Paper Shop");
  assert.equal(f.storeSource, "body");
  assert.equal(f.deliveredOn, "2026-11-23");
  assert.deepEqual(f.trackingNumbers, ["1Z111BB20234567891"]);
});

test("the date comes from the date line, never from a Cc line", () => {
  assert.equal(parseMessage(F.DELAYED.uri, F.DELAYED.content).date, "2026-12-02T01:55:00.000Z");
});

test("item under an Item: label, and the line above Qty", () => {
  assert.equal(facts(F.STORE_SHIPPED_PAPER).item, "Linen notebook set");
  assert.equal(facts(F.OAKHOUSE_SHIPPED).item, "Oak 90\" Sofa - Moss");
  assert.equal(facts(F.OAKHOUSE_SHIPPED).expected, "2026-11-26");
  assert.equal(facts(F.OAKHOUSE_SHIPPED).expectedIsLatest, true);
});

test("delay email: status delayed, multi-line order number", () => {
  const f = facts(F.DELAYED);
  assert.equal(f.status, "delayed");
  assert.equal(f.orderNumber, "W1234567890");
});

test("HTML email: text extracted, logo skipped, order and window date found", () => {
  const f = facts(F.HTML_RYDER);
  assert.equal(f.status, "out_for_delivery");
  assert.equal(f.orderNumber, "1000042");
  assert.equal(f.store, "Oakhouse");
  assert.equal(f.carrier, "Ryder");
  assert.equal(f.imageUrl, null);
  assert.equal(f.expected, "2026-11-24");
});

test("not parcels: promotions, replies, food delivery, newsletters", () => {
  for (const m of [F.PROMO, F.REPLY, F.FOOD, F.NEWSLETTER]) assert.equal(run(m).kind, "ignore", m.content.slice(0, 60));
});

test("instructions inside an email are data: only logistics come out", () => {
  const f = facts(F.INJECTION);
  assert.equal(f.status, "shipped");
  assert.equal(f.carrier, "FedEx");
  assert.deepEqual(f.trackingNumbers, ["7712345678901"]);
  assert.equal(f.expected, "2026-12-02");
  const keys = Object.keys(f).sort();
  assert.deepEqual(keys, ["carrier", "deliveredOn", "emailDate", "expected", "expectedIsLatest", "imageUrl", "item", "orderNumber", "sourceUri", "status", "store", "storeSource", "subject", "trackingNumbers", "trackingUrl", "webLink"]);
  assert.ok(!JSON.stringify(f).includes("evil@example.com"));
});

test("dates: month names, US numeric, relative, weekday", () => {
  assert.equal(firstDate("Nov 26, 2026", "2026-11-11"), "2026-11-26");
  assert.equal(firstDate("on 11/24/26", "2026-11-20"), "2026-11-24");
  assert.equal(firstDate("Tuesday, November 24th 2026", "2026-11-20"), "2026-11-24");
  assert.equal(firstDate("3 Jan", "2026-12-20"), "2027-01-03");
  assert.equal(firstDate("tomorrow", "2026-12-01"), "2026-12-02");
  assert.equal(firstDate("by Friday", "2026-12-01"), "2026-12-04");
});

test("htmlToText keeps block breaks and decodes entities", () => {
  assert.equal(htmlToText("<p>Fish &amp; chips</p><p>Qty:&nbsp;1</p>"), "Fish & chips\nQty: 1");
});
