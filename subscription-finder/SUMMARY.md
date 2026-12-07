# Subscription Finder

Reads someone's email and finds every subscription they pay for, then opens a one-page view in the side panel: the monthly and yearly total, what needs a look, what renews in the next 30 days, and every plan with the receipt it came from.

## Sources

- Every connected Gmail and Outlook mailbox; it checks each one can be read first.
- Receipts, renewal notices, Stripe Link summaries, app store and PayPal receipts, and failed-payment, price-change and trial emails. Nothing else.

## How it runs

1. Check each mailbox: read, needs access, or empty.
2. Search by receipt subjects and billing senders, quarter by quarter over 13 months; one helper per mailbox.
3. Sort what it finds into subscriptions, usage-based bills, recurring bills and things not counted.
4. One row per plan, with the price from the newest receipt (body, then PDF, then a payment summary, else "not shown").
5. Flag renewals soon, paying twice, failing payments, price rises, trials and probably-forgotten plans.
6. Write `subscriptions.json`, run `scripts/build.py`, open the page in the side panel.

## Rules

- Read-only: never cancels, unsubscribes, replies or archives.
- Never estimates a price; unknowns are shown as unknown.
- Usage-based bills and rent, utilities or insurance are kept out of the subscription total.
- A share version rounds prices into ranges and drops card digits, email addresses and links.
