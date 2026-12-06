/* Yakman game core. Source of truth for both shipped copies:
 *   - ui.tsx (the Bonsai app page) and
 *   - the standalone yakman.html
 * are generated from this file by scripts/build.mjs. Edit here, then run `node scripts/build.mjs`.
 *
 * mountYakman(root, opts) draws the whole game inside `root` and returns { destroy, debug }.
 * Nothing is put on `window`. opts.keyTarget: where keys are read (default: root, which is made
 * focusable so arrow keys never scroll the page around it). opts.pauseOnBlur: pause when focus
 * leaves the game (used in the Bonsai pane, where a click in the chat should stop play).
 * opts.theme: 'light' | 'dark' to force a look; by default it follows the app (see readScheme).
 *
 * Light and dark: inside Bonsai the page shares the host document, and Bonsai stamps the active
 * theme's appearance on <html data-color-scheme="light|dark"> on every theme switch (the same
 * source the UI SDK's useBonsaiAppearance reads). Without that attribute (the standalone page)
 * it falls back to prefers-color-scheme. Both are watched, so the game re-skins live.
 *
 * The page background is transparent at the very top and ramps into the scenery: Bonsai paints a
 * short fade from its header surface over the top of every page body, and a full-bleed dark
 * background under it read as a blurry band. Starting from the pane's own surface removes the seam.
 */
function mountYakman(root, opts) {
'use strict';
opts = opts || {};
const keyTarget = opts.keyTarget || root;
const ownFocus = keyTarget === root;

/* ───────────────────────── DOM scaffold (scoped to root) ───────────────────────── */
const doc = root.ownerDocument || document;
const TOP_GAP = 16; // keeps the board clear of the host's header fade
const styleEl = doc.createElement('style');
styleEl.textContent = [
  '.ykm-root{position:relative;width:100%;height:100%;min-height:240px;overflow:hidden;background:transparent;outline:none;',
  'touch-action:none;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;',
  'font-family:"Trebuchet MS","Segoe UI",system-ui,sans-serif;color:#f4ead2;box-sizing:border-box}',
  '.ykm-bg{position:absolute;inset:0;width:100%;height:100%;display:block}',
  '.ykm-wrap{position:absolute;inset:0;padding-top:' + TOP_GAP + 'px;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center}',
  '.ykm-game{display:block;border-radius:16px;box-shadow:0 0 0 2px rgba(95,207,134,.18),0 18px 60px rgba(0,0,0,.65),0 0 80px rgba(31,91,58,.25);background:#07102a}',
  '.ykm-root:focus-visible .ykm-game{box-shadow:0 0 0 2px rgba(232,195,106,.7),0 18px 60px rgba(0,0,0,.65),0 0 80px rgba(31,91,58,.25)}',
  '.ykm-foot{margin-top:8px;font-size:12px;letter-spacing:.08em;color:rgba(244,234,210,.5);height:20px;line-height:20px;white-space:nowrap}',
  '.ykm-foot b{color:#e8c36a;font-weight:600}',
  '.ykm-root.ykm-light{color:#2a2418}',
  '.ykm-light .ykm-game{box-shadow:0 0 0 2px rgba(31,91,58,.22),0 14px 40px rgba(70,55,25,.18),0 2px 6px rgba(70,55,25,.10);background:#eaf3fa}',
  '.ykm-root.ykm-light:focus-visible .ykm-game{box-shadow:0 0 0 2px rgba(176,125,16,.75),0 14px 40px rgba(70,55,25,.18),0 2px 6px rgba(70,55,25,.10)}',
  '.ykm-light .ykm-foot{color:rgba(60,48,28,.55)}',
  '.ykm-light .ykm-foot b{color:#a0701a}'
].join('');
root.classList.add('ykm-root');
if (ownFocus) { root.tabIndex = 0; root.setAttribute('role', 'application'); root.setAttribute('aria-label', 'Yakman maze game. Arrow keys or WASD to move, space to start, P to pause, M to mute.'); }
const bgc = doc.createElement('canvas'); bgc.className = 'ykm-bg';
const wrapEl = doc.createElement('div'); wrapEl.className = 'ykm-wrap';
const cv = doc.createElement('canvas'); cv.className = 'ykm-game'; cv.setAttribute('aria-hidden', 'true');
const foot = doc.createElement('div'); foot.className = 'ykm-foot'; foot.innerHTML = 'Yak Labs · <b>15 Days of Yakmas</b>';
wrapEl.appendChild(cv); wrapEl.appendChild(foot);
root.appendChild(styleEl); root.appendChild(bgc); root.appendChild(wrapEl);
const ctx = cv.getContext('2d'), bgx = bgc.getContext('2d');
let focused = !ownFocus || doc.activeElement === root;

/* ───────────────────────── light / dark ───────────────────────── */
const THEMES = {
  dark: {
    name: 'dark',
    sky0: '#050914', sky1: '#0a1630', flake: 'rgba(230,242,255,.55)', flakeA: 1,
    board0: '#12214a', board1: '#060b1e',
    label: '#e8c36a', value: '#f4ead2', faint: 'rgba(244,234,210,.5)', soft: 'rgba(244,234,210,.6)', mid: 'rgba(244,234,210,.7)', sub: 'rgba(244,234,210,.75)',
    prompt: '#f2c14e', ink: '#f4ead2',
    pellet: '#e4efff', pelletW: 1.2, popup: '#7fe3ff',
    card: 'rgba(5,10,28,.82)', cardLine: 'rgba(79,191,124,.45)', veil: 'rgba(5,10,28,.7)',
    hedgeOut: '#4fbf7c', eyeLine: null, frostLine: '#9fb9e0',
    names: ['#f7fbff', '#a9aee0', '#79c94b', '#ff8a3d'], yakName: '#d8a574'
  },
  light: {
    name: 'light',
    sky0: '#fcf8ef', sky1: '#f1e8d5', flake: 'rgb(150,172,202)', flakeA: 0.75,
    board0: '#f4f9fd', board1: '#d9e8f4',
    label: '#9a6a12', value: '#1f2a37', faint: 'rgba(31,42,55,.55)', soft: 'rgba(31,42,55,.62)', mid: 'rgba(31,42,55,.72)', sub: 'rgba(31,42,55,.75)',
    prompt: '#b3262d', ink: '#1f2a37',
    pellet: '#3d6fa6', pelletW: 1.5, popup: '#1d5fa3',
    card: 'rgba(255,251,242,.93)', cardLine: 'rgba(39,112,74,.45)', veil: 'rgba(250,246,236,.8)',
    hedgeOut: '#2f8a55', eyeLine: '#5a6f8f', frostLine: '#6f8fbf',
    names: ['#4f76ad', '#6268ad', '#3f8a24', '#d0601a'], yakName: '#94603a'
  }
};
let TH = THEMES.dark;
const schemeQuery = (typeof window !== 'undefined' && window.matchMedia) ? window.matchMedia('(prefers-color-scheme: dark)') : null;
function readScheme() {
  if (opts.theme === 'light' || opts.theme === 'dark') return opts.theme;
  const s = doc.documentElement && doc.documentElement.getAttribute('data-color-scheme');
  if (s === 'light' || s === 'dark') return s;
  return schemeQuery && schemeQuery.matches ? 'dark' : 'light';
}
function applyScheme() {
  const next = THEMES[readScheme()];
  if (next === TH && root.classList.contains('ykm-' + next.name)) return;
  TH = next;
  root.classList.toggle('ykm-light', TH.name === 'light');
  root.classList.toggle('ykm-dark', TH.name === 'dark');
  if (mazeImg) buildMazeImages();
}

/* ───────────────────────── constants & maze ───────────────────────── */
const T = 24, COLS = 21, ROWS = 23, TUN = 11;
const W = COLS * T, HUD_TOP = 3 * T, MH = ROWS * T, HUD_BOT = 2 * T, H = HUD_TOP + MH + HUD_BOT;
const STEP = 1 / 60;

// left half (cols 0..10); mirrored to build the full 21-wide maze
const HALF = [
  "###########",
  "#o....#....",
  "#.###.#.###",
  "#..........",
  "#.###.#.###",
  "#.....#...#",
  "#####.###.#",
  "#####.###.#",
  "#..........",
  "#.###.#.##-",
  "#.###.#.#GG",
  "T.....#.#GG",
  "#.###.#.#GG",
  "#.###.#.###",
  "#.........P",
  "#####.###.#",
  "#####.###.#",
  "#.....#...#",
  "#.###.#.###",
  "#..........",
  "#.###.#.###",
  "#o....#....",
  "###########"
];
const MAP = HALF.map(h => h + h.slice(0, 10).split('').reverse().join(''));
const DOOR = { x: 10, y: 9 };

const PAL = {
  green: '#1f5b3a', greenDark: '#143f29', greenLite: '#4fbf7c', greenMid: '#27704a',
  red: '#b3262d', gold: '#e8c36a', goldHot: '#f2c14e', cream: '#f4ead2', night: '#07102a'
};

function cell(x, y) {
  if (y < 0 || y >= ROWS) return '#';
  if (x < 0 || x >= COLS) return y === TUN ? 'T' : '#';
  return MAP[y][x];
}
function wall(x, y) { const c = cell(x, y); return c === '#' || c === '-'; }

/* ───────────────────────── state ───────────────────────── */
const G = {
  state: 'title', t: 0, time: 0, paused: false,
  score: 0, high: 0, lives: 3, level: 1, extra: false,
  pellets: new Uint8Array(COLS * ROWS), left: 0,
  mode: 'scatter', modeIdx: 0, modeT: 7, sched: [], frightT: 0, combo: 0, freeze: 0,
  popups: [], ghosts: [], particles: [], dirty: false, spawnT: 0
};
let P = null;
try { G.high = parseInt(localStorage.getItem('yakman_high') || '0', 10) || 0; } catch (e) { G.high = 0; }
function saveHigh() { if (!G.dirty) return; G.dirty = false; try { localStorage.setItem('yakman_high', String(G.high)); } catch (e) {} }

function lvl() {
  const L = G.level;
  return {
    ps: 7.4 * Math.min(1.12, 1 + 0.02 * (L - 1)),
    gs: 6.6 * Math.min(1.3, 1 + 0.04 * (L - 1)),
    fs: 4.2, tun: 3.6,
    frightDur: Math.max(1.4, 7 - 0.9 * (L - 1)),
    scat: Math.max(0.35, 1 - 0.13 * (L - 1)),
    rel: L >= 2 ? [0.8, 2.5, 5] : [1.0, 4.5, 8]
  };
}

const GHOST_DEFS = [
  { id: 0, name: 'FROST',   role: 'chases you',  corner: { x: 19, y: -1 }, col: '#f7fbff' },
  { id: 1, name: 'FANG',    role: 'ambushes',    corner: { x: 1,  y: -1 }, col: '#a9aee0' },
  { id: 2, name: 'GRUMBLE', role: 'flanks',      corner: { x: 19, y: 23 }, col: '#79c94b' },
  { id: 3, name: 'CINDER',  role: 'wanders',     corner: { x: 1,  y: 23 }, col: '#ff8a3d' }
];

function loadPellets() {
  G.left = 0;
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const c = MAP[y][x]; let v = 0;
    if (c === '.') v = 1; else if (c === 'o') v = 2;
    G.pellets[y * COLS + x] = v; if (v) G.left++;
  }
  G.total = G.left;
}

