/**
 * Package tracker - the Packages page: a hosted app (`apps[]`, kay.react-app.v1) the rail opens.
 *
 * Layout, top to bottom:
 *   1. Header: title, when the board was built, Refresh, and the accounts control.
 *   2. Christmas: a red section for everything not expected by Dec 24, or one calm line saying
 *      everything on its way is due in time (only from Nov 1 to Dec 24).
 *   3. On the way: one card per order, soonest first.
 *   4. Folded: "No news lately" (never got a delivered email) and "Delivered".
 *   5. Footer: what was read, from which accounts, and that it is read-only.
 *
 * Every status says where it came from: "Last update from email, <date>". The page never fetches
 * anything itself; it only calls this plugin's endpoints. Links (tracking, the email) open only
 * when the person clicks them, in their browser (navigation.open-external, target "external").
 *
 * Imports only `react` and `@bonsai/plugin-ui-sdk`; plain CSS on Bonsai theme tokens with
 * light fallbacks.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useBonsaiEndpointInvoker, useKayAppNavigation, usePluginEndpoint } from "@bonsai/plugin-ui-sdk";

type Status = "ordered" | "shipped" | "out_for_delivery" | "delivered" | "delayed";
type Flag = "late" | "at-risk" | "ok" | "unknown" | null;
interface Card {
  id: string; item: string | null; store: string | null; carrier: string | null; status: Status;
  lastUpdate: { date: string; subject: string }; expected: string | null; expectedIsLatest: boolean; deliveredOn: string | null;
  orderNumber: string | null; trackingNumbers: string[]; trackingUrl: string | null; imageUrl: string | null;
  emails: Array<{ uri: string; webLink: string | null; date: string; subject: string; status: Status }>;
  christmas: Flag; quietDays: number;
}
interface Board {
  generatedAt: string; today: string; late: Card[]; coming: Card[]; quiet: Card[]; delivered: Card[];
  counts: { emailsRead: number; packageEmails: number; packages: number; late: number; atRisk: number; delivered: number; quiet: number; coming: number };
  accounts: Array<{ account: string; ok: boolean; message?: string; emails: number; quiet?: boolean }>;
}
interface Answer {
  state: "ready" | "never-run" | "no-mail-access"; board: Board | null; refreshing: boolean; lastError: string | null;
  settings: { extraAccounts: string[] };
}

const STATUS_LABEL: Record<Status, string> = {
  ordered: "Ordered", shipped: "On the way", out_for_delivery: "Out for delivery", delivered: "Delivered", delayed: "Delayed",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function dayLabel(iso: string, today?: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  if (today) {
    const diff = Math.round((d.getTime() - new Date(`${today}T12:00:00Z`).getTime()) / 86_400_000);
    if (diff === 0) return "today";
    if (diff === 1) return "tomorrow";
    if (diff === -1) return "yesterday";
  }
  return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

function timeLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** The local calendar day of a timestamp, as YYYY-MM-DD (generatedAt is UTC; "today" is local). */
function localYmd(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function emailDay(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

function arrivalLine(c: Card, today: string): string {
  if (c.status === "delivered") return c.deliveredOn ? `Delivered ${dayLabel(c.deliveredOn, today)}` : "Delivered";
  if (!c.expected) return "No arrival date in the emails yet";
  const when = dayLabel(c.expected, today);
  if (c.expected < today) return `Was due ${when}`;
  return c.expectedIsLatest ? `Arriving by ${when}` : `Arriving ${when}`;
}

const TILE_COLORS = ["#7c3a2d", "#2f5d50", "#3b4a7a", "#7a5a1f", "#5b3a6e", "#2d5f7c", "#6e3a4a"];
function tileColor(key: string): string {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TILE_COLORS[h % TILE_COLORS.length]!;
}

type Opener = (url: string) => void;
interface Nav { readonly openUrl?: (url: string, target?: "external") => unknown; readonly openExternal?: (url: string) => unknown }

function useOpener(): Opener | null {
  let nav: Nav | null = null;
  try { nav = useKayAppNavigation() as unknown as Nav; } catch { nav = null; }
  return useMemo(() => {
    if (!nav) return null;
    if (typeof nav.openUrl === "function") return (url: string) => { void nav!.openUrl!(url, "external"); };
    if (typeof nav.openExternal === "function") return (url: string) => { void nav!.openExternal!(url); };
    return null;
  }, [nav]);
}

function Thumb({ card }: { card: Card }) {
  const [broken, setBroken] = useState(false);
  const label = (card.store ?? card.carrier ?? "?").trim();
  if (card.imageUrl && !broken) {
    return <div className="pt-thumb"><img src={card.imageUrl} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setBroken(true)} /></div>;
  }
  return <div className="pt-thumb pt-thumb-tile" style={{ background: tileColor(label) }} aria-hidden="true">{label.charAt(0).toUpperCase()}</div>;
}

function PackageCard({ card, today, open }: { card: Card; today: string; open: Opener | null }) {
  const latest = card.emails[0];
  const by = [card.store, card.carrier && card.carrier !== card.store ? `via ${card.carrier}` : null].filter(Boolean).join(", ");
  return (
    <article className={`pt-card pt-${card.status}${card.christmas === "late" ? " pt-late" : ""}`} data-testid="package-card">
      <Thumb card={card} />
      <div className="pt-body">
        <div className="pt-row1">
          <h3 className="pt-item" title={card.item ?? undefined}>{card.item ?? (card.store ? `${card.store} order` : "Order")}</h3>
          <span className={`pt-pill pt-pill-${card.status}`}>{STATUS_LABEL[card.status]}</span>
        </div>
        {by ? <div className="pt-by">{by}</div> : null}
        <div className="pt-when">{arrivalLine(card, today)}</div>
        {card.christmas === "late" ? <div className="pt-xmas-flag">Won't make it by Christmas</div> : null}
        {card.christmas === "at-risk" ? <div className="pt-xmas-risk">Delayed: may miss Christmas</div> : null}
        <div className="pt-source">Last update from email, {emailDay(card.lastUpdate.date)}{card.emails.length > 1 ? ` (${card.emails.length} emails)` : ""}</div>
        <div className="pt-links">
          {card.trackingUrl && open ? <button type="button" className="pt-link" onClick={() => open(card.trackingUrl!)}>Track</button> : null}
          {latest?.webLink && open ? <button type="button" className="pt-link" onClick={() => open(latest.webLink!)}>Open email</button> : null}
        </div>
      </div>
    </article>
  );
}

function Fold({ title, hint, cards, today, open, testId }: { title: string; hint?: string; cards: Card[]; today: string; open: Opener | null; testId: string }) {
  const [openFold, setOpenFold] = useState(false);
  if (cards.length === 0) return null;
  return (
    <section className="pt-fold" data-testid={testId}>
      <button type="button" className="pt-fold-head" aria-expanded={openFold} onClick={() => setOpenFold((v) => !v)}>
        <span className="pt-chev" aria-hidden="true">{openFold ? "\u25BE" : "\u25B8"}</span>
        <span className="pt-fold-title">{title}</span>
        <span className="pt-count">{cards.length}</span>
      </button>
      {openFold ? (
        <>
          {hint ? <p className="pt-muted pt-fold-hint">{hint}</p> : null}
          <div className="pt-grid">{cards.map((c) => <PackageCard key={c.id} card={c} today={today} open={open} />)}</div>
        </>
      ) : null}
    </section>
  );
}

function Accounts({ answer, onSave, saving }: { answer: Answer; onSave: (list: string[]) => void; saving: boolean }) {
  const [draft, setDraft] = useState("");
  const list = answer.settings.extraAccounts;
  return (
    <div className="pt-accounts" data-testid="accounts-panel">
      <p className="pt-muted">Package tracker reads your default Gmail and Outlook accounts. Add another connected mail account by its address:</p>
      <ul className="pt-acc-list">
        {list.map((a) => (
          <li key={a}><span>{a}</span><button type="button" className="pt-link" disabled={saving} onClick={() => onSave(list.filter((x) => x !== a))}>Remove</button></li>
        ))}
      </ul>
      <form className="pt-acc-form" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { onSave([...list, draft.trim()]); setDraft(""); } }}>
        <input className="pt-input" type="email" placeholder="you@example.com" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Mail account to add" />
        <button className="pt-btn" type="submit" disabled={saving || !draft.trim()}>Add</button>
      </form>
    </div>
  );
}

