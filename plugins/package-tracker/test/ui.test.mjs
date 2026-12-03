import assert from "node:assert/strict";
import test from "node:test";

import { mergePackages } from "../src/merge.ts";
import { extract } from "../src/extract.ts";
import { parseMessage } from "../src/mail.ts";
import { openPage } from "./page-harness.mjs";
import * as F from "./fixtures.ts";

function boardFrom(today, ...mails) {
  const facts = mails.map((m) => extract(parseMessage(m.uri, m.content))).filter((r) => r.kind === "package").map((r) => r.facts);
  return mergePackages(facts, { today, generatedAt: `${today}T12:00:00Z`, emailsRead: mails.length, accounts: [{ account: "Gmail (default account)", ok: true, emails: mails.length }] });
}
const ready = (board) => ({ state: "ready", board, refreshing: false, lastError: null, settings: { extraAccounts: [] } });

test("late packages lead the page with the red Christmas flag", async () => {
  const board = boardFrom("2026-12-01", F.SHOPIFY_SHIPPED, F.INJECTION, F.STORE_SHIPPED_PAPER, F.UPS_DELIVERED_OTHER);
  const page = await openPage(async () => ready(board));
  assert.match(page.text(), /1 package won't make it by Christmas/);
  assert.equal(page.q('[data-testid="late"] [data-testid="package-card"]').length, 1);
  assert.match(page.q('[data-testid="late"]')[0].textContent, /Cast iron kettle, matte black/);
  assert.match(page.text(), /Won't make it by Christmas/);
  assert.match(page.text(), /Last update from email, /);
  // Delivered is folded until opened.
  assert.equal(page.q('[data-testid="delivered"] [data-testid="package-card"]').length, 0);
  await page.click(page.q('[data-testid="delivered"] button')[0].textContent);
  assert.equal(page.q('[data-testid="delivered"] [data-testid="package-card"]').length, 1);
  await page.close();
});

test("Track opens the carrier page in the browser, only on click", async () => {
  const board = boardFrom("2026-12-01", F.SHOPIFY_SHIPPED);
  const page = await openPage(async () => ready(board));
  assert.equal(page.opened.length, 0);
  await page.click("Track");
  assert.deepEqual(JSON.parse(JSON.stringify(page.opened)), [{ url: "https://www.ups.com/WebTracking?trackNums=1Z999AA10123456784", target: "external" }]);
  await page.close();
});

test("Email opens the message in Bonsai under the account it came from", async () => {
  const board = boardFrom("2026-12-01", F.SHOPIFY_SHIPPED);
  const page = await openPage(async () => ready(board));
  await page.click("Email");
  assert.equal(page.opened.length, 1);
  assert.match(page.opened[0].reference, /^gmail:\/\//);
  await page.close();
});

test("first open with no board reads mail once, then shows it", async () => {
  const board = boardFrom("2026-12-01", F.INJECTION);
  let refreshed = 0;
  const page = await openPage(async (endpoint) => {
    if (endpoint === "refresh") { refreshed++; return ready(board); }
    return refreshed ? ready(board) : { state: "never-run", board: null, refreshing: false, lastError: null, settings: { extraAccounts: [] } };
  });
  assert.equal(refreshed, 1);
  assert.match(page.text(), /On the way/);
  assert.match(page.text(), /Everything on its way is due by Christmas Eve/);
  await page.close();
});

test("no mail access is its own state, never an empty board", async () => {
  const board = { ...boardFrom("2026-12-01"), accounts: [{ account: "Gmail (default account)", ok: false, message: "Not connected, or Bonsai needs you to sign in again.", emails: 0 }] };
  const page = await openPage(async () => ({ ...ready(board), state: "no-mail-access" }));
  assert.match(page.text(), /can't read your mail yet/);
  assert.doesNotMatch(page.text(), /Nothing on the way/);
  await page.close();
});