function resetActors() {
  P = { x: 10, y: 14, dx: -1, dy: 0, fx: -1, fy: 0, hx: -1, anim: 0, want: null, wantT: 0, moving: true };
  const L = lvl();
  G.ghosts = GHOST_DEFS.map(d => ({
    id: d.id, name: d.name, def: d, corner: d.corner,
    x: 10, y: 8, dx: -1, dy: 0, fx: -1, fy: 0, state: 'normal', fright: false, reverse: false, rel: 0, lastEat: 0
  }));
  const pen = [null, { x: 10, rel: L.rel[0] }, { x: 9, rel: L.rel[1] }, { x: 11, rel: L.rel[2] }];
  for (let i = 1; i < 4; i++) {
    const g = G.ghosts[i]; g.x = pen[i].x; g.y = 11; g.dx = 0; g.dy = 0; g.state = 'pen'; g.rel = pen[i].rel;
    g.fy = -1; g.fx = 0;
  }
  G.sched = [7, 20, 7, 20, 5, 20, 5, 1e9].map((d, i) => i % 2 === 0 ? d * L.scat : d);
  G.modeIdx = 0; G.mode = 'scatter'; G.modeT = G.sched[0];
  G.frightT = 0; G.combo = 0; G.freeze = 0; G.popups = []; G.particles = [];
}

function startLevel(first) {
  loadPellets(); resetActors();
  G.state = 'ready'; G.t = first ? 2.4 : 1.9;
  if (first) Snd.jingle();
}
function newGame() {
  G.score = 0; G.lives = 3; G.level = 1; G.extra = false; G.paused = false;
  startLevel(true);
}

/* ───────────────────────── movement core ───────────────────────── */
const EPS = 1e-6;
function stepEntity(e, dist, decide) {
  let guard = 0;
  while (dist > EPS && guard++ < 10) {
    const cx = Math.round(e.x), cy = Math.round(e.y);
    const atC = Math.abs(e.x - cx) < EPS && Math.abs(e.y - cy) < EPS;
    if (!atC && !e.dx && !e.dy) { e.x = cx; e.y = cy; continue; }
    if (atC) {
      e.x = cx; e.y = cy;
      decide(e, cx, cy);
      if (!e.dx && !e.dy) return;
      if (wall(cx + e.dx, cy + e.dy)) { e.dx = e.dy = 0; return; }
    }
    let next;
    if (e.dx) next = atC ? cx + e.dx : (e.dx > 0 ? Math.ceil(e.x) : Math.floor(e.x));
    else next = atC ? cy + e.dy : (e.dy > 0 ? Math.ceil(e.y) : Math.floor(e.y));
    const cur = e.dx ? e.x : e.y;
    const d = Math.abs(next - cur);
    const mv = Math.min(d, dist);
    if (e.dx) e.x = mv === d ? next : e.x + e.dx * mv; else e.y = mv === d ? next : e.y + e.dy * mv;
    dist -= mv;
    if (e.x <= -1 + EPS) e.x = COLS; else if (e.x >= COLS + EPS) e.x = -1;
  }
}

function playerDecide(p, cx, cy) {
  if (p.want && G.time - p.wantT > 1.3) p.want = null;
  if (p.want && !wall(cx + p.want.x, cy + p.want.y)) { p.dx = p.want.x; p.dy = p.want.y; p.want = null; }
  if (p.dx || p.dy) {
    if (wall(cx + p.dx, cy + p.dy)) { p.dx = p.dy = 0; }
    else { p.fx = p.dx; p.fy = p.dy; if (p.dx) p.hx = p.dx; }
  }
}

function setDir(dx, dy) {
  if (!P) return;
  P.want = { x: dx, y: dy }; P.wantT = G.time;
  if (G.state === 'play' && (P.dx || P.dy) && P.dx === -dx && P.dy === -dy) {
    P.dx = dx; P.dy = dy; P.fx = dx; P.fy = dy; P.want = null; if (dx) P.hx = dx;
  }
}

const DIRS = [[0, -1], [-1, 0], [0, 1], [1, 0]];

function ghostTarget(g) {
  if (g.state === 'eaten') return { x: 10, y: 8 };
  if (G.mode === 'scatter') return g.corner;
  const px = Math.round(P.x), py = Math.round(P.y), fx = P.fx, fy = P.fy;
  switch (g.id) {
    case 0: return { x: px, y: py };
    case 1: return { x: px + 4 * fx, y: py + 4 * fy };
    case 2: {
      const b = G.ghosts[0], bx = Math.round(b.x), by = Math.round(b.y);
      const ax = px + 2 * fx, ay = py + 2 * fy;
      return { x: 2 * ax - bx, y: 2 * ay - by };
    }
    default: {
      const dx = px - Math.round(g.x), dy = py - Math.round(g.y);
      return (dx * dx + dy * dy > 64) ? { x: px, y: py } : g.corner;
    }
  }
}

function ghostDecide(g, cx, cy) {
  if (g.state === 'eaten' && cx === 10 && cy === 8) { g.state = 'enter'; g.dx = g.dy = 0; return; }
  const moving = g.dx || g.dy;
  if (g.reverse) {
    g.reverse = false;
    if (moving && !wall(cx - g.dx, cy - g.dy)) { g.dx = -g.dx; g.dy = -g.dy; return; }
  }
  const cands = [];
  for (const d of DIRS) {
    if (moving && d[0] === -g.dx && d[1] === -g.dy) continue;
    if (wall(cx + d[0], cy + d[1])) continue;
    cands.push(d);
  }
  if (!cands.length) { g.dx = -g.dx; g.dy = -g.dy; return; }
  let pick;
  if (g.fright && g.state === 'normal') {
    pick = cands[(Math.random() * cands.length) | 0];
  } else {
    const t = ghostTarget(g); let best = 1e9;
    for (const d of cands) {
      const nx = cx + d[0] - t.x, ny = cy + d[1] - t.y, dd = nx * nx + ny * ny;
      if (dd < best) { best = dd; pick = d; }
    }
  }
  g.dx = pick[0]; g.dy = pick[1];
}

function ghostSpeed(g) {
  const L = lvl();
  if (g.state === 'eaten') return 13;
  if (Math.round(g.y) === TUN && (g.x < 4 || g.x > 16)) return L.tun;
  if (g.fright) return L.fs;
  return L.gs;
}

