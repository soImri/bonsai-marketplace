// Headless checks for Yakword's logic: node plugins/yakword/test/yakword.test.mjs
// Loads src/words.js + src/game.js exactly as the build concatenates them and tests the pure helpers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const read = (p) => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), "utf8");
const api = vm.runInNewContext(
  `${read("src/words.js")}\n${read("src/game.js")}\n({ ywScore, ywDayIndex, ywDailyWord, ywIsValid, ywAnswers, ywValidSet, ywShareText, ywApplyResult, ywBlankStats, ywStreakNow, ywUntilMidnight, YW_ANSWERS, YW_EXTRA })`,
  {},
);
const { ywScore, ywDayIndex, ywDailyWord, ywIsValid, ywAnswers, ywValidSet, ywShareText, ywApplyResult, ywBlankStats, ywStreakNow, ywUntilMidnight } = api;
let n = 0;
const test = (name, fn) => { fn(); n++; console.log("ok  " + name); };
const s = (g, a) => ywScore(g, a).join("");

test("scoring: exact, absent, misplaced", () => {
  assert.equal(s("crane", "crane"), "22222");
  assert.equal(s("fghij", "crane"), "00000");
  assert.equal(s("nacre", "crane"), "11112"); // only the final E is in the right place
});
test("scoring: a repeated guess letter earns one mark per copy in the answer", () => {
  assert.equal(s("speed", "abide"), "00101"); // abide has one E: only the first E is yellow
  assert.equal(s("geese", "elite"), "01002"); // elite has two Es: the last E is green, one more is yellow, the third is grey
  assert.equal(s("llama", "hello"), "11000"); // hello has two Ls
  assert.equal(s("lilly", "plain"), "11000"); // plain has one L and one I: later copies stay grey
  assert.equal(s("eerie", "eagle"), "20002"); // both Es in eagle are taken by the two greens, so the middle E is grey
});
test("scoring: greens are settled before yellows, whatever the order in the word", () => {
  assert.equal(s("allee", "eagle"), "11012"); // the green last E leaves one E for the yellow at position 3
  assert.equal(s("hello", "world"), "00021"); // the green L at 3 uses the only L, so the L at 2 is grey
  assert.equal(s("tooth", "robot"), "12100"); // green O, yellow T and O, the second T has no copy left
  assert.equal(s("sassy", "glass"), "11020");
  assert.equal(s("floor", "robot"), "00121");
});
test("scoring is case-insensitive and 5 long", () => {
  assert.equal(s("CRANE", "crane"), "22222");
  assert.equal(ywScore("crane", "slate").length, 5);
});

test("word lists: sizes and shape", () => {
  const a = ywAnswers();
  assert.ok(a.length >= 2000, `answers ${a.length}`);
  assert.ok(ywValidSet().size >= 8000, `valid ${ywValidSet().size}`);
  assert.equal(api.YW_ANSWERS.length % 5, 0);
  assert.equal(api.YW_EXTRA.length % 5, 0);
});
test("word lists: every word is five lowercase letters, with no duplicates", () => {
  const a = ywAnswers(), e = api.YW_EXTRA.match(/.{5}/g);
  for (const w of a.concat(e)) assert.match(w, /^[a-z]{5}$/, w);
  assert.equal(new Set(a).size, a.length, "duplicate answers");
  assert.equal(new Set(a.concat(e)).size, a.length + e.length, "an answer is repeated in the guess-only list");
});
test("word lists: every answer is a valid guess, and none ends in a plural s", () => {
  for (const w of ywAnswers()) {
    assert.ok(ywIsValid(w), w);
    if (w.endsWith("s")) assert.match(w, /(ss|us|is)$/, `plural-looking answer ${w}`);
  }
});
test("word lists: no blocked words among answers, and obvious guesses are valid", () => {
  const bad = ["penis", "whore", "bitch", "pussy", "nazis", "queer", "rapes", "dildo", "porno", "chink", "squaw", "kraut", "fagot", "vulva"];
  const a = new Set(ywAnswers());
  for (const w of bad) assert.ok(!a.has(w), `${w} must not be an answer`);
  for (const w of ["crane", "slate", "about", "yacht", "snowy", "frost"]) assert.ok(ywIsValid(w), w);
  assert.ok(!ywIsValid("zzzzz") && !ywIsValid("abcde") && !ywIsValid("cran") && !ywIsValid(""));
});

