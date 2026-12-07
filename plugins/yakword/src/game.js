/* Yakword game core. Source of truth for both shipped copies:
 *   - ui.tsx (the Bonsai app page) and
 *   - the standalone yakword.html
 * are generated from src/words.js + this file by scripts/build.mjs. Edit here, then run `node scripts/build.mjs`.
 *
 * Pure helpers (yw*) are top-level so the node tests can load them. mountYakword(root, opts) draws the
 * whole game inside `root` and returns { destroy, debug }. Nothing is put on `window`.
 *   opts.keyTarget  where physical keys are read (default: root, made focusable so keys never scroll the page)
 *   opts.theme      'light' | 'dark' to force a look; by default it follows the app (see readScheme)
 *   opts.now        () => Date, so tests can pick "today"
 *   opts.storage    a localStorage-like object (default: window.localStorage when the page allows it)
 *
 * Light and dark: inside Bonsai the page shares the host document, and Bonsai stamps the active theme's
 * appearance on <html data-color-scheme="light|dark"> on every theme switch. Without that attribute (the
 * standalone page) it falls back to prefers-color-scheme. Both are watched, so the game re-skins live.
 */

/* ───────────────────────── pure game logic ───────────────────────── */
const YW_EPOCH = Date.UTC(2026, 11, 1); // puzzle #1 is 1 December 2026 (local calendar date)
const YW_ROWS = 6;
const YW_LEN = 5;
let ywAnswerCache = null;
let ywValidCache = null;

/** The daily answers, in the fixed shuffled order baked into words.js. */
function ywAnswers() { return ywAnswerCache || (ywAnswerCache = YW_ANSWERS.match(/.{5}/g)); }
/** Every accepted guess (answers plus the larger guess-only list). */
function ywValidSet() {
  if (!ywValidCache) ywValidCache = new Set(ywAnswers().concat(YW_EXTRA.match(/.{5}/g)));
  return ywValidCache;
}
function ywIsValid(word) { return typeof word === 'string' && ywValidSet().has(word.toLowerCase()); }
/** Whole days from the epoch to the calendar date of `d` in the local time zone (DST-proof). */
function ywDayIndex(d) {
  return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - YW_EPOCH) / 86400000);
}
/** The answer for day index `idx` (0 is puzzle #1). The same for everyone; repeats after the list runs out. */
function ywDailyWord(idx) {
  const a = ywAnswers();
  return a[((idx % a.length) + a.length) % a.length];
}
/** Scores a guess: 2 = right letter, right place; 1 = in the word elsewhere; 0 = not in the word (or already used up). */
function ywScore(guess, answer) {
  const g = guess.toLowerCase(), a = answer.toLowerCase();
  const out = new Array(g.length).fill(0);
  const left = {};
  for (let i = 0; i < a.length; i++) {
    if (g[i] === a[i]) out[i] = 2;
    else left[a[i]] = (left[a[i]] || 0) + 1;
  }
  for (let i = 0; i < g.length; i++) {
    if (out[i] === 2) continue;
    if (left[g[i]] > 0) { out[i] = 1; left[g[i]]--; }
  }
  return out;
}
const YW_SQUARES = ['\u2B1B', '\uD83D\uDFE8', '\uD83D\uDFE9']; // black, yellow, green
/** The text the Share button copies: "Yakword #6 4/6" then one row of squares per guess. */
function ywShareText(number, rows, won) {
  const head = 'Yakword #' + number + ' ' + (won ? rows.length : 'X') + '/' + YW_ROWS;
  return head + '\n\n' + rows.map(r => r.map(s => YW_SQUARES[s]).join('')).join('\n');
}
function ywBlankStats() { return { played: 0, won: 0, streak: 0, max: 0, lastWinDay: null, dist: [0, 0, 0, 0, 0, 0] }; }
/** Stats after finishing the daily puzzle for `day` (a win in `n` guesses, or a loss). Returns a new object. */
function ywApplyResult(stats, day, won, n) {
  const s = Object.assign(ywBlankStats(), stats, { dist: (stats && stats.dist ? stats.dist : [0, 0, 0, 0, 0, 0]).slice() });
  s.played++;
  if (won) {
    s.won++;
    s.dist[Math.min(Math.max(n, 1), YW_ROWS) - 1]++;
    s.streak = s.lastWinDay === day - 1 ? s.streak + 1 : 1;
    s.lastWinDay = day;
    s.max = Math.max(s.max, s.streak);
  } else {
    s.streak = 0;
  }
  return s;
}
/** The streak to show on `today`: a streak that skipped a day has already ended. */
function ywStreakNow(stats, today) {
  return stats.streak > 0 && stats.lastWinDay !== null && stats.lastWinDay >= today - 1 ? stats.streak : 0;
}
function ywPad(n) { return (n < 10 ? '0' : '') + n; }
/** hh:mm:ss until the next local midnight. */
function ywUntilMidnight(now) {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const s = Math.max(0, Math.round((next - now) / 1000));
  return ywPad(Math.floor(s / 3600)) + ':' + ywPad(Math.floor(s / 60) % 60) + ':' + ywPad(s % 60);
}

