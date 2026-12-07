#!/usr/bin/env python3
"""Build the subscriptions page: python3 build.py <folder>

Reads <folder>/subscriptions.json (see references/data-schema.md) and writes
subscriptions.html (private) and subscriptions-share.html (prices as ranges, no
card digits, email addresses or email links) into the same folder.
"""
import datetime as dt
import html
import json
import pathlib
import sys

ROOT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
DATA = json.loads((ROOT / "subscriptions.json").read_text(encoding="utf-8"))

FACTOR = {"weekly": 52 / 12, "monthly": 1.0, "quarterly": 1 / 3, "yearly": 1 / 12}
CYCLE_SHORT = {"weekly": "wk", "monthly": "mo", "quarterly": "qtr", "yearly": "yr"}
CYCLE_WORD = {"weekly": "Weekly", "monthly": "Monthly", "quarterly": "Quarterly", "yearly": "Yearly"}
SYMBOL = {"USD": "$", "EUR": "€", "GBP": "£", "CAD": "CA$", "AUD": "A$", "JPY": "¥", "CHF": "CHF "}
PALETTE = ["#2f6f4f", "#3a78c9", "#e0663a", "#8b5cf6", "#c98a12", "#0f9d9a", "#c2410c", "#4f46e5", "#be185d", "#6b7280"]
FLAG_COLOR = {
    "renews_soon": "#c98a12",
    "paying_twice": "#8b5cf6",
    "failing": "#d0453a",
    "price_up": "#e0663a",
    "trial": "#3a78c9",
    "forgotten": "#8a8c85",
}
FLAG_LABEL = {
    "renews_soon": "Renews soon",
    "paying_twice": "Paying twice",
    "failing": "Payment failing",
    "price_up": "Price went up",
    "trial": "Trial",
    "forgotten": "Probably forgotten",
}
STATUS_WORD = {"trial": "Trial", "failing": "Failing", "recovered": "Recovered", "paused": "Paused", "ended": "Ended"}
TIER_WORD = {"renewal_notice": "renewal notice only", "summary": "from a payment summary", "failure_notice": "failed-payment email only"}


def esc(s):
    return html.escape("" if s is None else str(s))


def num(v, field):
    if v is None:
        return None
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise SystemExit(f"subscriptions.json: {field} must be a number or null, got {v!r}")
    return float(v)


def day(s):
    return dt.date.fromisoformat(s) if s else None


TODAY = day(DATA.get("today")) or dt.date.today()
FX = DATA.get("fx") or {}
BASE = FX.get("base") or "USD"
RATES = {k: num(v, f"fx.rates.{k}") for k, v in (FX.get("rates") or {}).items()}
RATES[BASE] = 1.0
ACCOUNTS = {a["id"]: a for a in DATA.get("accounts", [])}
ITEMS = DATA.get("items", [])


def money(v, cur, whole=False):
    sym = SYMBOL.get(cur, cur + " ")
    if whole or float(v).is_integer():
        return f"{sym}{v:,.0f}"
    return f"{sym}{v:,.2f}"


def bucket(v, cur):
    """A rounded range for the share page."""
    sym = SYMBOL.get(cur, cur + " ")
    edges = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000]
    if v < edges[0]:
        return f"under {sym}{edges[0]}"
    for lo, hi in zip(edges, edges[1:]):
        if v < hi:
            return f"{sym}{lo}–{hi:,}"
    return f"over {sym}{edges[-1]:,}"


def fmt_day(d):
    return f"{d.strftime('%b')} {d.day}"


def monthly(item):
    """Monthly equivalent in BASE, or None when the price or rate is unknown."""
    price = num(item.get("price"), f"{item.get('name')}.price")
    if price is None:
        return None
    rate = RATES.get(item.get("currency") or BASE)
    if rate is None:
        return None
    return price * FACTOR.get(item.get("cycle"), 1.0) * rate


def counts_in_total(item):
    return item.get("kind", "subscription") == "subscription" and item.get("status") not in ("ended", "paused")


