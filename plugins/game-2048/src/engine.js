/* 2048 engine: pure game logic plus the Watch AI solver. No DOM, no network, no globals.
 * Concatenated ahead of src/game.js by scripts/build.mjs, and loaded as-is by test/run.mjs
 * and test/harness.html. Directions everywhere: 0 up, 1 right, 2 down, 3 left.
 *
 * Game state is plain data: { tiles: [{ id, v, r, c }], score, nextId, over }. A move returns
 * a new state plus what the page needs to animate it (steps, merges, spawn); the old state is
 * never mutated, so undo is just keeping the previous state.
 */

// Small seedable generator (mulberry32) so tests are reproducible. The game uses Math.random.
function g2048Rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function g2048Spawn(state, rng) {
  const taken = new Set(state.tiles.map(t => t.r * 4 + t.c));
  const free = [];
  for (let i = 0; i < 16; i++) if (!taken.has(i)) free.push(i);
  if (!free.length) return null;
  const cell = free[Math.floor(rng() * free.length)];
  return { id: state.nextId, v: rng() < 0.9 ? 2 : 4, r: cell >> 2, c: cell & 3 };
}

function g2048CanMove(state) {
  if (state.tiles.length < 16) return true;
  const g = new Array(16);
  for (const t of state.tiles) g[t.r * 4 + t.c] = t.v;
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    const v = g[r * 4 + c];
    if (c < 3 && g[r * 4 + c + 1] === v) return true;
    if (r < 3 && g[(r + 1) * 4 + c] === v) return true;
  }
  return false;
}

function g2048New(rng) {
  let state = { tiles: [], score: 0, nextId: 1, over: false };
  for (let i = 0; i < 2; i++) {
    const t = g2048Spawn(state, rng);
    state = { tiles: state.tiles.concat([t]), score: 0, nextId: state.nextId + 1, over: false };
  }
  return state;
}

// Position of the k-th cell (0 = against the wall tiles slide towards) on line i for a direction.
function g2048Cell(dir, i, k) {
  if (dir === 0) return [k, i];
  if (dir === 1) return [i, 3 - k];
  if (dir === 2) return [3 - k, i];
  return [i, k];
}

/* Slide and merge. Returns null when nothing would change (not a legal move), otherwise
 * { state, steps, merges, spawn, gained }:
 *   steps   every pre-move tile and where it ends up: { id, fromR, fromC, toR, toC }
 *   merges  { id, v, r, c, from: [idA, idB] }: a new tile replacing the two that met
 *   spawn   the tile that appeared after the move: { id, v, r, c }
 * A tile merges at most once per move, and the pair nearest the wall merges first. */
function g2048Move(state, dir, rng) {
  const at = new Array(16).fill(null);
  for (const t of state.tiles) at[t.r * 4 + t.c] = t;
  const steps = [], merges = [], tiles = [];
  let gained = 0, changed = false, nextId = state.nextId;
  for (let i = 0; i < 4; i++) {
    const out = [];
    for (let k = 0; k < 4; k++) {
      const p = g2048Cell(dir, i, k), t = at[p[0] * 4 + p[1]];
      if (!t) continue;
      const last = out[out.length - 1];
      if (last && last.from.length === 1 && last.v === t.v) { last.from.push(t); last.v *= 2; }
      else out.push({ v: t.v, from: [t] });
    }
    out.forEach((e, k) => {
      const p = g2048Cell(dir, i, k);
      for (const t of e.from) {
        steps.push({ id: t.id, fromR: t.r, fromC: t.c, toR: p[0], toC: p[1] });
        if (t.r !== p[0] || t.c !== p[1]) changed = true;
      }
      if (e.from.length === 2) {
        const id = nextId++;
        merges.push({ id, v: e.v, r: p[0], c: p[1], from: [e.from[0].id, e.from[1].id] });
        tiles.push({ id, v: e.v, r: p[0], c: p[1] });
        gained += e.v; changed = true;
      } else tiles.push({ id: e.from[0].id, v: e.v, r: p[0], c: p[1] });
    });
  }
  if (!changed) return null;
  let next = { tiles, score: state.score + gained, nextId, over: false };
  const spawn = g2048Spawn(next, rng);
  next = { tiles: tiles.concat([spawn]), score: next.score, nextId: nextId + 1, over: false };
  next.over = !g2048CanMove(next);
  return { state: next, steps, merges, spawn, gained };
}

