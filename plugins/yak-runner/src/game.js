/* Yak Runner game core. Source of truth for both shipped copies:
 *   - ui.tsx (the Bonsai app page) and
 *   - the standalone yak-runner.html
 * are generated from this file by scripts/build.mjs. Edit here, then run `node scripts/build.mjs`.
 *
 * mountYakRunner(root, opts) draws the whole game inside `root` and returns { destroy, debug }.
 * Nothing is put on `window`. Every sprite is rasterized once at mount from shapes onto a hard
 * pixel grid (a palette, ellipses, polygons, an outline pass), so there are no image files.
 *
 * Keys are read on `root`, which is made focusable, so Space and the arrows reach the game only
 * while it has focus. Inside Bonsai that keeps hold-space-to-talk and scrolling untouched; with
 * opts.pauseOnBlur a click anywhere else freezes the run, and the next key or click resumes it.
 *
 * Light and dark: inside Bonsai the page shares the host document, so the ground line and score
 * read `--kay-color-text-primary`; Bonsai stamps `data-color-scheme` on <html> on every theme
 * switch and the game follows it live. Without that attribute (the standalone page) it falls
 * back to prefers-color-scheme.
 */
function mountYakRunner(root, opts) {
'use strict';
opts = opts || {};
const doc = root.ownerDocument || document;
const win = doc.defaultView || window;

/* ───────────────────────── DOM scaffold (scoped to root) ───────────────────────── */
const TOP_GAP = 16; // keeps the strip clear of the host's header fade
const styleEl = doc.createElement('style');
styleEl.textContent = [
  '.ykr-root{cursor:pointer;position:relative;width:100%;height:100%;min-height:200px;overflow:hidden;background:transparent;outline:none;',
  'touch-action:manipulation;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;box-sizing:border-box}',
  '.ykr-wrap{position:absolute;inset:0;padding:' + TOP_GAP + 'px 24px 0;box-sizing:border-box;display:flex;align-items:center;justify-content:center}',
  '.ykr-strip{width:100%;max-width:1200px;position:relative;border:2px solid var(--kay-color-border-focus,#5b6060);border-radius:16px;overflow:hidden}',
  '.ykr-game{display:block;width:100%;image-rendering:pixelated;image-rendering:crisp-edges;border-radius:16px}',
].join('');
root.classList.add('ykr-root');
root.tabIndex = 0;
root.setAttribute('role', 'application');
root.setAttribute('aria-label', 'Yak Runner. Space or up arrow to jump, down arrow to duck, M to mute.');
const wrapEl = doc.createElement('div'); wrapEl.className = 'ykr-wrap';
const stripEl = doc.createElement('div'); stripEl.className = 'ykr-strip';
const canvas = doc.createElement('canvas'); canvas.className = 'ykr-game'; canvas.setAttribute('aria-hidden', 'true');
stripEl.appendChild(canvas); wrapEl.appendChild(stripEl);
root.appendChild(styleEl); root.appendChild(wrapEl);
const ctx = canvas.getContext('2d');

/* ───────────────────────── pixel engine ───────────────────────── */
const PAL = {
  o: '#3a2a1e', b: '#6b4a2e', d: '#55391f', c: '#f3e6c6', t: '#c99a5b', n: '#a67a3d', w: '#ffffff', k: '#1d1510', p: '#d97b7b',
  g0: '#8fb66d', g1: '#6b9a52', g2: '#4a7640', tr: '#7a4e2b', pt: '#b5633a', pr: '#d6895a', ps: '#8a4526',
  bk: '#4a3f38', bb: '#e9dcc3', bo: '#e0a23a', r1: '#b8ada1', r2: '#8f857a', cl: '#ffffff', ce: '#d2c9bd',
  mt: '#e4ddd2', me: '#c9bfb2', sn: '#ffffff', mn: '#f4e3a1',
};
class Px {
  constructor(w, h) { this.w = w; this.h = h; this.d = new Array(w * h).fill(null); }
  idx(x, y) { return y * this.w + x; }
  get(x, y) { return x < 0 || y < 0 || x >= this.w || y >= this.h ? null : this.d[this.idx(x, y)]; }
  set(x, y, c) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[this.idx(x, y)] = c; }
  rect(x, y, w, h, c) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c); }
  ellipse(cx, cy, rx, ry, c) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry; if (dx * dx + dy * dy <= 1) this.set(x, y, c);
    }
  }
  poly(pts, c) {
    let minY = Infinity, maxY = -Infinity;
    for (const [, y] of pts) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      const sy = y + 0.5, xs = [];
      for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; if ((y0 <= sy && y1 > sy) || (y1 <= sy && y0 > sy)) xs.push(x0 + ((sy - y0) * (x1 - x0)) / (y1 - y0)); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.ceil(xs[k] - 0.5); x + 0.5 <= xs[k + 1]; x++) this.set(x, y, c);
    }
  }
  seg(x0, y0, x1, y1, th, c) { const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, nx = (-dy / L) * th / 2, ny = (dx / L) * th / 2; this.poly([[x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x0 - nx, y0 - ny]], c); }
  outline(c) { const out = []; for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) { if (this.d[this.idx(x, y)] == null) continue; if (this.get(x - 1, y) == null || this.get(x + 1, y) == null || this.get(x, y - 1) == null || this.get(x, y + 1) == null) out.push(this.idx(x, y)); } for (const i of out) this.d[i] = c; }
  stamp(src) { for (let i = 0; i < src.d.length; i++) if (src.d[i] != null) this.d[i] = src.d[i]; }
  part(fn, outline) { const L = new Px(this.w, this.h); fn(L); if (outline !== null) L.outline(outline || 'o'); this.stamp(L); }
  bbox() { let x0 = this.w, y0 = this.h, x1 = -1, y1 = -1; for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) { if (this.d[this.idx(x, y)] == null) continue; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }; }
  toSprite() {
    const cv = doc.createElement('canvas'); cv.width = this.w; cv.height = this.h;
    const c2 = cv.getContext('2d'); const img = c2.createImageData(this.w, this.h);
    for (let i = 0; i < this.d.length; i++) { const c = this.d[i]; if (c == null) continue; const hex = PAL[c] || c; img.data[i * 4] = parseInt(hex.slice(1, 3), 16); img.data[i * 4 + 1] = parseInt(hex.slice(3, 5), 16); img.data[i * 4 + 2] = parseInt(hex.slice(5, 7), 16); img.data[i * 4 + 3] = 255; }
    c2.putImageData(img, 0, 0); return { cv, w: this.w, h: this.h, box: this.bbox() };
  }
}