function updateGhost(g, dt) {
  switch (g.state) {
    case 'pen':
      g.rel -= dt; g.dx = g.dy = 0;
      if (g.rel <= 0) g.state = 'leave';
      break;
    case 'leave': {
      const sp = 3.2 * dt;
      if (Math.abs(g.x - 10) > 1e-6) {
        const d = 10 - g.x; g.x += Math.sign(d) * Math.min(sp, Math.abs(d)); g.fx = Math.sign(d); g.fy = 0;
      } else {
        g.fx = 0; g.fy = -1;
        g.y -= Math.min(sp * 1.4, g.y - 8);
        if (g.y <= 8 + 1e-6) { g.y = 8; g.state = 'normal'; g.dx = -1; g.dy = 0; g.reverse = false; }
      }
      break;
    }
    case 'enter':
      g.y += 5 * dt; g.fx = 0; g.fy = 1;
      if (g.y >= 11) { g.y = 11; g.state = 'leave'; g.fright = false; g.eatenFlag = false; }
      break;
    default:
      stepEntity(g, ghostSpeed(g) * dt, ghostDecide);
  }
  if (g.dx || g.dy) { g.fx = g.dx; g.fy = g.dy; }
}

/* ───────────────────────── game flow ───────────────────────── */
function addScore(n) {
  G.score += n;
  if (G.score > G.high) { G.high = G.score; G.dirty = true; }
  if (!G.extra && G.score >= 10000) { G.extra = true; G.lives++; Snd.life(); }
}

function startFright() {
  G.frightT = lvl().frightDur; G.combo = 0;
  for (const g of G.ghosts) if (g.state !== 'eaten' && g.state !== 'enter') {
    g.fright = true; if (g.state === 'normal') g.reverse = true;
  }
}
function endFright() { for (const g of G.ghosts) g.fright = false; G.frightT = 0; }

function nextMode() {
  G.modeIdx = Math.min(G.modeIdx + 1, G.sched.length - 1);
  G.mode = G.modeIdx % 2 === 0 ? 'scatter' : 'chase';
  G.modeT = G.sched[G.modeIdx];
  for (const g of G.ghosts) if (g.state === 'normal' && !g.fright) g.reverse = true;
}

function eatPellet() {
  const tx = Math.round(P.x), ty = Math.round(P.y);
  if (tx < 0 || tx >= COLS || ty < 0 || ty >= ROWS) return;
  const i = ty * COLS + tx, v = G.pellets[i];
  if (!v) return;
  G.pellets[i] = 0; G.left--;
  if (v === 2) { addScore(50); startFright(); Snd.power(); burst(tx, ty, '#f2c14e', 10); }
  else { addScore(10); Snd.chomp(); }
  if (G.left <= 0) { G.state = 'clear'; G.t = 0; saveHigh(); Snd.clear(); }
}

function burst(tx, ty, col, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, s = 1 + Math.random() * 2.2;
    G.particles.push({ x: (tx + 0.5) * T, y: HUD_TOP + (ty + 0.5) * T, vx: Math.cos(a) * s * 20, vy: Math.sin(a) * s * 20, life: 0.5 + Math.random() * 0.3, col });
  }
}

function collisions() {
  for (const g of G.ghosts) {
    if (g.state === 'eaten' || g.state === 'enter' || g.state === 'pen') continue;
    const dx = g.x - P.x, dy = g.y - P.y;
    if (dx * dx + dy * dy < 0.55 * 0.55) {
      if (g.fright) {
        const pts = [200, 400, 800, 1600][Math.min(G.combo, 3)]; G.combo++;
        addScore(pts); g.state = 'eaten'; g.fright = false; g.reverse = false;
        G.popups.push({ x: (g.x + 0.5) * T, y: HUD_TOP + (g.y + 0.5) * T, text: String(pts), t: 0 });
        G.freeze = 0.6; g.hidden = true; G.hiddenGhost = g; Snd.eatGhost(G.combo);
        return;
      } else {
        G.state = 'dying'; G.t = 0; G.deathSnd = false; saveHigh(); return;
      }
    }
  }
}

function updatePlay(dt) {
  if (G.freeze > 0) {
    G.freeze -= dt;
    if (G.freeze <= 0 && G.hiddenGhost) { G.hiddenGhost.hidden = false; G.hiddenGhost = null; }
    return;
  }
  if (G.frightT > 0) { G.frightT -= dt; if (G.frightT <= 0) endFright(); }
  else { G.modeT -= dt; if (G.modeT <= 0) nextMode(); }

  const L = lvl();
  const wasX = P.x, wasY = P.y;
  stepEntity(P, L.ps * dt, playerDecide);
  P.moving = (P.x !== wasX || P.y !== wasY);
  if (P.moving) P.anim += dt * 16;
  eatPellet();
  if (G.state !== 'play') return;
  for (const g of G.ghosts) updateGhost(g, dt);
  collisions();
}

function update(dt) {
  G.time += dt;
  for (const p of G.popups) p.t += dt;
  G.popups = G.popups.filter(p => p.t < 1.2 || G.freeze > 0);
  for (const q of G.particles) { q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.94; q.vy *= 0.94; }
  G.particles = G.particles.filter(q => q.life > 0);
  if (G.paused) return;
  switch (G.state) {
    case 'ready':
      G.t -= dt; if (G.t <= 0) G.state = 'play';
      break;
    case 'play': updatePlay(dt); break;
    case 'dying':
      G.t += dt;
      if (G.t > 0.9 && !G.deathSnd) { G.deathSnd = true; Snd.death(); }
      if (G.t > 2.5) {
        G.lives--;
        if (G.lives <= 0) { G.state = 'gameover'; G.t = 0; saveHigh(); }
        else { resetActors(); G.state = 'ready'; G.t = 1.7; }
      }
      break;
    case 'clear':
      G.t += dt;
      if (G.t > 2.8) { G.level++; startLevel(false); }
      break;
    case 'gameover': G.t += dt; break;
  }
}

/* ───────────────────────── audio ───────────────────────── */
const Snd = (() => {
  let ac = null, muted = false, lastChomp = 0, alt = 0;
  function ensure() {
    if (!ac) { try { const AC = window.AudioContext || window.webkitAudioContext; ac = AC ? new AC() : null; } catch (e) { ac = null; } }
    if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
  }
  function tone(f, dur, type, vol, slideTo, delay) {
    if (!ac || muted) return;
    try {
      const t0 = ac.currentTime + (delay || 0), o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'square'; o.frequency.setValueAtTime(f, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol || 0.04, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(ac.destination); o.start(t0); o.stop(t0 + dur + 0.02);
    } catch (e) {}
  }
  return {
    ensure,
    close() { if (ac) { try { ac.close(); } catch (e) {} ac = null; } },
    toggle() { muted = !muted; return muted; },
    get muted() { return muted; },
    chomp() { if (!ac || G.time - lastChomp < 0.07) return; lastChomp = G.time; alt ^= 1; tone(alt ? 310 : 230, 0.07, 'triangle', 0.07); },
    power() { [392, 523, 659, 784].forEach((f, i) => tone(f, 0.12, 'square', 0.04, 0, i * 0.06)); },
    eatGhost(n) { tone(300 + n * 90, 0.3, 'sawtooth', 0.045, 1400); },
    death() { tone(660, 0.9, 'sawtooth', 0.05, 70); tone(330, 0.9, 'square', 0.03, 40, 0.1); },
    clear() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.16, 'square', 0.04, 0, i * 0.12)); },
    life() { [784, 988, 1175].forEach((f, i) => tone(f, 0.12, 'triangle', 0.06, 0, i * 0.08)); },
    jingle() {
      // jingle-bells-ish opening
      const E = 659, G5 = 784, C = 523, D = 587; const q = 0.2;
      const seq = [[E, 1], [E, 1], [E, 2], [E, 1], [E, 1], [E, 2], [E, 1], [G5, 1], [C, 1.5], [D, .5], [E, 3]];
      let t = 0.05;
      for (const [f, d] of seq) { tone(f, d * q * 0.9, 'triangle', 0.07, 0, t); t += d * q; }
    }
  };
})();

/* ───────────────────────── input ───────────────────────── */
const cleanups = [];
function on(target, type, fn, o) { target.addEventListener(type, fn, o); cleanups.push(() => target.removeEventListener(type, fn, o)); }