test("daily word: epoch is puzzle #1 and the order is fixed", () => {
  assert.equal(ywDayIndex(new Date(2026, 11, 1, 0, 0, 1)), 0);
  assert.equal(ywDayIndex(new Date(2026, 11, 1, 23, 59, 59)), 0);
  assert.equal(ywDayIndex(new Date(2026, 11, 2, 0, 0, 0)), 1);
  assert.equal(ywDayIndex(new Date(2027, 0, 1, 12)), 31);
  assert.equal(ywDailyWord(0), ywAnswers()[0]);
  assert.equal(ywDailyWord(5), ywAnswers()[5]);
});
test("daily word: deterministic, same for the whole local day, changes at midnight", () => {
  const a = ywDailyWord(ywDayIndex(new Date(2026, 11, 6, 0, 0, 0)));
  const b = ywDailyWord(ywDayIndex(new Date(2026, 11, 6, 23, 59, 59)));
  const c = ywDailyWord(ywDayIndex(new Date(2026, 11, 7, 0, 0, 0)));
  assert.equal(a, b);
  assert.notEqual(a, c);
  for (let i = 0; i < 50; i++) assert.equal(ywDailyWord(i), ywDailyWord(i));
});
test("daily word: no repeats until the list runs out, then it wraps; days before the epoch work", () => {
  const len = ywAnswers().length;
  assert.equal(new Set(Array.from({ length: len }, (_, i) => ywDailyWord(i))).size, len);
  assert.equal(ywDailyWord(len), ywDailyWord(0));
  assert.equal(ywDailyWord(-1), ywAnswers()[len - 1]);
});
test("daily word: DST changes do not skip or repeat a day", () => {
  // Walk every local calendar day for two years; the index must rise by exactly one each day.
  let prev = ywDayIndex(new Date(2026, 11, 1, 12));
  for (let i = 1; i < 730; i++) {
    const idx = ywDayIndex(new Date(2026, 11, 1 + i, 12));
    assert.equal(idx, prev + 1, `day ${i}`);
    assert.equal(ywDayIndex(new Date(2026, 11, 1 + i, 0, 0, 0)), idx);
    assert.equal(ywDayIndex(new Date(2026, 11, 1 + i, 23, 59, 59)), idx);
    prev = idx;
  }
});

test("share text: header and one row of squares per guess", () => {
  const t = ywShareText(6, [[0, 1, 0, 0, 2], [2, 2, 2, 2, 2]], true);
  assert.equal(t, "Yakword #6 2/6\n\n\u2B1B\uD83D\uDFE8\u2B1B\u2B1B\uD83D\uDFE9\n\uD83D\uDFE9\uD83D\uDFE9\uD83D\uDFE9\uD83D\uDFE9\uD83D\uDFE9");
  assert.match(ywShareText(7, Array(6).fill([0, 0, 0, 0, 0]), false), /^Yakword #7 X\/6\n\n/);
});

test("stats: win, streak, max, distribution", () => {
  let st = ywBlankStats();
  st = ywApplyResult(st, 10, true, 4);
  assert.deepEqual([st.played, st.won, st.streak, st.max, st.dist[3]], [1, 1, 1, 1, 1]);
  st = ywApplyResult(st, 11, true, 2);
  assert.deepEqual([st.played, st.won, st.streak, st.max, st.dist[1]], [2, 2, 2, 2, 1]);
  st = ywApplyResult(st, 13, true, 6); // skipped a day: streak restarts
  assert.deepEqual([st.streak, st.max, st.dist[5]], [1, 2, 1]);
  st = ywApplyResult(st, 14, false, 6);
  assert.deepEqual([st.played, st.won, st.streak, st.max], [4, 3, 0, 2]);
});
test("stats: does not mutate its input, streak display expires after a missed day", () => {
  const a = ywApplyResult(ywBlankStats(), 5, true, 3);
  const b = ywApplyResult(a, 6, true, 3);
  assert.equal(a.streak, 1); assert.equal(b.streak, 2); assert.equal(a.dist[2], 1);
  assert.equal(ywStreakNow(b, 6), 2);
  assert.equal(ywStreakNow(b, 7), 2); // yesterday's win still counts: you can extend it today
  assert.equal(ywStreakNow(b, 8), 0);
});
test("countdown to midnight", () => {
  assert.equal(ywUntilMidnight(new Date(2026, 11, 6, 23, 59, 0)), "00:01:00");
  assert.equal(ywUntilMidnight(new Date(2026, 11, 6, 0, 0, 0)), "24:00:00");
});

console.log(`\n${n} tests passed`);
