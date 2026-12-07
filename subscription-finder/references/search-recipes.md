# Search recipes

Run these per account and per quarter of the lookback. In Gmail add `after:YYYY/MM/DD before:YYYY/MM/DD` to each; follow the result cursor until the oldest hit is older than the window.

## Gmail: start here

These three found most subscriptions on real mail, with little noise:

| What | Query |
|---|---|
| Purchases category | `category:purchases -category:promotions` |
| Stripe-style receipts | `subject:"your receipt from"` |
| Link monthly summary (Stripe's saved-card wallet) | `from:notifications@link.com subject:activity` |

The Link summary lists merchants with "Renewed <date>" and the amount. It is often the only trace of a subscription whose own receipts go elsewhere.

## Gmail: bundled senders

| Sender | Query |
|---|---|
| Apple (App Store, iCloud, Apple TV, AppleCare) | `from:no_reply@email.apple.com (receipt OR subscription)` |
| Google Play and Google One | `from:googleplay-noreply@google.com OR from:payments-noreply@google.com` |
| PayPal | `from:service@paypal.com ("automatic payment" OR "billing agreement" OR subscription)` |
| Amazon | `from:amazon (Prime OR "Subscribe & Save" OR "membership fee")` |

Open each email and split it into one row per merchant.

## Gmail: invoices and warnings

| What | Query |
|---|---|
| Invoices | `subject:(invoice OR receipt) -category:promotions -category:social -subject:re:` |
| Failed payments | `subject:("payment failed" OR "payment declined" OR "past due" OR "unable to charge" OR "update your payment" OR "card declined")` |
| Price changes | `subject:("price increase" OR "price change" OR "new price" OR "pricing update")` |
| Trials | `subject:("trial ends" OR "trial ending" OR "trial will end" OR "free trial")` |
| Renewal notices | `subject:("renews on" OR "will renew" OR "renewal reminder" OR "upcoming renewal" OR "auto-renew")` |

For a work inbox, add exclusions for the noisy senders you see in the first page (code-review bots, bank wire notices, legal threads), for example `-from:github.com -from:notifications@`.

## Outlook

Outlook search is Microsoft Graph keyword search: results are capped, there is no paging and no date filter, and quoted phrases and `from:` work. Run many narrow searches instead of one wide one:

- `"your receipt from"`, `receipt`, `invoice`, `"payment failed"`, `"price increase"`, `"trial ends"`, `"renewal"`;
- one search per bundled sender (`from:no_reply@email.apple.com`, `from:service@paypal.com`, `from:notifications@link.com`).

Check dates on the results yourself. When a search comes back empty, list the mailbox's folders to tell an empty mailbox from no matches.

## The 90-day "probably forgotten" check

Collect the sender domains of every active subscription, then one search over the last 90 days for each account:

`newer_than:90d (from:domain1.com OR from:domain2.com OR ...) -subject:(receipt OR invoice OR renewal)`

A domain with no hits is a candidate for "probably forgotten". Discount newsletters: they keep arriving after people stop reading.