/* ───────────────────────── the app ───────────────────────── */
function mountYakword(root, opts) {
'use strict';
opts = opts || {};
const keyTarget = opts.keyTarget || root;
const ownFocus = keyTarget === root;
const doc = root.ownerDocument || document;
const nowFn = opts.now || (() => new Date());
const STORE_KEY = 'yakword_v1';
const TOP_GAP = 16; // keeps the board clear of the host's header fade

const cleanups = [];
const timers = new Set();
let alive = true;
function on(t, ev, fn, o) { t.addEventListener(ev, fn, o); cleanups.push(() => t.removeEventListener(ev, fn, o)); }
function later(fn, ms) { const id = setTimeout(() => { timers.delete(id); if (alive) fn(); }, ms); timers.add(id); return id; }

/* ── storage ── */
let store = opts.storage || null;
if (!store) { try { store = window.localStorage; store.getItem(STORE_KEY); } catch (e) { store = null; } }
const mem = {};
function loadSaved() {
  let raw = null;
  try { raw = store ? store.getItem(STORE_KEY) : mem[STORE_KEY]; } catch (e) { raw = mem[STORE_KEY]; }
  try {
    const o = raw ? JSON.parse(raw) : null;
    if (o && o.v === 1) {
      o.stats = Object.assign(ywBlankStats(), o.stats || {});
      if (!Array.isArray(o.stats.dist) || o.stats.dist.length !== 6) o.stats.dist = [0, 0, 0, 0, 0, 0];
      if (o.daily && !Array.isArray(o.daily.guesses)) o.daily = null;
      return o;
    }
  } catch (e) { /* fall through to a fresh save */ }
  return { v: 1, stats: ywBlankStats(), daily: null, seenHelp: false };
}
const saved = loadSaved();
function save() {
  const raw = JSON.stringify(saved);
  mem[STORE_KEY] = raw;
  try { if (store) store.setItem(STORE_KEY, raw); } catch (e) { /* private mode or full: the game still works */ }
}

/* ── theme ── */
const THEMES = {
  dark: { name: 'dark', ink: '#f2f2f6', dim: '#a3a3b3', line: '#3b3b4b', tileBg: 'transparent', fill: '#7a7a8c', hi: '#5a5a6c',
    hit: '#3f8f4a', near: '#b0912f', miss: '#3a3a48', keyBg: '#565668', keyInk: '#f2f2f6', panel: '#1b1b26', panelLine: '#35354a', shade: 'rgba(0,0,0,.55)', accent: '#e8c36a', accentInk: '#241a05' },
  light: { name: 'light', ink: '#1c1c22', dim: '#6b6b78', line: '#d3d3dc', tileBg: 'transparent', fill: '#8c8c98', hi: '#6c6c78',
    hit: '#5aa35c', near: '#c9a93a', miss: '#787884', keyBg: '#d9d9e2', keyInk: '#1c1c22', panel: '#ffffff', panelLine: '#dcdce4', shade: 'rgba(30,30,40,.35)', accent: '#b07d10', accentInk: '#ffffff' }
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
  TH = THEMES[readScheme()];
  const st = root.style;
  st.setProperty('--ywd-ink', TH.ink); st.setProperty('--ywd-dim', TH.dim); st.setProperty('--ywd-line', TH.line);
  st.setProperty('--ywd-fill', TH.fill); st.setProperty('--ywd-hi', TH.hi);
  st.setProperty('--ywd-hit', TH.hit); st.setProperty('--ywd-near', TH.near); st.setProperty('--ywd-miss', TH.miss);
  st.setProperty('--ywd-key', TH.keyBg); st.setProperty('--ywd-keyink', TH.keyInk);
  st.setProperty('--ywd-panel', TH.panel); st.setProperty('--ywd-pline', TH.panelLine); st.setProperty('--ywd-shade', TH.shade);
  st.setProperty('--ywd-accent', TH.accent); st.setProperty('--ywd-accentink', TH.accentInk);
  root.classList.toggle('ywd-light', TH.name === 'light');
  root.classList.toggle('ywd-dark', TH.name === 'dark');
}

/* ── DOM scaffold (scoped to root) ── */
const styleEl = doc.createElement('style');
styleEl.textContent = [
  '.ywd-root{position:relative;width:100%;height:100%;min-height:360px;overflow:hidden;outline:none;box-sizing:border-box;color:var(--ywd-ink);',
  'font-family:"Helvetica Neue",Arial,system-ui,sans-serif;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;',
  'display:flex;flex-direction:column;align-items:center;padding:' + TOP_GAP + 'px 10px 10px}',
  '.ywd-root *{box-sizing:border-box}',
  '.ywd-head{width:100%;max-width:500px;display:flex;align-items:center;gap:8px;padding:2px 0 8px;border-bottom:1px solid var(--ywd-line)}',
  '.ywd-title{flex:1;text-align:center;font-weight:800;letter-spacing:.14em;font-size:20px;line-height:1.1}',
  '.ywd-title small{display:block;font-weight:600;letter-spacing:.04em;font-size:11px;color:var(--ywd-dim);margin-top:2px}',
  '.ywd-hbtn{appearance:none;border:1px solid var(--ywd-line);background:transparent;color:var(--ywd-ink);border-radius:8px;padding:5px 10px;font:600 12px/1 inherit;font-family:inherit;cursor:pointer;min-width:62px}',
  '.ywd-hbtn:hover{border-color:var(--ywd-dim)}',
  '.ywd-hbtn.ywd-on{background:var(--ywd-accent);color:var(--ywd-accentink);border-color:var(--ywd-accent)}',
  '.ywd-main{flex:1;min-height:0;width:100%;max-width:500px;display:flex;align-items:center;justify-content:center;padding:10px 0}',
  '.ywd-board{height:100%;max-height:420px;aspect-ratio:5/6;max-width:100%;display:grid;grid-template-rows:repeat(6,1fr);gap:5px}',
  '.ywd-row{display:grid;grid-template-columns:repeat(5,1fr);gap:5px}',
  '.ywd-tile{display:flex;align-items:center;justify-content:center;border:2px solid var(--ywd-line);font-weight:800;text-transform:uppercase;',
  'font-size:clamp(18px,5.4vmin,32px);line-height:1;background:transparent;color:var(--ywd-ink)}',
  '.ywd-tile.ywd-has{border-color:var(--ywd-fill);animation:ywd-pop .1s ease-out}',
  '.ywd-tile.ywd-s0,.ywd-tile.ywd-s1,.ywd-tile.ywd-s2{color:#fff;border-color:transparent}',
  '.ywd-tile.ywd-s0{background:var(--ywd-miss)}.ywd-tile.ywd-s1{background:var(--ywd-near)}.ywd-tile.ywd-s2{background:var(--ywd-hit)}',
  '.ywd-tile.ywd-flip{animation:ywd-flip .55s ease-in-out both}',
  '.ywd-row.ywd-shake{animation:ywd-shake .5s}',
  '.ywd-row.ywd-win .ywd-tile{animation:ywd-bounce .7s ease-in-out both}',
  '@keyframes ywd-pop{0%{transform:scale(.88)}60%{transform:scale(1.1)}100%{transform:scale(1)}}',
  '@keyframes ywd-flip{0%{transform:rotateX(0);background:transparent;border-color:var(--ywd-fill);color:var(--ywd-ink)}',
  '49%{transform:rotateX(90deg);background:transparent;border-color:var(--ywd-fill);color:var(--ywd-ink)}',
  '50%{transform:rotateX(90deg);background:var(--ywd-to);border-color:transparent;color:#fff}',
  '100%{transform:rotateX(0);background:var(--ywd-to);border-color:transparent;color:#fff}}',
  '@keyframes ywd-shake{10%,90%{transform:translateX(-2px)}20%,80%{transform:translateX(4px)}30%,50%,70%{transform:translateX(-7px)}40%,60%{transform:translateX(7px)}}',
  '@keyframes ywd-bounce{0%,20%{transform:translateY(0)}40%{transform:translateY(-14px)}50%{transform:translateY(3px)}60%{transform:translateY(-6px)}80%{transform:translateY(1px)}100%{transform:translateY(0)}}',
  '.ywd-foot{width:100%;max-width:500px;min-height:34px;display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;font-size:13px;color:var(--ywd-dim);text-align:center;padding-bottom:6px}',
  '.ywd-foot b{color:var(--ywd-ink)}',
  '.ywd-btn{appearance:none;border:0;border-radius:999px;background:var(--ywd-accent);color:var(--ywd-accentink);font:700 13px/1 inherit;font-family:inherit;padding:9px 16px;cursor:pointer}',
  '.ywd-btn.ywd-ghost{background:transparent;color:var(--ywd-ink);border:1px solid var(--ywd-line)}',
  '.ywd-kb{width:100%;max-width:500px;display:flex;flex-direction:column;gap:6px}',
  '.ywd-krow{display:flex;gap:6px;justify-content:center}',
  '.ywd-key{appearance:none;border:0;border-radius:6px;flex:1 1 0;min-width:0;height:clamp(40px,7.5vh,56px);background:var(--ywd-key);color:var(--ywd-keyink);',
  'font:700 clamp(11px,3.2vmin,15px)/1 inherit;font-family:inherit;text-transform:uppercase;cursor:pointer;padding:0;transition:background .25s}',
  '.ywd-key.ywd-wide{flex:1.55 1 0;font-size:clamp(10px,2.8vmin,12px)}',
  '.ywd-key.ywd-gap{flex:.5 1 0;visibility:hidden}',
  '.ywd-key:active{filter:brightness(.9)}',
  '.ywd-key.ywd-s0{background:var(--ywd-miss);color:#fff}.ywd-key.ywd-s1{background:var(--ywd-near);color:#fff}.ywd-key.ywd-s2{background:var(--ywd-hit);color:#fff}',
  '.ywd-toasts{position:absolute;top:70px;left:0;right:0;display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none;z-index:5}',
  '.ywd-toast{background:var(--ywd-ink);color:var(--ywd-panel);font-weight:700;font-size:13px;padding:10px 14px;border-radius:8px;box-shadow:0 4px 18px rgba(0,0,0,.3)}',
  '.ywd-shade{position:absolute;inset:0;background:var(--ywd-shade);display:flex;align-items:center;justify-content:center;padding:16px;z-index:6}',
  '.ywd-modal{position:relative;width:100%;max-width:380px;max-height:100%;overflow:auto;background:var(--ywd-panel);border:1px solid var(--ywd-pline);border-radius:14px;padding:18px 20px 20px;box-shadow:0 18px 60px rgba(0,0,0,.4);text-align:center}',
  '.ywd-modal h2{margin:0 0 12px;font-size:13px;letter-spacing:.14em;text-transform:uppercase}',
  '.ywd-x{position:absolute;top:8px;right:10px;appearance:none;border:0;background:transparent;color:var(--ywd-dim);font-size:22px;line-height:1;cursor:pointer;padding:4px 8px}',
  '.ywd-nums{display:flex;justify-content:center;gap:14px;margin-bottom:14px}',
  '.ywd-num{min-width:56px}.ywd-num b{display:block;font-size:28px;font-weight:700}.ywd-num span{font-size:11px;color:var(--ywd-dim)}',
  '.ywd-dist{display:grid;grid-template-columns:14px 1fr;gap:4px 8px;align-items:center;text-align:left;font-size:13px;margin-bottom:14px}',
  '.ywd-bar{background:var(--ywd-miss);color:#fff;font-weight:700;font-size:12px;padding:2px 6px;text-align:right;min-width:20px;border-radius:2px}',
  '.ywd-bar.ywd-now{background:var(--ywd-hit)}',
  '.ywd-next{font-size:11px;color:var(--ywd-dim);margin-bottom:12px}.ywd-next b{display:block;font-size:24px;color:var(--ywd-ink);letter-spacing:.04em;margin-top:2px}',
  '.ywd-help{text-align:left;font-size:13px;line-height:1.45;color:var(--ywd-ink)}',
  '.ywd-help p{margin:0 0 9px}.ywd-help .ywd-ex{display:flex;gap:4px;margin:4px 0 4px}',
  '.ywd-help .ywd-tile{width:32px;height:32px;font-size:17px;border-width:2px}',
  '.ywd-copy{width:100%;margin-top:10px;font:12px/1.3 ui-monospace,Menlo,monospace;background:transparent;color:var(--ywd-ink);border:1px solid var(--ywd-line);border-radius:8px;padding:8px;resize:none;-webkit-user-select:text;user-select:text}',
  '@media (prefers-reduced-motion:reduce){.ywd-tile,.ywd-row{animation-duration:.01ms!important}}'
].join('');
root.appendChild(styleEl);
root.classList.add('ywd-root');
if (ownFocus) root.tabIndex = 0;

function el(tag, cls, text) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

const head = el('div', 'ywd-head');
const modeBtn = el('button', 'ywd-hbtn', 'Practice');
const titleEl = el('div', 'ywd-title');
const statsBtn = el('button', 'ywd-hbtn', 'Stats');
head.append(modeBtn, titleEl, statsBtn);
const main = el('div', 'ywd-main');
const board = el('div', 'ywd-board');
const rows = [], tiles = [];
for (let r = 0; r < YW_ROWS; r++) {
  const row = el('div', 'ywd-row'); rows.push(row); tiles.push([]);
  for (let c = 0; c < YW_LEN; c++) { const t = el('div', 'ywd-tile'); row.appendChild(t); tiles[r].push(t); }
  board.appendChild(row);
}
main.appendChild(board);
const foot = el('div', 'ywd-foot');
const kb = el('div', 'ywd-kb');
const keyEls = {};
const KB_ROWS = ['qwertyuiop', 'asdfghjkl', '+zxcvbnm-'];
for (const spec of KB_ROWS) {
  const kr = el('div', 'ywd-krow');
  for (const ch of spec) {
    let b;
    if (ch === '+') { b = el('button', 'ywd-key ywd-wide', 'Enter'); b.dataset.k = 'Enter'; }
    else if (ch === '-') { b = el('button', 'ywd-key ywd-wide', '\u232B'); b.dataset.k = 'Backspace'; b.setAttribute('aria-label', 'Backspace'); }
    else { b = el('button', 'ywd-key', ch); b.dataset.k = ch; keyEls[ch] = b; }
    b.tabIndex = -1;
    kr.appendChild(b);
  }
  kb.appendChild(kr);
}
const toasts = el('div', 'ywd-toasts');
root.append(head, main, foot, kb, toasts);
on(root, 'mousedown', e => { if (ownFocus && e.target && e.target.tagName !== 'TEXTAREA') { e.preventDefault(); root.focus({ preventScroll: true }); } });
on(kb, 'click', e => { const b = e.target.closest && e.target.closest('.ywd-key'); if (b && !b.classList.contains('ywd-gap')) press(b.dataset.k); });

/* ── game state ── */
const G = { mode: 'daily', day: 0, answer: '', guesses: [], cur: '', busy: false, over: false, won: false, modal: null };
let modalEl = null, countdownEl = null;

function toast(msg, ms) {
  const t = el('div', 'ywd-toast', msg);
  toasts.appendChild(t);
  later(() => { if (t.parentNode) t.parentNode.removeChild(t); }, ms || 1500);
}
function scoresOf(i) { return ywScore(G.guesses[i], G.answer); }
function paintTile(r, c, letter, state) {
  const t = tiles[r][c];
  t.textContent = letter || '';
  t.className = 'ywd-tile' + (letter ? ' ywd-has' : '') + (state != null ? ' ywd-s' + state : '');
  t.style.removeProperty('--ywd-to');
}
function paintRow(r, word, animate) {
  const sc = ywScore(word, G.answer);
  for (let c = 0; c < YW_LEN; c++) {
    const t = tiles[r][c];
    t.textContent = word[c];
    t.classList.remove('ywd-has');
    t.classList.add('ywd-s' + sc[c]);
    if (animate) {
      t.style.setProperty('--ywd-to', 'var(' + (sc[c] === 2 ? '--ywd-hit' : sc[c] === 1 ? '--ywd-near' : '--ywd-miss') + ')');
      t.style.animationDelay = (c * 0.3) + 's';
      t.classList.add('ywd-flip');
    }
  }
}
function paintKeys() {
  const best = {};
  for (let i = 0; i < G.guesses.length; i++) {
    const sc = scoresOf(i);
    for (let c = 0; c < YW_LEN; c++) { const ch = G.guesses[i][c]; best[ch] = Math.max(best[ch] === undefined ? -1 : best[ch], sc[c]); }
  }
  for (const ch in keyEls) keyEls[ch].className = 'ywd-key' + (best[ch] !== undefined ? ' ywd-s' + best[ch] : '');
}
function paintCurrent() {
  const r = G.guesses.length;
  if (r >= YW_ROWS) return;
  for (let c = 0; c < YW_LEN; c++) paintTile(r, c, G.cur[c] || '', null);
}
function paintTitle() {
  titleEl.textContent = '';
  titleEl.appendChild(doc.createTextNode('YAKWORD'));
  titleEl.appendChild(el('small', null, G.mode === 'daily' ? 'Daily #' + (G.day + 1) : 'Practice'));
  modeBtn.textContent = G.mode === 'daily' ? 'Practice' : 'Daily';
  modeBtn.title = G.mode === 'daily' ? 'Play unlimited random words' : 'Back to the daily word';
}
function rowsOfScores() { return G.guesses.map((_, i) => scoresOf(i)); }
function shareText() { return ywShareText(G.day + 1, rowsOfScores(), G.won); }
function paintFoot() {
  foot.textContent = '';
  if (!G.over) {
    foot.appendChild(el('span', null, G.mode === 'daily' ? 'One word a day, the same for everyone.' : 'Practice: a random word, no stats.'));
    return;
  }
  if (G.mode === 'daily') {
    const share = el('button', 'ywd-btn', 'Share'); share.tabIndex = -1;
    const st = el('button', 'ywd-btn ywd-ghost', 'Stats'); st.tabIndex = -1;
    share.addEventListener('click', doShare); st.addEventListener('click', () => openModal('stats'));
    foot.append(G.won ? el('span', null, 'Solved in ' + G.guesses.length + '/6') : el('span', null, 'The word was ', null), share, st);
    if (!G.won) foot.children[0].appendChild(el('b', null, G.answer.toUpperCase()));
  } else {
    const again = el('button', 'ywd-btn', 'New word'); again.tabIndex = -1;
    again.addEventListener('click', () => startPractice());
    foot.append(G.won ? el('span', null, 'Solved in ' + G.guesses.length + '/6') : el('span', null, 'The word was ', null), again);
    if (!G.won) foot.children[0].appendChild(el('b', null, G.answer.toUpperCase()));
  }
}
function resetBoard() {
  for (let r = 0; r < YW_ROWS; r++) { rows[r].className = 'ywd-row'; for (let c = 0; c < YW_LEN; c++) { tiles[r][c].style.removeProperty('animation-delay'); paintTile(r, c, '', null); } }
}
function paintAll() {
  resetBoard();
  for (let r = 0; r < G.guesses.length; r++) paintRow(r, G.guesses[r], false);
  paintCurrent(); paintKeys(); paintTitle(); paintFoot();
}

function saveDaily() { saved.daily = { day: G.day, guesses: G.guesses.slice() }; save(); }

function startDaily() {
  const today = ywDayIndex(nowFn());
  G.mode = 'daily'; G.day = today; G.answer = ywDailyWord(today); G.cur = ''; G.busy = false;
  const d = saved.daily && saved.daily.day === today ? saved.daily : null;
  G.guesses = d ? d.guesses.filter(w => typeof w === 'string' && w.length === YW_LEN).slice(0, YW_ROWS) : [];
  G.won = G.guesses.length > 0 && G.guesses[G.guesses.length - 1] === G.answer;
  G.over = G.won || G.guesses.length >= YW_ROWS;
  closeModal(); paintAll();
}
function startPractice() {
  const a = ywAnswers();
  const prev = G.mode === 'practice' ? G.answer : '';
  let w = prev;
  while (w === prev) w = a[Math.floor(Math.random() * a.length)];
  G.mode = 'practice'; G.answer = w; G.guesses = []; G.cur = ''; G.busy = false; G.over = false; G.won = false;
  closeModal(); paintAll();
}

/* ── input ── */
function shakeRow(r) {
  const row = rows[r]; row.classList.remove('ywd-shake'); void row.offsetWidth; row.classList.add('ywd-shake');
  later(() => row.classList.remove('ywd-shake'), 520);
}
function press(k) {
  if (!alive) return;
  if (G.modal) return;
  if (G.busy || G.over) return;
  if (k === 'Backspace') { if (G.cur.length) { G.cur = G.cur.slice(0, -1); paintCurrent(); } return; }
  if (k === 'Enter') { submit(); return; }
  if (/^[a-z]$/.test(k) && G.cur.length < YW_LEN) { G.cur += k; paintCurrent(); }
}
const PRAISE = ['Genius', 'Magnificent', 'Impressive', 'Splendid', 'Great', 'Phew'];
function submit() {
  const r = G.guesses.length;
  if (G.cur.length < YW_LEN) { shakeRow(r); toast('Not enough letters'); return; }
  if (!ywIsValid(G.cur)) { shakeRow(r); toast('Not in word list'); return; }
  const word = G.cur;
  G.guesses.push(word); G.cur = '';
  if (G.mode === 'daily') saveDaily();
  const won = word === G.answer;
  const done = won || G.guesses.length >= YW_ROWS;
  G.busy = true;
  paintRow(r, word, true);
  later(() => {
    G.busy = false;
    paintKeys();
    if (done) finish(won, r);
  }, 4 * 300 + 560);
}
function finish(won, r) {
  G.over = true; G.won = won;
  if (won) {
    toast(PRAISE[Math.min(r, 5)], 2000);
    rows[r].classList.add('ywd-win');
    for (let c = 0; c < YW_LEN; c++) { const t = tiles[r][c]; t.classList.remove('ywd-flip'); t.style.animationDelay = (c * 0.1) + 's'; }
  } else {
    toast(G.answer.toUpperCase(), 3000);
  }
  if (G.mode === 'daily') {
    saved.stats = ywApplyResult(saved.stats, G.day, won, G.guesses.length);
    save();
    later(() => { if (G.over && !G.modal) openModal('stats'); }, won ? 1700 : 1200);
  }
  paintFoot();
}

/* ── sharing ── */
function doShare() {
  const text = shareText();
  const ok = () => toast('Copied to clipboard');
  const fallback = () => {
    try {
      const ta = doc.createElement('textarea');
      ta.value = text; ta.style.cssText = 'position:fixed;left:-999px;top:0;opacity:0';
      doc.body.appendChild(ta); ta.select();
      const done = doc.execCommand && doc.execCommand('copy');
      doc.body.removeChild(ta);
      if (done) { ok(); return; }
    } catch (e) { /* show the text instead */ }
    showCopyBox(text);
  };
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, fallback);
    else fallback();
  } catch (e) { fallback(); }
}
function showCopyBox(text) {
  if (!modalEl) openModal('stats');
  if (!modalEl) return;
  const old = modalEl.querySelector('.ywd-copy'); if (old) old.remove();
  const box = modalEl.querySelector('.ywd-modal');
  const ta = el('textarea', 'ywd-copy'); ta.value = text; ta.readOnly = true; ta.rows = YW_ROWS + 3;
  box.appendChild(ta); ta.focus(); ta.select();
  toast('Copy it from the box');
}

