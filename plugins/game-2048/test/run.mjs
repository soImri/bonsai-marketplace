#!/usr/bin/env node
// Headless checks for src/engine.js: game rules, solver sanity, then full solver games.
// Usage: node test/run.mjs [games=20] [budgetMs=30] [seed0=1] [capTile=Infinity]
// capTile stops a game at its first tile of that size (the solver is strong enough that a full game
// can run for tens of thousands of moves); the default plays every game to the end.
// Games run in parallel worker threads (up to 4, so timings stay honest). Not shipped.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import os from "node:os";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const src = readFileSync(new URL("../src/engine.js", import.meta.url), "utf8");
// Run in this realm (a fresh vm context makes the solver several times slower).
const E = vm.runInThisContext(`(function(){${src}
return { g2048Rng, g2048New, g2048Move, g2048MaxTile, g2048Rows, g2048CanMove, g2048AnyMove, g2048Solver };})()`);

function playGame(seed, budgetMs, solver, capTile) {
  const rng = E.g2048Rng(seed);
  let s = E.g2048New(rng), moves = 0, sumMs = 0, maxMs = 0;
  while (!s.over && E.g2048MaxTile(s) < capTile) {
    const r = solver.chooseMove(E.g2048Rows(s), { budgetMs });
    if (r.dir < 0) r.dir = E.g2048AnyMove(s); // only possible past a 32768 tile (4-bit exponents)
    assert.ok(r.dir >= 0, "solver found no move on a live board");
    const m = E.g2048Move(s, r.dir, rng);
    assert.ok(m, "solver chose an illegal move");
    s = m.state; moves++; sumMs += r.ms; maxMs = Math.max(maxMs, r.ms);
  }
  return { seed, max: E.g2048MaxTile(s), score: s.score, moves, sumMs, maxMs };
}

if (!isMainThread) {
  const { seeds, budgetMs, capTile } = workerData;
  const solver = E.g2048Solver();
  for (const seed of seeds) parentPort.postMessage(playGame(seed, budgetMs, solver, capTile));
  process.exit(0);
}

/* ── rules ── */
const board = (rows) => {
  const tiles = []; let id = 1;
  rows.forEach((row, r) => row.forEach((v, c) => { if (v) tiles.push({ id: id++, v, r, c }); }));
  return { tiles, score: 0, nextId: id, over: false };
};
const grid = (s) => { const g = [0, 0, 0, 0].map(() => [0, 0, 0, 0]); for (const t of s.tiles) g[t.r][t.c] = t.v; return g; };
const rng = E.g2048Rng(7);
let n = 0; const ok = (name, f) => { f(); n++; };