/* ───────────────────────── sprites ───────────────────────── */
function drawYako(o) {
  const legs = o.legs || 'stand', duck = !!o.duck, eyes = o.eyes || 'open', mouth = o.mouth || 'closed', lift = o.lift || 0;
  const P = new Px(60, 48), FLOOR = 48;
  const body = duck ? { cx: 27, cy: 33, rx: 23, ry: 9 } : { cx: 24, cy: 26, rx: 20, ry: 12 };
  const head = duck ? { cx: 45, cy: 29, r: 12 } : { cx: 43, cy: 20, r: 13 };
  const hipY = duck ? 37 : 32, legLen = duck ? 6 : 11, hoofH = 4, hoofTop = FLOOR - hoofH;
  const swing = { stand: [0, 0, 0, 0], A: [4, -4, -4, 5], B: [-4, 4, 4, -5], splay: [-5, -3, 4, 6] }[legs];
  const hipX = duck ? [12, 18, 34, 42] : [10, 16, 32, 40];
  const leg = (L, i, color, hoofColor) => { const hx = hipX[i], fx = hx + swing[i], kneeY = hipY + legLen * 0.55, bend = swing[i] * 0.4; L.seg(hx, hipY - 2, hx + bend, kneeY, 6, color); L.seg(hx + bend, kneeY - 1, fx, hoofTop, 5.5, color); L.rect(Math.round(fx) - 3, hoofTop, 7, hoofH, hoofColor); };
  P.part((L) => { leg(L, 0, 'd', 'n'); leg(L, 2, 'd', 'n'); });
  for (const i of [0, 2]) { P.set(Math.round(hipX[i] + swing[i]), FLOOR - 1, 'o'); P.set(Math.round(hipX[i] + swing[i]), FLOOR - 2, 'o'); }
  P.part((L) => { const tx = body.cx - body.rx + 1, ty = body.cy - 6; L.seg(tx + 3, ty + 4, tx - 1, ty - 5, 4, 'b'); L.ellipse(tx - 1, ty - 6, 3.5, 3.5, 'b'); });
  P.part((L) => { const tx = body.cx - body.rx + 1, ty = body.cy - 6; L.ellipse(tx - 1.5, ty - 7.5, 2, 2, 'c'); }, null);
  P.part((L) => { L.ellipse(body.cx, body.cy, body.rx, body.ry, 'b'); for (let i = 0; i < 6; i++) L.ellipse(body.cx - body.rx + 6 + i * 6, body.cy - body.ry + 1, 3.5, 3, 'b'); for (let i = 0; i < 7; i++) L.ellipse(body.cx - body.rx + 5 + i * 5.5, body.cy + body.ry - 1 + (i % 2), 2.6, 2.4, 'b'); });
  P.part((L) => { L.ellipse(body.cx + 1, body.cy + body.ry - 3, body.rx - 6, 2.5, 'd'); }, null);
  P.part((L) => { leg(L, 1, 'b', 't'); leg(L, 3, 'b', 't'); });
  for (const i of [1, 3]) { P.set(Math.round(hipX[i] + swing[i]), FLOOR - 1, 'o'); P.set(Math.round(hipX[i] + swing[i]), FLOOR - 2, 'o'); }
  P.part((L) => { L.ellipse(head.cx - 1, head.cy + head.r - 2, 9, 4, 'c'); L.poly([[head.cx - 9, head.cy + head.r - 2], [head.cx - 7, head.cy + head.r + 5], [head.cx - 4, head.cy + head.r]], 'c'); L.poly([[head.cx - 3, head.cy + head.r - 1], [head.cx - 1, head.cy + head.r + 6], [head.cx + 2, head.cy + head.r]], 'c'); L.poly([[head.cx + 3, head.cy + head.r - 1], [head.cx + 6, head.cy + head.r + 5], [head.cx + 8, head.cy + head.r - 1]], 'c'); });
  P.part((L) => { const hx = head.cx - 5, hy = head.cy - head.r + 3 - lift; L.seg(hx, hy, hx - 6, hy - 4, 5, 't'); L.seg(hx - 6, hy - 4, hx - 6, hy - 9, 4, 't'); L.seg(hx - 6, hy - 9, hx - 3, hy - 11, 3, 't'); });
  P.part((L) => { L.ellipse(head.cx - head.r + 1, head.cy - 2, 4, 3.5, 'b'); });
  P.part((L) => { L.ellipse(head.cx, head.cy - lift * 0.3, head.r, head.r, 'b'); L.ellipse(head.cx - head.r + 3, head.cy + 5, 4, 4, 'b'); });
  P.part((L) => { const hx = head.cx + 4, hy = head.cy - head.r + 3 - lift; L.seg(hx, hy, hx + 6, hy - 4, 5, 't'); L.seg(hx + 6, hy - 4, hx + 6, hy - 9, 4, 't'); L.seg(hx + 6, hy - 9, hx + 3, hy - 11, 3, 't'); });
  P.part((L) => { const hx = head.cx + 4, hy = head.cy - head.r + 3 - lift; L.set(hx + 7, hy - 5, 'n'); L.set(hx + 7, hy - 6, 'n'); L.set(hx + 7, hy - 7, 'n'); }, null);
  P.part((L) => { const fy = head.cy - head.r + 4 - lift; L.ellipse(head.cx + 1, fy, 9, 4.5, 'c'); L.ellipse(head.cx - 5, fy - 1, 3.5, 3, 'c'); L.ellipse(head.cx + 2, fy - 3, 3.5, 3, 'c'); L.ellipse(head.cx + 8, fy - 1, 3.5, 3, 'c'); L.poly([[head.cx - 7, fy + 2], [head.cx - 5, fy + 8], [head.cx - 3, fy + 3]], 'c'); L.poly([[head.cx + 1, fy + 3], [head.cx + 3, fy + 9], [head.cx + 5, fy + 3]], 'c'); L.poly([[head.cx + 7, fy + 2], [head.cx + 11, fy + 8], [head.cx + 10, fy + 1]], 'c'); });
  P.part((L) => { L.ellipse(head.cx + 8, head.cy + 7, 6.5, 4.5, 't'); });
  P.set(head.cx + 11, head.cy + 6, 'o');
  if (mouth === 'open') P.part((L) => { L.ellipse(head.cx + 7, head.cy + 9, 2.5, 2.2, 'p'); });
  else { P.set(head.cx + 6, head.cy + 10, 'o'); P.set(head.cx + 7, head.cy + 10, 'o'); P.set(head.cx + 8, head.cy + 11, 'o'); P.set(head.cx + 9, head.cy + 11, 'o'); }
  const ex = [head.cx - 2, head.cx + 7], ey = head.cy - 1;
  if (eyes === 'closed') { for (const x of ex) P.rect(x - 2, ey + 1, 5, 2, 'o'); }
  else {
    const r = eyes === 'wide' ? { rx: 4.2, ry: 5.2 } : { rx: 3.6, ry: 4.6 };
    P.part((L) => { for (const x of ex) L.ellipse(x, ey, r.rx, r.ry, 'w'); });
    for (const x of ex) { if (eyes === 'wide') P.rect(x + 1, ey, 2, 2, 'k'); else { P.rect(x + 1, ey - 1, 2, 3, 'k'); P.set(x + 1, ey - 1, 'w'); } }
  }
  return P.toSprite();
}
function drawBonsai(size) {
  const dims = [[20, 36], [26, 50], [32, 58]][size], P = new Px(dims[0], dims[1]), W = dims[0], H = dims[1];
  const potW = [14, 18, 22][size], potH = [7, 9, 10][size], cx = W / 2;
  P.part((L) => { L.poly([[cx - potW / 2, H - potH], [cx + potW / 2, H - potH], [cx + potW / 2 - 2, H], [cx - potW / 2 + 2, H]], 'pt'); L.rect(Math.round(cx - potW / 2 - 1), H - potH, potW + 2, 3, 'pr'); });
  P.part((L) => { L.rect(Math.round(cx + potW / 2 - 4), H - potH + 4, 2, potH - 5, 'ps'); }, null);
  const top = H - potH;
  const pts = size === 0 ? [[cx, top], [cx + 1, top - 7], [cx - 2, top - 13]] : size === 1 ? [[cx, top], [cx + 3, top - 9], [cx - 3, top - 18], [cx + 1, top - 26]] : [[cx, top], [cx + 4, top - 10], [cx - 3, top - 20], [cx + 3, top - 30], [cx - 1, top - 36]];
  const th = [4, 5, 6][size];
  P.part((L) => { for (let i = 0; i + 1 < pts.length; i++) L.seg(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], th - i * 0.6, 'tr'); if (size > 0) { const b = pts[1]; L.seg(b[0], b[1], b[0] - 7, b[1] - 4, 3, 'tr'); } if (size > 1) { const b = pts[2]; L.seg(b[0], b[1], b[0] + 8, b[1] - 3, 3, 'tr'); } });
  const pad = (L, x, y, rx, ry) => { L.ellipse(x, y + 1, rx, ry, 'g2'); L.ellipse(x - 1, y - 1, rx - 1, ry - 1, 'g1'); };
  const pads = size === 0 ? [[cx - 2, top - 14, 8, 4], [cx + 4, top - 8, 5, 3]] : size === 1 ? [[cx + 1, top - 27, 10, 4.5], [cx - 8, top - 14, 6, 3.5], [cx + 7, top - 18, 6, 3.5]] : [[cx - 1, top - 38, 12, 5], [cx - 9, top - 25, 7, 4], [cx + 9, top - 24, 7, 4], [cx + 7, top - 12, 6, 3.5]];
  P.part((L) => { for (const [x, y, rx, ry] of pads) pad(L, x, y, rx, ry); });
  for (const [x, y, rx] of pads) { P.set(Math.round(x - rx / 2), Math.round(y - 1), 'g0'); P.set(Math.round(x - rx / 2 + 1), Math.round(y - 1), 'g0'); }
  return P.toSprite();
}
function drawBird(frame) {
  const P = new Px(44, 32), cy = 18;
  P.part((L) => { L.poly([[26, cy - 2], [40, cy - 7], [40, cy + 3], [26, cy + 3]], 'bk'); });
  if (frame === 1) P.part((L) => { L.poly([[15, cy + 1], [22, cy + 13], [30, cy + 10], [27, cy + 1]], 'bk'); });
  P.part((L) => { L.ellipse(20, cy, 11, 5.5, 'bk'); L.ellipse(10, cy - 2, 5, 4.5, 'bk'); });
  P.part((L) => { L.ellipse(21, cy + 2, 8, 2.5, 'bb'); }, null);
  if (frame === 0) P.part((L) => { L.poly([[15, cy - 1], [21, cy - 14], [30, cy - 11], [27, cy - 1]], 'bk'); });
  P.part((L) => { L.poly([[6, cy - 3], [0, cy - 1], [6, cy + 1]], 'bo'); });
  P.set(9, cy - 3, 'w'); P.set(10, cy - 3, 'k');
  return P.toSprite();
}
function drawCloud(kind) { const P = kind === 0 ? new Px(50, 16) : new Px(34, 14); P.part((L) => { if (kind === 0) { L.ellipse(13, 10, 10, 5, 'cl'); L.ellipse(26, 8, 11, 7, 'cl'); L.ellipse(39, 10, 9, 5, 'cl'); } else { L.ellipse(10, 9, 8, 4.5, 'cl'); L.ellipse(21, 7, 9, 6, 'cl'); L.ellipse(28, 10, 5, 3.5, 'cl'); } }, 'ce'); return P.toSprite(); }
function drawMoon() { const P = new Px(22, 22); P.part((L) => { L.ellipse(11, 11, 10, 10, 'mn'); }, null); const B = new Px(22, 22); B.ellipse(15, 9, 8.5, 8.5, 'x'); for (let i = 0; i < P.d.length; i++) if (B.d[i]) P.d[i] = null; P.outline('o'); return P.toSprite(); }
function drawMountains(seed, tall) {
  const W = 360, H = 44, P = new Px(W, H); let s = seed; const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const peaks = []; let x = 10 + rnd() * 20;
  while (x < W + 60) { const h = (tall ? 18 : 9) + rnd() * (tall ? 22 : 12); peaks.push({ x, h, lw: 22 + rnd() * 34, rw: 22 + rnd() * 34 }); x += 44 + rnd() * 70; }
  const heightAt = (px) => { let h = 0; for (const p of peaks) for (const off of [-W, 0, W]) { const dx = px - (p.x + off), t = dx < 0 ? 1 + dx / p.lw : 1 - dx / p.rw; if (t > 0) h = Math.max(h, p.h * t); } return h; };
  const tops = []; for (let px = 0; px < W; px++) tops.push(H - Math.round(heightAt(px + 0.5)));
  P.part((L) => { for (let px = 0; px < W; px++) L.rect(px, tops[px], 1, H - tops[px], 'mt'); }, 'me');
  const snowLine = H - (tall ? 26 : 15);
  for (let px = 0; px < W; px++) { const depth = Math.min(7, Math.round((snowLine - tops[px]) * 0.7)); for (let d = 1; d <= depth; d++) P.set(px, tops[px] + d, 'sn'); }
  return P.toSprite();
}
function drawRock(kind) { const P = new Px(12, 7); P.part((L) => { if (kind === 0) { L.ellipse(5, 4.5, 4.5, 3, 'r1'); L.ellipse(9, 5, 2.5, 2, 'r1'); } else L.ellipse(6, 4.5, 5.5, 2.8, 'r1'); }); P.set(3, 5, 'r2'); P.set(4, 5, 'r2'); return P.toSprite(); }
function drawGrass() { const P = new Px(10, 8); P.part((L) => { L.seg(2, 8, 1, 2, 2, 'g2'); L.seg(5, 8, 5, 1, 2, 'g1'); L.seg(8, 8, 9, 3, 2, 'g2'); }, null); return P.toSprite(); }
function drawBush() { const P = new Px(16, 9); P.part((L) => { L.ellipse(5, 5.5, 5, 3.5, 'g2'); L.ellipse(10, 5, 5.5, 4, 'g2'); L.ellipse(9, 4, 3.5, 2.5, 'g1'); }); return P.toSprite(); }
function drawRestart() { const P = new Px(36, 32), C = new Px(36, 32); C.ellipse(18, 17, 13, 13, 'o'); const I = new Px(36, 32); I.ellipse(18, 17, 8, 8, 'x'); for (let i = 0; i < C.d.length; i++) if (I.d[i]) C.d[i] = null; for (let y = 0; y < 17; y++) for (let x = 18; x < 36; x++) if (y < 17 - (x - 18) * 0.15) C.set(x, y, null); C.poly([[18, 1], [30, 8], [18, 15]], 'o'); P.stamp(C); return P.toSprite(); }
const FONT = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'], '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'], '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'], '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'], '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'], '5': ['11111', '10000', '10000', '11110', '00001', '00001', '11110'], '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'], '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'], '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'], '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'], I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'], G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'], A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'], M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'], E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'], O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'], V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'], R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'], ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};
function drawText(text, x, y, scale, color) { ctx.fillStyle = color; let cx = x; for (const ch of text) { const g = FONT[ch] || FONT[' ']; for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (g[r][c] === '1') ctx.fillRect(cx + c * scale, y + r * scale, scale, scale); cx += 6 * scale; } }
const textWidth = (text, scale) => text.length * 6 * scale - scale;

