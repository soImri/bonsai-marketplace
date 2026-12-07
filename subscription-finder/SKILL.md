---
name: subscription-finder
description: "Find every subscription someone pays for by reading their email (Gmail or Outlook), and show it as a one-page visual in the side panel: what they pay a month and a year, what needs a look (renewing soon, price went up, paying twice, payment failing, trial about to convert, probably forgotten), what renews in the next 30 days, and every plan with its price, cycle and the receipt it came from. Usage-based bills and recurring bills such as rent or utilities are kept apart from the total. Use for 'what subscriptions am I paying for', 'audit my subscriptions', 'what am I spending every month', 'find recurring charges in my email', 'am I paying for anything twice'. Read-only: never cancels, unsubscribes, replies or archives. Not for one-off purchases, package tracking, or bookkeeping from bank or card data."
metadata:
  version: "0.1.0"
  kay-model-tier: medium
---

# Subscription finder

Receipts, renewal notices and failed-payment emails already say what someone pays for. This skill reads them, builds one honest list, and renders it as a page in the side panel. Email is the only source, so every row points to the email it came from, and anything an email does not prove is marked as unknown rather than guessed.

Expect 5-15 minutes. It only reads mail. Cancelling, unsubscribing and changing cards are the person's actions.

## 1. Check each mailbox can be read

Use every connected Gmail (`gmail://`) and Outlook (`outlook://`) account unless the person names one; read each plugin's primer first. With several accounts, qualify every address with the account (`gmail://@<accountId>/...`, `outlook://@<accountId>/...`).

Before searching, make one cheap read per account (a one-result search, or a folder list) and record its state:

- **ok**: search it.
- **needs access**: the account is connected but mail reading is not granted. Request it with `service_connect`, then carry on with the others.
- **empty**: the mailbox has no mail. Say so; an empty mailbox is not "no subscriptions".

If no mailbox is connected at all, request the connection; do not ask the person to paste receipts.

## 2. Search where receipts actually are

Billing words on their own ("receipt", "renewal", "billing") mostly return marketing, newsletters and unrelated threads. Lead with the subject and sender patterns in `references/search-recipes.md` (read it now): Gmail's Purchases category, Stripe-style "Your receipt from <merchant>" mail, Stripe Link's monthly activity summary, the app stores and PayPal, and the warning subjects (payment failed, price increase, trial ends).

- **Lookback**: 13 months, so yearly plans show up. Search results come back newest first and capped, so one wide search only reaches back a few months. Split the window into quarters (`after:`/`before:` in Gmail), and follow the result cursor until the oldest hit passes the lookback. Record the earliest email actually seen per account: when the mailbox starts later than the lookback, say so.
- **Bundled senders**: App Store, Google Play, PayPal and Link list several merchants in one email. Split them into one row per merchant.
- **Helpers**: with more than one account, run one helper per account at the medium tier, each returning rows in the shape of `references/data-schema.md` with message ids. Keep the merge, flags and page in the main session.
- **Reading cost**: open receipts, not marketing. Stripe receipts and Link summaries are short; HTML newsletters are long. Never take a price from a subject line or a search snippet.

## 3. Decide what each thing is

- **Subscription**: a fixed price on a cycle. It needs either two or more charges from the same merchant on a regular cadence (within a few days of the same date each cycle), or one email that says it renews, auto-renews or bills monthly or yearly.
- **Usage-based**: bills on a cycle but the amount varies (cloud hosting, API usage, metered seats). Keep it in its own group with the latest amount and the last two or three amounts when seen. Not in the subscription total.
- **Recurring bill**: rent, utilities, phone, insurance, payroll, loans, card autopay. Its own group, not in the subscription total.
- **Left out**: one-off orders, refunds, shipping updates, irregular prepaid top-ups, free tiers, promos for things they do not pay for. Keep a short "not counted" list for the borderline ones with one-line reasons.

