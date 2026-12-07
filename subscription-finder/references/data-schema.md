# subscriptions.json

The builder reads this file and writes the page. Every field the page shows comes from here; the builder computes only monthly equivalents, totals, ranges for the share page, and the next-30-days list.

```json
{
  "title": "Your subscriptions",
  "today": "2026-12-07",
  "lookback": { "from": "2025-11-07", "to": "2026-12-07" },
  "fx": { "base": "USD", "rates": { "EUR": 1.05, "GBP": 1.27 }, "note": "Rates looked up 2026-12-07" },
  "accounts": [
    {
      "id": "personal",
      "label": "Personal Gmail",
      "email": "sam@example.com",
      "state": "ok",
      "earliest_seen": "2025-11-07",
      "web_url": "https://mail.google.com/mail/?authuser=sam@example.com#all/{id}"
    }
  ],
  "items": [
    {
      "name": "Claude",
      "plan": "Max",
      "kind": "subscription",
      "category": "AI",
      "price": 217.75,
      "currency": "USD",
      "cycle": "monthly",
      "last_charge": "2026-11-08",
      "next_renewal": "2026-12-08",
      "next_estimated": false,
      "payment": "Link",
      "account": "personal",
      "billed_to": null,
      "status": "active",
      "evidence": { "tier": "receipt", "message_id": "1a1bc227d1dcb1cf" },
      "price_before": null,
      "history": [],
      "note": ""
    }
  ],
  "flags": [
    {
      "type": "renews_soon",
      "item": "Claude",
      "title": "Claude Max renews tomorrow",
      "detail": "$217.75 on Dec 8, from your personal account"
    }
  ],
  "not_counted": [
    { "name": "Porkbun", "reason": "one domain purchase, not recurring" }
  ]
}
```

## Fields

- `today`: the run date, `YYYY-MM-DD`. The next-30-days list counts from it.
- `fx`: optional. `rates` converts one unit of each currency into `base`. Leave it out when every price is in one currency; without a rate for a currency, its plans are totalled separately.
- `accounts[].state`: `ok`, `needs_access` or `empty`.
- `accounts[].web_url`: optional. A link pattern with `{id}` where the message id goes; rows then open their evidence email. For Gmail use `https://mail.google.com/mail/?authuser=<email>#all/{id}` so the right account opens. Leave it out when unsure.
- `items[].kind`: `subscription` (in the total), `usage` (varies; shown apart) or `bill` (rent, utilities, phone, insurance; shown apart).
- `items[].category`: a short word such as AI, News, Music & video, Software, Cloud, Security, Food, Fitness, Phone & internet, Other. The page colours rows and the spending bar by it.
- `items[].price`: a number, or `null` when no email shows it. Never estimate.
- `items[].cycle`: `weekly`, `monthly`, `quarterly` or `yearly`.
- `items[].next_estimated`: `true` when you computed the date from the cycle rather than read it in an email.
- `items[].status`: `active`, `trial`, `failing`, `recovered`, `paused` or `ended`. Ended plans show in their own group and are not totalled.
- `items[].evidence.tier`: `receipt`, `renewal_notice`, `summary` or `failure_notice`.
- `items[].price_before`: the older, lower price when it went up.
- `items[].history`: for usage rows, the last few amounts, newest first, e.g. `[350.15, 312.40, 298.02]`.
- `flags[].type`: `renews_soon`, `paying_twice`, `failing`, `price_up`, `trial`, `forgotten`. Order them as they should appear.
- `items[].id`: optional unique id. Give one when two rows share a name (the same service on two accounts), so a flag can point at the right row.
- `flags[].item`: the `id` (or, when unique, the `name`) of the row it is about, so the card opens its email.
- `flags[].title`: one short sentence. The share page shows titles only, so keep amounts and other people's names in `detail`, not the title.