function g2048MaxTile(state) {
  let m = 0;
  for (const t of state.tiles) if (t.v > m) m = t.v;
  return m;
}

// Four 16-bit rows for the solver: row r holds the exponents (2 -> 1, 4 -> 2, ...) of its four
// cells in nibbles 0..3, nibble c = column c.
function g2048Rows(state) {
  const rows = [0, 0, 0, 0];
  for (const t of state.tiles) rows[t.r] |= Math.min(15, Math.round(Math.log2(t.v))) << (4 * t.c);
  return rows;
}

// First legal direction, or -1. The solver stores tiles in 4-bit exponents (up to 32768), so on
// a board past that it can report "no move" while the game still has one; the page then uses this.
function g2048AnyMove(state) {
  const probe = () => 0.5;
  for (let d = 0; d < 4; d++) if (g2048Move(state, d, probe)) return d;
  return -1;
}

/* Watch AI: expectimax over player moves and random tile spawns, no model and no network.
 * Self-contained on purpose: the page turns this function's source into a Web Worker (and calls
 * it directly on the main thread if workers are not allowed), so it must not touch anything
 * outside its own body. Returns { chooseMove(rows, opts) }.
 *
 * Lookahead is iterative deepening to a depth that grows with the number of distinct tiles on
 * the board (more tiles, more to lose, search deeper), stopped early by opts.budgetMs. Chance
 * branches below a probability floor are cut and positions are memoised in a hash table.
 * Leaf score is per-row and per-column: monotonicity, empty cells, merge/smoothness and tile
 * sum, plus a bonus for keeping the biggest tile in a corner. */