When one receipt mixes a fixed fee with usage (a $68 seat fee plus $815 of usage), split it into a subscription row and a usage row. Never put the combined total in the subscription total.

## 4. One row per subscription

Merge all emails for the same plan into one row, following `references/data-schema.md`. The price comes from the newest receipt, found in this order:

1. the email body;
2. an attached PDF invoice;
3. a summary email that names the amount (Link activity, an expense tool's digest such as Ramp);
4. otherwise `null`, shown as "price not shown". Never estimate a price.

Record how strong the evidence is: a **receipt** (a charge happened), a **renewal notice** (it says it will charge), a **summary** (a third party listed it), or a **failure notice** only.

Status:

- **active**: charged in its last cycle;
- **trial**: a trial with no charge yet. Give the conversion date only if an email states it; otherwise say it is unknown;
- **failing**: the last email is a failed or declined payment. Before settling on this, search the same sender (and any expense-tool digest) for later mail: a later receipt makes it **recovered**, a downgrade or cancellation makes it **ended**;
- **paused** or **ended**: an email says so.

Payment method: record what the email shows, usually only the last four digits; the card brand is often missing. Do not guess whose card it is.

Owner: shared aliases (receipts@, billing@) and forwards put other people's bills in the person's inbox. Fill `billed_to` when a receipt names someone else, and do not count it as theirs without saying so.

## 5. Flags worth the person's attention

Write each flag as one plain sentence with the money in it, and order them by how soon they cost money, then by amount:

- **renews soon**: a charge in the next 7 days, or a yearly renewal in the next 30 days;
- **paying twice**: the same service on two accounts, or overlapping ones (two music apps, two AI chat plans);
- **failing**: a payment failing with no later receipt. Several failures from the same week usually mean one card was replaced: say that once, as a likely cause rather than a fact;
- **price up**: an older receipt at a lower price. Give both amounts. A promo ending counts;
- **trial**: converting to paid within 14 days;
- **probably forgotten**: still charging, but no other email from that service (no sign-ins, usage, product mail) in 90 days. Check this with one search over all the subscription sender domains for the last 90 days, not one search per row. Newsletters keep arriving after people stop reading, so they are not proof of use. Label this as a guess from email alone.

## 6. Build the page and open it in the side panel

Write `subscriptions.json` in a working folder (the current project folder when there is one, otherwise a new folder in the person's files), following `references/data-schema.md`. Then run the builder from this skill's own folder (a read of this skill shows its location on disk):

```
python3 <skill folder>/scripts/build.py "<working folder>"
```

If `python3` is not available, say so and ask before installing anything; do not write a different builder.

It writes `subscriptions.html` (the private page) and `subscriptions-share.html` (prices rounded into ranges; no card digits, email addresses or email links) into the folder. Publish `subscriptions.html` and open it so it sits in the side panel next to the chat. Publish the share version only when the person asks for something to post.

Totals use each plan's monthly equivalent (yearly divided by 12, weekly times 52 divided by 12). For other currencies, look up today's rate, put it in `fx`, and the page states it. Without a rate, the builder totals each currency separately.

## 7. The reply

Lead with the totals in one line (how many subscriptions, about how much a month and a year), then the two or three flags that cost the most or come soonest, in plain sentences. Then name the accounts read, any that could not be read, and the months covered. Do not repeat the whole table in chat; the page has it.

Offer, never do: the cancel or manage link found in an email, a reminder before a renewal, a check again next month. When asked for a version to share, open the share page.

## Privacy

This is financial data. Keep it in the conversation and the person's own files. Do not post it to Slack, a document or anywhere else unless they ask. For anything public, use the share page.

## Done when

- every account is marked read, needs access or empty;
- every row has an evidence email, and two or three were reopened at random to confirm price and date;
- the totals on the page add up from the rows, and usage-based bills and recurring bills are not in them;
- bundled and mixed receipts were split;
- the page is open in the side panel.