const S = {
  stand: drawYako({}), blink: drawYako({ eyes: 'closed' }), runA: drawYako({ legs: 'A' }), runB: drawYako({ legs: 'B' }),
  jump: drawYako({ mouth: 'open' }), duckA: drawYako({ legs: 'A', duck: true }), duckB: drawYako({ legs: 'B', duck: true }),
  hit: drawYako({ legs: 'splay', eyes: 'wide', mouth: 'open', lift: 2 }),
  bonsai: [drawBonsai(0), drawBonsai(1), drawBonsai(2)], bird: [drawBird(0), drawBird(1)], cloud: [drawCloud(0), drawCloud(1)], moon: drawMoon(),
  mountains: [drawMountains(7, true), drawMountains(31, false)], rock: [drawRock(0), drawRock(1)], grass: drawGrass(), bush: drawBush(), restart: drawRestart(),
};
const group = (parts, gap) => { const w = parts.reduce((a, p) => a + p.w, 0) + gap * (parts.length - 1), h = Math.max(...parts.map((p) => p.h)); const cv = doc.createElement('canvas'); cv.width = w; cv.height = h; const c2 = cv.getContext('2d'); let x = 0; for (const p of parts) { c2.drawImage(p.cv, x, h - p.h); x += p.w + gap; } return { cv, w, h, box: { x: 2, y: 2, w: w - 4, h: h - 2 } }; };
const OBSTACLES = [
  { sprite: group([S.bonsai[0]], 0), minSpeed: 0, weight: 3 }, { sprite: group([S.bonsai[0], S.bonsai[0]], 2), minSpeed: 0, weight: 2 }, { sprite: group([S.bonsai[0], S.bonsai[0], S.bonsai[0]], 2), minSpeed: 7, weight: 1 },
  { sprite: group([S.bonsai[1]], 0), minSpeed: 0, weight: 3 }, { sprite: group([S.bonsai[1], S.bonsai[0]], 3), minSpeed: 7, weight: 2 }, { sprite: group([S.bonsai[2]], 0), minSpeed: 6.5, weight: 2 }, { sprite: group([S.bonsai[2], S.bonsai[1]], 3), minSpeed: 9, weight: 1 },
  { bird: true, minSpeed: 8.5, weight: 2 },
];