function primary() {
  Snd.ensure();
  if (G.state === 'title') newGame();
  else if (G.state === 'gameover' && G.t > 0.7) newGame();
  else if (G.paused) G.paused = false;
}
const KEYDIR = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0], W: [0, -1], S: [0, 1], A: [-1, 0], D: [1, 0]
};
on(keyTarget, 'keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key;
  if (KEYDIR[k]) { e.preventDefault(); e.stopPropagation(); Snd.ensure(); setDir(KEYDIR[k][0], KEYDIR[k][1]); return; }
  if (k === ' ' || k === 'Enter') { e.preventDefault(); e.stopPropagation(); primary(); return; }
  if (k === 'm' || k === 'M') { e.stopPropagation(); Snd.ensure(); Snd.toggle(); return; }
  if (k === 'p' || k === 'P' || k === 'Escape') {
    if (G.state === 'play' || G.state === 'ready') { e.preventDefault(); e.stopPropagation(); G.paused = !G.paused; }
  }
});
let touch = null;
on(root, 'touchstart', e => {
  if (ownFocus) root.focus({ preventScroll: true });
  Snd.ensure();
  const t = e.changedTouches[0]; touch = { x: t.clientX, y: t.clientY };
  if (G.state === 'title' || G.state === 'gameover' || G.paused) primary();
  e.preventDefault();
}, { passive: false });
on(root, 'touchmove', e => {
  if (!touch) return;
  const t = e.changedTouches[0], dx = t.clientX - touch.x, dy = t.clientY - touch.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) > 18) {
    if (Math.abs(dx) > Math.abs(dy)) setDir(dx > 0 ? 1 : -1, 0); else setDir(0, dy > 0 ? 1 : -1);
    touch = { x: t.clientX, y: t.clientY };
  }
  e.preventDefault();
}, { passive: false });
on(root, 'touchend', () => { touch = null; });
on(root, 'mousedown', e => {
  if (ownFocus) { e.preventDefault(); root.focus({ preventScroll: true }); }
  Snd.ensure();
  if (G.state === 'title' || (G.state === 'gameover' && G.t > 0.7) || G.paused) primary();
});
on(root, 'wheel', e => { if (G.state === 'play' || G.state === 'ready') e.preventDefault(); }, { passive: false });
if (ownFocus) {
  on(root, 'focus', () => { focused = true; });
  on(root, 'blur', () => {
    focused = false;
    if (opts.pauseOnBlur && (G.state === 'play' || G.state === 'ready')) G.paused = true;
  });
}
on(doc, 'visibilitychange', () => {
  if (doc.hidden && (G.state === 'play' || G.state === 'ready')) G.paused = true;
});
on(window, 'beforeunload', saveHigh);

/* ───────────────────────── drawing helpers ───────────────────────── */
function rnd(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function rr(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.arcTo(x + w, y, x + w, y + r, r);
  c.lineTo(x + w, y + h - r); c.arcTo(x + w, y + h, x + w - r, y + h, r); c.lineTo(x + r, y + h);
  c.arcTo(x, y + h, x, y + h - r, r); c.lineTo(x, y + r); c.arcTo(x, y, x + r, y, r); c.closePath();
}
const FONT = '"Trebuchet MS","Segoe UI",system-ui,sans-serif';
function text(c, s, x, y, size, col, align, weight) {
  c.font = (weight || 'bold') + ' ' + size + 'px ' + FONT; c.textAlign = align || 'left';
  c.fillStyle = col; c.fillText(s, x, y);
}
function pill(c, s, x, y, size, fg, bg, border) {
  c.font = 'bold ' + size + 'px ' + FONT; c.textAlign = 'center';
  const w = c.measureText(s).width + size * 1.1, h = size * 1.7;
  rr(c, x - w / 2, y - h / 2, w, h, h / 2); c.fillStyle = bg; c.fill();
  if (border) { c.lineWidth = 1.5; c.strokeStyle = border; c.stroke(); }
  c.fillStyle = fg; c.textBaseline = 'middle'; c.fillText(s, x, y + size * 0.05); c.textBaseline = 'alphabetic';
}
function dot(c, x, y, r, col) { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 6.283); c.fill(); }

/* ── maze prerender ── */
function drawMazeTo(c, flash) {
  const col = flash
    ? { out: '#fff0b0', body: '#e8c36a', inner: '#f7e3a0' }
    : { out: TH.hedgeOut, body: PAL.green, inner: PAL.greenMid };
  c.save(); c.translate(0, HUD_TOP);
  const cells = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (MAP[y][x] === '#') cells.push([x, y]);
  const passes = [[T + 3.4, col.out], [T, col.body], [T * 0.5, col.inner]];
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (let pi = 0; pi < passes.length; pi++) {
    c.lineWidth = passes[pi][0]; c.strokeStyle = passes[pi][1]; c.beginPath();
    for (const [x, y] of cells) {
      const px = (x + 0.5) * T, py = (y + 0.5) * T;
      c.moveTo(px, py); c.lineTo(px + 0.01, py);
      if (x + 1 < COLS && MAP[y][x + 1] === '#') { c.moveTo(px, py); c.lineTo(px + T, py); }
      if (y + 1 < ROWS && MAP[y + 1][x] === '#') { c.moveTo(px, py); c.lineTo(px, py + T); }
    }
    c.stroke();
    if (pi === 1 || pi === 2) { // fill 2x2 pinholes
      c.fillStyle = pi === 1 ? col.body : col.inner;
      const sz = pi === 1 ? T : T * 0.5;
      for (const [x, y] of cells) if (MAP[y][x + 1] === '#' && MAP[y + 1] && MAP[y + 1][x] === '#' && MAP[y + 1][x + 1] === '#')
        c.fillRect((x + 1) * T - sz / 2, (y + 1) * T - sz / 2, sz, sz);
    }
  }
  if (!flash) {
    const R = rnd(7);
    for (const [x, y] of cells) {
      const px = (x + 0.5) * T, py = (y + 0.5) * T;
      for (let i = 0; i < 3; i++) {
        const a = R() * 6.283, d = R() * T * 0.28;
        c.fillStyle = R() < 0.5 ? '#2f8658' : '#174a2f'; c.beginPath();
        c.ellipse(px + Math.cos(a) * d, py + Math.sin(a) * d, 2.6, 1.5, R() * 3, 0, 6.283); c.fill();
      }
      if (R() < 0.13) { // holly berries
        const bx = px + (R() - 0.5) * T * 0.4, by = py + (R() - 0.5) * T * 0.4;
        c.fillStyle = '#0f3a22'; c.beginPath(); c.ellipse(bx - 3, by - 2, 3.4, 1.7, -0.6, 0, 6.283); c.ellipse(bx + 3, by - 2, 3.4, 1.7, 0.6, 0, 6.283); c.fill();
        c.fillStyle = PAL.red;
        for (const [ox, oy] of [[-1.7, 0.6], [1.7, 0.6], [0, -1.2]]) { c.beginPath(); c.arc(bx + ox, by + oy, 1.6, 0, 6.283); c.fill(); }
        c.fillStyle = 'rgba(255,255,255,.65)'; c.beginPath(); c.arc(bx - 0.5, by - 1.7, 0.5, 0, 6.283); c.fill();
      }
    }
  }
  // ghost-house door
  c.fillStyle = flash ? '#fff' : PAL.gold; rr(c, DOOR.x * T + 1, (DOOR.y + 0.5) * T - 2.2, T - 2, 4.4, 2.2); c.fill();
  c.restore();
}

/* ── snowflakes / bonsai ── */
function flakesPath(c, pts) {
  c.beginPath();
  for (const [cx, cy] of pts) for (let k = 0; k < 3; k++) {
    const a = k * Math.PI / 3, dx = Math.cos(a) * 2.7, dy = Math.sin(a) * 2.7;
    c.moveTo(cx - dx, cy - dy); c.lineTo(cx + dx, cy + dy);
  }
}
function bonsai(c, x, y, s, pulse) {
  c.save(); c.translate(x, y); c.scale(s, s);
  const g = c.createRadialGradient(0, 0, 0.05, 0, 0, 0.75);
  g.addColorStop(0, 'rgba(255,214,102,' + (0.35 + 0.25 * pulse) + ')'); g.addColorStop(1, 'rgba(255,214,102,0)');
  c.fillStyle = g; c.beginPath(); c.arc(0, 0, 0.75, 0, 6.283); c.fill();
  c.fillStyle = PAL.red; c.beginPath(); c.moveTo(-0.24, 0.3); c.lineTo(0.24, 0.3); c.lineTo(0.18, 0.5); c.lineTo(-0.18, 0.5); c.closePath(); c.fill();
  c.fillStyle = PAL.gold; c.fillRect(-0.27, 0.26, 0.54, 0.07);
  c.strokeStyle = '#7a4a24'; c.lineWidth = 0.09; c.lineCap = 'round';
  c.beginPath(); c.moveTo(0, 0.28); c.quadraticCurveTo(-0.13, 0.08, 0.02, -0.08); c.stroke();
  c.fillStyle = PAL.goldHot;
  for (const [fx, fy, r] of [[-0.2, -0.1, 0.17], [0.2, -0.08, 0.16], [0, -0.27, 0.2], [-0.05, -0.02, 0.16]]) { c.beginPath(); c.arc(fx, fy, r, 0, 6.283); c.fill(); }
  c.fillStyle = '#ffe9a0';
  for (const [fx, fy, r] of [[-0.24, -0.15, 0.06], [0.06, -0.33, 0.07], [0.22, -0.12, 0.05]]) { c.beginPath(); c.arc(fx, fy, r, 0, 6.283); c.fill(); }
  c.restore();
}

