# Blocks and challenges

This page explains how reqfind recognises a blocked response, how it names the protection
vendor and the exact challenge kind, which challenges it can solve without a browser (a
proof-of-work solver and a Node sandbox for simple interstitials), which it cannot (Cloudflare
managed challenge, DataDome, PerimeterX, Kasada, Akamai sensor, IP bans), and what to do when
every recipe fails.

## Three questions for every response

```mermaid
flowchart LR
    R[Response] --> Q1{Blocked?}
    Q1 -- no --> OK["ok=True"]
    Q1 -- yes --> Q2[Which vendor?]
    Q2 --> Q3[Which challenge kind?]
    Q3 --> S{Solvable?}
    S -- yes --> SOLVE[Solve on the same session,<br/>re-send the request]
    S -- "browser-only" --> NB[Not attempted]
    S -- "IP block" --> IPB[Skip direct recipes,<br/>try proxy / other IP family]
```

1. **Is it blocked?** The rules are in [How it works](how-it-works.md#what-counts-as-blocked):
   gate statuses (`401`, `403`, `407`, `429`, `451`), `5xx`, empty bodies, vendor markers, and
   challenge wording on small pages. A `404` or `422` from the real site is **not** a block.
2. **Which vendor?** Set in `Response.vendor`, only when blocked.
3. **Which challenge kind?** Set in `Response.challenge`.

```python
r = x.get(url)
if not r.ok:
    print(r.status, r.vendor, r.challenge, r.title)
```

## Vendors

| `vendor` | Protection |
|---|---|
| `kasada` | Kasada |
| `cloudflare` | Cloudflare |
| `akamai` | Akamai Bot Manager / edge |
| `datadome` | DataDome |
| `perimeterx` | HUMAN / PerimeterX |
| `imperva` | Imperva / Incapsula |
| `aws-waf` | AWS WAF |
| `siteground` | SiteGround |

The first match wins. Kasada is checked before Akamai because Kasada sites behind Akamai's CDN
also carry Akamai cookies. DataDome behind Cloudflare's CDN is reported as `datadome` when no
Cloudflare block marker is present.

## Challenge kinds

| `challenge` | What it is | What can be done |
|---|---|---|
| `pow-sha256` | small SHA-256 proof-of-work page | **solved** in Python |
| `akamai-interstitial` | Akamai `bm-verify` challenge page | **solved** in the JS sandbox |
| `akamai-cookie` | Akamai `403` that hands out `bm_s` / `bm_so` / `_abck` cookies | **solved** by a cookie retry on the same jar and IP |
| `imperva-utmvc` | classic Incapsula `___utmvc` JavaScript cookie | **solved** in the JS sandbox |
| `sgcaptcha` | SiteGround meta-refresh proof-of-work | **tried** in the JS sandbox |
| `js-generic` | other scripted interstitial | **tried** in the JS sandbox |
| `akamai-behavioral` | Akamai `sec-cpt` behavioral challenge | needs a real browser |
| `akamai-sensor` | Akamai Bot Manager wants valid `sensor_data` (`_abck`) | needs a real browser |
| `imperva-abp` | Imperva Advanced Bot Protection (`reese84`) | needs a real browser |
| `cloudflare-challenge` | Cloudflare managed / Turnstile challenge | needs a real browser |
| `datadome` | DataDome captcha / device check | needs a real browser |
| `perimeterx` | HUMAN / PerimeterX press-and-hold | needs a real browser |
| `kasada` | Kasada `x-kpsdk` | needs a real browser |
| `aws-waf` | AWS WAF JS challenge (token via `challenge.js`) | needs a real browser |
| `imperva-block` | Incapsula "Request unsuccessful" incident page | change fingerprint, IP or pace |
| `cloudflare-ip-block` | Cloudflare "Attention Required" / error 1020 | **IP block**: proxy, other IP family, or wait |
| `datadome-ban` | DataDome "blocked visitor" (`dd={'t':'bv'}`) | **IP block**: proxy, other IP, or wait |
| `akamai-deny` | Akamai edge "Access Denied" with a Reference number | **IP block** (geo or IP rule): proxy or other IP |

Browser-only kinds validate real browser internals (device checks, sensor scripts, behaviour).
No HTTP client, however good its TLS fingerprint, can pass them. reqfind never tries.

## What reqfind can solve

Solving is on by default (`solve_challenges=True`). When a blocked response is solvable,
reqfind solves it **on the same session, fingerprint and IP**, then re-sends the original
request. Up to 3 distinct challenge pages can be chained in one request. `Response.solved`
tells you how:

```python
r = x.get(url)
print(r.solved)    # e.g. "pow-sha256", "js:akamai-interstitial", "js:generic", or None
```

### Proof of work (Python)

A small page (under 20 KB) with a `nonce`, a hex `target`, a `sha256(nonce + sep + n)` loop
and an XHR `POST` of `nonce=...&n=...` is recognised and solved in Python (capped at 50
million hashes). The answer is posted form-encoded as an XHR on the same session.
`Response.solved` is `"pow-sha256"`.

### Scripted interstitials (Node sandbox)

Other non-browser-only challenges on a page that looks scripted (at most 400 KB, with a
`<script>` or a meta refresh) run in a sandbox:

- Up to 8 scripts are run: inline scripts and **same-site** external scripts (each at most
  2 MB).
- They run in a separate `node` process with `--permission` (it may only read the sandbox
  file), a 256 MB heap, an empty environment (only `TZ`), and a 6-second budget.
- The page sees a fake browser that matches the recipe's User-Agent, platform and language
  (and the exit IP's location with `geoip=True`).
- The sandbox never touches the network. reqfind replays what the page did, **same site
  only**: cookies it set, XHR / fetch / beacon calls, form submits, and the first navigation
  or meta refresh.
- Timers are virtual, so a page that waits 5 seconds finishes at once. The real request then
  pauses for the waited time, capped at 6 seconds.
- `Response.solved` is `"js:<kind>"`, or `"js:generic"` for an unknown kind.

!!! note "Node is optional"
    The sandbox needs `node` on your `PATH`. Without it, only the proof-of-work solver runs.

### Cookie retry

An Akamai `403` that hands out cookies (`akamai-cookie`), and any other `403` that sets
cookies on a non-browser-only page, is re-sent with those cookies. See
[Cookie retry on 403](cookies-and-cache.md#cookie-retry-on-403).

### Turn solving off

```python
x = Client(solve_challenges=False)
```

## What reqfind cannot do

!!! warning "Browser-only walls"
    Cloudflare managed / Turnstile challenges, DataDome device checks, PerimeterX
    press-and-hold, Kasada, AWS WAF tokens, Akamai sensor and behavioral challenges, and
    Imperva ABP all need a real browser. reqfind detects them, stops spending requests on
    them (see [early stop](how-it-works.md#speed-ups-that-never-skip-a-working-recipe)), and
    ends in `AllBlockedError` if no recipe gets past.

Some sites with such a wall still let **some** browser fingerprints through on some pages
(for example a particular Safari profile, or an API path that is not behind the challenge).
That is what discovery is for. If nothing passes, look for another route: the site's JSON API,
an RSS feed, a mobile app API, or a real browser.

How often each vendor let a request client through, measured on 500 real sites (reqfind opened
85 of 125 Cloudflare, 18 of 30 Akamai and 7 of 14 DataDome sites; none of 3 Kasada sites):
[results by protection system](../research/sites-500-test.md#by-protection-system), and
[why the closed sites stayed closed](../research/sites-500-test.md#why-sites-stayed-closed).

### IP blocks

An IP block (`cloudflare-ip-block`, `datadome-ban`, `akamai-deny`) means the protection refuses
your **address**, not your fingerprint. During discovery every other direct recipe is skipped;
in production the timed re-tries are skipped and the fallbacks run at once. What helps:

1. Wait 5-10 minutes without sending requests to the site.
2. Try the other IP family: `Client(ip_version="v4")` or `"v6"`, `reqfind find --ip 4` /
   `--ip 6`.
3. Use a proxy, ideally residential and in the site's country. See [Proxies](proxies.md).

`reqfind find` exits with code `3` and prints "THIS IP IS BLOCKED" in this case.

## When everything is blocked: `AllBlockedError`

```python
from reqfind import Client, AllBlockedError

x = Client()
try:
    r = x.get("https://hard-site.example/")
except AllBlockedError as e:
    print(e)              # all 41 recipes blocked for https://hard-site.example/; see .attempts / .report()
    print(e.report())     # one line per attempt: recipe, status, vendor, title or error (-> note)
    challenges = {a["challenge"] for a in e.attempts}
```

| Attribute | Meaning |
|---|---|
| `e.url` | the URL |
| `e.attempts` | one dict per attempt: `recipe`, `ok`, `status`, `size`, `vendor`, `title`, `error`, `elapsed`, `retries`, `solved`, `challenge`, and optionally `raced`, `retry`, `note` |
| `e.report()` | the attempts as readable lines |

Read the `challenge` column: a browser-only kind on every fingerprint means no recipe will
pass; an IP-block kind means change the IP; a `429` means slow down. See
[Troubleshooting](troubleshooting.md).

In production, the pinned equivalent is `RecipeBroken`; see
[Dev: find, Prod: pin](access-strings.md#when-production-raises-recipebroken).

## Passing cookies obtained elsewhere

If you clear a browser-only challenge in a real browser, you can reuse its cookies, as long as
the request comes from the **same IP** with a fingerprint of the **same browser family and
version**:

```python
r = x.get("https://site.example/data", cookies={"cf_clearance": "...", "__cf_bm": "..."})
```

For a cleaner handoff, the native `Browser` can import cookies straight from a Playwright
context and checks that the User-Agent matches its spec:

```python
from reqfind.native import Browser

b = Browser.from_playwright(context, "chromium159", user_agent=ua)
r = b.goto("https://site.example/data")
```

See [HelloSession and Browser](../engine/sessions.md).