/* ── modals ── */
function closeModal() {
  if (modalEl && modalEl.parentNode) modalEl.parentNode.removeChild(modalEl);
  modalEl = null; countdownEl = null; G.modal = null;
  if (ownFocus && alive) { try { root.focus({ preventScroll: true }); } catch (e) { /* best effort */ } }
}
function openModal(kind) {
  closeModal();
  G.modal = kind;
  const shade = el('div', 'ywd-shade');
  const m = el('div', 'ywd-modal');
  const x = el('button', 'ywd-x', '\u00D7'); x.setAttribute('aria-label', 'Close'); x.tabIndex = -1;
  x.addEventListener('click', closeModal);
  m.appendChild(x);
  if (kind === 'stats') buildStats(m); else buildHelp(m);
  shade.appendChild(m);
  shade.addEventListener('mousedown', e => { if (e.target === shade) closeModal(); });
  root.appendChild(shade);
  modalEl = shade; // the shade is the node we remove; the modal sits inside it
}
function buildStats(m) {
  const s = saved.stats, today = ywDayIndex(nowFn());
  m.appendChild(el('h2', null, 'Statistics'));
  const nums = el('div', 'ywd-nums');
  const pct = s.played ? Math.round(100 * s.won / s.played) : 0;
  for (const [n, label] of [[s.played, 'Played'], [pct, 'Win %'], [ywStreakNow(s, today), 'Streak'], [s.max, 'Max streak']]) {
    const d = el('div', 'ywd-num'); d.append(el('b', null, String(n)), el('span', null, label)); nums.appendChild(d);
  }
  m.appendChild(nums);
  m.appendChild(el('h2', null, 'Guess distribution'));
  const dist = el('div', 'ywd-dist');
  const top = Math.max(1, ...s.dist);
  const mine = G.mode === 'daily' && G.over && G.won ? G.guesses.length - 1 : -1;
  for (let i = 0; i < YW_ROWS; i++) {
    dist.appendChild(el('span', null, String(i + 1)));
    const bar = el('div', 'ywd-bar' + (i === mine ? ' ywd-now' : ''), String(s.dist[i]));
    bar.style.width = Math.max(8, Math.round(100 * s.dist[i] / top)) + '%';
    dist.appendChild(bar);
  }
  m.appendChild(dist);
  if (G.mode === 'daily' && G.over) {
    const nx = el('div', 'ywd-next', 'Next Yakword in');
    countdownEl = el('b', null, ywUntilMidnight(nowFn())); nx.appendChild(countdownEl); m.appendChild(nx);
    const share = el('button', 'ywd-btn', 'Share'); share.tabIndex = -1; share.addEventListener('click', doShare); m.appendChild(share);
  } else {
    const play = el('button', 'ywd-btn', G.mode === 'daily' ? 'Back to the puzzle' : 'Back to practice'); play.tabIndex = -1; play.addEventListener('click', closeModal); m.appendChild(play);
  }
}
function buildHelp(m) {
  m.appendChild(el('h2', null, 'How to play'));
  const h = el('div', 'ywd-help');
  const p = (t) => { const e = el('p', null, t); h.appendChild(e); return e; };
  p('Guess the five-letter word in six tries. Every guess must be a real word. After each guess the tiles show how close you were:');
  const ex = (word, idx, state, note) => {
    const row = el('div', 'ywd-ex');
    for (let i = 0; i < word.length; i++) { const t = el('div', 'ywd-tile' + (i === idx ? ' ywd-s' + state : ''), word[i]); row.appendChild(t); }
    h.appendChild(row); p(note);
  };
  ex('yacht', 0, 2, 'Y is in the word and in the right spot.');
  ex('snowy', 2, 1, 'O is in the word, but in a different spot.');
  ex('frost', 3, 0, 'S is not in the word.');
  p('A new word arrives every day at local midnight, the same for everyone. Your streak and stats stay on this computer. Practice mode gives you unlimited random words.');
  m.appendChild(h);
  const go = el('button', 'ywd-btn', 'Play'); go.tabIndex = -1; go.addEventListener('click', closeModal); m.appendChild(go);
  saved.seenHelp = true; save();
}

