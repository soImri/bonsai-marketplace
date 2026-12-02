/**
 * Package tracker: the only code that touches mail.
 *
 * READ-ONLY BY CONSTRUCTION: the port this module receives has exactly two methods, `search` and
 * `read`. It cannot send, archive, label, reply or delete, because it is never handed a verb that
 * could. `kay-app.ts` builds that port over `app.uri` (grants: uri.call {gmail|outlook, search|read}).
 *
 * Mail sources: the default Gmail account, the default Outlook account, and any extra accounts
 * the person added on the page (an email address or a Bonsai account id). A source that is not
 * connected is reported on the board, never treated as "no packages".
 */
import { extract, type Extracted, type MailMessage } from "./extract.ts";

export interface MailPort {
  search(uri: string, query: string, limit: number, cursor?: string): Promise<{ items: Array<{ uri: string; title?: string; summary?: string }>; nextCursor?: string }>;
  read(uri: string): Promise<{ content: string }>;
}

export interface Source {
  provider: "gmail" | "outlook";
  /** "" for the default account, else an account id or email address. */
  account: string;
  /** A default source the person never asked for: if it is not connected, say nothing. */
  optional?: boolean;
}

export interface ScanResult {
  facts: Extracted[];
  emailsRead: number;
  accounts: Array<{ account: string; ok: boolean; message?: string; emails: number; quiet?: boolean }>;
}

export const LOOKBACK_DAYS = 30;
const MAX_EMAILS_PER_SOURCE = 120;
const PAGE = 50;

/** Gmail search: shipping words in the subject, not promotions, not from me, last N days. */
export function gmailQuery(days = LOOKBACK_DAYS): string {
  return [
    `newer_than:${days}d`,
    "-category:promotions",
    "-from:me",
    "-in:chats",
    'subject:(shipped OR "out for delivery" OR delivered OR "on its way" OR "on the way" OR "order confirmed" OR "order confirmation" OR "your order" OR delivery OR tracking OR arriving OR arrives OR delayed OR shipment OR package OR dispatched OR "in transit")',
  ].join(" ");
}

/** Outlook ($search, KQL): the same words, bounded by received date. */
export function outlookQuery(today: string, days = LOOKBACK_DAYS): string {
  const since = new Date(Date.parse(`${today}T12:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
  return `(subject:shipped OR subject:delivered OR subject:"out for delivery" OR subject:"on its way" OR subject:"on the way" OR subject:"your order" OR subject:delivery OR subject:tracking OR subject:arriving OR subject:delayed OR subject:shipment OR subject:package) AND received>=${since}`;
}

export function sourceBase(s: Source): string {
  const at = s.account ? `@${s.account}/` : "";
  return s.provider === "gmail" ? `gmail://${at}` : `outlook://${at}search`;
}

export function sourceLabel(s: Source): string {
  return `${s.provider === "gmail" ? "Gmail" : "Outlook"}${s.account ? ` (${s.account})` : " (default account)"}`;
}

/**
 * Parse a message read into the extractor's shape. Bonsai's mail modules render a header block:
 *   # Subject
 *   From: Name <address>
 *   To: ...
 *   <date line>, <labels>
 *   Message <id>, Thread <id>, <web link>
 * Unknown shapes fall back to the search hit's title and summary.
 */
export function parseMessage(uri: string, content: string, hit?: { title?: string; summary?: string }): MailMessage {
  const text = content.replace(/\r/g, "");
  const lines = text.split("\n");
  const subject = /^#\s+(.+)$/.exec(lines[0] ?? "")?.[1] ?? /^subject:\s*(.+)$/im.exec(text)?.[1] ?? hit?.title ?? "";
  const fromLine = /^from:\s*(.+)$/im.exec(text.slice(0, 2000))?.[1] ?? "";
  const fromAddress = /<([^>]+@[^>]+)>/.exec(fromLine)?.[1] ?? /([\w.+-]+@[\w.-]+)/.exec(fromLine)?.[1] ?? "";
  const fromName = fromLine.replace(/<[^>]*>/, "").replace(/["']/g, "").trim() || fromAddress;
  // The first line after From/To that parses as a date.
  let date: string | null = null;
  // RFC-2822-ish: "Wed, 4 Nov 2026 18:55 +0000" or "01 Dec 2026 17:09 -0000", on its own header line
  // or after Date:/Sent:/Received:. Header lines such as To: or Cc: are never parsed as dates.
  const RFC = /^(?:(?:date|sent|received):\s*)?(?:[A-Z][a-z]{2},\s+)?(\d{1,2}\s+[A-Z][a-z]{2}\s+\d{4}\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:[+-]\d{4}|GMT|UTC|Z))?)/i;
  for (const line of lines.slice(1, 12)) {
    const m = RFC.exec(line.trim());
    if (!m) continue;
    const parsed = Date.parse(m[1]!);
    if (parsed) { date = new Date(parsed).toISOString(); break; }
  }
  if (!date) {
    const labelled = /^(?:date|sent|received):\s*(.+)$/im.exec(text.slice(0, 2000))?.[1];
    const parsed = labelled ? Date.parse(labelled.replace(/\s*\([A-Z]+\).*$/, "")) : NaN;
    if (parsed) date = new Date(parsed).toISOString();
  }
  const webLink = /https:\/\/mail\.google\.com\/mail\/[^\s,)]+/.exec(text.slice(0, 2000))?.[0] ?? /https:\/\/outlook\.(?:office|live)\.com\/[^\s,)]+/.exec(text.slice(0, 2000))?.[0] ?? null;
  // Body: everything after the first blank line that follows the header block.
  const blank = lines.findIndex((l, i) => i > 0 && l.trim() === "");
  const body = blank > 0 ? lines.slice(blank + 1).join("\n") : text;
  return { uri, webLink, subject: subject.trim(), fromName, fromAddress, date: date ?? new Date(0).toISOString(), text: body || (hit?.summary ?? "") };
}