ok("slide left merges pairs once", () => {
  const r = E.g2048Move(board([[2, 2, 2, 2], [4, 2, 2, 0], [2, 2, 4, 0], [0, 0, 0, 0]]), 3, rng);
  const g = grid(r.state); g[r.spawn.r][r.spawn.c] = 0;
  assert.deepEqual(g[0], [4, 4, 0, 0].map((v, c) => (r.spawn.r === 0 && r.spawn.c === c ? 0 : v)));
  assert.equal(r.gained, 8 + 4 + 4, "score = sum of the tiles created by merging");
  assert.equal(r.state.score, 16);
});
ok("slide right / up / down", () => {
  const b = board([[2, 0, 0, 2], [0, 0, 0, 0], [0, 0, 0, 0], [4, 0, 0, 4]]);
  assert.equal(grid(E.g2048Move(b, 1, rng).state)[0].filter(v => v === 4).length >= 1, true);
  const up = E.g2048Move(board([[0, 0, 0, 0], [0, 0, 0, 0], [2, 0, 0, 0], [2, 0, 0, 0]]), 0, rng);
  assert.equal(grid(up.state)[0][0], 4);
  const down = E.g2048Move(board([[2, 0, 0, 0], [2, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]), 2, rng);
  assert.equal(grid(down.state)[3][0], 4);
});
ok("a move that changes nothing is rejected", () => {
  assert.equal(E.g2048Move(board([[2, 4, 8, 16], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]), 3, rng), null);
  assert.equal(E.g2048Move(board([[2, 4, 8, 16], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]), 0, rng), null);
});
ok("the pair nearest the wall merges first, and new tiles never re-merge", () => {
  const r = E.g2048Move(board([[2, 2, 2, 0], [4, 4, 8, 0], [0, 0, 0, 0], [0, 0, 0, 0]]), 3, rng);
  const g = grid(r.state); assert.deepEqual(g[0].slice(0, 2).sort(), [2, 4].sort()); assert.equal(g[0][0], 4);
  assert.deepEqual(g[1].slice(0, 2), [8, 8]);
  assert.equal(r.merges.length, 2);
});
ok("ids stay stable for tiles that only slide; merges get fresh ids", () => {
  const b = board([[0, 0, 2, 4], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
  const r = E.g2048Move(b, 3, rng);
  assert.deepEqual(r.state.tiles.filter(t => t.r === 0 && t.c < 2).map(t => t.id).sort(), [1, 2]);
  const m = E.g2048Move(board([[2, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]), 3, rng);
  assert.equal(m.merges[0].from.length, 2); assert.ok(m.merges[0].id > 2);
  assert.equal(r.steps.length, 2);
});
ok("spawn is a 2 (90%) or 4 (10%) on an empty cell, and the move is pure", () => {
  const b = board([[2, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]), snap = JSON.stringify(b);
  let fours = 0; const r2 = E.g2048Rng(99);
  for (let i = 0; i < 2000; i++) { const r = E.g2048Move(b, 1, r2); if (r.spawn.v === 4) fours++; assert.equal(r.state.tiles.length, 2); }
  assert.ok(fours > 140 && fours < 260, `fours=${fours}`);
  assert.equal(JSON.stringify(b), snap, "input state was mutated");
});
ok("game over only when full with no equal neighbours", () => {
  const dead = board([[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 8]]);
  assert.equal(E.g2048CanMove(dead), false);
  assert.equal(E.g2048CanMove(board([[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 4]])), true);
  assert.equal(E.g2048CanMove(board([[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 0]])), true);
  const almost = board([[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 8, 8]]);
  const r = E.g2048Move(almost, 3, rng); assert.equal(r.state.over, !E.g2048CanMove(r.state)); assert.equal(r.state.tiles.length, 16);
});
ok("new game has two starting tiles", () => {
  const s = E.g2048New(E.g2048Rng(3)); assert.equal(s.tiles.length, 2); assert.equal(s.score, 0);
  assert.equal(new Set(s.tiles.map(t => t.r * 4 + t.c)).size, 2);
});
ok("rows encoding", () => {
  assert.deepEqual(E.g2048Rows(board([[2, 4, 8, 16], [0, 0, 0, 2048], [0, 0, 0, 0], [0, 0, 0, 0]])), [1 | 2 << 4 | 3 << 8 | 4 << 12, 11 << 12, 0, 0]);
});

/* ── solver sanity ── */
const solver = E.g2048Solver();
const rowsOf = (rows) => E.g2048Rows(board(rows));
ok("solver returns a legal move and agrees with the game rules", () => {
  const rg = E.g2048Rng(5); let s = E.g2048New(rg);
  for (let i = 0; i < 60 && !s.over; i++) {
    const r = solver.chooseMove(E.g2048Rows(s), { budgetMs: 40 });
    assert.ok(E.g2048Move(s, r.dir, E.g2048Rng(1)), "illegal move " + r.dir);
    s = E.g2048Move(s, r.dir, rg).state;
  }
});
ok("solver only picks legal moves on random positions, every direction exercised", () => {
  const r2 = E.g2048Rng(11), seen = new Set();
  for (let i = 0; i < 300; i++) {
    const cells = [], v = [2, 4, 8, 16, 32, 64, 128];
    for (let k = 0; k < 16; k++) cells.push(r2() < 0.45 ? 0 : v[Math.floor(r2() * v.length)]);
    const b = board([0, 1, 2, 3].map(r => cells.slice(r * 4, r * 4 + 4)));
    const res = solver.chooseMove(E.g2048Rows(b), { budgetMs: 5 });
    const legal = [0, 1, 2, 3].filter(d => E.g2048Move(b, d, E.g2048Rng(1)));
    if (!legal.length) assert.equal(res.dir, -1); else { assert.ok(legal.includes(res.dir), `illegal ${res.dir} not in ${legal}`); seen.add(res.dir); }
  }
  assert.equal(seen.size, 4, "expected the solver to use all four directions, saw " + [...seen]);
});
ok("solver merges a vertical pair in the right direction", () => {
  const up = solver.chooseMove(rowsOf([[128, 4, 8, 16], [128, 8, 16, 32], [8, 16, 32, 64], [4, 32, 64, 2]]), { budgetMs: 40 }).dir;
  assert.ok(up === 0 || up === 2, "expected a vertical move, got " + up);
});
ok("solver reports no move on a dead board", () => {
  assert.equal(solver.chooseMove(rowsOf([[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 8]])).dir, -1);
});
ok("solver prefers merging a big pair in the corner", () => {
  const r = solver.chooseMove(rowsOf([[512, 512, 0, 0], [8, 4, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]), { budgetMs: 40 });
  assert.equal(r.dir, 3, "expected to merge the 512s to the left, got " + r.dir);
});
console.log(`rules and solver sanity: ${n} checks passed`);

/* ── full games ── */
const nGames = Number(process.argv[2] || 20), budgetMs = Number(process.argv[3] || 30), seed0 = Number(process.argv[4] || 1), capTile = Number(process.argv[5] || Infinity);
const nWorkers = Math.max(1, Math.min(4, os.cpus().length - 1, nGames));
const results = [];
await new Promise((resolve, reject) => {
  let live = nWorkers;
  for (let k = 0; k < nWorkers; k++) {
    const seeds = []; for (let g = k; g < nGames; g += nWorkers) seeds.push(seed0 + g);
    const w = new Worker(new URL(import.meta.url), { workerData: { seeds, budgetMs, capTile } });
    w.on("message", (r) => { results.push(r); console.log(`  game seed ${r.seed}: max ${r.max}, score ${r.score}, ${r.moves} moves, ${(r.sumMs / r.moves).toFixed(1)} ms/move (worst ${r.maxMs.toFixed(0)})`); });
    w.on("error", reject);
    w.on("exit", () => { if (--live === 0) resolve(); });
  }
});
assert.equal(results.length, nGames);
const dist = {}; let moves = 0, sumMs = 0, worst = 0, reach = 0;
for (const r of results) { dist[r.max] = (dist[r.max] || 0) + 1; moves += r.moves; sumMs += r.sumMs; worst = Math.max(worst, r.maxMs); if (r.max >= 2048) reach++; }
const rate = reach / nGames;
console.log(`\n${nGames} games, budget ${budgetMs} ms${capTile < Infinity ? `, each game stopped at its first ${capTile} tile` : ", played to game over"}: reached 2048 in ${reach}/${nGames} (${(rate * 100).toFixed(0)}%)`);
console.log("max tile distribution:", Object.keys(dist).map(Number).sort((a, b) => a - b).map(k => `${k}: ${dist[k]}`).join(", "));
console.log(`${moves} moves, ${(sumMs / moves).toFixed(1)} ms/move average, worst single move ${worst.toFixed(0)} ms`);
assert.ok(rate >= 0.9, `expected the solver to reach 2048 in at least 90% of games, got ${(rate * 100).toFixed(0)}%`);
console.log("ok");