subs = [i for i in ITEMS if counts_in_total(i)]
total_m = sum(m for m in (monthly(i) for i in subs) if m is not None)
unpriced = [i for i in subs if num(i.get("price"), "price") is None]
unconverted = {}
for i in subs:
    p = num(i.get("price"), "price")
    if p is not None and RATES.get(i.get("currency") or BASE) is None:
        cur = i["currency"]
        unconverted[cur] = unconverted.get(cur, 0) + p * FACTOR.get(i.get("cycle"), 1.0) * 12

# Category colours, biggest spend first.
cat_spend = {}
for i in subs:
    cat_spend[i.get("category") or "Other"] = cat_spend.get(i.get("category") or "Other", 0) + (monthly(i) or 0)
for i in ITEMS:
    cat_spend.setdefault(i.get("category") or "Other", 0)
CAT_COLOR = {c: PALETTE[n % len(PALETTE)] for n, c in enumerate(sorted(cat_spend, key=lambda c: -cat_spend[c]))}


def link(item_or_name, share):
    if share:
        return None
    item = item_or_name if isinstance(item_or_name, dict) else (
        next((i for i in ITEMS if i.get("id") == item_or_name), None)
        or next((i for i in ITEMS if i.get("name") == item_or_name), None))
    if not item:
        return None
    ev = item.get("evidence") or {}
    acc = ACCOUNTS.get(item.get("account")) or {}
    if ev.get("url"):
        return ev["url"]
    if acc.get("web_url") and ev.get("message_id"):
        return acc["web_url"].replace("{id}", str(ev["message_id"]))
    return None


def price_text(item, share):
    p = num(item.get("price"), "price")
    cur = item.get("currency") or BASE
    if p is None:
        return '<span class="muted">Price not shown</span>'
    shown = esc(bucket(p, cur)) if share else esc(money(p, cur))
    return f'{shown}<small>/{CYCLE_SHORT.get(item.get("cycle"), "mo")}</small>'


def monogram(item):
    name = (item.get("name") or "?").strip()
    return f'<span class="mono" style="background:{CAT_COLOR.get(item.get("category") or "Other")}">{esc(name[:1].upper())}</span>'


def row(item, share, usage=False):
    bits = [item.get("plan")]
    if item.get("next_renewal") and item.get("status") not in ("ended", "paused"):
        d = day(item["next_renewal"])
        bits.append(("Renews ~" if item.get("next_estimated") else "Renews ") + fmt_day(d))
    if not share and item.get("payment"):
        bits.append(item["payment"])
    if not share and item.get("billed_to"):
        bits.append(f"billed to {item['billed_to']}")
    tier = (item.get("evidence") or {}).get("tier")
    if tier in TIER_WORD:
        bits.append(TIER_WORD[tier])
    sub = " · ".join(esc(b) for b in bits if b)
    status = item.get("status")
    pill = f'<span class="pill pill-{esc(status)}">{STATUS_WORD[status]}</span>' if status in STATUS_WORD else ""
    if usage:
        hist = [num(h, "history") for h in (item.get("history") or []) if h is not None][:6]
        spark = ""
        if len(hist) > 1:
            top = max(hist) or 1
            spark = '<span class="spark">' + "".join(
                f'<i style="height:{max(3, round(18 * h / top))}px"></i>' for h in reversed(hist)
            ) + "</span>"
        p = num(item.get("price"), "price")
        cur = item.get("currency") or BASE
        right = ('<span class="muted">Not shown</span>' if p is None else
                 (esc(bucket(p, cur)) if share else esc(money(p, cur))) + '<small>latest</small>')
        right = spark + f'<span class="amt">{right}</span>'
    else:
        right = f'<span class="amt">{price_text(item, share)}</span>'
    href = link(item, share)
    tag, attrs = ("a", f' href="{esc(href)}" target="_blank" rel="noopener"') if href else ("div", "")
    return (f'<{tag} class="row"{attrs}>{monogram(item)}<span class="who"><b>{esc(item.get("name"))}{pill}</b>'
            f'<span class="sub">{sub}</span></span><span class="right">{right}</span></{tag}>')


