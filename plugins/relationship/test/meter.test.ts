import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { Meter } from "../src/kay-app.ts";
import { HEART_POINTS, START_POINTS, tierOf } from "../src/meter.ts";

const scorer = (score: number, confidence = 0.9) => async () => ({ score, confidence });

test("a rude message costs a heart, once per message", async () => {
  const meter = new Meter(scorer(0), await mkdtemp(path.join(tmpdir(), "rel-")));
  const first = await meter.record({ id: "a", text: "you are useless" });
  assert.equal(first.heart, -1);
  assert.equal(first.points, START_POINTS - HEART_POINTS);
  const again = await meter.record({ id: "a", text: "you are useless" });
  assert.equal(again.heart, 0);
  assert.equal(again.points, START_POINTS - HEART_POINTS);
});

test("neutral and unsure messages change nothing", async () => {
  assert.equal((await new Meter(scorer(2), null).record({ id: "a", text: "list my files" })).heart, 0);
  assert.equal((await new Meter(scorer(4, 0.3), null).record({ id: "a", text: "thanks" })).heart, 0);
});

test("without System One nothing counts", async () => {
  const meter = new Meter(async () => {
    throw new Error("not-permitted");
  }, null);
  const r = await meter.record({ id: "a", text: "you are the best" });
  assert.deepEqual(r, { heart: 0, points: START_POINTS, tier: tierOf(START_POINTS), show: false });
});

test("an early look needs a clearer tone than a send", async () => {
  const meter = new Meter(scorer(3.2), null);
  assert.equal((await meter.peek({ text: "thank you so much" })).heart, 0);
  assert.equal((await meter.record({ id: "a", text: "thank you so much" })).heart, 1);
});

test("the meter survives a restart", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "rel-"));
  await new Meter(scorer(4), dir).record({ id: "a", text: "love you" });
  assert.equal((await new Meter(scorer(4), dir).record({ id: "b", text: "love you" })).points, START_POINTS + 2 * HEART_POINTS);
});

test("the tier shows with a chat's first heart", async () => {
  const neutral = new Meter(scorer(2), null);
  assert.equal((await neutral.record({ id: "a", text: "list my files", chat: "x" })).show, false);
  const kind = new Meter(scorer(3.5), null);
  assert.equal((await kind.record({ id: "a", text: "thanks!", chat: "x" })).show, true);
  assert.equal((await kind.record({ id: "b", text: "thanks!", chat: "x" })).show, false);
  assert.equal((await kind.record({ id: "c", text: "thanks!", chat: "y" })).show, true);
});

test("the tier shows on a change, an ask, and every few sends", async () => {
  const meter = new Meter(scorer(2), null);
  assert.equal((await meter.record({ id: "b", text: "list my files" })).show, false);
  assert.equal((await meter.record({ id: "c", text: "how's our relationship?" })).show, true);
  const shows = [];
  for (const id of ["d", "e", "f", "g", "h"]) shows.push((await meter.record({ id, text: "list my files" })).show);
  assert.deepEqual(shows, [false, false, false, false, true]);
  // 50, 44, 38, 32, 26, 20: the tier changes at the first and the last.
  const rude = new Meter(scorer(0), null);
  const changes = [];
  for (const id of ["r0", "r1", "r2", "r3", "r4"]) changes.push((await rude.record({ id, text: "useless" })).show);
  assert.deepEqual(changes, [true, false, false, false, true]);
});
