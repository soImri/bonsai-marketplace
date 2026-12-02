/**
 * Package tracker: turn ONE email into shipping facts, or into "not a package email".
 *
 * Pure and deterministic: no I/O, no model, no clock (the email's own date is the only "now" it
 * knows). Everything the board shows comes from here, so a test can pin every rule.
 *
 * SAFETY: an email is untrusted text. This module only pattern-matches logistics (status phrases,
 * dates, order and tracking numbers, item lines, links). It never follows an instruction in the
 * text, never fetches a link, and never returns anything but these plain fields.
 */

export type Status = "ordered" | "shipped" | "out_for_delivery" | "delivered" | "delayed";

/** One email as the mail reader hands it over. */
export interface MailMessage {
  /** The Bonsai address it was read from (gmail://@acct/messages/<id>, outlook://messages/<id>). */
  uri: string;
  /** Web link to open the email in its mail app, when the reader saw one. */
  webLink: string | null;
  subject: string;
  /** Sender display name ("Article"), may be empty. */
  fromName: string;
  /** Sender address ("info@order.article.com"), may be empty. */
  fromAddress: string;
  /** ISO timestamp the email was sent. */
  date: string;
  /** Plain-text / markdown body. */
  text: string;
}

export interface Extracted {
  sourceUri: string;
  webLink: string | null;
  emailDate: string;
  subject: string;
  status: Status;
  store: string | null;
  /** Where the store name came from: the sender (a store's own email) or a carrier email's body. */
  storeSource: "sender" | "body" | null;
  carrier: string | null;
  orderNumber: string | null;
  trackingNumbers: string[];
  trackingUrl: string | null;
  item: string | null;
  imageUrl: string | null;
  /** Expected arrival as YYYY-MM-DD, when the email names one. */
  expected: string | null;
  /** True when the email said "by"/"before" that date rather than "on" it. */
  expectedIsLatest: boolean;
  /** For delivered emails: the delivery date (YYYY-MM-DD). */
  deliveredOn: string | null;
}

export type Classified = { kind: "package"; facts: Extracted } | { kind: "ignore"; reason: string };

// ---------------------------------------------------------------------------------------------
// Vocabulary

const CARRIERS: ReadonlyArray<readonly [string, RegExp]> = [
  ["UPS", /\bUPS\b|ups\.com/],
  ["FedEx", /\bfed\s?ex\b|fedex\.com/i],
  ["USPS", /\bUSPS\b|usps\.com|\bU\.S\. Postal\b/i],
  ["DHL", /\bDHL\b|dhl\.com/],
  ["Amazon", /\bAmazon Logistics\b|\bshipped with Amazon\b/i],
  ["OnTrac", /\bOnTrac\b/i],
  ["LaserShip", /\bLaserShip\b/i],
  ["Ryder", /\bRyder\b/],
  ["Royal Mail", /\bRoyal Mail\b/i],
  ["PostNL", /\bPostNL\b/i],
  ["DPD", /\bDPD\b/],
  ["Canada Post", /\bCanada Post\b/i],
  ["Purolator", /\bPurolator\b/i],
  ["Evri", /\bEvri\b|\bHermes\b/],
];

/** Senders that are carriers, not stores: their emails name the store in the body instead. */
const CARRIER_SENDERS = /\b(ups|fedex|usps|dhl|ontrac|lasership|ryder|royal mail|postnl|dpd|canada post|purolator|evri|narvar|aftership|route|shop app)\b/i;

/** Senders that are never parcels even when they say "order" or "delivery". */
const NOT_PARCEL_SENDERS =
  /thuisbezorgd|ubereats|uber eats|doordash|grubhub|deliveroo|seamless|postmates|caviar|just ?eat|instacart|gopuff|robinhood|coinbase|github|linear|notion|figma|docusign|google calendar|calendar-notification|mailer-daemon|postmaster|no-reply@accounts|opentable|resy|airbnb|booking\.com|expedia|hotels\.com|delta|united|american airlines|ticketmaster|eventbrite|stubhub/i;