/* ── yak: a round, fluffy, friendly yak that stays upright ──
 * hx: which way it faces (1 right, -1 left); fy tilts its head up/down so direction still reads.
 * mouth: the game's munch value (about 0.08 closed … 0.78 open); drawn as a small smiling munch.
 * death: 0..1 progress (a dizzy spin that shrinks away) or undefined. */
function yak(c, x, y, r, hx, fy, mouth, death) {
  c.save(); c.translate(x, y);
  const face = hx < 0 ? -1 : 1;
  const open = Math.max(0, Math.min(1, (mouth - 0.08) / 0.7));
  let sc = 1, spin = 0, dizzy = false;
  if (death !== undefined) {
    dizzy = true; spin = death * Math.PI * 2.2; sc = 1 - 0.85 * death;
    c.globalAlpha = death > 0.85 ? Math.max(0, (1 - death) / 0.15) : 1;
  }
  c.rotate(spin);
  c.scale(face * sc, sc * (1 - 0.05 * open));
  if (!dizzy && fy) c.rotate(fy * 0.28);
  c.lineJoin = 'round'; c.lineCap = 'round';
  const OUT = '#5c3a22';
  // back ear (floppy)
  c.save(); c.translate(-0.78 * r, -0.28 * r); c.rotate(-0.5);
  c.fillStyle = '#8f5f3a'; c.beginPath(); c.ellipse(0, 0, 0.3 * r, 0.16 * r, 0, 0, 6.283); c.fill();
  c.lineWidth = r * 0.07; c.strokeStyle = OUT; c.stroke();
  c.fillStyle = '#e9a7a0'; c.beginPath(); c.ellipse(-0.04 * r, 0, 0.17 * r, 0.07 * r, 0, 0, 6.283); c.fill();
  c.restore();
  // horns: short, rounded, soft cream
  const horn = (bx, by, cx2, cy2, tx, ty) => {
    c.beginPath(); c.moveTo(bx * r, by * r); c.quadraticCurveTo(cx2 * r, cy2 * r, tx * r, ty * r);
    c.lineWidth = r * 0.27; c.strokeStyle = '#b9a47a'; c.stroke();
    c.lineWidth = r * 0.17; c.strokeStyle = '#fbf1d9'; c.stroke();
  };
  horn(-0.32, -0.74, -0.6, -0.8, -0.6, -1.06);
  horn(0.42, -0.72, 0.72, -0.76, 0.74, -1.02);
  // body: round head with a soft scalloped fringe of fur at the bottom
  const a1 = Math.PI * 0.8, a2 = Math.PI * 2.2;
  c.beginPath(); c.arc(0, 0, r, a1, a2, false);
  const yb = Math.sin(a2) * r, xr = Math.cos(a2) * r, n = 4, w = (2 * xr) / n;
  for (let i = 0; i < n; i++) { const xa = xr - i * w, xb = xa - w; c.quadraticCurveTo((xa + xb) / 2, yb + r * 0.62, xb, yb); }
  c.closePath();
  const gr = c.createRadialGradient(-r * 0.25, -r * 0.4, r * 0.1, 0, 0, r * 1.15);
  gr.addColorStop(0, '#d8a574'); gr.addColorStop(1, '#94603a');
  c.fillStyle = gr; c.fill();
  c.lineWidth = r * 0.08; c.strokeStyle = OUT; c.stroke();
  // soft fur tufts
  c.strokeStyle = 'rgba(255,232,196,.55)'; c.lineWidth = r * 0.07; c.beginPath();
  for (const [ax, ay, bx, by] of [[-0.72, 0.05, -0.55, 0.2], [-0.6, 0.45, -0.42, 0.55], [-0.45, -0.35, -0.3, -0.22]]) { c.moveTo(ax * r, ay * r); c.lineTo(bx * r, by * r); }
  c.stroke();
  // fluffy forelock between the horns
  c.fillStyle = '#ecc996';
  for (const [fx, fy2, fr] of [[-0.12, -0.74, 0.2], [0.1, -0.82, 0.21], [0.3, -0.72, 0.18]]) { c.beginPath(); c.arc(fx * r, fy2 * r, fr * r, 0, 6.283); c.fill(); }
  // cream muzzle
  c.fillStyle = '#f7e6c6'; c.beginPath(); c.ellipse(0.52 * r, 0.3 * r, 0.42 * r, 0.32 * r, 0, 0, 6.283); c.fill();
  dot(c, 0.42 * r, 0.17 * r, 0.045 * r, '#8a5a3c'); dot(c, 0.66 * r, 0.17 * r, 0.045 * r, '#8a5a3c');
  // rosy cheeks
  c.fillStyle = 'rgba(255,128,150,.5)';
  c.beginPath(); c.ellipse(0.02 * r, 0.06 * r, 0.14 * r, 0.08 * r, 0, 0, 6.283); c.fill();
  c.beginPath(); c.ellipse(0.82 * r, 0.02 * r, 0.09 * r, 0.06 * r, 0, 0, 6.283); c.fill();
  // eyes: big and round with a sparkle, closed when dizzy, blinking now and then
  const blink = !dizzy && (G.time % 3.7) < 0.12;
  const py = (fy || 0) * 0.03 * r;
  for (const [ex, ey, er] of [[0.12, -0.22, 0.2], [0.6, -0.24, 0.165]]) {
    if (dizzy || blink) {
      c.strokeStyle = '#2b1a12'; c.lineWidth = r * 0.07; c.beginPath();
      if (dizzy) c.arc(ex * r, ey * r, er * r * 0.7, Math.PI * 1.15, Math.PI * 1.85); // happy closed "^"
      else c.arc(ex * r, ey * r - er * r * 0.2, er * r * 0.75, Math.PI * 0.2, Math.PI * 0.8);
      c.stroke();
    } else {
      dot(c, ex * r, ey * r + py, er * r, '#2b1a12');
      dot(c, (ex - 0.06) * r, (ey - 0.07) * r + py, er * r * 0.42, '#ffffff');
      dot(c, (ex + 0.06) * r, (ey + 0.06) * r + py, er * r * 0.18, 'rgba(255,255,255,.85)');
    }
  }
  // smiling munch
  const mx = 0.53 * r, my = 0.36 * r, mw = 0.17 * r;
  if (open < 0.08) {
    c.strokeStyle = '#6b3a24'; c.lineWidth = r * 0.06;
    c.beginPath(); c.arc(mx, my - 0.06 * r, mw, Math.PI * 0.18, Math.PI * 0.82); c.stroke();
  } else {
    const depth = r * (0.08 + 0.2 * open);
    c.beginPath(); c.moveTo(mx - mw, my); c.quadraticCurveTo(mx, my + 0.05 * r, mx + mw, my);
    c.quadraticCurveTo(mx + mw * 0.7, my + depth * 1.6, mx, my + depth * 1.3);
    c.quadraticCurveTo(mx - mw * 0.7, my + depth * 1.6, mx - mw, my); c.closePath();
    c.fillStyle = '#8c3b3b'; c.fill();
    c.save(); c.clip();
    dot(c, mx, my + depth * 1.35, mw * 0.65, '#f28f9b');
    c.restore();
    c.strokeStyle = '#6b3a24'; c.lineWidth = r * 0.05; c.stroke();
  }
  c.restore();
  if (dizzy && death < 0.8) { // little gold stars circling
    for (let i = 0; i < 3; i++) {
      const a = G.time * 6 + i * 2.094, s = r * (1 - 0.6 * death);
      dot(c, x + Math.cos(a) * s * 1.1, y - s * 1.0 + Math.sin(a) * s * 0.3, Math.max(1, r * 0.11), PAL.goldHot);
    }
  }
}