/* ── buttons & keyboard ── */
on(modeBtn, 'click', () => { if (G.busy) return; if (G.mode === 'daily') startPractice(); else startDaily(); });
on(statsBtn, 'click', () => { G.modal === 'stats' ? closeModal() : openModal('stats'); });
modeBtn.tabIndex = -1; statsBtn.tabIndex = -1;
on(keyTarget, 'keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target && e.target.tagName === 'TEXTAREA' && e.key !== 'Escape') return;
  const k = e.key;
  if (k === 'Escape') { if (G.modal) { e.preventDefault(); e.stopPropagation(); closeModal(); } return; }
  if (k === 'Enter' || k === 'Backspace' || /^[a-zA-Z]$/.test(k)) {
    if (G.modal && k === 'Enter') { e.preventDefault(); closeModal(); return; }
    e.preventDefault(); e.stopPropagation();
    press(k.length === 1 ? k.toLowerCase() : k);
  }
});

/* ── midnight rollover & countdown ── */
function tick() {
  if (countdownEl) countdownEl.textContent = ywUntilMidnight(nowFn());
  if (G.mode === 'daily' && !G.busy && ywDayIndex(nowFn()) !== G.day) { startDaily(); toast('A new Yakword is ready'); }
}
const tickId = setInterval(tick, 1000);
cleanups.push(() => clearInterval(tickId));
on(doc, 'visibilitychange', () => { if (!doc.hidden) tick(); });