function g2048Solver() {
  'use strict';
  const MOVEL = new Uint16Array(65536), MOVER = new Uint16Array(65536), HEUR = new Float64Array(65536);
  const LOST = 200000, MONO_P = 4, MONO_W = 47, SUM_P = 3.5, SUM_W = 11, MERGE_W = 700, EMPTY_W = 270, SMOOTH_W = 30;
  let CORNER_W = 4000;
  const CPROB_MIN = 0.0001;
  const P_SUM = [], P_MONO = [];
  for (let i = 0; i < 16; i++) { P_SUM.push(Math.pow(i, SUM_P)); P_MONO.push(Math.pow(i, MONO_P)); }

  for (let row = 0; row < 65536; row++) {
    const line = [row & 15, (row >> 4) & 15, (row >> 8) & 15, (row >> 12) & 15];
    let sum = 0, empty = 0, merges = 0, prev = 0, counter = 0, smooth = 0;
    for (let i = 0; i < 4; i++) {
      const rank = line[i];
      sum += P_SUM[rank];
      if (rank === 0) empty++;
      else {
        if (prev === rank) counter++;
        else { if (counter > 0) { merges += 1 + counter; counter = 0; } prev = rank; }
      }
      if (i > 0 && rank && line[i - 1]) smooth += Math.abs(rank - line[i - 1]);
    }
    if (counter > 0) merges += 1 + counter;
    let monL = 0, monR = 0;
    for (let i = 1; i < 4; i++) {
      if (line[i - 1] > line[i]) monL += P_MONO[line[i - 1]] - P_MONO[line[i]];
      else monR += P_MONO[line[i]] - P_MONO[line[i - 1]];
    }
    HEUR[row] = LOST + EMPTY_W * empty + MERGE_W * merges - SMOOTH_W * smooth - MONO_W * Math.min(monL, monR) - SUM_W * sum;

    // slide left: tiles move towards nibble 0
    const res = [];
    let p = 0;
    for (let i = 0; i < 4; i++) {
      const v = line[i];
      if (!v) continue;
      if (!p) p = v;
      else if (p === v) { res.push(Math.min(v + 1, 15)); p = 0; }
      else { res.push(p); p = v; }
    }
    if (p) res.push(p);
    while (res.length < 4) res.push(0);
    MOVEL[row] = res[0] | (res[1] << 4) | (res[2] << 8) | (res[3] << 12);
  }
  for (let row = 0; row < 65536; row++) {
    const rev = ((row & 15) << 12) | (((row >> 4) & 15) << 8) | (((row >> 8) & 15) << 4) | ((row >> 12) & 15);
    const m = MOVEL[rev];
    MOVER[row] = ((m & 15) << 12) | (((m >> 4) & 15) << 8) | (((m >> 8) & 15) << 4) | ((m >> 12) & 15);
  }

  const col = (a, b, c, d, s) => ((a >> s) & 15) | (((b >> s) & 15) << 4) | (((c >> s) & 15) << 8) | (((d >> s) & 15) << 12);

  // Writes the board after sliding `dir` into out[0..3]; false when nothing moved.
  function slide(a, b, c, d, dir, out) {
    let o0 = 0, o1 = 0, o2 = 0, o3 = 0;
    if (dir === 3) { o0 = MOVEL[a]; o1 = MOVEL[b]; o2 = MOVEL[c]; o3 = MOVEL[d]; }
    else if (dir === 1) { o0 = MOVER[a]; o1 = MOVER[b]; o2 = MOVER[c]; o3 = MOVER[d]; }
    else {
      const T = dir === 0 ? MOVEL : MOVER;
      for (let i = 0; i < 4; i++) {
        const s = 4 * i, n = T[col(a, b, c, d, s)];
        o0 |= (n & 15) << s; o1 |= ((n >> 4) & 15) << s; o2 |= ((n >> 8) & 15) << s; o3 |= ((n >> 12) & 15) << s;
      }
    }
    if (o0 === a && o1 === b && o2 === c && o3 === d) return false;
    out[0] = o0; out[1] = o1; out[2] = o2; out[3] = o3;
    return true;
  }

  function rowMax(r) { return Math.max(r & 15, (r >> 4) & 15, (r >> 8) & 15, (r >> 12) & 15); }

  function heur(a, b, c, d) {
    let s = HEUR[a] + HEUR[b] + HEUR[c] + HEUR[d];
    for (let i = 0; i < 16; i += 4) s += HEUR[col(a, b, c, d, i)];
    if (CORNER_W) {
      const m = Math.max(rowMax(a), rowMax(b), rowMax(c), rowMax(d));
      const corner = Math.max(a & 15, (a >> 12) & 15, d & 15, (d >> 12) & 15);
      if (m >= 4 && corner === m) s += CORNER_W * m;
    }
    return s;
  }

  // transposition table: open addressing, stamped with a generation so it never needs clearing
  const TT_BITS = 17, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;
  const ttHi = new Int32Array(TT_SIZE), ttLo = new Int32Array(TT_SIZE), ttVal = new Float64Array(TT_SIZE);
  const ttRem = new Int8Array(TT_SIZE), ttGen = new Uint32Array(TT_SIZE);
  let gen = 0;

  const scratch = [];
  for (let i = 0; i < 16; i++) scratch.push(new Int32Array(4));

  let limit = 3, nodes = 0, deadline = Infinity, aborted = false;
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  function moveNode(a, b, c, d, depth, cprob) {
    const out = scratch[depth];
    let best = 0;
    for (let dir = 0; dir < 4; dir++) {
      if (!slide(a, b, c, d, dir, out)) continue;
      const v = chanceNode(out[0], out[1], out[2], out[3], depth + 1, cprob);
      if (aborted) return 0;
      if (v > best) best = v;
    }
    return best;
  }

  function chanceNode(a, b, c, d, depth, cprob) {
    if (depth >= limit || cprob < CPROB_MIN) return heur(a, b, c, d);
    if ((++nodes & 255) === 0 && now() > deadline) { aborted = true; return 0; }
    const rem = limit - depth;
    const hi = a | (b << 16), lo = c | (d << 16);
    let h = (Math.imul(hi, 0x9E3779B1) ^ Math.imul(lo, 0x85EBCA77)) >>> 0;
    h = ((h ^ (h >>> 15)) >>> 0) & TT_MASK;
    for (let probe = 0; probe < 4; probe++) {
      const i = (h + probe) & TT_MASK;
      if (ttGen[i] === gen && ttHi[i] === hi && ttLo[i] === lo && ttRem[i] >= rem) return ttVal[i];
    }
    let open = 0;
    for (let i = 0; i < 16; i++) {
      const row = i >> 2, nib = (i & 3) * 4;
      if (((row === 0 ? a : row === 1 ? b : row === 2 ? c : d) >> nib & 15) === 0) open++;
    }
    if (open === 0) return 0;
    const cp = cprob / open;
    let sum = 0;
    for (let i = 0; i < 16; i++) {
      const row = i >> 2, nib = (i & 3) * 4;
      if ((((row === 0 ? a : row === 1 ? b : row === 2 ? c : d) >> nib) & 15) !== 0) continue;
      for (let t = 1; t <= 2; t++) {
        const p = t === 1 ? 0.9 : 0.1, add = t << nib;
        sum += p * moveNode(row === 0 ? a | add : a, row === 1 ? b | add : b, row === 2 ? c | add : c, row === 3 ? d | add : d, depth, cp * p);
        if (aborted) return 0;
      }
    }
    const res = sum / open;
    let slot = h;
    for (let probe = 0; probe < 4; probe++) {
      const i = (h + probe) & TT_MASK;
      if (ttGen[i] !== gen || ttRem[i] <= rem) { slot = i; break; }
    }
    ttGen[slot] = gen; ttHi[slot] = hi; ttLo[slot] = lo; ttVal[slot] = res; ttRem[slot] = rem;
    return res;
  }

  function distinctTiles(rows) {
    let mask = 0;
    for (const r of rows) for (let i = 0; i < 4; i++) mask |= 1 << ((r >> (4 * i)) & 15);
    let n = 0;
    for (let i = 1; i < 16; i++) if (mask & (1 << i)) n++;
    return n;
  }

  /* rows: four 16-bit rows (see g2048Rows). opts: { budgetMs (default 30), maxDepth (default
   * adaptive), minDepth (default 2) }. Returns { dir (-1 = no legal move), depth, nodes, ms }. */
  function chooseMove(rows, opts) {
    opts = opts || {};
    const t0 = now();
    const a = rows[0], b = rows[1], c = rows[2], d = rows[3];
    const budget = opts.budgetMs == null ? 30 : opts.budgetMs;
    const adaptive = Math.max(3, distinctTiles(rows) - 2);
    const maxDepth = Math.max(1, Math.min(opts.maxDepth || adaptive, 12));
    gen = (gen + 1) >>> 0; nodes = 0; aborted = false;
    const tmp = new Int32Array(4);
    let bestDir = -1, doneDepth = 0;
    for (let L = 1; L <= maxDepth; L++) {
      limit = L;
      // never start a deeper pass with under 3/4 of the budget gone: it would almost surely abort
      if (L > 1 && L > (opts.minDepth || 2) && now() - t0 > budget * 0.75) break;
      deadline = L <= (opts.minDepth || 2) ? Infinity : t0 + budget;
      let best = -1, bestV = -1;
      for (let dir = 0; dir < 4; dir++) {
        if (!slide(a, b, c, d, dir, tmp)) continue;
        const v = chanceNode(tmp[0], tmp[1], tmp[2], tmp[3], 1, 1);
        if (aborted) break;
        if (v > bestV) { bestV = v; best = dir; }
      }
      if (aborted) break;
      if (best >= 0) { bestDir = best; doneDepth = L; }
      else { bestDir = -1; break; }
    }
    return { dir: bestDir, depth: doneDepth, nodes, ms: now() - t0 };
  }

  return { chooseMove, setCornerWeight(w) { CORNER_W = w; } };
}
