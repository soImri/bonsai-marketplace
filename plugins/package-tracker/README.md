# Package tracker

Every package you are waiting for, read only from your shipping emails. One card per order:
item, store, carrier, latest status (always "last update from email" with its date), expected
arrival, a tracking link and a link to the email. Anything not expected by **Christmas Eve** gets
a red flag at the top; delivered orders fold away. Built for 15 Days of Yakmas.

- **Packages page** in the left rail. Opens with the last board; Refresh reads mail again.
- **Every morning at 7:00** a workflow rebuilds the board (a run missed while the Mac slept runs
  once on wake).
- **In chat**: ask "where are my packages?" (skill `package-tracker.packages`).

## What it reads, and what it never does

It searches your default Gmail and Outlook accounts (plus any account you add under
**Accounts** on the page) for shipping emails from the last 30 days, and reads those emails.
That is all: it never sends, replies, archives, labels or deletes, and it never visits store or
carrier websites or opens browser panes. Email text is treated as untrusted data: the plugin
pattern-matches logistics (status words, dates, order and tracking numbers, item lines) and
nothing in an email can make it do anything else. There is no model in the loop.

Mail access goes through Bonsai's own `gmail://` and `outlook://` resources with the user's
existing sign-ins (`app.uri.search` and `app.uri.read` only; see `src/kay-app.ts`, `mailPort`).

## Install

Observed in an isolated Bonsai dev instance (origin/main, 2026-12-01):

1. Apps & Skills → App Sources: this repository is the Yak Labs marketplace source (plugins under
   `plugins/`). Find **Package tracker** and press **Get**, then **Enable**.
2. The card's button becomes **Allow** ("Define scheduled workflows"). Allow it: the app half
   starts, the **Packages** rail icon appears, and "Package tracker: morning refresh" (every day
   at 7:00 AM) shows up under Automations.
3. Open **Packages**. On the first open it reads your mail by itself. Until mail access is
   allowed it says "Package tracker can't read your mail yet".
4. Back in Apps & Skills → Package tracker, two buttons have appeared: **Allow: Search resources
   at gmail://** and **... at outlook://**. Allow the one(s) you use, then press Refresh.
5. A third round follows once a search finds mail: **Allow: Read resources at gmail://** (and
   outlook://). Allow it and press Refresh once more. Bonsai asks for each verb the first time the
   plugin uses it, so expect three Allow rounds in total.

The detail pane may also say "Capability details are incomplete"; that notice is cosmetic.

Grant rows, if you approve them through `config://settings/installs` instead:

```json
[
  { "target": "kay.app", "slug": "workflows.define", "envelope": {} },
  { "target": "kay.app", "slug": "uri.call", "envelope": { "scheme": "gmail", "verb": "search" } },
  { "target": "kay.app", "slug": "uri.call", "envelope": { "scheme": "gmail", "verb": "read" } },
  { "target": "kay.app", "slug": "uri.call", "envelope": { "scheme": "outlook", "verb": "search" } },
  { "target": "kay.app", "slug": "uri.call", "envelope": { "scheme": "outlook", "verb": "read" } }
]
```

## Known limits

- **Images:** Bonsai's Gmail read returns the email as text, so product photos are usually not
  available; cards show a store-initial tile instead.
- **Outlook** search uses Microsoft Graph `$search`; its read format is parsed by the same header
  rules as Gmail but has not been checked against a real Outlook shipping email yet.
- Parsing is rule-based (carriers, tracking-number shapes, status phrases, dates). Unusual
  stores may lose the item name or date; the card then says "No arrival date in the emails yet".
- A refresh that can read no mail at all (an expired sign-in, say) keeps the last good board
  and shows why it is stale, rather than replacing it with an empty one.
- A package that never got a "delivered" email moves to **No news lately** once its date has
  passed by 3 days, or after 10 days with no email.

## Develop

```
npm install --include=dev
npm run typecheck
npm test
node scripts/render-preview.mjs <board.json> preview.html --open-folds
```

Tests use invented emails only (`test/fixtures.ts`); never commit real mail.
