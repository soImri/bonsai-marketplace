/**
 * Package tracker: many emails about one order become ONE card.
 *
 * Emails join when they share an order number (per store) or a tracking number. The newest email
 * sets the status (a "delivered" email is final: a later "shipped" note cannot undo it); the
 * newest email that names an arrival date sets the expected date. Pure: `today` is passed in.
 */
import type { Extracted, Status } from "./extract.ts";

export type ChristmasFlag = "late" | "at-risk" | "ok" | "unknown" | null;

export interface PackageCard {
  id: string;
  item: string | null;
  store: string | null;
  carrier: string | null;
  status: Status;
  /** Last update from email: when, and the subject line that said it. */
  lastUpdate: { date: string; subject: string };
  expected: string | null;
  expectedIsLatest: boolean;
  deliveredOn: string | null;
  orderNumber: string | null;
  trackingNumbers: string[];
  trackingUrl: string | null;
  imageUrl: string | null;
  /** Every email that fed this card, newest first. */
  emails: Array<{ uri: string; webLink: string | null; date: string; subject: string; status: Status }>;
  christmas: ChristmasFlag;
  /** Days since the last email, for "quiet" packages. */
  quietDays: number;
}

export interface Board {
  generatedAt: string;
  today: string;
  christmasDay: string;
  /** Not delivered and expected after Dec 24 (red). */
  late: PackageCard[];
  /** Not delivered, the rest, soonest first. */
  coming: PackageCard[];
  /** Not delivered per email, but quiet long enough that it has most likely arrived. */
  quiet: PackageCard[];
  delivered: PackageCard[];
  counts: { emailsRead: number; packageEmails: number; packages: number; late: number; atRisk: number; delivered: number; quiet: number; coming: number };
  accounts: Array<{ account: string; ok: boolean; message?: string; emails: number; quiet?: boolean }>;
}

const RANK: Record<Status, number> = { ordered: 0, shipped: 1, delayed: 2, out_for_delivery: 3, delivered: 4 };