export function PackageTrackerApp() {
  const [nonce, setNonce] = useState("0");
  const { data, loading, error } = usePluginEndpoint("board", { nonce }) as { data?: Answer; loading: boolean; error?: Error };
  const invoke = useBonsaiEndpointInvoker() as unknown as (id: string, payload: unknown) => Promise<Answer>;
  const open = useOpener();
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showAccounts, setShowAccounts] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [override, setOverride] = useState<Answer | null>(null);
  const answer = override ?? data ?? null;

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setActionError(null);
    try {
      const next = await invoke("refresh", {});
      setOverride(next);
      setNonce(String(Date.now()));
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setRefreshing(false);
    }
  }, [invoke]);

  const save = useCallback(async (list: string[]) => {
    setSaving(true);
    try { setOverride(await invoke("settings", { extraAccounts: list })); } catch (e) { setActionError(e instanceof Error ? e.message : String(e)); } finally { setSaving(false); }
  }, [invoke]);

  // First open: nothing saved yet, so read the mail now instead of showing an empty page.
  const neverRun = answer?.state === "never-run";
  useEffect(() => { if (neverRun && !refreshing) void refresh(); }, [neverRun]); // eslint-disable-line react-hooks/exhaustive-deps

  const busy = refreshing || answer?.refreshing === true;
  const board = answer?.board ?? null;
  const today = board?.today ?? localYmd(new Date().toISOString());
  const inSeason = today >= `${today.slice(0, 4)}-11-01` && today <= `${today.slice(0, 4)}-12-24`;
  const visibleAccountErrors = (board?.accounts ?? []).filter((a) => !a.ok && !a.quiet);

  return (
    <div className="pt-root">
      <style>{CSS}</style>
      <header className="pt-head">
        <div>
          <h1 className="pt-title">Packages</h1>
          <div className="pt-muted" data-testid="updated">
            {busy ? "Reading your shipping emails\u2026" : board ? `From your shipping emails, updated ${localYmd(board.generatedAt) === localYmd(new Date().toISOString()) ? "today" : emailDay(board.generatedAt)} at ${timeLabel(board.generatedAt)}` : " "}
          </div>
        </div>
        <div className="pt-actions">
          <button type="button" className="pt-btn" onClick={() => setShowAccounts((v) => !v)} aria-expanded={showAccounts}>Accounts</button>
          <button type="button" className="pt-btn pt-primary" onClick={() => void refresh()} disabled={busy} data-testid="refresh">{busy ? "Refreshing\u2026" : "Refresh"}</button>
        </div>
      </header>

      {showAccounts && answer ? <Accounts answer={answer} onSave={(l) => void save(l)} saving={saving} /> : null}
      {actionError || answer?.lastError ? <div className="pt-error" role="alert">Could not refresh: {actionError ?? answer?.lastError}</div> : null}
      {error && !answer ? <div className="pt-error" role="alert">Package tracker could not load: {error.message}</div> : null}
      {loading && !answer ? <div className="pt-empty">Loading…</div> : null}

      {answer?.state === "no-mail-access" ? (
        <div className="pt-empty" data-testid="no-access">
          <h2>Package tracker can't read your mail yet</h2>
          <p>Connect Gmail or Outlook in Bonsai, and allow Package tracker to read mail in Apps &amp; Skills, then press Refresh.</p>
          <ul>{(board?.accounts ?? []).map((a) => <li key={a.account}>{a.account}: {a.message ?? "not read"}</li>)}</ul>
        </div>
      ) : null}

      {board && answer?.state === "ready" ? (
        <>
          {board.late.length > 0 ? (
            <section className="pt-xmas" data-testid="late">
              <h2 className="pt-xmas-title">{board.late.length === 1 ? "1 package won't make it by Christmas" : `${board.late.length} packages won't make it by Christmas`}</h2>
              <p className="pt-xmas-sub">Expected after Dec 24, going by the latest email from the store or carrier.</p>
              <div className="pt-grid">{board.late.map((c) => <PackageCard key={c.id} card={c} today={today} open={open} />)}</div>
            </section>
          ) : inSeason && board.coming.length > 0 ? (
            <div className="pt-xmas-ok" data-testid="xmas-ok">Everything on its way is due by Christmas Eve{board.counts.atRisk ? `, except ${board.counts.atRisk} delayed` : ""}.</div>
          ) : null}

          <section data-testid="coming">
            <h2 className="pt-h2">On the way <span className="pt-count">{board.coming.length}</span></h2>
            {board.coming.length === 0 ? (
              <p className="pt-muted pt-none">Nothing on the way right now. New orders show up here after their confirmation or shipping email.</p>
            ) : (
              <div className="pt-grid">{board.coming.map((c) => <PackageCard key={c.id} card={c} today={today} open={open} />)}</div>
            )}
          </section>

          <Fold testId="quiet" title="No news lately" hint="These never got a delivered email, and their last update is old. They have most likely arrived." cards={board.quiet} today={today} open={open} />
          <Fold testId="delivered" title="Delivered" cards={board.delivered} today={today} open={open} />

          <footer className="pt-foot" data-testid="footer">
            Read {board.counts.emailsRead} shipping emails from the last 30 days
            {board.accounts.filter((a) => a.ok).length ? ` in ${board.accounts.filter((a) => a.ok).map((a) => a.account).join(" and ")}` : ""}.
            {" "}Read-only: Package tracker never sends, archives or replies, and never visits store or carrier sites.
            {visibleAccountErrors.length ? <div className="pt-foot-err">{visibleAccountErrors.map((a) => `${a.account}: ${a.message ?? "not read"}`).join(" ")}</div> : null}
          </footer>
        </>
      ) : null}
    </div>
  );
}

