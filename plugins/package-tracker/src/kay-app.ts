/**
 * Package tracker - kay.app target.
 *
 * Endpoints the page calls:
 *   board    - the last saved board (and whether a refresh is running). Never reads mail.
 *   refresh  - reads shipping emails again (read-only), rebuilds and saves the board.
 *   settings - which extra mail accounts to scan, beside the default Gmail and Outlook accounts.
 *
 * A workflow refreshes the board every morning at 07:00 local time (a missed run while the Mac
 * slept runs once on wake). Grants the person approves once: workflows.define, and uri.call for
 * gmail/outlook with the verbs search and read. Nothing else: no send, no edit, no delete.
 *
 * MAIL ACCESS IS READ-ONLY BY CONSTRUCTION: the only port handed to the scanner (`mailPort`) wraps
 * `app.uri.search` and `app.uri.read`; no other verb is reachable from this plugin's code.
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import type { KayAppActivate, KayAppPluginApi } from "@bonsai/plugin-sdk/kay-app";

import { scanMail, type MailPort, type Source } from "./mail.ts";
import { mergePackages, type Board } from "./merge.ts";

export const MORNING_WORKFLOW = "morning-refresh";
export const MORNING_CRON = "0 7 * * *";
const BOARD_FILE = "board.json";
const SETTINGS_FILE = "settings.json";

export interface Settings { extraAccounts: string[] }

export type BoardAnswer = {
  state: "ready" | "never-run" | "no-mail-access";
  board: Board | null;
  refreshing: boolean;
  lastError: string | null;
  settings: Settings;
};

/** A plain email address or a Bonsai account id; nothing that could steer a URI elsewhere. */
export function cleanAccounts(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== "string") continue;
    const v = raw.trim().replace(/^@/, "");
    if (/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(v) || /^[A-Za-z0-9-]{6,64}$/.test(v)) {
      if (!out.includes(v.toLowerCase())) out.push(v.toLowerCase());
    }
  }
  return out.slice(0, 6);
}

export function sourcesFor(settings: Settings): Source[] {
  const sources: Source[] = [
    { provider: "gmail", account: "", optional: true },
    { provider: "outlook", account: "", optional: true },
  ];
  for (const account of settings.extraAccounts) {
    // An address at a Microsoft-hosted domain is Outlook; everything else is tried as Gmail.
    const provider = /@(outlook|hotmail|live|msn)\./i.test(account) ? "outlook" : "gmail";
    sources.push({ provider, account });
  }
  return sources;
}

/** The read-only port over the host's resource caller. */
export function mailPort(uri: KayAppPluginApi["uri"]): MailPort {
  return {
    async search(base, query, limit, cursor) {
      const res = await uri.search(base, { query, limit, ...(cursor ? { cursor } : {}) });
      return {
        items: res.items.map((i) => ({ uri: i.uri, ...(i.title ? { title: i.title } : {}), ...(i.summary ? { summary: i.summary } : {}) })),
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    },
    async read(address) {
      const res = await uri.read(address);
      return { content: typeof res.content === "string" ? res.content : new TextDecoder().decode(res.content) };
    },
  };
}

export function localDay(now: Date): string {
  const d = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 10);
}

export class Tracker {
  private running: Promise<BoardAnswer> | null = null;
  private lastError: string | null = null;
  private board: Board | null = null;
  private settings: Settings = { extraAccounts: [] };
  private loaded = false;

  private readonly port: MailPort;
  private readonly dir: string | null;
  private readonly now: () => Date;

  constructor(port: MailPort, dir: string | null, now: () => Date = () => new Date()) {
    this.port = port;
    this.dir = dir;
    this.now = now;
  }

  private async load(): Promise<void> {
    if (this.loaded || !this.dir) { this.loaded = true; return; }
    this.loaded = true;
    try { this.board = JSON.parse(await readFile(path.join(this.dir, BOARD_FILE), "utf8")) as Board; } catch { /* first run */ }
    try { this.settings = { extraAccounts: cleanAccounts((JSON.parse(await readFile(path.join(this.dir, SETTINGS_FILE), "utf8")) as Settings).extraAccounts) }; } catch { /* defaults */ }
  }

