import assert from "node:assert/strict";
import test from "node:test";

import { extract, type Extracted } from "../src/extract.ts";
import { parseMessage } from "../src/mail.ts";
import { christmasFlag, mergePackages } from "../src/merge.ts";
import * as F from "./fixtures.ts";

const facts = (...ms: Array<{ uri: string; content: string }>): Extracted[] =>
  ms.map((m) => extract(parseMessage(m.uri, m.content))).flatMap((r) => (r.kind === "package" ? [r.facts] : []));
const board = (today: string, ...ms: Array<{ uri: string; content: string }>) =>
  mergePackages(facts(...ms), { today, generatedAt: `${today}T12:00:00Z`, emailsRead: ms.length, accounts: [] });

test("a store email and a carrier email for one tracking number make one delivered card", () => {
  const b = board("2026-11-25", F.STORE_SHIPPED_PAPER, F.UPS_DELIVERED_OTHER);
  assert.equal(b.counts.packages, 1);
  const [card] = b.delivered;
  assert.equal(card!.item, "Linen notebook set");
  assert.equal(card!.store, "The Paper Shop");
  assert.equal(card!.status, "delivered");
  assert.equal(card!.emails.length, 2);
});

test("a carrier email joins the store's order by order number", () => {
  const b = board("2026-11-24", F.OAKHOUSE_SHIPPED, F.HTML_RYDER);
  assert.equal(b.counts.packages, 1);
  const [card] = b.coming;
  assert.equal(card!.status, "out_for_delivery");
  assert.equal(card!.item, "Oak 90\" Sofa - Moss");
  assert.equal(card!.expected, "2026-11-24");
});

test("expected after Dec 24 is flagged late and leads the board", () => {
  const b = board("2026-12-01", F.SHOPIFY_SHIPPED, F.INJECTION);
  assert.equal(b.late.length, 1);
  assert.equal(b.late[0]!.store, "Fern & Kettle");
  assert.equal(b.late[0]!.christmas, "late");
  assert.equal(b.coming[0]!.christmas, "ok");
  assert.equal(b.counts.late, 1);
});

test("Christmas flags only in season; delayed with no date is at risk", () => {
  assert.equal(christmasFlag({ status: "delayed", expected: null }, "2026-12-03"), "at-risk");
  assert.equal(christmasFlag({ status: "shipped", expected: "2026-12-27" }, "2026-12-26"), null);
  assert.equal(christmasFlag({ status: "delivered", expected: "2026-12-27" }, "2026-12-03"), null);
});

test("an old update with a passed date goes to No news lately, not On the way", () => {
  const b = board("2026-12-01", F.OAKHOUSE_SHIPPED, F.HTML_RYDER);
  assert.equal(b.coming.length, 0);
  assert.equal(b.quiet.length, 1);
});