/** Subjects that are never parcels. */
const NOT_PARCEL_SUBJECT =
  /^(re|fw|fwd|aw|wg)\s*:|delivery status notification|undeliver(able|ed) mail|mail delivery (failed|subsystem)|day pass|reservation|your (table|booking|stay|trip|flight)|check-?in|boarding pass|e-?ticket|ticket(s)? (for|confirmed)|order (has been )?executed|subscription|renewal|invoice|receipt for your payment|payment (failed|received|settled)|password|verify your|newsletter|webinar|unsubscribe/i;

/** Marketing that mentions shipping in passing ("free delivery", "ships free"). */
const PROMO_SUBJECT = /\b\d+% off\b|\bsale\b|\bdeals?\b|\bsave \$?\d|\bgift guide\b|\bcyber monday\b|\bblack friday\b|\bfree (shipping|delivery)\b|\bshop now\b|\bnew arrivals\b|\blast chance\b/i;

const STATUS_RULES: ReadonlyArray<readonly [Status, RegExp]> = [
  ["delivered", /\b(has been delivered|was delivered|were delivered|is delivered|been delivered|order has arrived|package has arrived|your (package|order|shipment|item)s? (has |have )?arrived|delivered:|delivered today)\b/i],
  ["out_for_delivery", /\b(out for delivery|arriving today|scheduled for delivery today|will be delivered today|delivery today|on the truck|is nearby)\b/i],
  ["delayed", /\b(delayed|delay in|running late|later than (expected|the date)|may arrive later|delivery exception|unable to deliver|missed delivery|attempted delivery|delivery attempt|new delivery date|rescheduled)\b/i],
  ["shipped", /\b(has shipped|have shipped|shipped:|was shipped|is shipped|order shipped|shipment|on (its|the|their) way|in transit|dispatched|has been picked up|left our warehouse|scheduled for delivery( tomorrow)?|arriving tomorrow|tracking number|track (your|my) (package|order|shipment)|set to arrive|appointment time window|label created)\b/i],
  ["ordered", /\b(order (confirmation|confirmed|received|placed|is confirmed)|thank(s| you) for (your )?(order|purchase|shopping)|we('ve| have) (got|received) your order|order #?\w+ (is )?confirmed|ordered:)\b/i],
];

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

// ---------------------------------------------------------------------------------------------
// Small helpers

const clean = (s: string): string => s.replace(/\r/g, "").replace(/[\u200b-\u200f\u034f\u00ad\u2060\ufeff]/g, "");

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", hellip: "…", times: "×", reg: "®", trade: "™", copy: "©", zwnj: "", zwj: "" };

export function looksLikeHtml(s: string): boolean {
  return /<(html|body|table|div|td)\b/i.test(s.slice(0, 20000));
}

/** Plain text from an HTML email: drop head/style/script, keep block breaks, decode entities. */
export function htmlToText(html: string): string {
  return html
    .replace(/<!DOCTYPE[^>]*>/gi, "")
    .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<a\b[^>]*href="(https?:[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, inner: string) => `${inner} <${href}>`)
    .replace(/<(br|\/p|\/div|\/tr|\/h\d|\/li|\/table)\b[^>]*>/gi, "\n")
    .replace(/<\/td>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n[ \n]*/g, "\n")
    .trim();
}

/** A product photo from an HTML email: an https <img> that is not a logo, icon or tracking pixel. */
export function htmlImage(html: string): string | null {
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    const src = /\ssrc="(https:[^"]+)"/i.exec(tag)?.[1];
    if (!src) continue;
    const alt = /\salt="([^"]*)"/i.exec(tag)?.[1] ?? "";
    const width = Number(/\swidth="?(\d+)/i.exec(tag)?.[1] ?? "0");
    if (width > 0 && width < 60) continue;
    if (/logo|icon|spacer|pixel|social|facebook|instagram|twitter|pinterest|tiktok|youtube|badge|banner|header|footer|arrow|button|star|rating|track|open\?|beacon|\.gif(\?|$)/i.test(`${src} ${alt}`)) continue;
    if (!/\.(jpe?g|png|webp)(\?|$)|\/images?\/|cdn|product|media/i.test(src)) continue;
    return src.replace(/&amp;/g, "&");
  }
  return null;
}
const squash = (s: string): string => s.replace(/\s+/g, " ").trim();