/* ── ghosts (softened: rounder, big friendly eyes, still distinct chasers) ── */
function ghostBody(c, r, t) {
  const y0 = r * 0.72, wob = Math.sin(t * 7) * r * 0.07;
  c.beginPath(); c.moveTo(-r, y0); c.lineTo(-r, 0); c.arc(0, 0, r, Math.PI, 0, false); c.lineTo(r, y0);
  const n = 4, w = 2 * r / n;
  for (let i = 0; i < n; i++) { const xa = r - i * w, xb = xa - w; c.quadraticCurveTo((xa + xb) / 2, y0 + r * 0.34 + (i % 2 ? wob : -wob), xb, y0); }
  c.closePath();
}
// one big round eye: white, a coloured iris, a dark pupil that looks where it is going, and a sparkle
function bigEye(c, ex, ey, er, fx, fy, iris, sclera) {
  dot(c, ex, ey, er, sclera || '#ffffff');
  const ox = fx * er * 0.32, oy = fy * er * 0.32;
  if (iris) dot(c, ex + ox, ey + oy, er * 0.62, iris);
  dot(c, ex + ox, ey + oy, er * (iris ? 0.36 : 0.55), '#1b1424');
  dot(c, ex + ox - er * 0.22, ey + oy - er * 0.24, er * 0.2, '#ffffff');
}
function eyePair(c, s, fx, fy, y, spread, rx, ry, col, pup, pr) {
  for (const sg of [-1, 1]) {
    const ex = sg * spread * s + fx * s * 0.06, ey = y * s + fy * s * 0.05;
    c.fillStyle = col; c.beginPath(); c.ellipse(ex, ey, rx * s, ry * s, 0, 0, 6.283); c.fill();
    if (TH.eyeLine) { c.lineWidth = s * 0.07; c.strokeStyle = TH.eyeLine; c.stroke(); }
    c.fillStyle = pup; c.beginPath(); c.arc(ex + fx * s * 0.07, ey + fy * s * 0.07, pr * s, 0, 6.283); c.fill();
  }
}
function drawGhostSprite(c, g, x, y, t, s) {
  c.save(); c.translate(x, y);
  const fx = g.fx || 0, fy = g.fy || 0;
  c.lineJoin = 'round'; c.lineCap = 'round';
  if (g.state === 'eaten' || g.state === 'enter') {
    eyePair(c, s, fx, fy, -0.1, 0.32, 0.24, 0.3, '#fff', '#2a46d8', 0.11);
  } else if (g.fright) {
    const flash = G.frightT > 0 && G.frightT < Math.min(2, lvl().frightDur * 0.5) && Math.floor(G.time * 6) % 2 === 0;
    ghostBody(c, s, t); c.fillStyle = flash ? PAL.cream : '#5b84ec'; c.fill();
    c.lineWidth = s * 0.08; c.strokeStyle = flash ? '#e8c36a' : '#a9c6ff'; c.stroke();
    const ink = flash ? PAL.red : PAL.cream;
    for (const sg of [-1, 1]) { dot(c, sg * s * 0.3, -s * 0.18, s * 0.13, ink); }
    // wobbly, worried little mouth (soft waves, not teeth)
    c.strokeStyle = ink; c.lineWidth = s * 0.08; c.beginPath(); c.moveTo(-s * 0.42, s * 0.32);
    for (let i = 0; i < 4; i++) { const xa = -s * 0.42 + i * s * 0.21; c.quadraticCurveTo(xa + s * 0.105, s * (i % 2 ? 0.42 : 0.22), xa + s * 0.21, s * 0.32); }
    c.stroke();
  } else if (g.id === 0) drawFrost(c, s, fx, fy, t);
  else if (g.id === 1) drawFang(c, s, fx, fy, t);
  else if (g.id === 2) drawGrumble(c, s, fx, fy, t);
  else drawCinder(c, s, fx, fy, t);
  c.restore();
}
function drawFrost(c, s, fx, fy, t) {
  c.translate(0, Math.sin(t * 8) * 0.04 * s);
  c.lineWidth = s * 0.07; c.strokeStyle = TH.frostLine;
  c.fillStyle = '#f7fbff';
  c.beginPath(); c.arc(0, 0.3 * s, 0.72 * s, 0, 6.283); c.fill(); c.stroke();
  c.beginPath(); c.arc(0, -0.5 * s, 0.46 * s, 0, 6.283); c.fill(); c.stroke();
  // hat
  c.fillStyle = '#1a1a22'; rr(c, -0.52 * s, -0.97 * s, 1.04 * s, 0.14 * s, 0.06 * s); c.fill(); rr(c, -0.3 * s, -1.24 * s, 0.6 * s, 0.34 * s, 0.08 * s); c.fill();
  c.fillStyle = PAL.red; c.fillRect(-0.3 * s, -0.99 * s, 0.6 * s, 0.1 * s);
  // scarf
  c.fillStyle = PAL.red; rr(c, -0.52 * s, -0.12 * s, 1.04 * s, 0.22 * s, 0.1 * s); c.fill();
  rr(c, 0.26 * s, -0.02 * s, 0.22 * s, 0.5 * s, 0.07 * s); c.fill();
  // face: big round coal eyes with sparkles, rosy cheeks, a smile (no brows)
  for (const sg of [-1, 1]) {
    const ex = sg * 0.18 * s + fx * 0.06 * s, ey = -0.6 * s + fy * 0.04 * s;
    dot(c, ex, ey, 0.11 * s, '#16161c'); dot(c, ex - 0.035 * s, ey - 0.04 * s, 0.04 * s, '#ffffff');
  }
  c.fillStyle = 'rgba(255,140,160,.55)';
  for (const sg of [-1, 1]) { c.beginPath(); c.ellipse(sg * 0.3 * s, -0.42 * s, 0.08 * s, 0.05 * s, 0, 0, 6.283); c.fill(); }
  c.strokeStyle = '#16161c'; c.lineWidth = s * 0.06; c.beginPath(); c.arc(fx * 0.04 * s, -0.42 * s, 0.17 * s, Math.PI * 0.2, Math.PI * 0.8); c.stroke();
  c.save(); c.translate(fx * 0.06 * s, -0.48 * s + fy * 0.04 * s); c.rotate(Math.atan2(fy || 0, fx || 0.0001));
  c.fillStyle = '#ff8a1f'; c.beginPath(); c.moveTo(0.04 * s, -0.07 * s); c.quadraticCurveTo(0.3 * s, -0.04 * s, 0.4 * s, 0); c.quadraticCurveTo(0.3 * s, 0.04 * s, 0.04 * s, 0.07 * s); c.closePath(); c.fill(); c.restore();
  c.fillStyle = '#16161c';
  for (const yy of [0.25, 0.52]) { c.beginPath(); c.arc(0, yy * s, 0.06 * s, 0, 6.283); c.fill(); }
}
function drawFang(c, s, fx, fy, t) {
  const col = '#a9aee0';
  // soft rounded ears
  for (const sg of [-1, 1]) {
    c.fillStyle = col; c.beginPath(); c.moveTo(sg * 0.9 * s, -0.15 * s);
    c.quadraticCurveTo(sg * 0.95 * s, -1.0 * s, sg * 0.62 * s, -0.98 * s); c.quadraticCurveTo(sg * 0.4 * s, -0.95 * s, sg * 0.25 * s, -0.78 * s); c.closePath(); c.fill();
    c.fillStyle = '#f2b8cf'; c.beginPath(); c.moveTo(sg * 0.74 * s, -0.36 * s);
    c.quadraticCurveTo(sg * 0.78 * s, -0.84 * s, sg * 0.6 * s, -0.82 * s); c.quadraticCurveTo(sg * 0.46 * s, -0.8 * s, sg * 0.4 * s, -0.7 * s); c.closePath(); c.fill();
  }
  ghostBody(c, s, t); c.fillStyle = col; c.fill(); c.lineWidth = s * 0.07; c.strokeStyle = '#6f75ab'; c.stroke();
  // muzzle, button nose and a little "w" smile
  const mx = fx * 0.22 * s, my = 0.24 * s + fy * 0.14 * s;
  c.fillStyle = '#e4e7f7'; c.beginPath(); c.ellipse(mx, my, 0.38 * s, 0.27 * s, 0, 0, 6.283); c.fill();
  c.fillStyle = '#3a2f46'; c.beginPath(); c.ellipse(mx + fx * 0.08 * s, my - 0.1 * s, 0.09 * s, 0.065 * s, 0, 0, 6.283); c.fill();
  c.strokeStyle = '#3a2f46'; c.lineWidth = s * 0.05; c.beginPath();
  c.moveTo(mx - 0.14 * s, my + 0.02 * s); c.quadraticCurveTo(mx - 0.07 * s, my + 0.11 * s, mx, my + 0.02 * s); c.quadraticCurveTo(mx + 0.07 * s, my + 0.11 * s, mx + 0.14 * s, my + 0.02 * s); c.stroke();
  for (const sg of [-1, 1]) bigEye(c, sg * 0.32 * s + fx * 0.07 * s, -0.3 * s + fy * 0.05 * s, 0.17 * s, fx, fy, '#f5b82e');
}
function drawGrumble(c, s, fx, fy, t) {
  ghostBody(c, s * 1.02, t); c.fillStyle = '#79c94b'; c.fill(); c.lineWidth = s * 0.07; c.strokeStyle = '#3f8a24'; c.stroke();
  for (const sg of [-1, 1]) bigEye(c, sg * 0.31 * s + fx * 0.07 * s, -0.12 * s + fy * 0.05 * s, 0.17 * s, fx, fy, '#c0392b', '#fffbe0');
  // short, level brows: grumpy-cute, not angry
  c.strokeStyle = '#2f6a17'; c.lineWidth = s * 0.07; c.beginPath();
  for (const sg of [-1, 1]) { c.moveTo(sg * 0.44 * s, -0.36 * s); c.lineTo(sg * 0.2 * s, -0.37 * s); }
  c.stroke();
  // small pout instead of a toothy grin
  c.strokeStyle = '#1f4a0f'; c.lineWidth = s * 0.07; c.beginPath();
  c.moveTo(-0.16 * s, 0.34 * s); c.quadraticCurveTo(0, 0.24 * s, 0.16 * s, 0.34 * s); c.stroke();
  c.fillStyle = 'rgba(255,150,150,.45)';
  for (const sg of [-1, 1]) { c.beginPath(); c.ellipse(sg * 0.5 * s, 0.14 * s, 0.1 * s, 0.06 * s, 0, 0, 6.283); c.fill(); }
  // santa hat
  c.fillStyle = PAL.red; c.beginPath(); c.moveTo(-0.7 * s, -0.5 * s); c.quadraticCurveTo(-0.2 * s, -1.5 * s, 0.7 * s, -1.0 * s); c.quadraticCurveTo(0.45 * s, -0.8 * s, 0.7 * s, -0.5 * s); c.closePath(); c.fill();
  c.fillStyle = '#fff'; rr(c, -0.78 * s, -0.62 * s, 1.56 * s, 0.2 * s, 0.1 * s); c.fill();
  c.beginPath(); c.arc(0.72 * s, -1.0 * s, 0.15 * s, 0, 6.283); c.fill();
}
const COAL = (() => { const R = rnd(11); return Array.from({ length: 10 }, () => 0.94 + R() * 0.06); })();
function drawCinder(c, s, fx, fy, t) {
  // flames (rounded)
  const fl = 0.8 + 0.2 * Math.sin(t * 14);
  c.fillStyle = '#ff8a1f'; c.beginPath(); c.moveTo(-0.38 * s, -0.8 * s);
  c.quadraticCurveTo(-0.3 * s, -1.2 * s * fl, -0.1 * s, -1.38 * s * fl); c.quadraticCurveTo(-0.04 * s, -1.06 * s, 0.06 * s, -1.0 * s);
  c.quadraticCurveTo(0.16 * s, -1.24 * s * fl, 0.3 * s, -1.28 * s * fl); c.quadraticCurveTo(0.4 * s, -1.02 * s, 0.4 * s, -0.78 * s); c.closePath(); c.fill();
  c.fillStyle = '#ffd35c'; c.beginPath(); c.moveTo(-0.14 * s, -0.86 * s); c.quadraticCurveTo(-0.04 * s, -1.12 * s * fl, 0.02 * s, -1.2 * s * fl); c.quadraticCurveTo(0.1 * s, -1.04 * s, 0.16 * s, -0.86 * s); c.closePath(); c.fill();
  // round ember body: soft lumps joined by curves (no corners)
  c.beginPath();
  const n = COAL.length, pt = k => { const a = (k % n) / n * 6.283 + 0.2, r = s * COAL[k % n]; return [Math.cos(a) * r, Math.sin(a) * r]; };
  const mid = k => { const p = pt(k), q = pt(k + 1); return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; };
  let m0 = mid(0); c.moveTo(m0[0], m0[1]);
  for (let i = 1; i <= n; i++) { const p = pt(i), m = mid(i); c.quadraticCurveTo(p[0] * 1.03, p[1] * 1.03, m[0], m[1]); }
  c.closePath(); c.fillStyle = '#3a3242'; c.fill(); c.lineWidth = s * 0.1; c.strokeStyle = '#ff8a3d'; c.stroke();
  // warm glow on the cheeks
  c.fillStyle = 'rgba(255,140,60,.55)';
  for (const sg of [-1, 1]) { c.beginPath(); c.ellipse(sg * 0.5 * s, 0.18 * s, 0.13 * s, 0.08 * s, 0, 0, 6.283); c.fill(); }
  for (const sg of [-1, 1]) bigEye(c, sg * 0.3 * s + fx * 0.08 * s, -0.14 * s + fy * 0.06 * s, 0.18 * s, fx, fy, '#ff9f2e', '#fff3d6');
  // a small cheeky smile
  c.strokeStyle = '#ffb347'; c.lineWidth = s * 0.07; c.beginPath(); c.arc(fx * 0.05 * s, 0.24 * s, 0.17 * s, Math.PI * 0.15, Math.PI * 0.85); c.stroke();
}

