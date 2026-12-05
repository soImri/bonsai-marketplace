/** Christmas for Bonsai: palette override + falling snow + string lights. UI-only plugin. */
const PALETTE: Record<string, string> = {
  "bg-base": "#0b2418", "bg-surface": "#0f2d1f", "bg-elevated": "#163a29", "bg-overlay": "#123324",
  "bg-subtle": "#14352a", "bg-floating": "#194532", "bg-inset": "#0a1f15",
  "bg-sidebar": "#08190f", "bg-sidebar-item-hover": "#14352a", "bg-sidebar-item-active": "#7a1620",
  "control-secondary-bg": "#1a4a35",
  "text-primary": "#fbf3e4", "text-secondary": "#e2d7bd", "text-muted": "#a9b9a4",
  "text-placeholder": "#7f9a86", "text-disabled": "#5f7a68",
  "accent": "#d32f3f", "accent-hover": "#e8485a", "accent-subtle": "#4a1a22", "accent-text": "#fff8ec",
  "accent-pop": "#d32f3f", "accent-pop-text": "#fff8ec", "accent-secondary-soft": "#4a1a22",
  "ai": "#f4c84a", "ai-subtle": "#3b3517",
  "border": "#2a5a42", "border-strong": "#3d7a5a", "border-focus": "#f4c84a",
  "chrome-divider": "#2a5a42", "chrome-icon": "#e8d9b0", "chrome-icon-subtle": "#8fb09a",
  "chrome-icon-hover": "#ffffff", "chrome-text": "#cfe0cf", "chrome-text-active": "#fff8ec",
  "chrome-tab-bg": "#12352a", "chrome-tab-active-edge": "#d32f3f", "chrome-pane-corner-edge": "#2a5a42",
  "code-bg": "#0a1f15", "code-border": "#2a5a42", "code-text": "#f4e9c8",
  "msg-user-bg": "#4a1a22", "msg-agent-bg": "#0f2d1f", "msg-tool-bg": "#123324", "msg-tool-border": "#2a5a42",
  "success": "#6fd08c", "success-bg": "#12402a", "warning": "#f4c84a", "warning-bg": "#3b3517",
  "error": "#ff6b6b", "error-bg": "#4a1a22", "error-text": "#ffb3b3", "error-foreground": "#ffffff",
  "info": "#8fd3ff", "info-bg": "#123448", "bg": "#0f2d1f", "surface": "#0f2d1f", "interactive-hover": "#1f4d38", "interactive-active": "#27593f", "accent-primary": "#d32f3f",
  "terminal-canvas": "#08190f", "terminal-ceiling": "#0b2418",
};

const LIGHT_COLORS = ["#ff3b4e", "#ffd54a", "#4ade80", "#4aa8ff", "#ff8a3d"];
const CARD = '[data-testid="composer"] .composer-input-card';

const CSS = `
:root, :root:root, html, body { ${Object.entries(PALETTE).map(([k, v]) => `--kay-color-${k}: ${v} !important;`).join("\n")} color-scheme: dark; }
.diff-code-insert{background:#12402a !important}.diff-code-delete{background:#4a1a22 !important}
.diff-gutter-delete{background:#5a2029 !important}.diff-code-delete .diff-code-edit{background:#7a2a34 !important}
.diff-code-selected,.diff-gutter-selected{background:#1f4d38 !important}
div[data-streamdown=mermaid]{background:#0f2d1f !important}
.bg-\\[\\#eceef0\\],.bg-\\[\\#eef0ed\\]{background-color:#163a29 !important}
.shell-workspace-tab-strip .tab-attention-dot.bg-accent,.shell-workspace-tab-strip [data-tabstrip-group-attention].bg-accent{background-color:#6fd08c !important;color:#08190f !important}
.xmas-snow{position:fixed;inset:0;width:100vw;height:100vh;z-index:2147482999;pointer-events:none}
.xmas-rim{position:fixed;z-index:2147483000;pointer-events:none;display:none}
.xmas-rim i{position:absolute;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:var(--c);opacity:.22;box-shadow:0 0 2px var(--c);transition:opacity .6s ease-out,box-shadow .6s ease-out}
.xmas-rim i.on{opacity:1;box-shadow:0 0 9px 3px var(--c);transition:opacity .04s,box-shadow .04s}
`;

