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
import { useBonsaiEndpointInvoker, useBonsaiReferenceOpener, useKayAppNavigation, usePluginEndpoint } from "@bonsai/plugin-ui-sdk";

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

type RefOpener = (uri: string) => void;

/** Opens a mail address (gmail://@account/messages/<id>) inside Bonsai, under the account it came from. */
function useRefOpener(): RefOpener | null {
  let open: ((uri: string) => void | Promise<void>) | null = null;
  try { open = useBonsaiReferenceOpener(); } catch { open = null; }
  return useMemo(() => (open ? (uri: string) => { void open!(uri); } : null), [open]);
}

function Thumb({ card, size }: { card: Card; size: "lg" | "sm" }) {
  const [broken, setBroken] = useState(false);
  const label = (card.store ?? card.carrier ?? "?").trim();
  if (card.imageUrl && !broken) {
    return <div className={`pt-thumb pt-thumb-${size}`}><img src={card.imageUrl} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setBroken(true)} /></div>;
  }
  return <div className={`pt-thumb pt-thumb-${size}`} aria-hidden="true">{label.charAt(0).toUpperCase()}</div>;
}

/** The headline a person scans for: when it gets here, in plain words. */
function headline(c: Card, today: string): string {
  if (c.status === "delivered") return c.deliveredOn ? `Delivered ${dayLabel(c.deliveredOn, today)}` : "Delivered";
  if (!c.expected) return c.status === "ordered" ? "Order placed" : "On its way";
  const when = dayLabel(c.expected, today);
  if (c.expected < today) return `Was due ${when}`;
  if (when === "today" || when === "tomorrow") return `Arrives ${when}`;
  return c.expectedIsLatest ? `Arrives by ${when}` : `Arrives ${when}`;
}

const STATUS_STEP: Record<Status, number> = { ordered: 1, shipped: 2, delayed: 2, out_for_delivery: 3, delivered: 4 };

function Progress({ status }: { status: Status }) {
  const at = STATUS_STEP[status];
  return (
    <div className={`pt-bar${status === "delayed" ? " pt-bar-delayed" : ""}`} role="img" aria-label={`${STATUS_LABEL[status]}, step ${at} of 4`}>
      {[1, 2, 3, 4].map((i) => <span key={i} className={i <= at ? "on" : ""} />)}
    </div>
  );
}

function Actions({ card, open }: { card: Card; open: Opener | null }) {
  const openRef = useRefOpener();
  const latest = card.emails[0];
  // The email opens in Bonsai under its own account; a Gmail web link would land on whichever
  // Google account the browser signed in first. The web link is only the fallback.
  const openEmail = latest && openRef && /^(gmail|outlook):\/\//.test(latest.uri) ? () => openRef(latest.uri)
    : latest?.webLink && open ? () => open(latest.webLink!) : null;
  return (
    <span className="pt-actions-inline">
      {card.trackingUrl && open ? <button type="button" className="pt-link" onClick={() => open(card.trackingUrl!)}>Track</button> : null}
      {openEmail ? <button type="button" className="pt-link" onClick={openEmail}>Email</button> : null}
    </span>
  );
}