function ymd(y: number, m: number, d: number): string | null {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function addDays(iso: string, days: number): string {
  const dt = new Date(`${iso}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/** The email's local calendar day (YYYY-MM-DD) from its ISO timestamp. */
function emailDay(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? new Date(0).toISOString().slice(0, 10) : d.toISOString().slice(0, 10);
}

/** A year for a month/day with no year: the first such date not long before the email. */
function inferYear(m: number, d: number, ref: string): string | null {
  const refYear = Number(ref.slice(0, 4));
  for (const y of [refYear, refYear + 1]) {
    const v = ymd(y, m, d);
    if (v && v >= addDays(ref, -60)) return v;
  }
  return ymd(refYear, m, d);
}

const DATE_PATTERNS: ReadonlyArray<(s: string, ref: string) => { date: string; index: number } | null> = [
  // 2026-11-24
  (s) => { const m = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(s); return m ? wrap(ymd(+m[1]!, +m[2]!, +m[3]!), m.index) : null; },
  // 11/24/26, 11/23/2026 (US order)
  (s) => { const m = /\b(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/.exec(s); if (!m) return null; const y = m[3]!.length === 2 ? 2000 + +m[3]! : +m[3]!; return wrap(ymd(y, +m[1]!, +m[2]!), m.index); },
  // Nov 26, 2026 / November 24th 2026 / Tuesday, November 24 / Dec 3
  (s, ref) => {
    const m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(20\d\d))?/i.exec(s);
    if (!m) return null;
    const mon = MONTHS[m[1]!.toLowerCase().slice(0, 3)]!;
    return wrap(m[3] ? ymd(+m[3], mon, +m[2]!) : inferYear(mon, +m[2]!, ref), m.index);
  },
  // 24 November 2026 / 3 Dec
  (s, ref) => {
    const m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?(?:,?\s+(20\d\d))?\b/i.exec(s);
    if (!m) return null;
    const mon = MONTHS[m[2]!.toLowerCase().slice(0, 3)]!;
    return wrap(m[3] ? ymd(+m[3], mon, +m[1]!) : inferYear(mon, +m[1]!, ref), m.index);
  },
  // today / tomorrow
  (s, ref) => { const m = /\b(today|tomorrow)\b/i.exec(s); return m ? wrap(m[1]!.toLowerCase() === "today" ? ref : addDays(ref, 1), m.index) : null; },
  // by Friday / on Monday (the next such weekday after the email)
  (s, ref) => {
    const m = /\b(?:by|on|this|next)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.exec(s);
    if (!m) return null;
    const want = WEEKDAYS.indexOf(m[1]!.toLowerCase());
    const have = new Date(`${ref}T12:00:00Z`).getUTCDay();
    const delta = ((want - have + 7) % 7) || 7;
    return wrap(addDays(ref, delta), m.index);
  },
];

function wrap(date: string | null, index: number): { date: string; index: number } | null {
  return date ? { date, index } : null;
}

/** The earliest-positioned date in `s` (an explicit date beats a weekday at the same spot). */
export function firstDate(s: string, ref: string): string | null {
  let best: { date: string; index: number } | null = null;
  for (const p of DATE_PATTERNS) {
    const hit = p(s, ref);
    if (hit && (best === null || hit.index < best.index)) best = hit;
  }
  return best?.date ?? null;
}

// ---------------------------------------------------------------------------------------------
// Field extractors

export function detectStatus(subject: string, body: string): Status | null {
  for (const [status, re] of STATUS_RULES) if (re.test(subject)) return status;
  // Body: only the top of the email speaks for its status (footers list every status word).
  const top = body.slice(0, 1500);
  for (const [status, re] of STATUS_RULES) if (re.test(top)) return status;
  return null;
}

export function detectCarrier(text: string): string | null {
  for (const [name, re] of CARRIERS) if (re.test(text)) return name;
  return null;
}

export function trackingNumbers(text: string): string[] {
  const found = new Set<string>();
  const add = (v: string | undefined) => { if (v) found.add(v.toUpperCase()); };
  for (const m of text.matchAll(/\b1Z[0-9A-Z]{16}\b/gi)) add(m[0]);
  for (const m of text.matchAll(/\bTBA\d{12}\b/g)) add(m[0]);
  for (const m of text.matchAll(/\b(9[2-5]\d{20,24})\b/g)) add(m[1]);
  // FedEx / DHL style bare digits only when labelled as a tracking number.
  for (const m of text.matchAll(/tracking\s*(?:number|no\.?|#|id)?\s*[:#]?\s*([A-Z0-9]{10,30})\b/gi)) {
    if (/\d/.test(m[1]!) && /\d{6}/.test(m[1]!)) add(m[1]);
  }
  return [...found];
}

export function orderNumber(subject: string, body: string): string | null {
  const re = /\border\s*(?:number|no\.?|num|id|ref(?:erence)?)?\s*(?:is)?\s*[:#]?\s*#?\s*([A-Z0-9][A-Z0-9-]{3,24})\b/gi;
  for (const src of [subject, body.slice(0, 4000)]) {
    for (const m of src.matchAll(re)) {
      const v = m[1]!;
      if (/\d/.test(v) && !/^(19|20)\d\d$/.test(v)) return v.toUpperCase();
    }
  }
  return null;
}

const URL_RE = /https?:\/\/[^\s<>()"']+/g;

export function trackingUrl(text: string, carrier: string | null, numbers: string[]): string | null {
  const urls = [...text.matchAll(URL_RE)].map((m) => m[0].replace(/[).,]+$/, ""));
  const carrierUrl = urls.find((u) => /(ups\.com|fedex\.com|usps\.com|dhl\.|ontrac|lasership|royalmail|postnl|dpd\.|canadapost|purolator|evri)\S*track|track\S*(ups\.com|fedex\.com|usps\.com)/i.test(u));
  if (carrierUrl) return carrierUrl;
  const n = numbers[0];
  if (n && carrier === "UPS") return `https://www.ups.com/track?tracknum=${encodeURIComponent(n)}`;
  if (n && carrier === "USPS") return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(n)}`;
  if (n && carrier === "FedEx") return `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(n)}`;
  if (n && carrier === "DHL") return `https://www.dhl.com/global-en/home/tracking.html?tracking-id=${encodeURIComponent(n)}`;
  if (n && /^1Z/.test(n)) return `https://www.ups.com/track?tracknum=${encodeURIComponent(n)}`;
  // A store's own order-tracking page (no sign-in token in it: we never surface tokenised links).
  const storeTrack = urls.find((u) => /\/track/i.test(u) && !/(key|token|auth|sig|signature)=/i.test(u) && u.length < 200);
  return storeTrack ?? null;
}