/* ── boot ── */
applyScheme();
const schemeObs = typeof MutationObserver !== 'undefined' && doc.documentElement ? new MutationObserver(applyScheme) : null;
if (schemeObs) schemeObs.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-color-scheme', 'data-kay-theme'] });
if (schemeQuery) {
  if (schemeQuery.addEventListener) on(schemeQuery, 'change', applyScheme);
  else if (schemeQuery.addListener) { schemeQuery.addListener(applyScheme); cleanups.push(() => schemeQuery.removeListener(applyScheme)); }
}
startDaily();
if (!saved.seenHelp && saved.stats.played === 0 && G.guesses.length === 0 && !opts.skipHelp) openModal('help');

return {
  destroy() {
    alive = false;
    for (const id of timers) clearTimeout(id);
    timers.clear();
    for (const f of cleanups.splice(0)) f();
    if (schemeObs) schemeObs.disconnect();
    for (const n of [styleEl, head, main, foot, kb, toasts, modalEl]) if (n && n.parentNode === root) root.removeChild(n);
    root.classList.remove('ywd-root', 'ywd-light', 'ywd-dark');
  },
  // Test-only handle. Returned to the caller, never put on window: the shipped page discards it.
  debug: {
    G, saved, get theme() { return TH.name; }, press, submit, openModal, closeModal, startDaily, startPractice, tick, shareText,
    setAnswer(w) { G.answer = w; paintKeys(); }
  }
};
}