async function searchAll(port: MailPort, base: string, query: string): Promise<Array<{ uri: string; title?: string; summary?: string }>> {
  const out: Array<{ uri: string; title?: string; summary?: string }> = [];
  let cursor: string | undefined;
  for (let page = 0; page < Math.ceil(MAX_EMAILS_PER_SOURCE / PAGE); page++) {
    const res = await port.search(base, query, PAGE, cursor);
    out.push(...res.items);
    if (!res.nextCursor || res.items.length === 0) break;
    cursor = res.nextCursor;
  }
  return out.slice(0, MAX_EMAILS_PER_SOURCE);
}

function failureText(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error);
  if (/auth|sign.?in|connect|credential|token|401|403/i.test(msg)) return "Not connected, or Bonsai needs you to sign in again.";
  if (/grant|permission|not allowed|refused|consent/i.test(msg)) return "Package tracker is not allowed to read this mail yet.";
  return msg.slice(0, 200);
}

/** Read every source, extract package facts. Never throws for one bad source or one bad email. */
export async function scanMail(port: MailPort, sources: Source[], today: string, onProgress?: (done: number) => void): Promise<ScanResult> {
  const facts: Extracted[] = [];
  const seen = new Set<string>();
  const accounts: ScanResult["accounts"] = [];
  let emailsRead = 0;
  for (const source of sources) {
    const label = sourceLabel(source);
    let hits: Array<{ uri: string; title?: string; summary?: string }>;
    try {
      hits = await searchAll(port, sourceBase(source), source.provider === "gmail" ? gmailQuery() : outlookQuery(today));
    } catch (error) {
      accounts.push({ account: label, ok: false, message: failureText(error), emails: 0, ...(source.optional ? { quiet: true } : {}) });
      continue;
    }
    let read = 0;
    for (const hit of hits) {
      // One message can come back from two sources (default account named twice): read it once.
      const id = hit.uri.replace(/^(gmail|outlook):\/\/(@[^/]+\/)?/, "");
      if (seen.has(`${source.provider}:${id}`)) continue;
      seen.add(`${source.provider}:${id}`);
      try {
        const raw = await port.read(hit.uri);
        read += 1;
        const classified = extract(parseMessage(hit.uri, raw.content, hit));
        if (classified.kind === "package") facts.push(classified.facts);
      } catch {
        // A message that cannot be read is skipped; the count shows what was read.
      }
      onProgress?.(emailsRead + read);
    }
    emailsRead += read;
    accounts.push({ account: label, ok: true, emails: read });
  }
  return { facts, emailsRead, accounts };
}