/* ───────────────────────── light / dark ───────────────────────── */
function readScheme() {
  const attr = doc.documentElement.getAttribute('data-color-scheme');
  if (attr === 'light' || attr === 'dark') return attr;
  return win.matchMedia && win.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
function inkColor() {
  const v = getComputedStyle(doc.documentElement).getPropertyValue('--kay-color-text-primary').trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v;
  return readScheme() === 'dark' ? '#f0f0f5' : '#2a1d14';
}
let ink = inkColor();
const schemeObserver = new MutationObserver(() => { ink = inkColor(); });
schemeObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-color-scheme', 'style'] });
const mq = win.matchMedia ? win.matchMedia('(prefers-color-scheme: dark)') : null;
const onMq = () => { ink = inkColor(); };
if (mq && mq.addEventListener) mq.addEventListener('change', onMq);

/* ───────────────────────── sizing ───────────────────────── */
const H = 150, FLOOR = 132, YAKO_X = 28;
let zoom = 1, scale = 2, W = 600, dpr = 1;
function resize() {
  dpr = win.devicePixelRatio || 1;
  const cssW = stripEl.clientWidth || 600;
  zoom = opts.zoom || (cssW >= 860 ? 2 : 1);
  scale = dpr * zoom;
  W = Math.ceil(cssW / zoom);
  canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
  canvas.style.height = H * zoom + 'px';
  ctx.imageSmoothingEnabled = false;
}
const ro = new ResizeObserver(resize); ro.observe(stripEl); resize();

/* ───────────────────────── state ───────────────────────── */
const GRAVITY = 0.6, JUMP_V = -10.6, DROP_V = 8, START_SPEED = 6, MAX_SPEED = 13, ACCEL = 0.001;
const HI_KEY = opts.hiKey || 'yak-runner-hi', MUTE_KEY = 'yak-runner-muted';
const store = { get(k) { try { return win.localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { win.localStorage.setItem(k, v); } catch (e) { /* no storage */ } } };
let mode = 'idle', alive = true, speed = START_SPEED, distance = 0, hi = Number(store.get(HI_KEY) || 0), muted = store.get(MUTE_KEY) === '1';
let yako = { y: 0, vy: 0, ducking: false, frame: 0, frameT: 0, blinkT: 1500, blinking: 0 };
let obstacles = [], clouds = [], ground = [], groundOffset = 0, mountainOffset = 0;
let night = 0, nightTarget = 0, nextNightAt = 700, stars = [], reveal = 0, nightTimer = 0;
let flash = { until: 0, last: 0 }, overAt = 0, lastT = 0, downHeld = false, raf = 0;
(function seed() {
  for (let x = 0; x < 2400; x += 6 + Math.random() * 14) {
    const r = Math.random();
    if (r < 0.62) ground.push({ x, kind: 'dot', y: 3 + Math.floor(Math.random() * 9), w: 1 + (Math.random() < 0.4 ? 1 : 0) });
    else if (r < 0.74) ground.push({ x, kind: 'dash', y: 2 + Math.floor(Math.random() * 8) });
    else if (r < 0.86) ground.push({ x, kind: 'rock', s: S.rock[Math.random() < 0.5 ? 0 : 1] });
    else if (r < 0.95) ground.push({ x, kind: 'grass', s: S.grass });
    else ground.push({ x, kind: 'bush', s: S.bush });
  }
  for (let i = 0; i < 26; i++) stars.push({ x: Math.random(), y: 6 + Math.random() * 70, s: Math.random() < 0.3 ? 2 : 1, tw: Math.random() * 6.28 });
  clouds = [{ x: 180, y: 30, s: S.cloud[0] }, { x: 440, y: 52, s: S.cloud[1] }];
})();

/* ───────────────────────── sound (synthesized, tiny) ───────────────────────── */
let audio = null;
function beep(freq, dur, type, vol, slide) {
  if (muted) return;
  try {
    audio = audio || new (win.AudioContext || win.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type || 'square'; o.frequency.setValueAtTime(freq, audio.currentTime);
    if (slide) o.frequency.linearRampToValueAtTime(freq + slide, audio.currentTime + dur);
    g.gain.setValueAtTime(vol || 0.05, audio.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + dur);
  } catch (e) { /* no audio */ }
}
const sfx = { jump: () => beep(420, 0.12, 'square', 0.04, 260), score: () => { beep(880, 0.08); setTimeout(() => beep(1180, 0.1), 90); }, hit: () => beep(160, 0.3, 'sawtooth', 0.06, -110) };

/* ───────────────────────── play ───────────────────────── */
function start() {
  mode = 'play'; speed = START_SPEED; distance = 0;
  yako = { y: 0, vy: 0, ducking: false, frame: 0, frameT: 0, blinkT: 0, blinking: 0 };
  obstacles = []; night = 0; nightTarget = 0; nextNightAt = 700; flash = { until: 0, last: 0 };
}
function jump() {
  if (mode === 'idle') start();
  else if (mode === 'over') { if (performance.now() - overAt > 350) start(); return; }
  else if (mode === 'paused') { mode = 'play'; lastT = 0; return; }
  if (yako.y === 0 && !yako.ducking) { yako.vy = JUMP_V; sfx.jump(); }
}
function setDuck(on) { downHeld = on; if (mode !== 'play') return; if (on && yako.y < 0) yako.vy = Math.max(yako.vy, DROP_V); yako.ducking = on && yako.y === 0; }
function pause() { if (mode === 'play') mode = 'paused'; }
const onKeyDown = (e) => {
  if (e.repeat) return;
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); e.stopPropagation(); jump(); }
  else if (e.code === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); e.stopPropagation(); setDuck(true); }
  else if (e.code === 'KeyM') { muted = !muted; store.set(MUTE_KEY, muted ? '1' : '0'); }
  else if (e.code === 'KeyP') { if (mode === 'play') pause(); else if (mode === 'paused') { mode = 'play'; lastT = 0; } }
};
const onKeyUp = (e) => { if (e.code === 'ArrowDown' || e.code === 'KeyS') setDuck(false); };
const onPointer = (e) => { e.preventDefault(); try { root.focus({ preventScroll: true }); } catch (err) { /* best effort */ } jump(); };
const onFocusOut = (e) => { if (root.contains(e.relatedTarget)) return; setDuck(false); if (opts.pauseOnBlur) pause(); };
const onTouchStart = (e) => { if (e.touches.length > 1) setDuck(true); };
const onTouchEnd = (e) => { if (e.touches.length < 2) setDuck(false); };
root.addEventListener('keydown', onKeyDown); root.addEventListener('keyup', onKeyUp);
root.addEventListener('pointerdown', onPointer);
root.addEventListener('touchstart', onTouchStart, { passive: true }); root.addEventListener('touchend', onTouchEnd, { passive: true });
root.addEventListener('focusout', onFocusOut);