/* ───────────────────────── render ───────────────────────── */
let sx = 1, sy = 1, mazeImg = null, mazeFlash = null;
const PX = x => (x + 0.5) * T;
const PY = y => HUD_TOP + (y + 0.5) * T;
const S_R = 0.5 * T;

function buildMazeImages() {
  const mk = flash => {
    const o = doc.createElement('canvas'); o.width = cv.width; o.height = cv.height;
    const c = o.getContext('2d'); c.setTransform(sx, 0, 0, sy, 0, 0); drawMazeTo(c, flash); return o;
  };
  mazeImg = mk(false); mazeFlash = mk(true);
}
let lastSize = '';
function resize() {
  const rw = root.clientWidth || 1, rh = root.clientHeight || 1;
  const showFoot = rh > 360;
  foot.style.display = showFoot ? '' : 'none';
  const availW = rw - 12, availH = rh - TOP_GAP - (showFoot ? 36 : 12);
  const s = Math.max(0.2, Math.min(availW / W, availH / H));
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const cw = Math.max(1, Math.floor(W * s)), ch = Math.max(1, Math.floor(H * s));
  const key = cw + 'x' + ch + '@' + dpr + '/' + rw + 'x' + rh;
  if (key === lastSize) return;
  lastSize = key;
  cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
  cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
  sx = cv.width / W; sy = cv.height / H;
  bgc.width = Math.round(rw * Math.min(dpr, 2)); bgc.height = Math.round(rh * Math.min(dpr, 2));
  buildMazeImages();
}
let ro = null;
if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(() => resize()); ro.observe(root); }
on(window, 'resize', resize);

function drawHUD(c) {
  // garland
  for (let i = 0; i < 22; i++) {
    const x = i * (W / 21), y = 5 + Math.sin(i / 21 * Math.PI) * 5;
    const on = (Math.floor(G.time * 2) + i) % 3;
    c.fillStyle = ['#b3262d', '#e8c36a', '#4fbf7c'][i % 3]; c.globalAlpha = on === 0 ? 1 : 0.55;
    c.beginPath(); c.arc(x, y, 2.3, 0, 6.283); c.fill();
  }
  c.globalAlpha = 1;
  text(c, 'SCORE', 14, 26, 11, TH.label, 'left'); text(c, String(G.score), 14, 50, 22, TH.value, 'left');
  text(c, 'HIGH SCORE', W / 2, 26, 11, TH.label, 'center'); text(c, String(G.high), W / 2, 50, 22, TH.value, 'center');
  text(c, 'LEVEL', W - 14, 26, 11, TH.label, 'right'); text(c, String(G.level), W - 14, 50, 22, TH.value, 'right');
  const by = HUD_TOP + MH + T * 1.05;
  if (G.state !== 'title') for (let i = 0; i < Math.max(0, G.lives - (G.state === 'play' || G.state === 'dying' ? 1 : 0)); i++) yak(c, 26 + i * 30, by, 9, 1, 0, 0.08);
  text(c, Snd.muted ? 'SOUND OFF · M' : 'SOUND ON · M', W - 14, by + 4, 10, TH.faint, 'right');
}

function drawActors(c, showGhosts) {
  // pellets
  const pts = []; let power = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const v = G.pellets[y * COLS + x]; if (v === 1) pts.push([PX(x), PY(y)]); else if (v === 2) power.push([PX(x), PY(y)]);
  }
  c.strokeStyle = TH.pellet; c.lineWidth = TH.pelletW; c.lineCap = 'round'; flakesPath(c, pts); c.stroke();
  const pulse = 0.5 + 0.5 * Math.sin(G.time * 5);
  for (const [x, y] of power) bonsai(c, x, y, T * (0.98 + 0.06 * pulse), pulse);
  // ghosts
  if (showGhosts) for (const g of G.ghosts) {
    if (g.hidden) continue;
    drawGhostSprite(c, g, PX(g.x), PY(g.y + (g.state === 'pen' ? 0.18 * Math.sin(G.time * 6 + g.id * 2) : 0)), G.time + g.id, S_R * 0.95);
  }
  // player
  if (P) {
    if (G.state === 'dying') {
      if (G.t > 0.9) yak(c, PX(P.x), PY(P.y), T * 0.46, P.hx, 0, 0, Math.min(1, (G.t - 0.9) / 1.2));
      else yak(c, PX(P.x), PY(P.y), T * 0.46, P.hx, P.fy, 0.3);
    } else {
      const open = P.moving || G.state !== 'play' ? 0.08 + 0.7 * Math.abs(Math.sin(P.anim)) : 0.35;
      yak(c, PX(P.x), PY(P.y), T * 0.46, P.hx, P.fy, G.state === 'ready' ? 0.08 : open);
    }
  }
  // particles & popups
  for (const q of G.particles) { c.globalAlpha = Math.max(0, q.life * 1.6); c.fillStyle = q.col; c.beginPath(); c.arc(q.x, q.y, 2, 0, 6.283); c.fill(); }
  c.globalAlpha = 1;
  for (const p of G.popups) text(c, p.text, p.x, p.y - Math.min(10, p.t * 20) + 4, 13, TH.popup, 'center');
}