type Rim = { el: HTMLDivElement; w: number; h: number; r: number; bulbs: HTMLElement[]; cursor: number };

function layoutRim(rim: Rim, w: number, h: number, r: number) {
  rim.w = w; rim.h = h; rim.r = r; rim.el.textContent = ""; rim.bulbs = [];
  const pts: [number, number][] = [];
  const run = (len: number, at: (t: number) => [number, number]) => {
    if (len < 24) return;
    const n = Math.max(1, Math.floor(len / 24));
    for (let i = 0; i < n; i++) pts.push(at(r + ((i + 0.5) * len) / n));
  };
  // straight edges only: bulbs follow the border and skip the rounded corners
  run(w - 2 * r, (t) => [t, 0]);
  run(h - 2 * r, (t) => [w, t]);
  run(w - 2 * r, (t) => [w - t, h]);
  run(h - 2 * r, (t) => [0, h - t]);
  pts.forEach(([x, y], i) => {
    const b = document.createElement("i");
    b.style.left = x + "px"; b.style.top = y + "px";
    b.style.setProperty("--c", LIGHT_COLORS[i % LIGHT_COLORS.length]);
    rim.el.appendChild(b); rim.bulbs.push(b);
  });
}

function startRims() {
  const rims = new Map<Element, Rim>();
  const timers = new Set<number>();
  const sync = () => {
    const live = new Set<Element>();
    document.querySelectorAll(CARD).forEach((card) => {
      live.add(card);
      const rect = card.getBoundingClientRect();
      let rim = rims.get(card);
      if (!rim) {
        const el = document.createElement("div"); el.className = "xmas-rim";
        document.body.appendChild(el);
        rim = { el, w: 0, h: 0, r: -1, bulbs: [], cursor: 0 }; rims.set(card, rim);
      }
      const visible = rect.width > 60 && rect.height > 30;
      rim.el.style.display = visible ? "block" : "none";
      if (!visible) return;
      rim.el.style.left = rect.left + "px"; rim.el.style.top = rect.top + "px";
      rim.el.style.width = rect.width + "px"; rim.el.style.height = rect.height + "px";
      const radius = Math.min(parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0, rect.height / 2, rect.width / 2);
      if (Math.abs(rim.w - rect.width) > 2 || Math.abs(rim.h - rect.height) > 2 || Math.abs(rim.r - radius) > 0.5) layoutRim(rim, rect.width, rect.height, radius);
    });
    for (const [card, rim] of rims) if (!live.has(card)) { rim.el.remove(); rims.delete(card); }
  };
  const pulse = (b: HTMLElement | undefined) => {
    if (!b) return;
    b.classList.add("on");
    const t = window.setTimeout(() => { b.classList.remove("on"); timers.delete(t); }, 140);
    timers.add(t);
  };
  const onKey = (e: KeyboardEvent) => {
    if (["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(e.key)) return;
    const card = (e.target as Element | null)?.closest?.(CARD);
    const rim = card ? rims.get(card) : undefined;
    if (!rim || rim.bulbs.length === 0) return;
    const n = rim.bulbs.length;
    rim.cursor = (rim.cursor + 3) % n;           // each key lights the next few bulbs along the rim
    pulse(rim.bulbs[rim.cursor]);
    pulse(rim.bulbs[(rim.cursor + 1) % n]);
    pulse(rim.bulbs[Math.floor(Math.random() * n)]);
  };
  document.addEventListener("keydown", onKey, true);
  const iv = window.setInterval(sync, 250);
  sync();
  return () => { document.removeEventListener("keydown", onKey, true); clearInterval(iv); timers.forEach(clearTimeout); rims.forEach((r) => r.el.remove()); rims.clear(); };
}

function startSnow(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  const reduce = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let w = 0, h = 0, raf = 0;
  const BAND = 130;
  const bandX = () => (Math.random() < 0.5 ? Math.random() * BAND : w - Math.random() * BAND);
  const resize = () => {
    w = window.innerWidth; h = window.innerHeight;
    canvas.width = w * dpr; canvas.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  const flakes = Array.from({ length: 75 }, () => ({ x: bandX(), y: Math.random() * h, r: 1.8 + Math.random() * 2.6, s: 0.2 + Math.random() * 0.45, d: Math.random() * 6.28, p: Math.random() * 6.28 }));
  type Puff = { x: number; y: number; vx: number; vy: number; r: number; life: number };
  const puffs: Puff[] = [];
  let lastEmit = 0;
  const BLOCK = "button,a,input,textarea,select,img,svg,canvas,video,[contenteditable],[role=button],[role=menuitem],[role=tab],[role=textbox]";
  const isBlank = (t: Element | null) => {
    if (!t || t.closest(BLOCK)) return false;
    for (const n of Array.from(t.childNodes)) if (n.nodeType === 3 && (n.textContent || "").trim()) return false;
    return true;
  };
  const onMove = (e: MouseEvent) => {
    const now = performance.now();
    if (now - lastEmit < 32 || puffs.length > 400 || reduce) return;
    if (!isBlank(e.target as Element | null)) return;
    lastEmit = now;
    for (let k = 0; k < 1; k++) puffs.push({ x: e.clientX + (Math.random() - 0.5) * 28, y: e.clientY + (Math.random() - 0.5) * 10, vx: (Math.random() - 0.5) * 0.7, vy: 0.5 + Math.random() * 1.0, r: 1.6 + Math.random() * 2.2, life: 1 });
  };
  document.addEventListener("mousemove", onMove, { passive: true });
  const tick = () => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "rgba(255,255,255,0.42)";
    for (const f of flakes) {
      f.p += 0.01; f.y += f.s; f.x += Math.sin(f.p + f.d) * 0.12;
      if (f.y > h + 6) { f.y = -6; f.x = bandX(); }
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.2832); ctx.fill();
    }
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      p.x += p.vx + Math.sin(p.y * 0.05) * 0.2; p.y += p.vy; p.vy += 0.01; p.life -= 0.007;
      if (p.life <= 0 || p.y > h) { puffs.splice(i, 1); continue; }
      ctx.fillStyle = `rgba(255,255,255,${(0.6 * p.life).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill();
    }
    raf = requestAnimationFrame(tick);
  };
  if (reduce) { ctx.fillStyle = "rgba(255,255,255,0.42)"; for (const f of flakes) { ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.2832); ctx.fill(); } }
  else tick();
  window.addEventListener("resize", resize);
  return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", resize); document.removeEventListener("mousemove", onMove); };
}

export default function activate(_api: unknown) {
  const root = document.documentElement;
  const prevScheme = root.getAttribute("data-color-scheme");
  const forceDark = () => { if (root.getAttribute("data-color-scheme") !== "dark") root.setAttribute("data-color-scheme", "dark"); };
  forceDark();
  const mo = new MutationObserver(forceDark);
  mo.observe(root, { attributes: true, attributeFilter: ["data-color-scheme"] });
  const style = document.createElement("style");
  style.id = "xmas-style"; style.textContent = CSS;
  document.head.appendChild(style);
  const canvas = document.createElement("canvas");
  canvas.className = "xmas-snow";
  document.body.appendChild(canvas);
  const stopSnow = startSnow(canvas);
  const stopRims = startRims();
  return { dispose() { mo.disconnect(); if (prevScheme === null) root.removeAttribute("data-color-scheme"); else root.setAttribute("data-color-scheme", prevScheme); stopSnow(); stopRims(); style.remove(); canvas.remove(); } };
}