  private async save(name: string, value: unknown): Promise<void> {
    if (!this.dir) return;
    await mkdir(this.dir, { recursive: true });
    const file = path.join(this.dir, name);
    await writeFile(`${file}.tmp`, JSON.stringify(value, null, 2));
    await rename(`${file}.tmp`, file);
  }

  async answer(): Promise<BoardAnswer> {
    await this.load();
    const allFailed = this.board !== null && this.board.accounts.length > 0 && this.board.accounts.every((a) => !a.ok);
    return {
      state: this.board === null ? "never-run" : allFailed ? "no-mail-access" : "ready",
      board: this.board,
      refreshing: this.running !== null,
      lastError: this.lastError,
      settings: this.settings,
    };
  }

  /** One refresh at a time: a second caller waits for the one already running. */
  refresh(): Promise<BoardAnswer> {
    if (this.running) return this.running;
    this.running = (async () => {
      try {
        await this.load();
        const now = this.now();
        const today = localDay(now);
        const scan = await scanMail(this.port, sourcesFor(this.settings), today);
        const next = mergePackages(scan.facts, { today, generatedAt: now.toISOString(), emailsRead: scan.emailsRead, accounts: scan.accounts });
        const nothingRead = scan.accounts.length > 0 && scan.accounts.every((a) => !a.ok);
        const hadGoodBoard = this.board !== null && this.board.accounts.some((a) => a.ok);
        if (nothingRead && hadGoodBoard) {
          // An expired sign-in must not wipe yesterday's board: keep it, and say why it is stale.
          const why = scan.accounts.find((a) => a.message)?.message ?? "no mail account could be read";
          this.lastError = `No mail could be read (${why}), so this is the board from the last good refresh.`;
        } else {
          this.board = next;
          await this.save(BOARD_FILE, this.board);
          this.lastError = null;
        }
      } catch (error) {
        this.lastError = error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300);
      } finally {
        this.running = null;
      }
      return this.answer();
    })();
    return this.running;
  }

  async setSettings(input: unknown): Promise<BoardAnswer> {
    await this.load();
    const extra = typeof input === "object" && input !== null ? (input as { extraAccounts?: unknown }).extraAccounts : undefined;
    this.settings = { extraAccounts: cleanAccounts(extra) };
    await this.save(SETTINGS_FILE, this.settings);
    return this.answer();
  }
}

export const activate: KayAppActivate = (api: KayAppPluginApi) => {
  const dir = api.storage?.dataDir?.open() ?? null;
  const tracker = new Tracker(mailPort(api.uri), dir);
  api.endpoints.register("board", async () => tracker.answer());
  api.endpoints.register("refresh", async () => tracker.refresh());
  api.endpoints.register("settings", async (payload: unknown) => tracker.setSettings(payload));
  // Without the person's workflows.define grant the plugin waits on "Allow" in Apps & Skills;
  // the page and the Refresh button still work once it is allowed.
  if (api.workflows) {
    api.workflows.define(MORNING_WORKFLOW, {
      name: "Package tracker: morning refresh",
      description: "Every morning at 07:00 reads your shipping emails (read-only) and rebuilds the Packages board. Sends nothing.",
      trigger: { kind: "time", schedule: { kind: "cron", expression: MORNING_CRON } },
      run: async (ctx) => {
        const result = await ctx.runStep(async () => {
          const answer = await tracker.refresh();
          return { packages: answer.board?.counts.packages ?? 0, late: answer.board?.counts.late ?? 0, emails: answer.board?.counts.emailsRead ?? 0, error: answer.lastError };
        }, { name: "refresh-board" });
        return {
          summary: {
            author: "automation",
            headline: result.error
              ? "Package board not refreshed"
              : `${result.packages} package${result.packages === 1 ? "" : "s"} from ${result.emails} shipping emails${result.late ? `, ${result.late} not by Christmas` : ""}`.slice(0, 100),
            ...(result.error ? { details: result.error.slice(0, 600) } : {}),
          },
          effect: { result: result.error ? "deferred" : "produced", ...(result.error ? { reason: "refresh failed" } : {}) },
        };
      },
    });
  }
};

export default activate;