function spawnObstacle() {
  const pool = OBSTACLES.filter((o) => speed >= o.minSpeed), last = obstacles[obstacles.length - 1];
  const total = pool.reduce((a, o) => a + o.weight, 0); let r = Math.random() * total, pick = pool[0];
  for (const o of pool) { r -= o.weight; if (r <= 0) { pick = o; break; } }
  if (last && last.def === pick && pick.bird && Math.random() < 0.6) pick = pool[0];
  let ob;
  if (pick.bird) { const lanes = [FLOOR - 30, FLOOR - 58, FLOOR - 84]; ob = { def: pick, x: W + 10, y: lanes[Math.floor(Math.random() * 3)], w: 44, h: 32, bird: true, frame: 0, frameT: 0, bob: Math.random() * 6.28, extra: 0.8 + Math.random() * 1.2 }; }
  else { const sp = pick.sprite; ob = { def: pick, x: W + 10, y: FLOOR - sp.h, w: sp.w, h: sp.h, sprite: sp, extra: 0 }; }
  ob.gap = (110 + speed * 28 + ob.w * 0.6) * (1 + Math.random() * 0.6);
  obstacles.push(ob);
}
function yakoSprite() {
  if (mode === 'over') return S.hit;
  if (mode === 'idle') return yako.blinking > 0 ? S.blink : S.stand;
  if (yako.y < 0) return S.jump;
  if (yako.ducking) return yako.frame ? S.duckB : S.duckA;
  return yako.frame ? S.runB : S.runA;
}
function yakoBoxes() {
  const sp = yakoSprite(), top = FLOOR - sp.h + yako.y, b = sp.box;
  if (yako.ducking) return [{ x: YAKO_X + b.x + 5, y: top + b.y + 6, w: b.w - 10, h: b.h - 9 }];
  return [{ x: YAKO_X + 30, y: top + 6, w: 24, h: 26 }, { x: YAKO_X + 6, y: top + 16, w: 32, h: 26 }];
}
const hits = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const score = () => Math.floor(distance * 0.025);

