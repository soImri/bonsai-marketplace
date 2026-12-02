import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { cleanAccounts, mailPort, sourcesFor, Tracker } from "../src/kay-app.ts";
import type { MailPort } from "../src/mail.ts";
import * as F from "./fixtures.ts";

function fakePort(mails: Array<{ uri: string; content: string }>, failFor: RegExp | null = null): MailPort & { searched: string[] } {
  const searched: string[] = [];
  return {
    searched,
    async search(uri) {
      searched.push(uri);
      if (failFor && failFor.test(uri)) throw new Error("Account is connected but has not granted the access this capability needs");
      return uri.startsWith("gmail://") && !uri.includes("@") ? { items: mails.map((m) => ({ uri: m.uri })) } : { items: [] };
    },
    async read(uri) { return { content: mails.find((m) => m.uri === uri)!.content }; },
  };
}

test("refresh builds, saves and serves the board; Outlook not connected stays quiet", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "pt-"));
  const tracker = new Tracker(fakePort([F.SHOPIFY_SHIPPED, F.PROMO, F.STORE_SHIPPED_PAPER, F.UPS_DELIVERED_OTHER], /^outlook/), dir, () => new Date("2026-12-01T12:00:00Z"));
  assert.equal((await tracker.answer()).state, "never-run");
  const a = await tracker.refresh();
  assert.equal(a.state, "ready");
  assert.equal(a.board!.counts.emailsRead, 4);
  assert.equal(a.board!.counts.packages, 2);
  assert.equal(a.board!.late.length, 1);
  assert.deepEqual(a.board!.accounts.map((x) => [x.account, x.ok, x.quiet ?? false]), [["Gmail (default account)", true, false], ["Outlook (default account)", false, true]]);
  const saved = JSON.parse(await readFile(path.join(dir, "board.json"), "utf8"));
  assert.equal(saved.counts.packages, 2);
  // A fresh tracker over the same folder serves the saved board without reading mail.
  const again = new Tracker(fakePort([]), dir);
  assert.equal((await again.answer()).board!.counts.packages, 2);
});

test("every source failing reads as no mail access, not as no packages", async () => {
  const tracker = new Tracker(fakePort([], /./), null);
  assert.equal((await tracker.refresh()).state, "no-mail-access");
});

test("two refreshes at once share one scan", async () => {
  const port = fakePort([F.SHOPIFY_SHIPPED]);
  const tracker = new Tracker(port, null);
  await Promise.all([tracker.refresh(), tracker.refresh()]);
  assert.equal(port.searched.filter((u) => u === "gmail://").length, 1);
});

test("extra accounts: only plain addresses or ids, deduplicated, at most six", () => {
  assert.deepEqual(cleanAccounts(["Me@Example.com", "me@example.com", "@100000000000000000001", "gmail://evil", "../x", 3]), ["me@example.com", "100000000000000000001"]);
  assert.deepEqual(sourcesFor({ extraAccounts: ["me@example.com", "me@outlook.com"] }).map((s) => `${s.provider}:${s.account}`), ["gmail:", "outlook:", "gmail:me@example.com", "outlook:me@outlook.com"]);
});

test("the mail port can only search and read", async () => {
  const calls: string[] = [];
  const uri = {
    search: async (u: string) => { calls.push(`search ${u}`); return { uri: u, query: "", items: [] }; },
    read: async (u: string) => { calls.push(`read ${u}`); return { uri: u, content: "x", mimeType: "text/markdown" }; },
    list: async () => { throw new Error("list must not be called"); },
    write: async () => { throw new Error("write must not be called"); },
    edit: async () => { throw new Error("edit must not be called"); },
    delete: async () => { throw new Error("delete must not be called"); },
  };
  const port = mailPort(uri as never);
  assert.deepEqual(Object.keys(port).sort(), ["read", "search"]);
  await port.search("gmail://", "q", 5);
  await port.read("gmail://messages/1");
  assert.deepEqual(calls, ["search gmail://", "read gmail://messages/1"]);
});

test("no plugin source calls a mail-changing verb", async () => {
  for (const file of ["src/kay-app.ts", "src/mail.ts", "src/extract.ts", "src/merge.ts", "ui.tsx"]) {
    const text = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(text, /uri\.(write|edit|delete)\(|outbox|removeLabels|addLabels/, file);
  }
});

test("a refresh that reads no mail keeps the last good board and says why", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "pt-"));
  const good = new Tracker(fakePort([F.SHOPIFY_SHIPPED]), dir, () => new Date("2026-12-01T12:00:00Z"));
  assert.equal((await good.refresh()).board!.counts.packages, 1);
  const expired = new Tracker(fakePort([], /./), dir, () => new Date("2026-12-02T12:00:00Z"));
  const a = await expired.refresh();
  assert.equal(a.state, "ready");
  assert.equal(a.board!.counts.packages, 1);
  assert.match(a.lastError ?? "", /last good refresh/);
  const saved = JSON.parse(await readFile(path.join(dir, "board.json"), "utf8"));
  assert.equal(saved.counts.packages, 1);
});