const CSS = `
.pt-root { width: 100%; height: 100%; box-sizing: border-box; overflow-y: auto; padding: 28px 32px 40px; font: 13px/1.45 var(--kay-font-sans, -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", system-ui, sans-serif); color: var(--kay-color-text-primary, #111118); background: transparent; -webkit-font-smoothing: antialiased; }
.pt-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 20px; }
.pt-title { font-size: 22px; line-height: 1.2; font-weight: 650; margin: 0 0 4px; letter-spacing: -.01em; }
.pt-muted { color: var(--kay-color-text-muted, #565d69); }
.pt-actions { display: flex; gap: 8px; }
.pt-btn { display: inline-flex; align-items: center; height: 32px; padding: 0 12px; border-radius: var(--kay-radius-sm, 8px); border: 1px solid var(--kay-color-border-strong, rgba(17,17,24,.22)); background: var(--kay-color-bg-surface, #fff); color: var(--kay-color-text-primary, #111118); font: inherit; font-weight: 500; cursor: pointer; }
.pt-btn:hover { background: var(--kay-color-bg-subtle, #f3ebe8); }
.pt-btn:disabled { opacity: .6; cursor: default; }
.pt-btn.pt-primary { background: var(--kay-color-accent, #974231); border-color: var(--kay-color-accent, #974231); color: var(--kay-color-accent-text, #fff); }
.pt-btn:focus-visible, .pt-link:focus-visible, .pt-fold-head:focus-visible { outline: 2px solid var(--kay-color-accent, #974231); outline-offset: 2px; }
.pt-h2 { font-size: 14px; font-weight: 600; margin: 22px 0 10px; display: flex; align-items: center; gap: 8px; }
.pt-count { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; background: var(--kay-color-bg-subtle, #f3ebe8); color: var(--kay-color-text-secondary, #4b5563); font-size: 11.5px; font-weight: 600; }
.pt-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; }
.pt-card { display: grid; grid-template-columns: 64px minmax(0, 1fr); gap: 14px; padding: 14px; background: var(--kay-color-bg-surface, #fff); border: 1px solid var(--kay-color-border, rgba(17,17,24,.12)); border-radius: var(--kay-radius-md, 12px); box-shadow: 0 1px 2px rgba(17,17,24,.04); }
.pt-card.pt-late { border-color: #d93025; box-shadow: 0 0 0 1px #d93025 inset; }
.pt-thumb { width: 64px; height: 64px; border-radius: 10px; overflow: hidden; background: var(--kay-color-bg-subtle, #f3ebe8); }
.pt-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.pt-thumb-tile { display: grid; place-items: center; color: #fff; font-size: 24px; font-weight: 650; }
.pt-body { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.pt-row1 { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.pt-item { margin: 0; font-size: 14px; font-weight: 600; line-height: 1.3; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.pt-by { color: var(--kay-color-text-secondary, #4b5563); }
.pt-when { font-weight: 500; margin-top: 2px; }
.pt-source { color: var(--kay-color-text-muted, #565d69); font-size: 12px; }
.pt-pill { flex: none; display: inline-flex; align-items: center; height: 20px; padding: 0 8px; border-radius: 999px; font-size: 11.5px; font-weight: 600; white-space: nowrap; background: #e8eef9; color: #234a8a; }
.pt-pill-out_for_delivery { background: #e6f4ea; color: #1e6b35; }
.pt-pill-delivered { background: var(--kay-color-bg-subtle, #f0ece9); color: var(--kay-color-text-secondary, #4b5563); }
.pt-pill-delayed { background: #fdf0d5; color: #8a5a00; }
.pt-pill-ordered { background: #efe9f7; color: #5a3d8a; }
.pt-xmas { margin: 6px 0 8px; padding: 16px; border-radius: 14px; background: #fdecea; border: 1px solid #f4b4ad; }
.pt-xmas-title { margin: 0; font-size: 16px; color: #b3261e; font-weight: 700; }
.pt-xmas-sub { margin: 2px 0 12px; color: #8c1d18; }
.pt-xmas-flag { align-self: flex-start; margin-top: 3px; padding: 2px 8px; border-radius: 6px; background: #d93025; color: #fff; font-weight: 600; font-size: 12px; }
.pt-xmas-risk { align-self: flex-start; margin-top: 3px; padding: 2px 8px; border-radius: 6px; background: #fdf0d5; color: #8a5a00; font-weight: 600; font-size: 12px; }
.pt-xmas-ok { margin: 4px 0 6px; padding: 10px 14px; border-radius: 10px; background: #e6f4ea; color: #1e6b35; font-weight: 500; }
.pt-links { display: flex; gap: 14px; margin-top: 4px; }
.pt-link { padding: 0; border: 0; background: none; color: var(--kay-color-accent, #974231); font: inherit; font-weight: 500; cursor: pointer; }
.pt-link:hover { text-decoration: underline; }
.pt-fold { margin-top: 18px; }
.pt-fold-head { display: flex; align-items: center; gap: 8px; padding: 6px 0; border: 0; background: none; font: inherit; font-size: 14px; font-weight: 600; color: var(--kay-color-text-primary, #111118); cursor: pointer; }
.pt-fold-hint { margin: 0 0 10px; }
.pt-chev { width: 12px; color: var(--kay-color-text-muted, #565d69); }
.pt-none { margin: 0; }
.pt-empty { padding: 32px; text-align: center; color: var(--kay-color-text-secondary, #4b5563); }
.pt-empty h2 { font-size: 16px; color: var(--kay-color-text-primary, #111118); }
.pt-error { margin: 0 0 12px; padding: 10px 14px; border-radius: 10px; background: #fdecea; color: #8c1d18; }
.pt-foot { margin-top: 28px; padding-top: 14px; border-top: 1px solid var(--kay-color-border, rgba(17,17,24,.12)); color: var(--kay-color-text-muted, #565d69); font-size: 12px; }
.pt-foot-err { margin-top: 6px; color: #8c1d18; }
.pt-accounts { margin: 0 0 16px; padding: 14px 16px; border-radius: 12px; background: var(--kay-color-bg-surface, #fff); border: 1px solid var(--kay-color-border, rgba(17,17,24,.12)); }
.pt-accounts p { margin: 0 0 8px; }
.pt-acc-list { list-style: none; margin: 0 0 8px; padding: 0; }
.pt-acc-list li { display: flex; justify-content: space-between; padding: 4px 0; }
.pt-acc-form { display: flex; gap: 8px; }
.pt-input { flex: 1; height: 32px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--kay-color-border-strong, rgba(17,17,24,.22)); font: inherit; background: var(--kay-color-bg-surface, #fff); color: inherit; }
`;