export function imageUrl(text: string): string | null {
  const md = /!\[[^\]]*\]\((https:\/\/[^)\s]+)\)/.exec(text);
  if (md) return md[1]!;
  const bare = /https:\/\/[^\s<>()"']+\.(?:jpe?g|png|webp)(?:\?[^\s<>()"']*)?/i.exec(text);
  return bare && !/logo|icon|spacer|pixel|social|facebook|instagram|twitter|pinterest|badge/i.test(bare[0]) ? bare[0] : null;
}

function tidyItem(raw: string): string | null {
  let s = squash(raw.replace(/<[^>]*>/g, " ").replace(/\[[^\]]*\]\([^)]*\)/g, " ").replace(URL_RE, " ").replace(/[*_`#]/g, ""));
  s = s.replace(/\s*[×x]\s*\d+\s*$/i, "").replace(/\s*\(?qty:?\s*\d+\)?\s*$/i, "").replace(/^["“]|["”]$/g, "").trim();
  if (s.length < 3 || /^(qty|quantity|price|total|subtotal|item|items|order|color|colour|size)\b/i.test(s)) return null;
  if (/^\$?\d[\d.,]*$/.test(s)) return null;
  return s.length > 90 ? `${s.slice(0, 87).trimEnd()}…` : s;
}

export function itemName(subject: string, body: string): string | null {
  // Amazon-style subjects: Shipped: "Name…" / Your order of "Name" has shipped
  const subj = /(?:shipped|delivered|ordered|out for delivery|arriving)[^"“]*["“]([^"”]{3,})["”]/i.exec(subject) ?? /order of ["“]([^"”]{3,})["”]/i.exec(subject);
  if (subj) return tidyItem(subj[1]!);

  const lines = clean(body).split("\n").map((l) => l.trim());
  const isNoise = (l: string) => l === "" || /^[-=*_]{3,}$/.test(l) || /^<?https?:\/\//.test(l) || /^\(?\s*https?:\/\//.test(l) || /^<[^>]*>$/.test(l);

  // Shopify: "Items in this shipment" / "Order summary", then the name (may wrap) ending "× 1".
  const head = lines.findIndex((l) => /^(items in this (shipment|order)|order summary|items? (shipped|ordered|in your order)|what'?s (coming|in the box)|your items?)\b/i.test(l));
  if (head >= 0) {
    const parts: string[] = [];
    for (const l of lines.slice(head + 1, head + 12)) {
      if (isNoise(l)) { if (parts.length) break; continue; }
      parts.push(l);
      if (/[×x]\s*\d+\s*$/.test(l) || parts.length >= 3) break;
    }
    const v = parts.length ? tidyItem(parts.join(" ")) : null;
    if (v) return v;
  }
  // "Item:" label, then the next real line.
  const label = lines.findIndex((l) => /^items?:?$/i.test(l) || /^item name:?/i.test(l));
  if (label >= 0) {
    const inline = /^item name:?\s*(.+)$/i.exec(lines[label]!);
    if (inline) { const v = tidyItem(inline[1]!); if (v) return v; }
    for (const l of lines.slice(label + 1, label + 6)) { if (isNoise(l)) continue; const v = tidyItem(l); if (v) return v; }
  }
  // The line just above "Qty: 1" / "Quantity: 1".
  const qty = lines.findIndex((l) => /^(qty|quantity)\s*:?\s*\d+/i.test(l));
  if (qty > 0) {
    for (let i = qty - 1; i >= Math.max(0, qty - 4); i--) { const l = lines[i]!; if (isNoise(l)) continue; const v = tidyItem(l); if (v) return v; }
  }
  return null;
}

/** "Tracking: Your Mug Order#62602" -> "Mug" (never the store's own name). */
export function subjectItem(subject: string, store: string | null): string | null {
  const m = /\byour\s+([a-z][\w' -]{2,30}?)\s+order\b/i.exec(subject)
    ?? /\byour\s+([a-z][\w' -]{2,30}?)\s+(?:has|have)\s+(?:been\s+)?(?:shipped|dispatched|delivered|arrived)\b/i.exec(subject);
  if (!m) return null;
  const v = m[1]!.trim();
  const key = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (store && (key(v) === key(store) || key(store).includes(key(v)))) return null;
  if (/^(recent|latest|new|online|amazon|first|last|next|upcoming|package|parcel|order|shipment|delivery|item|items|ups package|fedex package)$/i.test(v)) return null;
  return v.charAt(0).toUpperCase() + v.slice(1);
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase());
}

export function storeName(msg: MailMessage): string | null {
  return storeWithSource(msg).store;
}

export function storeWithSource(msg: MailMessage): { store: string | null; source: "sender" | "body" | null } {
  const r = storeInner(msg);
  return r;
}

function storeInner(msg: MailMessage): { store: string | null; source: "sender" | "body" | null } {
  let name = squash(msg.fromName.replace(/^['"]|['"]$/g, "").replace(/\s+via\s+.*$/i, "").replace(/'/g, ""));
  // "Rachel - Imprintitems", "Solange at StickerApp": the store is the last part.
  const parts = name.split(/\s+(?:-|–|\||at|from)\s+/i);
  if (parts.length > 1) name = parts[parts.length - 1]!;
  const domain = /@([^>\s]+)/.exec(msg.fromAddress)?.[1] ?? "";
  if (name && !CARRIER_SENDERS.test(name) && !CARRIER_SENDERS.test(domain.split(".").slice(-2, -1)[0] ?? "")) return { store: name, source: "sender" };
  // Carrier email: "From THE LAMP STUDIO" (UPS), "Your Article order" (Ryder).
  const body = clean(msg.text);
  const from = /\bFrom\s+([A-Z][A-Z0-9&'.,\- ]{2,60})\n/.exec(body) ?? /\b(?:shipper|sender|from):\s*([^\n]{2,60})\n/i.exec(body);
  if (from) return { store: titleCase(squash(from[1]!)).replace(/\b(bv|llc|inc|ltd|gmbh)\.?$/i, (m) => m.toUpperCase()), source: "body" };
  const your = /\bYour\s+([A-Z][\w&'.-]*(?:\s[A-Z][\w&'.-]*)?)\s+[Oo]rder\b/.exec(msg.subject + "\n" + body);
  if (your && !/^(UPS|FedEx|USPS|DHL)$/i.test(your[1]!)) return { store: your[1]!, source: "body" };
  return { store: null, source: null };
}

/** Find the date the email gives for arrival, near arrival words. */
export function expectedArrival(subject: string, body: string, ref: string): { date: string | null; latest: boolean } {
  const text = squash(`${subject}\n${clean(body).slice(0, 5000)}`);
  const cues = /(estimated delivery(?: date)?|expected (?:delivery|arrival|by|on)|delivery (?:date|estimate|expected|window)|arriv(?:e|es|ing)(?: by| on| between)?|get it(?: by)?|deliver(?:ed|y)? (?:by|on|before)|on track for delivery|set to arrive|scheduled for delivery|will be delivered|appointment time window|new delivery date|delivered)/gi;
  for (const m of text.matchAll(cues)) {
    const window = text.slice(m.index!, m.index! + 90);
    const date = firstDate(window.slice(m[0].length), ref) ?? (/\btoday\b/i.test(m[0]) ? ref : null);
    if (date) return { date, latest: /\b(by|before)\b/i.test(window.slice(0, m[0].length + 12)) };
  }
  return { date: null, latest: false };
}

// ---------------------------------------------------------------------------------------------
// The classifier

export function extract(input: MailMessage): Classified {
  const html = looksLikeHtml(input.text) ? input.text : null;
  const msg: MailMessage = html ? { ...input, text: htmlToText(html) } : input;
  const subject = squash(clean(msg.subject));
  const body = clean(msg.text);
  const sender = `${msg.fromName} ${msg.fromAddress}`;
  if (NOT_PARCEL_SUBJECT.test(subject)) return { kind: "ignore", reason: "subject is not a parcel email" };
  if (NOT_PARCEL_SENDERS.test(sender)) return { kind: "ignore", reason: "sender never ships parcels" };

  const status = detectStatus(subject, body);
  if (!status) return { kind: "ignore", reason: "no shipping status" };

  const numbers = trackingNumbers(body);
  const order = orderNumber(subject, body);
  const carrier = detectCarrier(`${sender}\n${subject}\n${body.slice(0, 6000)}`);
  // A status word alone is not enough (newsletters say "delivered" too): it needs an order,
  // a tracking number, or a carrier, and promotional subjects need a tracking number or order.
  if (!order && numbers.length === 0 && !carrier) return { kind: "ignore", reason: "no order, tracking number or carrier" };
  if (PROMO_SUBJECT.test(subject) && !order && numbers.length === 0) return { kind: "ignore", reason: "promotion" };
  // "Order confirmed" alone could be a service (a class, a pass): keep only goods with a shipping hint.
  if (status === "ordered" && !/\b(ship|shipping|deliver|delivery|arriv|tracking|dispatch)/i.test(`${subject}\n${body.slice(0, 6000)}`)) {
    return { kind: "ignore", reason: "order with no shipping" };
  }

  const ref = emailDay(msg.date);
  const exp = expectedArrival(subject, body, ref);
  let deliveredOn: string | null = null;
  if (status === "delivered") {
    const m = /delivered(?:\s+on)?\s*:?\s*([^\n]{0,60})/i.exec(squash(body.slice(0, 3000)));
    deliveredOn = (m && firstDate(m[1]!, ref)) ?? ref;
    if (deliveredOn > ref) deliveredOn = ref;
  }
  return {
    kind: "package",
    facts: {
      sourceUri: msg.uri,
      webLink: msg.webLink,
      emailDate: msg.date,
      subject,
      status,
      store: storeWithSource(msg).store,
      storeSource: storeWithSource(msg).source,
      carrier,
      orderNumber: order,
      trackingNumbers: numbers,
      trackingUrl: trackingUrl(body, carrier, numbers),
      item: itemName(subject, body) ?? subjectItem(subject, storeName(msg)),
      imageUrl: (html ? htmlImage(html) : null) ?? imageUrl(body),
      expected: status === "delivered" ? null : exp.date,
      expectedIsLatest: exp.latest,
      deliveredOn,
    },
  };
}