def section(title, body, note=""):
    if not body:
        return ""
    n = f'<span class="note">{esc(note)}</span>' if note else ""
    return f'<section><h2>{esc(title)}{n}</h2>{body}</section>'


def render(share):
    a = []
    accounts_ok = [x for x in DATA.get("accounts", []) if x.get("state", "ok") == "ok"]
    lb = DATA.get("lookback") or {}
    span = ""
    if lb.get("from") and lb.get("to"):
        f, t = day(lb["from"]), day(lb["to"])
        span = f"{f.strftime('%b %Y')} – {t.strftime('%b %Y')}"
    n_inbox = len(accounts_ok)
    kicker = f"From {n_inbox} inbox{'es' if n_inbox != 1 else ''}" + (f" · {span}" if span else "")

    if share:
        big = f"about {money(round(total_m / 10) * 10, BASE, whole=True)}"
        yearly = f"about {money(round(total_m * 12 / 100) * 100, BASE, whole=True)} a year"
    else:
        big = money(total_m, BASE, whole=True)
        yearly = f"{money(total_m * 12, BASE, whole=True)} a year"
    extra = []
    extra.append(f"{len(subs)} subscription{'s' if len(subs) != 1 else ''}")
    if unpriced:
        extra.append(f"{len(unpriced)} without a price in email")
    for cur, yr in unconverted.items():
        extra.append(f"plus {bucket(yr, cur) if share else money(yr, cur, whole=True)} a year in {cur}, not converted")

    # Per-account split, when plans come from more than one account
    per_acc = {}
    for i in subs:
        m = monthly(i)
        if m is not None:
            per_acc[i.get("account")] = per_acc.get(i.get("account"), 0) + m
    split = ""
    if len(per_acc) > 1:
        parts = []
        for acc_id, m in sorted(per_acc.items(), key=lambda kv: -kv[1]):
            label = (ACCOUNTS.get(acc_id) or {}).get("label") or acc_id or "Other"
            amount = f"about {money(round(m / 10) * 10, BASE, whole=True)}" if share else money(m, BASE, whole=True)
            parts.append(f'<span><b>{esc(amount)}</b> {esc(label)}</span>')
        split = f'<div class="split">{"".join(parts)}</div>'

    # Spending bar
    segs, legend = [], []
    for c, v in sorted(cat_spend.items(), key=lambda kv: -kv[1]):
        if v <= 0 or total_m <= 0:
            continue
        pct = 100 * v / total_m
        segs.append(f'<i style="width:{pct:.2f}%;background:{CAT_COLOR[c]}"></i>')
        legend.append(f'<span><i style="background:{CAT_COLOR[c]}"></i>{esc(c)} <b>{round(pct)}%</b></span>')

    a.append(f"""<header class="hero">
<div class="kicker">{esc(DATA.get('title') or 'Your subscriptions')}</div>
<div class="big">{esc(big)}<span>a month</span></div>
<div class="yearly">{esc(yearly)} · {esc(' · '.join(extra))}</div>
{split}
{f'<div class="bar">{"".join(segs)}</div><div class="legend">{"".join(legend)}</div>' if segs else ''}
<div class="kicker2">{esc(kicker)}{' · Shared view: prices rounded' if share else ''}</div>
</header>""")

    # Needs a look
    cards = []
    for fl in DATA.get("flags", []):
        color = FLAG_COLOR.get(fl.get("type"), "#8a8c85")
        href = link(fl.get("item"), share)
        detail = "" if share else (f'<p>{esc(fl.get("detail"))}</p>' if fl.get("detail") else "")
        tag, attrs = ("a", f' href="{esc(href)}" target="_blank" rel="noopener" title="Open the email"') if href else ("div", "")
        arrow = '<span class="go" aria-hidden="true">↗</span>' if href else ""
        cards.append(f'<{tag} class="flag" style="--c:{color}"{attrs}>{arrow}<span class="ftype">{esc(FLAG_LABEL.get(fl.get("type"), "Look"))}</span>'
                     f'<b>{esc(fl.get("title"))}</b>{detail}</{tag}>')
    a.append(section("Needs a look", f'<div class="flags">{"".join(cards)}</div>' if cards else ""))

    # Next 30 days
    soon = []
    for i in ITEMS:
        if i.get("status") in ("ended", "paused") or not i.get("next_renewal"):
            continue
        d = day(i["next_renewal"])
        if TODAY <= d <= TODAY + dt.timedelta(days=30):
            soon.append((d, i))
    soon.sort(key=lambda x: x[0])

    def in_base(i):
        p = num(i.get("price"), "price")
        r = RATES.get(i.get("currency") or BASE)
        return None if p is None or r is None else p * r

    if soon:
        per_day = {}
        for d, i in soon:
            per_day.setdefault(d, []).append(i)
        top = max([sum(in_base(i) or 0 for i in v) for v in per_day.values()] + [1])
        cols = []
        for k in range(31):
            d = TODAY + dt.timedelta(days=k)
            its = per_day.get(d, [])
            amount = sum(in_base(i) or 0 for i in its)
            label = ""
            if k == 0 or d.day == 1:
                label = f'<em>{d.strftime("%b")} {d.day}</em>'
            if its:
                h = max(6, round(56 * (amount / top) ** 0.5)) if amount else 6
                big = max(its, key=lambda i: in_base(i) or 0)
                tip = ", ".join(i.get("name") or "" for i in its) + f" · {fmt_day(d)}"
                cols.append(f'<span class="col" title="{esc(tip)}"><i style="height:{h}px;background:{CAT_COLOR.get(big.get("category") or "Other")}"></i>{label}</span>')
            else:
                cols.append(f'<span class="col"><i class="empty"></i>{label}</span>')
        due = sum(in_base(i) or 0 for _, i in soon)
        due_txt = (f"about {money(round(due / 10) * 10, BASE, whole=True)}" if share else money(due, BASE, whole=True))
        biggest = sorted(soon, key=lambda x: -(in_base(x[1]) or 0))[:5]
        lines = []
        for d, i in sorted(biggest, key=lambda x: x[0]):
            est = "about " if i.get("next_estimated") else ""
            n_days = (d - TODAY).days
            when = (f"{est}today" if n_days == 0 else f"{est}tomorrow" if n_days == 1 else f"in {est}{n_days} days")
            est = ""
            p = num(i.get("price"), "price")
            cur = i.get("currency") or BASE
            amount = "—" if p is None else (bucket(p, cur) if share else money(p, cur))
            lines.append(f'<div class="due"><span class="d">{esc(fmt_day(d))}</span><span class="n">{esc(i.get("name"))}'
                         f'<small>{esc(i.get("plan") or "")}{" · " if i.get("plan") else ""}{esc(est + when)}</small></span>'
                         f'<span class="amt">{esc(amount)}</span></div>')
        more = len(soon) - len(biggest)
        more_txt = f'<div class="more">and {more} smaller charge{"s" if more != 1 else ""}</div>' if more > 0 else ""
        body = (f'<div class="strip-card"><div class="strip">{"".join(cols)}</div>'
                f'<div class="dues">{"".join(lines)}{more_txt}</div></div>')
        a.append(section("Next 30 days", body, f"{len(soon)} charges · {due_txt}"))

    def by_cost(i):
        m = monthly(i)
        return -(m if m is not None else -1)

    active = sorted(subs, key=by_cost)
    a.append(section("Subscriptions", "".join(row(i, share) for i in active), "Sorted by cost"))
    usage = [i for i in ITEMS if i.get("kind") == "usage" and i.get("status") != "ended"]
    a.append(section("Usage-based", "".join(row(i, share, usage=True) for i in sorted(usage, key=by_cost)), "Varies; not in the total"))
    bills = [i for i in ITEMS if i.get("kind") == "bill" and i.get("status") != "ended"]
    a.append(section("Recurring bills", "".join(row(i, share) for i in sorted(bills, key=by_cost)), "Not in the total"))
    ended = [i for i in ITEMS if i.get("status") in ("ended", "paused")]
    a.append(section("Ended or paused", "".join(row(i, share) for i in ended)))

    # Footer
    nc = DATA.get("not_counted", [])
    nc_html = ""
    if nc:
        lis = "".join(f'<li><b>{esc(x.get("name"))}</b> {esc(x.get("reason"))}</li>' for x in nc)
        nc_html = f'<details><summary>Not counted ({len(nc)})</summary><ul>{lis}</ul></details>'
    acc_bits = []
    state_word = {"ok": "read", "needs_access": "could not be read", "empty": "empty"}
    for x in DATA.get("accounts", []):
        label = x.get("label") or x.get("id")
        if not share and x.get("email"):
            label += f" ({x['email']})"
        acc_bits.append(f"{label}: {state_word.get(x.get('state', 'ok'), x.get('state'))}")
    fx_note = f" · {FX['note']}" if FX.get("note") and not share else ""
    a.append(f"""<footer>{nc_html}
<p>{esc(' · '.join(acc_bits))}{esc(fx_note)}</p>
<p>Read-only. Nothing was cancelled or changed. Made by Bonsai from your email.</p></footer>""")

    return PAGE.replace("{{TITLE}}", esc(DATA.get("title") or "Your subscriptions")).replace("{{BODY}}", "\n".join(x for x in a if x))


PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{{TITLE}}</title>
<style>
:root{--bg:#f6f5f1;--card:#fff;--ink:#1c1d1a;--muted:#6d6f68;--line:rgba(28,29,26,.08);--soft:rgba(28,29,26,.04)}
@media (prefers-color-scheme:dark){:root{--bg:#141513;--card:#1c1e1b;--ink:#f0eee8;--muted:#9a9c94;--line:rgba(240,238,232,.09);--soft:rgba(240,238,232,.05)}}
*{box-sizing:border-box;margin:0;padding:0}
body{background:var(--bg);color:var(--ink);font:15px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text","Inter",system-ui,sans-serif;-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
main{max-width:680px;margin:0 auto;padding:28px 20px 48px}
.hero{padding:6px 2px 26px}
.kicker{font-size:13px;font-weight:600;color:var(--muted)}
.big{font-size:clamp(48px,13vw,76px);font-weight:760;letter-spacing:-.035em;line-height:1;margin-top:10px}
.big span{font-size:17px;font-weight:500;letter-spacing:0;color:var(--muted);margin-left:8px}
.yearly{margin-top:10px;color:var(--muted);font-size:14px}
.bar{display:flex;height:10px;border-radius:99px;overflow:hidden;margin-top:20px;gap:2px;background:var(--soft)}
.bar i{display:block;height:100%}
.legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:10px;font-size:12.5px;color:var(--muted)}
.legend span{display:inline-flex;align-items:center;gap:6px}
.legend i{width:8px;height:8px;border-radius:2px;display:inline-block}
.legend b{color:var(--ink);font-weight:600}
.kicker2{margin-top:16px;font-size:12px;color:var(--muted)}
.split{display:flex;flex-wrap:wrap;gap:6px;margin-top:14px}
.split span{background:var(--card);border:1px solid var(--line);border-radius:99px;padding:4px 11px;font-size:12.5px;color:var(--muted)}
.split b{color:var(--ink);font-weight:650;margin-right:3px}
section{margin-top:22px}
h2{font-size:13px;font-weight:650;color:var(--muted);margin:0 4px 10px;display:flex;justify-content:space-between;align-items:baseline}
h2 .note{font-weight:500;font-size:12px}
.flags{display:grid;gap:8px}
.flag{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px 16px 14px 18px;position:relative;overflow:hidden}
.flag:before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--c)}
.ftype{display:block;font-size:11.5px;font-weight:650;color:var(--c);margin-bottom:3px;letter-spacing:.01em}
.flag b{font-size:15.5px;font-weight:620;display:block}
.flag p{color:var(--muted);font-size:13.5px;margin-top:2px}
a.flag{color:inherit;text-decoration:none;display:block}
a.flag:hover{background:var(--soft)}
.flag .go{position:absolute;right:14px;top:12px;color:var(--muted);font-size:14px}
.strip-card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 14px 6px}
.strip{display:flex;align-items:flex-end;gap:3px;height:76px;padding-bottom:18px;position:relative}
.col{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;position:relative}
.col i{display:block;width:100%;max-width:12px;border-radius:3px}
.col i.empty{height:3px;background:var(--line);border-radius:2px}
.col em{position:absolute;bottom:-18px;left:0;font-style:normal;font-size:10.5px;color:var(--muted);white-space:nowrap;font-weight:600}
.dues{margin-top:12px;border-top:1px solid var(--line)}
.due{display:flex;align-items:baseline;gap:12px;padding:9px 2px;border-bottom:1px solid var(--line)}
.due:last-child{border-bottom:0}
.due .d{flex:none;width:46px;font-size:12.5px;font-weight:650;color:var(--muted)}
.due .n{flex:1;min-width:0;font-weight:600;font-size:14px}
.due .n small{font-weight:500;color:var(--muted);font-size:12px;margin-left:8px}
.more{font-size:12.5px;color:var(--muted);padding:6px 2px 10px}
section > .row:first-of-type,section > .soon:first-of-type{border-top-left-radius:14px;border-top-right-radius:14px}
.row,.soon{display:flex;align-items:center;gap:12px;background:var(--card);border-left:1px solid var(--line);border-right:1px solid var(--line);padding:11px 14px;color:inherit;text-decoration:none}
section > .row:first-of-type,section > .soon:first-of-type{border-top:1px solid var(--line)}
section > .row:last-child,section > .soon:last-child{border-bottom:1px solid var(--line);border-bottom-left-radius:14px;border-bottom-right-radius:14px}
a.row:hover{background:var(--soft)}
.mono{flex:none;width:32px;height:32px;border-radius:9px;color:#fff;display:grid;place-items:center;font-weight:700;font-size:14px}
.who{flex:1;min-width:0;display:flex;flex-direction:column}
.who b{font-weight:600;font-size:14.5px;display:flex;align-items:center;gap:7px}
.sub{color:var(--muted);font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.right{display:flex;align-items:center;gap:10px;flex:none}
.amt{font-weight:620;font-size:14.5px;text-align:right;white-space:nowrap}
.amt small{font-weight:500;color:var(--muted);font-size:12px;margin-left:2px}
.muted{color:var(--muted);font-weight:500;font-size:13px}
.pill{font-size:11px;font-weight:650;padding:1px 7px;border-radius:99px;background:var(--soft);color:var(--muted)}
.pill-failing{background:rgba(208,69,58,.12);color:#d0453a}
.pill-trial{background:rgba(58,120,201,.12);color:#3a78c9}
.pill-recovered{background:rgba(47,111,79,.12);color:#2f8f5f}
.date{flex:none;width:40px;height:42px;border-radius:10px;background:var(--soft);display:flex;flex-direction:column;align-items:center;justify-content:center;font-weight:700;font-size:16px;line-height:1}
.date small{font-size:10px;font-weight:650;color:var(--muted);text-transform:uppercase;margin-bottom:3px}
.spark{display:flex;align-items:flex-end;gap:2px;height:18px}
.spark i{display:block;width:4px;border-radius:1px;background:var(--muted);opacity:.45}
.spark i:last-child{opacity:.9}
footer{margin-top:28px;padding:0 4px;color:var(--muted);font-size:12.5px}
footer p{margin-top:8px}
details summary{cursor:pointer;font-weight:600;color:var(--ink);font-size:13px}
details ul{margin:8px 0 0 18px}
details li{margin-top:4px}
details li b{color:var(--ink);font-weight:600;margin-right:4px}
</style></head><body><main>
{{BODY}}
</main></body></html>
"""

(ROOT / "subscriptions.html").write_text(render(False), encoding="utf-8")
(ROOT / "subscriptions-share.html").write_text(render(True), encoding="utf-8")
print(f"Wrote {ROOT / 'subscriptions.html'} and {ROOT / 'subscriptions-share.html'}")
print(f"{len(subs)} subscriptions, {money(total_m, BASE)} a month in {BASE}")