function update(dt) {
  const f = dt / (1000 / 60), now = performance.now();
  reveal += ((mode === 'idle' ? 0 : 1) - reveal) * Math.min(1, 0.06 * f);
  if (mode === 'idle') {
    yako.blinkT -= dt; if (yako.blinking > 0) yako.blinking -= dt;
    if (yako.blinkT <= 0) { yako.blinking = 140; yako.blinkT = 1800 + Math.random() * 2600; }
    return;
  }
  if (mode !== 'play') return;
  speed = Math.min(MAX_SPEED, speed + ACCEL * f); distance += speed * f;
  const sc = score();
  if (sc > 0 && sc % 100 === 0 && flash.until < now && flash.last !== sc) { flash.until = now + 1000; flash.last = sc; sfx.score(); }
  if (sc >= nextNightAt) { nightTarget = 1; nextNightAt += 700; clearTimeout(nightTimer); nightTimer = setTimeout(() => (nightTarget = 0), 14000); }
  night += (nightTarget - night) * Math.min(1, 0.025 * f);
  if (yako.y < 0 || yako.vy < 0) { yako.y += yako.vy * f; yako.vy += GRAVITY * f; if (yako.y >= 0) { yako.y = 0; yako.vy = 0; yako.ducking = downHeld; } }
  yako.frameT += dt; const stride = Math.max(70, 150 - speed * 6); if (yako.frameT > stride) { yako.frameT = 0; yako.frame ^= 1; }
  groundOffset = (groundOffset + speed * f) % 2400; mountainOffset += speed * 0.08 * f;
  for (const c of clouds) c.x -= speed * 0.22 * f;
  for (const c of clouds) if (c.x + c.s.w < -10) { c.x = W + 20 + Math.random() * 200; c.y = 16 + Math.random() * 56; c.s = S.cloud[Math.random() < 0.5 ? 0 : 1]; }
  if (clouds.length < 3 && Math.random() < 0.004) clouds.push({ x: W + 40 + Math.random() * 200, y: 16 + Math.random() * 56, s: S.cloud[Math.random() < 0.5 ? 0 : 1] });
  for (const ob of obstacles) { ob.x -= (speed + ob.extra) * f; if (ob.bird) { ob.frameT += dt; if (ob.frameT > 160) { ob.frameT = 0; ob.frame ^= 1; } ob.bob += 0.08 * f; } }
  obstacles = obstacles.filter((ob) => ob.x + ob.w > -10);
  const last = obstacles[obstacles.length - 1];
  if (reveal > 0.9 && (!last || last.x + last.w + last.gap < W)) spawnObstacle();
  const boxes = yakoBoxes();
  for (const ob of obstacles) {
    const bb = ob.bird ? { x: ob.x + 4, y: ob.y + Math.round(Math.sin(ob.bob) * 2) + 8, w: ob.w - 8, h: ob.h - 14 } : { x: ob.x + ob.sprite.box.x, y: ob.y + ob.sprite.box.y, w: ob.sprite.box.w, h: ob.sprite.box.h };
    if (!opts.invincible && boxes.some((b) => hits(b, bb))) { gameOver(); break; }
  }
}
function gameOver() { mode = 'over'; overAt = performance.now(); sfx.hit(); const sc = score(); if (sc > hi) { hi = sc; store.set(HI_KEY, String(hi)); } }