function storeKey(store: string | null): string {
  return (store ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

class Groups {
  private parent: number[] = [];
  make(): number { this.parent.push(this.parent.length); return this.parent.length - 1; }
  find(i: number): number { while (this.parent[i] !== i) { this.parent[i] = this.parent[this.parent[i]!]!; i = this.parent[i]!; } return i; }
  join(a: number, b: number): void { const ra = this.find(a); const rb = this.find(b); if (ra !== rb) this.parent[rb] = ra; }
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/** No email for a while and its date (if any) has passed: most likely arrived without a "delivered" email. */
export function isQuiet(card: Pick<PackageCard, "status" | "expected" | "quietDays">, today: string): boolean {
  if (card.status === "delivered") return false;
  if (card.expected) return daysBetween(card.expected, today) >= 3;
  return card.quietDays >= 10;
}

export function christmasFlag(card: Pick<PackageCard, "status" | "expected">, today: string): ChristmasFlag {
  const year = Number(today.slice(0, 4));
  const eve = `${year}-12-24`;
  // Only in season: from Nov 1 to Christmas Eve.
  if (today > eve || today < `${year}-11-01`) return null;
  if (card.status === "delivered") return null;
  if (card.expected && card.expected > eve) return "late";
  if (card.status === "delayed") return "at-risk";
  if (!card.expected) return "unknown";
  return "ok";
}

export function mergePackages(
  facts: Extracted[],
  options: { today: string; generatedAt: string; emailsRead: number; accounts: Board["accounts"] },
): Board {
  const g = new Groups();
  const ids = facts.map(() => g.make());
  const byOrder = new Map<string, number>();
  const byTracking = new Map<string, number>();
  facts.forEach((f, i) => {
    if (f.orderNumber) {
      // Same order number from a carrier email (store unknown) or the same store joins.
      const keys = [`${storeKey(f.store)}|${f.orderNumber}`, `*|${f.orderNumber}`];
      for (const k of keys) { const j = byOrder.get(k); if (j !== undefined) g.join(j, i); }
      for (const k of keys) if (!byOrder.has(k)) byOrder.set(k, i);
    }
    for (const t of f.trackingNumbers) { const j = byTracking.get(t); if (j !== undefined) g.join(j, i); else byTracking.set(t, i); }
  });
  // A carrier email that names the store ("From THE LAMP STUDIO") but no number joins that
  // store's single open order when there is exactly one.
  const groups = new Map<number, Extracted[]>();
  facts.forEach((f, i) => { const r = g.find(ids[i]!); groups.set(r, [...(groups.get(r) ?? []), f]); });
  const loose = [...groups.entries()].filter(([, fs]) => fs.every((f) => !f.orderNumber && f.trackingNumbers.length === 0));
  for (const [root, fs] of loose) {
    const key = storeKey(fs[0]!.store);
    if (!key) continue;
    let matches = [...groups.entries()].filter(([r, other]) => r !== root && other.some((f) => storeKey(f.store) === key) && other.some((f) => f.orderNumber || f.trackingNumbers.length));
    // Several orders from that store: the one still on its way is the one this carrier means.
    if (matches.length > 1) matches = matches.filter(([, other]) => !other.some((f) => f.status === "delivered"));
    if (matches.length === 1) { const [r] = matches[0]!; groups.set(r, [...groups.get(r)!, ...fs]); groups.delete(root); }
  }

  const cards: PackageCard[] = [];
  for (const fs of groups.values()) {
    const sorted = [...fs].sort((a, b) => (a.emailDate < b.emailDate ? 1 : a.emailDate > b.emailDate ? -1 : RANK[b.status] - RANK[a.status]));
    const newest = sorted[0]!;
    const delivered = sorted.find((f) => f.status === "delivered");
    const status: Status = delivered ? "delivered" : newest.status;
    const withDate = sorted.find((f) => f.expected);
    const pick = <K extends keyof Extracted>(k: K): Extracted[K] | null => {
      // Prefer the store's own email for item and store; any email for the rest.
      const v = sorted.find((f) => f[k] !== null && f[k] !== undefined && !(Array.isArray(f[k]) && (f[k] as unknown[]).length === 0));
      return v ? v[k] : null;
    };
    const trackingNumbers = [...new Set(sorted.flatMap((f) => f.trackingNumbers))];
    const orderNumber = pick("orderNumber");
    const card: PackageCard = {
      id: `${storeKey(pick("store"))}-${orderNumber ?? trackingNumbers[0] ?? newest.sourceUri}`.slice(0, 120),
      item: pick("item"),
      // A store's own email names the store; a carrier email names the shipper, which may be a warehouse.
      store: sorted.find((f) => f.store && f.storeSource === "sender")?.store ?? pick("store"),
      carrier: pick("carrier"),
      status,
      lastUpdate: { date: newest.emailDate, subject: newest.subject },
      expected: status === "delivered" ? null : withDate?.expected ?? null,
      expectedIsLatest: withDate?.expectedIsLatest ?? false,
      deliveredOn: delivered?.deliveredOn ?? null,
      orderNumber,
      trackingNumbers,
      trackingUrl: pick("trackingUrl"),
      imageUrl: pick("imageUrl"),
      emails: sorted.map((f) => ({ uri: f.sourceUri, webLink: f.webLink, date: f.emailDate, subject: f.subject, status: f.status })),
      christmas: null,
      quietDays: Math.max(0, daysBetween(newest.emailDate.slice(0, 10), options.today)),
    };
    // An expected date that already passed with no newer email stays as said, but a "today"
    // that is days old is no longer today: keep the date, the page shows it as past.
    card.christmas = isQuiet(card, options.today) ? null : christmasFlag(card, options.today);
    cards.push(card);
  }

  const quiet = cards.filter((c) => isQuiet(c, options.today)).sort((a, b) => (a.lastUpdate.date < b.lastUpdate.date ? 1 : -1));
  const live = cards.filter((c) => !isQuiet(c, options.today));
  const late = live.filter((c) => c.christmas === "late").sort((a, b) => (a.expected ?? "") < (b.expected ?? "") ? -1 : 1);
  const coming = live
    .filter((c) => c.status !== "delivered" && c.christmas !== "late")
    .sort((a, b) => (a.expected ?? "9999") < (b.expected ?? "9999") ? -1 : (a.expected ?? "9999") > (b.expected ?? "9999") ? 1 : a.lastUpdate.date < b.lastUpdate.date ? 1 : -1);
  const delivered = cards.filter((c) => c.status === "delivered").sort((a, b) => ((a.deliveredOn ?? "") < (b.deliveredOn ?? "") ? 1 : -1));
  return {
    generatedAt: options.generatedAt,
    today: options.today,
    christmasDay: `${options.today.slice(0, 4)}-12-25`,
    late,
    coming,
    quiet,
    delivered,
    counts: {
      emailsRead: options.emailsRead,
      packageEmails: facts.length,
      packages: cards.length,
      late: late.length,
      atRisk: coming.filter((c) => c.christmas === "at-risk").length,
      delivered: delivered.length,
      quiet: quiet.length,
      coming: coming.length,
    },
    accounts: options.accounts,
  };
}