function PackageCard({ card, today, open }: { card: Card; today: string; open: Opener | null }) {
  const by = [card.store, card.carrier && card.carrier !== card.store ? card.carrier : null].filter(Boolean).join(" \u00b7 ");
  const late = card.christmas === "late";
  return (
    <article className={`pt-card${late ? " pt-late" : ""}`} data-testid="package-card">
      <div className="pt-card-top">
        <div className="pt-card-text">
          <div className={`pt-headline${late ? " pt-red" : ""}`}>{headline(card, today)}</div>
          <h3 className="pt-item" title={card.item ?? undefined}>{card.item ?? (card.store ? `${card.store} order` : "Order")}</h3>
          {by ? <div className="pt-by">{by}</div> : null}
        </div>
        <Thumb card={card} size="lg" />
      </div>
      <Progress status={card.status} />
      <div className="pt-card-foot">
        <span className="pt-status">
          {late ? <span className="pt-red">Won't make it by Christmas</span> : card.christmas === "at-risk" ? <span className="pt-amber">Delayed: may miss Christmas</span> : <span>{STATUS_LABEL[card.status]}</span>}
          <span className="pt-source">Last update from email, {emailDay(card.lastUpdate.date)}</span>
        </span>
        <Actions card={card} open={open} />
      </div>
    </article>
  );
}

function PastRow({ card, quiet, today, open }: { card: Card; quiet: boolean; today: string; open: Opener | null }) {
  return (
    <li className="pt-row" data-testid="package-card">
      <Thumb card={card} size="sm" />
      <div className="pt-row-text">
        <div className="pt-row-item" title={card.item ?? undefined}>{card.item ?? (card.store ? `${card.store} order` : "Order")}</div>
        <div className="pt-row-sub">{card.store ?? card.carrier ?? ""}</div>
      </div>
      <div className="pt-row-when">{quiet ? `Probably delivered \u00b7 last heard ${emailDay(card.lastUpdate.date)}` : headline(card, today)}</div>
      <Actions card={card} open={open} />
    </li>
  );
}

function PastOrders({ rows, today, open }: { rows: Array<{ c: Card; quiet: boolean }>; today: string; open: Opener | null }) {
  const [shown, setShown] = useState(false);
  if (rows.length === 0) return null;
  return (
    <section className="pt-section" data-testid="delivered">
      <div className="pt-section-head">
        <h2 className="pt-h2">Delivered</h2>
        <button type="button" className="pt-link" aria-expanded={shown} onClick={() => setShown((v) => !v)}>{shown ? "Hide" : `Show ${rows.length}`}</button>
      </div>
      {shown ? <ul className="pt-rows">{rows.map(({ c, quiet }) => <PastRow key={c.id} card={c} quiet={quiet} today={today} open={open} />)}</ul> : null}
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
  const pastOrders = board ? [...board.delivered.map((c) => ({ c, quiet: false })), ...board.quiet.map((c) => ({ c, quiet: true }))]
    .sort((a, b) => (b.c.deliveredOn ?? b.c.lastUpdate.date).localeCompare(a.c.deliveredOn ?? a.c.lastUpdate.date)) : [];
  const onTheWay = board ? board.coming.length + board.late.length : 0;
  const daysToXmas = Math.round((new Date(`${today.slice(0, 4)}-12-25T12:00:00Z`).getTime() - new Date(`${today}T12:00:00Z`).getTime()) / 86_400_000);
  const visibleAccountErrors = (board?.accounts ?? []).filter((a) => !a.ok && !a.quiet);

  return (
    <div className="pt-root">
      <style>{CSS}</style>
      <header className="pt-head">
        <div>
          <h1 className="pt-title">Packages</h1>
          <div className="pt-muted" data-testid="updated">
            {busy ? "Reading your shipping emails\u2026" : board ? `Updated ${localYmd(board.generatedAt) === localYmd(new Date().toISOString()) ? "today" : emailDay(board.generatedAt)} at ${timeLabel(board.generatedAt)} from your shipping emails` : " "}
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
          <section className="pt-hero" data-testid="summary">
            <div>
              <div className="pt-hero-big">{onTheWay === 0 ? "Nothing on the way" : onTheWay === 1 ? "1 package on the way" : `${onTheWay} packages on the way`}</div>
              {board.late.length === 0 && inSeason && board.coming.length > 0 ? (
                <div className="pt-hero-sub" data-testid="xmas-ok">Everything on its way is due by Christmas Eve{board.counts.atRisk ? `, except ${board.counts.atRisk} delayed` : ""}.</div>
              ) : board.late.length > 0 ? (
                <div className="pt-hero-sub pt-red">{board.late.length === 1 ? "1 package won't make it by Christmas" : `${board.late.length} packages won't make it by Christmas`}</div>
              ) : (
                <div className="pt-hero-sub">New orders show up here after their confirmation or shipping email.</div>
              )}
            </div>
            {inSeason ? (
              <div className="pt-countdown" data-testid="countdown" aria-label={`${daysToXmas} days to Christmas`}>
                <span className="pt-countdown-n">{daysToXmas}</span>
                <span className="pt-countdown-l">{daysToXmas === 1 ? "day" : "days"} to<br />Christmas</span>
              </div>
            ) : null}
          </section>

          {board.late.length > 0 ? (
            <section className="pt-section" data-testid="late">
              <h2 className="pt-h2 pt-red">After Christmas</h2>
              <p className="pt-muted pt-section-hint">Expected after Dec 24, going by the latest email from the store or carrier.</p>
              <div className="pt-grid">{board.late.map((c) => <PackageCard key={c.id} card={c} today={today} open={open} />)}</div>
            </section>
          ) : null}

          {board.coming.length > 0 ? (
            <section className="pt-section" data-testid="coming">
              <h2 className="pt-h2">On the way</h2>
              <div className="pt-grid">{board.coming.map((c) => <PackageCard key={c.id} card={c} today={today} open={open} />)}</div>
            </section>
          ) : null}

          <PastOrders rows={pastOrders} today={today} open={open} />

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
.pt-root { width: 100%; height: 100%; box-sizing: border-box; overflow-y: auto; padding: 40px 40px 56px; font: 13px/1.45 var(--kay-font-sans, -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", system-ui, sans-serif); color: var(--kay-color-text-primary, #111118); background: var(--kay-color-bg-base, #fbf8f6); -webkit-font-smoothing: antialiased; font-feature-settings: "tnum" 1, "cv11" 1; }
.pt-root *, .pt-root *::before, .pt-root *::after { box-sizing: border-box; }
.pt-root > * { max-width: 920px; margin-left: auto; margin-right: auto; }
.pt-muted { color: var(--kay-color-text-muted, #6b7280); }
.pt-red { color: #c5221f !important; }
.pt-amber { color: #b26a00; }
.pt-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; margin-bottom: 24px; }
.pt-title { font-size: 24px; line-height: 1.2; font-weight: 650; margin: 0 0 4px; letter-spacing: -.015em; }
.pt-actions { display: flex; gap: 8px; }
.pt-btn { display: inline-flex; align-items: center; height: 30px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--kay-color-border, rgba(17,17,24,.12)); background: var(--kay-color-bg-surface, #fff); color: var(--kay-color-text-primary, #111118); font: inherit; font-weight: 500; cursor: pointer; }
.pt-btn:hover { background: var(--kay-color-interactive-hover, rgba(17,17,24,.04)); }
.pt-btn:disabled { opacity: .55; cursor: default; }
.pt-btn.pt-primary { background: var(--kay-color-text-primary, #111118); border-color: transparent; color: var(--kay-color-bg-base, #fff); }
.pt-btn.pt-primary:hover { opacity: .88; background: var(--kay-color-text-primary, #111118); }
.pt-btn:focus-visible, .pt-link:focus-visible { outline: 2px solid var(--kay-color-border-focus, #974231); outline-offset: 2px; border-radius: 6px; }

.pt-hero { position: relative; overflow: hidden; display: flex; justify-content: space-between; align-items: center; gap: 24px; padding: 26px 28px; margin-bottom: 36px; border-radius: 18px; background: var(--kay-color-bg-surface, #fff); border: 1px solid var(--kay-color-border, rgba(17,17,24,.08)); }
.pt-hero::after { content: ""; position: absolute; inset: 0; pointer-events: none; background: radial-gradient(420px 160px at 100% 0%, rgba(197,34,31,.10), transparent 70%), radial-gradient(360px 160px at 85% 100%, rgba(30,122,60,.08), transparent 70%); }
.pt-hero > * { position: relative; z-index: 1; }
.pt-hero-big { font-size: 28px; line-height: 1.15; font-weight: 650; letter-spacing: -.02em; }
.pt-hero-sub { margin-top: 6px; font-size: 14px; color: var(--kay-color-text-secondary, #4b5563); }
.pt-countdown { display: flex; align-items: center; gap: 10px; flex: none; }
.pt-countdown-n { font-size: 44px; line-height: 1; font-weight: 700; letter-spacing: -.04em; color: #c5221f; }
.pt-countdown-l { font-size: 12px; line-height: 1.25; color: var(--kay-color-text-secondary, #4b5563); font-weight: 500; }

.pt-section { margin-bottom: 36px; }
.pt-section-head { display: flex; align-items: baseline; justify-content: space-between; }
.pt-h2 { margin: 0 0 14px; font-size: 13px; font-weight: 600; letter-spacing: .02em; color: var(--kay-color-text-secondary, #4b5563); }
.pt-section-hint { margin: -8px 0 14px; }
.pt-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 12px; }

.pt-card { display: flex; flex-direction: column; gap: 16px; padding: 18px 18px 14px; border-radius: 16px; background: var(--kay-color-bg-surface, #fff); border: 1px solid var(--kay-color-border, rgba(17,17,24,.08)); transition: border-color .15s ease; }
.pt-card:hover { border-color: var(--kay-color-border-strong, rgba(17,17,24,.2)); }
.pt-card-top { display: flex; justify-content: space-between; gap: 14px; }
.pt-card-text { min-width: 0; }
.pt-headline { font-size: 18px; line-height: 1.25; font-weight: 650; letter-spacing: -.01em; margin-bottom: 6px; }
.pt-item { margin: 0; font-size: 13.5px; font-weight: 500; line-height: 1.35; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.pt-by { margin-top: 2px; color: var(--kay-color-text-muted, #6b7280); }
.pt-thumb { flex: none; display: grid; place-items: center; overflow: hidden; background: var(--kay-color-bg-subtle, rgba(17,17,24,.05)); color: var(--kay-color-text-secondary, #4b5563); font-weight: 600; }
.pt-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.pt-thumb-lg { width: 44px; height: 44px; border-radius: 12px; font-size: 16px; }
.pt-thumb-sm { width: 32px; height: 32px; border-radius: 9px; font-size: 13px; }

.pt-bar { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
.pt-bar span { height: 4px; border-radius: 2px; background: var(--kay-color-bg-subtle, rgba(17,17,24,.08)); }
.pt-bar span.on { background: #2b9a52; }
.pt-bar-delayed span.on { background: #d18a00; }
.pt-late .pt-bar span.on { background: #c5221f; }
.pt-card-foot { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
.pt-status { min-width: 0; display: flex; flex-direction: column; gap: 1px; font-weight: 500; font-size: 12.5px; }
.pt-source { white-space: nowrap; font-weight: 400; font-size: 12px; color: var(--kay-color-text-muted, #6b7280); }
.pt-actions-inline { display: flex; gap: 14px; flex: none; }
.pt-link { padding: 0; border: 0; background: none; font: inherit; font-weight: 500; color: var(--kay-color-text-muted, #6b7280); cursor: pointer; transition: color .12s; }
.pt-link:hover { color: var(--kay-color-text-primary, #111118); }

.pt-rows { list-style: none; margin: 0; padding: 0; }
.pt-row { display: grid; grid-template-columns: 32px minmax(0, 1fr) auto auto; align-items: center; gap: 12px; padding: 8px 10px; margin: 0 -10px; border-radius: 10px; }
.pt-row:hover { background: var(--kay-color-interactive-hover, rgba(17,17,24,.04)); }
.pt-row-item { font-weight: 500; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.pt-row-sub { font-size: 12px; color: var(--kay-color-text-muted, #6b7280); }
.pt-row-when { color: var(--kay-color-text-secondary, #4b5563); white-space: nowrap; }
.pt-row .pt-actions-inline { opacity: 0; transition: opacity .12s; min-width: 80px; justify-content: flex-end; }
.pt-row:hover .pt-actions-inline, .pt-row:focus-within .pt-actions-inline { opacity: 1; }

.pt-empty { padding: 32px; text-align: center; color: var(--kay-color-text-secondary, #4b5563); }
.pt-empty h2 { font-size: 16px; color: var(--kay-color-text-primary, #111118); }
.pt-error { margin: 0 0 16px; padding: 10px 14px; border-radius: 10px; background: rgba(197,34,31,.08); color: #c5221f; }
.pt-foot { padding-top: 16px; border-top: 1px solid var(--kay-color-border, rgba(17,17,24,.08)); color: var(--kay-color-text-muted, #6b7280); font-size: 12px; }
.pt-foot-err { margin-top: 6px; color: #c5221f; }
.pt-accounts { margin: 0 0 20px; padding: 14px 16px; border-radius: 14px; background: var(--kay-color-bg-surface, #fff); border: 1px solid var(--kay-color-border, rgba(17,17,24,.08)); }
.pt-accounts p { margin: 0 0 8px; }
.pt-acc-list { list-style: none; margin: 0 0 8px; padding: 0; }
.pt-acc-list li { display: flex; justify-content: space-between; padding: 4px 0; }
.pt-acc-form { display: flex; gap: 8px; }
.pt-input { flex: 1; height: 30px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--kay-color-border-strong, rgba(17,17,24,.2)); font: inherit; background: var(--kay-color-bg-surface, #fff); color: inherit; }
@media (prefers-reduced-motion: reduce) { .pt-card, .pt-link, .pt-row .pt-actions-inline { transition: none; } }
@media (max-width: 640px) { .pt-root { padding: 24px 16px 40px; } .pt-head { flex-direction: column; align-items: flex-start; } .pt-hero { flex-direction: column; align-items: flex-start; } }
`;