/* ───────────────────────── draw ───────────────────────── */
const lerpColor = (a, b, t) => { const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16)), pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16)); return 'rgb(' + pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',') + ')'; };
const roundRect = (x, y, w, h, r) => { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); };
function draw() {
  ctx.setTransform(scale, 0, 0, scale, 0, 0); ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, W, H);
  // A light ink means a dark surface: the far scenery sits back, as at night.
  const dim = /^#[0-9a-f]{6}$/i.test(ink) && parseInt(ink.slice(1, 3), 16) + parseInt(ink.slice(3, 5), 16) + parseInt(ink.slice(5, 7), 16) > 384 ? 0.45 : 1;
  if (night > 0.01) {
    ctx.fillStyle = 'rgba(22, 22, 36, ' + night * 0.96 + ')'; roundRect(0, 0, W, H, 16); ctx.fill();
    ctx.globalAlpha = night;
    for (const st of stars) { const tw = 0.6 + 0.4 * Math.sin(performance.now() / 500 + st.tw); ctx.fillStyle = 'rgba(244, 227, 161, ' + tw + ')'; ctx.fillRect(Math.round(st.x * W), Math.round(st.y), st.s, st.s); }
    ctx.drawImage(S.moon.cv, Math.round(W * 0.58), 40); ctx.globalAlpha = 1;
  }
  // The scenery grows out from Yako on the first jump, like the original's ground reveal.
  const edge = reveal >= 0.999 ? W : YAKO_X + 60 + (W - YAKO_X - 60) * reveal;
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, edge, H); ctx.clip();
  for (let layer = 0; layer < 2; layer++) {
    const m = S.mountains[layer], off = ((mountainOffset * (layer ? 1.6 : 1)) % m.w);
    ctx.globalAlpha = (layer ? 1 : 0.6) * (1 - night * 0.55) * dim * reveal;
    for (let x = -off; x < W; x += m.w) ctx.drawImage(m.cv, Math.round(x), FLOOR - m.h + 1 + (layer ? 4 : 0));
  }
  ctx.globalAlpha = (1 - night * 0.6) * dim * reveal;
  for (const c of clouds) ctx.drawImage(c.s.cv, Math.round(c.x), Math.round(c.y));
  ctx.globalAlpha = 1;
  const lineColor = lerpColor(ink, '#e9e1d2', night);
  ctx.fillStyle = lineColor; ctx.fillRect(0, FLOOR, mode === 'idle' && reveal < 0.02 ? YAKO_X + 60 : edge, 1);
  ctx.globalAlpha = 0.7 * Math.max(reveal, mode === 'idle' ? 0.7 : 0);
  for (const g of ground) {
    let x = g.x - groundOffset; if (x < -40) x += 2400; if (x > W + 40) continue; x = Math.round(x);
    if (reveal < 0.02 && x > YAKO_X + 60) continue;
    if (g.kind === 'dot') ctx.fillRect(x, FLOOR + g.y, g.w, 1); else if (g.kind === 'dash') ctx.fillRect(x, FLOOR + g.y, 4, 1);
    else if (g.kind === 'rock') ctx.drawImage(g.s.cv, x, FLOOR - g.s.h + 2); else ctx.drawImage(g.s.cv, x, FLOOR - g.s.h + 1);
  }
  ctx.globalAlpha = 1; ctx.restore();
  for (const ob of obstacles) { if (ob.bird) ctx.drawImage(S.bird[ob.frame].cv, Math.round(ob.x), Math.round(ob.y + Math.sin(ob.bob) * 2)); else ctx.drawImage(ob.sprite.cv, Math.round(ob.x), ob.y); }
  const sp = yakoSprite(); ctx.drawImage(sp.cv, YAKO_X, Math.round(FLOOR - sp.h + yako.y));
  if (night > 0.01) { ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = 'rgba(20, 22, 48, ' + night * 0.3 + ')'; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over'; }
  if (mode !== 'idle') {
    const sc = score(), textColor = lerpColor(ink, '#f3ecdf', night), now = performance.now(), flashing = flash.until > now;
    const show = !flashing || Math.floor((flash.until - now) / 250) % 2 === 0;
    const digits = String(flashing ? Math.floor(sc / 100) * 100 : sc).padStart(5, '0');
    const tx = W - 10 - textWidth(digits, 2);
    ctx.globalAlpha = reveal;
    if (show) drawText(digits, tx, 10, 2, textColor);
    if (hi > 0) { const hiText = 'HI ' + String(hi).padStart(5, '0'); ctx.globalAlpha = 0.5 * reveal; drawText(hiText, tx - textWidth(hiText, 2) - 20, 10, 2, textColor); }
    ctx.globalAlpha = 1;
    if (mode === 'over') { const msg = 'G A M E  O V E R'; drawText(msg, Math.round((W - textWidth(msg, 2)) / 2), 44, 2, textColor); ctx.drawImage(S.restart.cv, Math.round((W - S.restart.w) / 2), 66); }
  }
}
function frame(t) {
  if (!alive) return;
  const dt = Math.min(50, lastT ? t - lastT : 16); lastT = t;
  update(dt); draw(); raf = win.requestAnimationFrame(frame);
}
raf = win.requestAnimationFrame(frame);

return {
  destroy() {
    alive = false; win.cancelAnimationFrame(raf); ro.disconnect(); schemeObserver.disconnect(); clearTimeout(nightTimer);
    if (mq && mq.removeEventListener) mq.removeEventListener('change', onMq);
    root.removeEventListener('keydown', onKeyDown); root.removeEventListener('keyup', onKeyUp); root.removeEventListener('focusout', onFocusOut);
    root.removeEventListener('pointerdown', onPointer); root.removeEventListener('touchstart', onTouchStart); root.removeEventListener('touchend', onTouchEnd);
    if (audio && audio.close) audio.close().catch(() => {});
    styleEl.remove(); wrapEl.remove(); root.classList.remove('ykr-root');
  },
  // Test-only handle (the harness reads it; the shipped pages never expose it).
  debug: opts.debug ? {
    get mode() { return mode; }, get score() { return score(); }, get hi() { return hi; }, get speed() { return speed; }, get obstacles() { return obstacles.length; },
    jump, duck: setDuck, pause, start, tick(ms) { update(ms); draw(); }, sprites: S,
  } : undefined,
};
}