function drawTitle(c) {
  c.globalAlpha = 0.28; c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(mazeImg, 0, 0); c.restore(); c.globalAlpha = 1;
  rr(c, 30, 60, W - 60, H - 120, 22); c.fillStyle = TH.card; c.fill();
  c.lineWidth = 2; c.strokeStyle = TH.cardLine; c.stroke();
  bonsai(c, W / 2, 112, T * 2.2, 0.5 + 0.5 * Math.sin(G.time * 3));
  // title
  c.font = '900 64px ' + FONT; c.textAlign = 'center'; c.lineJoin = 'round';
  c.lineWidth = 12; c.strokeStyle = PAL.red; c.strokeText('YAKMAN', W / 2, 222);
  c.lineWidth = 5; c.strokeStyle = '#4a0f13'; c.strokeText('YAKMAN', W / 2, 222);
  const gr = c.createLinearGradient(0, 170, 0, 225); gr.addColorStop(0, '#fff2bd'); gr.addColorStop(1, PAL.goldHot);
  c.fillStyle = gr; c.fillText('YAKMAN', W / 2, 222);
  text(c, 'a yak labs holiday maze', W / 2, 252, 14, TH.sub, 'center', 'normal');
  // parade
  const y0 = 318, xs = [W * 0.12, W * 0.32, W * 0.5, W * 0.68, W * 0.88];
  yak(c, xs[0], y0, 17, 1, 0, 0.08 + 0.7 * Math.abs(Math.sin(G.time * 6)));
  GHOST_DEFS.forEach((d, i) => {
    const g = { id: d.id, state: 'normal', fright: false, fx: -1, fy: 0 };
    drawGhostSprite(c, g, xs[i + 1] + 0, y0 + Math.sin(G.time * 3 + i) * 2, G.time + i, 17);
    text(c, d.name, xs[i + 1], y0 + 36, 11, TH.names[i] || TH.ink, 'center');
    text(c, d.role, xs[i + 1], y0 + 50, 10, TH.soft, 'center', 'normal');
  });
  text(c, 'YAKMAN', xs[0], y0 + 36, 11, TH.yakName, 'center'); text(c, 'that\u2019s you', xs[0], y0 + 50, 10, TH.soft, 'center', 'normal');
  // prompts
  if (Math.floor(G.time * 2) % 2 === 0) text(c, focused ? 'PRESS SPACE' : 'CLICK TO PLAY', W / 2, 440, 28, TH.prompt, 'center');
  text(c, 'Eat every snowflake. Grab a golden bonsai', W / 2, 482, 14, TH.ink, 'center', 'normal');
  text(c, 'and the baddies turn frosty \u2014 chase them down!', W / 2, 501, 14, TH.ink, 'center', 'normal');
  text(c, 'Arrow keys / WASD  \u00b7  swipe on touch', W / 2, 540, 13, TH.mid, 'center', 'normal');
  text(c, 'M mute  \u00b7  P pause', W / 2, 560, 13, TH.mid, 'center', 'normal');
  text(c, 'HIGH SCORE  ' + G.high, W / 2, 592, 16, TH.label, 'center');
}

function render() {
  const c = ctx; c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, cv.width, cv.height);
  c.setTransform(sx, 0, 0, sy, 0, 0);
  const bg = c.createRadialGradient(W / 2, H * 0.45, 40, W / 2, H * 0.45, H * 0.8);
  bg.addColorStop(0, TH.board0); bg.addColorStop(1, TH.board1);
  c.fillStyle = bg; c.fillRect(0, 0, W, H);
  drawHUD(c);
  if (G.state === 'title') { drawTitle(c); return; }
  const flash = G.state === 'clear' && G.t > 0.7 && Math.floor((G.t - 0.7) / 0.25) % 2 === 0;
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(flash ? mazeFlash : mazeImg, 0, 0); c.restore();
  // clip actors to the maze so tunnel wrap looks clean
  c.save(); c.beginPath(); c.rect(0, HUD_TOP, W, MH); c.clip();
  const showGhosts = !(G.state === 'clear' && G.t > 0.7) && !(G.state === 'dying' && G.t > 0.9);
  drawActors(c, showGhosts);
  c.restore();
  if (G.state === 'ready') pill(c, 'READY!', W / 2, PY(15), 15, '#1b1204', PAL.goldHot);
  if (G.state === 'gameover') pill(c, 'GAME OVER', W / 2, PY(15), 17, '#fff', PAL.red, '#ffb3b3');
  if (G.state === 'gameover' && G.t > 0.7 && Math.floor(G.time * 2) % 2 === 0) text(c, focused ? 'press space to play again' : 'click to play again', W / 2, PY(18) + 4, 13, TH.ink, 'center', 'normal');
  if (G.state === 'clear' && G.t > 0.9) pill(c, 'LEVEL ' + G.level + ' CLEAR!', W / 2, PY(15), 15, '#1b1204', PAL.goldHot);
  if (G.paused) {
    c.fillStyle = TH.veil; c.fillRect(0, HUD_TOP, W, MH);
    pill(c, 'PAUSED', W / 2, HUD_TOP + MH / 2, 22, '#1b1204', PAL.goldHot);
    text(c, focused ? 'press P or space to resume' : 'click to resume', W / 2, HUD_TOP + MH / 2 + 40, 13, TH.ink, 'center', 'normal');
  }
}

/* background snow (decorative) */
const flakes = Array.from({ length: 70 }, (_, i) => { const R = rnd(i + 3); return { x: R(), y: R(), r: 0.6 + R() * 1.6, v: 0.01 + R() * 0.03, ph: R() * 6 }; });
function drawSnow(dt) {
  const w = bgc.width, h = bgc.height;
  bgx.globalCompositeOperation = 'source-over';
  const g = bgx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, TH.sky0); g.addColorStop(1, TH.sky1);
  bgx.fillStyle = g; bgx.fillRect(0, 0, w, h);
  bgx.fillStyle = TH.flake;
  for (const f of flakes) {
    f.y += f.v * dt; f.ph += dt; if (f.y > 1.02) { f.y = -0.02; }
    bgx.globalAlpha = (0.25 + f.r * 0.2) * TH.flakeA; bgx.beginPath(); bgx.arc((f.x + Math.sin(f.ph) * 0.01) * w, f.y * h, f.r * (w / 1000 + 0.6), 0, 6.283); bgx.fill();
  }
  bgx.globalAlpha = 1;
  // fade the top edge out to transparent so the page starts on the host pane's own surface
  // (no seam or band under Bonsai's header); flat and opaque from FADE px down
  const fade = Math.min(h * 0.3, FADE * (h / Math.max(1, root.clientHeight || h)));
  if (fade > 0) {
    const m = bgx.createLinearGradient(0, 0, 0, fade);
    m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(0.35, 'rgba(0,0,0,.72)'); m.addColorStop(1, 'rgba(0,0,0,0)');
    bgx.globalCompositeOperation = 'destination-out'; bgx.fillStyle = m; bgx.fillRect(0, 0, w, fade);
    bgx.globalCompositeOperation = 'source-over';
  }
}
const FADE = 72;

/* ───────────────────────── main loop ───────────────────────── */
let last = 0, acc = 0, bgAcc = 0, raf = 0, alive = true;
function frame(now) {
  if (!alive) return;
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
  acc += dt;
  let n = 0;
  while (acc >= STEP && n++ < 6) { update(STEP); acc -= STEP; }
  if (acc > STEP) acc = 0;
  bgAcc += dt; if (bgAcc > 1 / 30) { drawSnow(bgAcc); bgAcc = 0; }
  render();
}
applyScheme();
const schemeObs = typeof MutationObserver !== 'undefined' && doc.documentElement ? new MutationObserver(applyScheme) : null;
if (schemeObs) schemeObs.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-color-scheme', 'data-kay-theme'] });
if (schemeQuery) {
  if (schemeQuery.addEventListener) on(schemeQuery, 'change', applyScheme);
  else if (schemeQuery.addListener) { schemeQuery.addListener(applyScheme); cleanups.push(() => schemeQuery.removeListener(applyScheme)); }
}
resize();
raf = requestAnimationFrame(t => { last = t; frame(t); });

return {
  destroy() {
    alive = false; cancelAnimationFrame(raf); saveHigh();
    for (const f of cleanups.splice(0)) f();
    if (ro) ro.disconnect();
    if (schemeObs) schemeObs.disconnect();
    Snd.close();
    for (const el of [styleEl, bgc, wrapEl]) if (el.parentNode === root) root.removeChild(el);
    root.classList.remove('ykm-root', 'ykm-light', 'ykm-dark');
  },
  // Test-only handle. Returned to the caller, never put on window: the shipped page discards it.
  debug: {
    G, get P() { return P; }, MAP, update, render, resize, get theme() { return TH.name; },
    start: newGame, power() { startFright(); },
    eatAll() { for (let i = 0; i < G.pellets.length; i++) if (G.pellets[i] >= 1 && G.left > 1) { G.pellets[i] = 0; G.left--; } },
    setGhost(i, x, y) { const g = G.ghosts[i]; g.x = x; g.y = y; }
  }
};
}
