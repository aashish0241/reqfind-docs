# ufcstore.com: what works without a browser

The goal: get ufcstore.com's data from plain Python, with no browser and no cookies, and know
exactly why its HTML pages do not load without a browser. The outcome: the `/api/` endpoints
answer any client once a site rule adds the store's site id; the HTML pages sit behind Akamai
Bot Manager's behavioral challenge, which only a real browser passes.

```python
import reqfind

r = reqfind.request("https://www.ufcstore.com/api/data/v1/team?locale=en-US&orgId=21&rids=50711%2C50865")
print(r.status)                                    # 200
print([t["name"] for t in r.json()["21"]])         # ['Islam Makhachev', 'Ilia Topuria']
```

!!! abstract "Summary"
    - **API: works.** `/api/` paths return 200 JSON from any client, plain `requests` included,
      when the `x-frg-st: 515637` site rule is applied (built in). About 35 req/s at
      concurrency 4.
    - **HTML: needs a real browser once.** Akamai's behavioral challenge (`sec-if-cpt`) withholds
      every page; reqfind does not run or fake it.
    - **Fresh specs pass the edge, old ones do not.** `brave159` and `chromium159` pass gate 1;
      `chrome145`, `firefox146` and `firefox156` get 403 Access Denied.
    - **Only real Brave 159 passes gate 3**; real Chromium 159 and real Firefox 156 / 158 are
      denied, so Firefox fails by site policy, not by fingerprint.
    - A `200` with a 2,501-byte body is Akamai's challenge page, not success.

    Measured 2026-12-22 from Nepal (NP). Akamai changes its rules over time: re-check with
    [`tools/ufcstore_bench.py`](#benchmark-tool) before relying on any number below.

## What works, at a glance

| Target | No browser, no cookies | Notes |
|---|---|---|
| `/api/data/v1/team?...` (fighters, teams) | **200 JSON** | site rule adds `x-frg-st: 515637`; any client works |
| `/api/experience/cartSummary` and other `/api/` paths | **200** (same rule) | same rule |
| `/`, `/en/`, any HTML page | **no**: Akamai behavioral challenge | real browser needed once; see [Limits and risks](#limits-and-risks) |

## Quick start

```bash
pip install -e ".[all]"          # from the repo root
```

```python
import reqfind

# GET is the default when only a URL is given
r = reqfind.request("https://www.ufcstore.com/api/data/v1/team?locale=en-US&orgId=21&rids=50711")
r.status, r.ok, r.recipe.key     # 200, True, 'requests/-/auto/default/none/direct'
r.json()["21"][0]["name"]        # 'Islam Makhachev'

# the method can still be given explicitly
r = reqfind.request("get", "https://www.ufcstore.com/api/experience/cartSummary")

# your own client: same rules apply
x = reqfind.Client()
x.get("https://www.ufcstore.com/api/data/v1/team?locale=en-US&orgId=21&rids=50711,50865")
```

The first call searches for a working method and caches it per host (`~/.cache/reqfind/recipes.json`).
Later calls reuse it: about 0.08 s each, against 0.7 s for the first.

**Response fields used most**

| Field | Meaning |
|---|---|
| `status` | HTTP status code |
| `ok` | got past the bot wall (a 4xx from the real application is still `ok`) |
| `text`, `json()` | body |
| `recipe` | method that produced it (client / fingerprint / HTTP version / warm-up / proxy) |
| `challenge` | when blocked: the kind of challenge met (`akamai-deny`, `akamai-behavioral`, ...) |


## Site rules

Some APIs answer only when a request carries a constant that the site's own front-end adds.
ufcstore's API needs its **site id** in the `x-frg-st` header, else:

```text
400 {"error":"","message":"Invalid Site Id:"}
```

reqfind keeps such constants in `reqfind/data/sites.json` and applies them per host and path:

```json
{"hosts": {"ufcstore.com": {
  "cookies": false,
  "rules": [{"paths": ["/api/"], "headers": {"x-frg-st": "515637"}}],
  "note": "public siteId of the page config (\"siteId\":515637) and the `st` cookie"}}}
```

| Key | Meaning |
|---|---|
| host key | registrable host; `ufcstore.com` also covers `www.ufcstore.com` |
| `rules[].paths` | path prefixes the headers apply to (`/api/` only: pages get none) |
| `rules[].headers` | headers added when the caller did not set them (caller always wins, case-insensitive) |
| `cookies: false` | **cookieless host** (see below) |

A cookieless host never keeps state: the cookie jar is emptied before and after each request, no
`Cookie` header is ever sent, nothing is stored on disk, and there is no home-page warm-up and no
cookie retry.

```python
from reqfind import sites
sites.rule_for("https://www.ufcstore.com/api/data/v1/team")
# SiteRule(host='ufcstore.com', headers={'x-frg-st': '515637'}, cookies=False, note='...')

reqfind.Client(site_rules=False)        # turn rules off
x.get(url, headers={"x-frg-st": "1"})   # override one value
```

Add a site by adding an entry to `sites.json`. Write in `note` where each value came from.


## Browser identities (hello specs)

reqfind's own HTTP library (`libreqhello`, see [Engine internals](../engine/internals.md)) sends a ClientHello, HTTP/2
preface and header order captured from a real browser. Specs live in `reqfind/native/specs/`.

| Spec | Captured from | JA4 | vs the real browser |
|---|---|---|---|
| `brave159` | Brave 159 | `t13d1516h2_8daaf6152771_806a8c22fdea` | identical |
| `chromium159` | Ubuntu snap Chromium 159 | `t13d1517h2_8daaf6152771_cb7bf5808d99` | identical |
| `firefox156` | installed Firefox 156 | `t13d1517h2_8daaf6152771_3cbfd9057e0d` | identical incl. JA3 |
| `chrome145` | Chromium 145 (Playwright) | `t13d1516h2_8daaf6152771_d8a2da3f94cd` | identical, **outdated** |
| `firefox146` | Firefox 146 (Playwright) | | identical, **outdated** |

- `brave159`: JA3N, JA4, peetprint, Akamai H2 and header order all identical.
- `chromium159`, `firefox156`: ClientHello 0 fields differ. `firefox156` was captured from
  `/usr/bin/firefox`.
- Outdated specs are kept but refused at Akamai's edge; see
  [Keeping hello specs current](spec-refresh-plan.md).

**JA3 vs JA3N vs JA4.** Chrome-family browsers shuffle their TLS extension order on every
connection, so their plain **JA3 hash changes every time**, for the real browser too. Compare
**JA3N** (extensions sorted) or **JA4** (stable by design). Firefox does not shuffle, so its
JA3 is stable and matches exactly.

What changed between versions (and why old specs are refused at the edge):

| | Chrome 145 | Chromium 159 | Brave 159 | Firefox 146 | Firefox 156 |
|---|---|---|---|---|---|
| extension 51764 (0xCA34) | no | **yes** | no | | |
| ML-DSA sig. algs 0x0904–0x0906 | no | **yes** | **yes** | | |
| ciphers | 16 | 15 | 15 | 17 | **15** |
| GREASE ECH payload | 144–240 | 144–240 | 144–240 | 239 | **240** |
| `Accept: image/jxl` | no | **yes** | **yes** | | |

**Brave's Accept-Language.** Real Brave randomises ("farbles") the q-value per site and session:
`en-US,en;q=0.6` on one site, `q=0.9` on another. `brave159` does the same through `Browser`
(`accept_language_farble` in the spec). Other specs send their captured value unchanged.

```python
from reqfind.native import Browser
with Browser("brave159") as b:                 # one tab = one session seed
    r = b.fetch("https://www.ufcstore.com/api/data/v1/team?locale=en-US&orgId=21&rids=50711",
                headers={"x-frg-st": "515637"})
```

Check what a spec sends: `Browser(spec).goto("https://tls.peet.ws/api/all").json()`.


## How ufcstore.com decides

ufcstore.com is behind **Akamai Bot Manager**. A request meets up to three gates:

| Gate | Checks | Passes | Refused |
|---|---|---|---|
| **1. Edge** (first request) | TLS, HTTP/2, headers, browser version | `brave159`, `chromium159` | plain clients, `chrome145`, `firefox146`, `firefox156` |
| **2. Behavioral challenge** (`sec-if-cpt`) | Akamai's script in a real browser | real browsers | reqfind (does not run or fake it) |
| **3. After the challenge** | the data from gate 2 | real Brave 159 | real Chromium 159, real Firefox 156 / 158 |

- **Gate 1** refusals are **403 Access Denied**. "Plain clients" means `requests`, or curl
  without a browser fingerprint.
- **Gate 2** collects browser and interaction data in a real browser.
- **Gate 3**: with real Brave 159 the store loads; the others get Access Denied.

- **Firefox** is refused even when byte-identical to the installed Firefox, because the real
  Firefox is refused too. That is the site's policy, not a fingerprint problem.
- **`/api/` paths** skip gates 1–3. They need only the site id header, which is why the API works
  from plain `requests`.

Discovery reflects this. An `akamai-deny` on a plain client skips the other plain clients and
keeps trying browser fingerprints; it is treated as an IP block only after 4 distinct browser
fingerprints are denied too. A `sec-if-cpt` page is classified `akamai-behavioral`, a
browser-only challenge, so reqfind never sends it a fake answer. A fake answer gets the
fingerprint refused afterwards.


## Reading a result

```text
brave159     200 2501 akamai-behavioral | cookies sent: False
chromium159  200 2501 akamai-behavioral | cookies sent: False
```

| Field | Meaning |
|---|---|
| `brave159` | the identity used |
| `200` | gate 1 passed: the edge did not answer 403 |
| `2501` | body size. The real `/en/` page is ~173,000 bytes, so this is a substitute page |
| `akamai-behavioral` | the substitute is Akamai's gate 2 challenge page |
| `cookies sent: False` | a clean first visit, no Cookie header |

So **200 does not mean success here**: the fingerprint is accepted, the content is withheld
until a real browser passes the challenge. On `reqfind.request(...)` this surfaces as
`AllBlockedError` with `challenge="akamai-behavioral"` in `e.attempts`.

```python
try:
    reqfind.request("https://www.ufcstore.com/en/")
except reqfind.AllBlockedError as e:
    print(e.report())
# requests/-/auto/default/none/direct          403  Access Denied
# hello/brave159/auto/default/none/direct      200  (akamai-behavioral)
# ...
```


## Benchmark tool

`tools/ufcstore_bench.py`

```bash
# API, no browser, no cookies (what reqfind.request does)
python tools/ufcstore_bench.py direct -n 50 -c 4
python tools/ufcstore_bench.py direct --spec brave159 --spec firefox156 --cart

# gate 1 only: what each spec gets on the first request
python tools/ufcstore_bench.py edge

# HTML pages: real Brave passes the challenge once, reqfind reuses its cookies
python tools/ufcstore_bench.py earn -o ufc_state.json
python tools/ufcstore_bench.py run --state ufc_state.json --spec brave159 -n 30 -c 4
```

| Mode | Browser | Cookies | Reaches |
|---|---|---|---|
| `direct` | none | none | `/api/` |
| `edge` | none | none | gate 1 result per spec |
| `earn` + `run` | installed Brave, once | Brave's validated cookies | `/en/` and the API |

Output is one JSON line per spec:

```json
{"spec": "brave159", "mode": "direct", "api": {"requests": 50, "ok": 50, "success_rate": 1.0,
 "rps": 35.6, "ms_p50": 98.4, "ms_p95": 210.1, "proto": ["HTTP/2.0"]}}
```

Measured 2026-12-22, `direct`, concurrency 4:

| Spec | Requests | 200 | p50 | p95 | req/s |
|---|---:|---:|---:|---:|---:|
| `brave159` | 50 | 50 | 98 ms | 210 ms | 35.6 |
| `chromium159` | 50 | 50 | 97 ms | 219 ms | 35.3 |
| `firefox156` | 30 | 30 | 99 ms | 859 ms | 23.0 |
| `chrome145` | 30 | 30 | 100 ms | 193 ms | 33.9 |

`run` mode on `/en/` with Brave's cookies: 30/30 on `brave159` and `chromium159`. `ak_bmsc`
lives 2 hours; run `earn` again when `run` starts reporting `akamai-behavioral`.


## Capturing a browser yourself

Make a spec from any installed browser. Nothing leaves the machine except the
`tls.peet.ws` capture.

```bash
# Chromium family (Brave, Chrome, snap Chromium): Playwright with --executable
E=/opt/brave.com/brave/brave
python tools/hello_capture.py chromium -n 12 --raw --executable $E -o hello.json
python tools/hello_capture.py h1 chromium --executable $E -o h1.json
python tools/hello_capture.py peet chromium --executable $E -o peet.json

# Your own Firefox (distro / snap / tarball): driven by geckodriver automatically
E=/usr/bin/firefox
python tools/hello_capture.py firefox -n 12 --raw --executable $E -o hello.json
python tools/hello_capture.py h1 firefox --executable $E -o h1.json
python tools/hello_capture.py peet firefox --executable $E -o peet.json

# spec + verification
python tools/hello_spec.py hello.json --name firefox156 --family firefox --h2 peet.json --h1 h1.json \
    -o reqfind/native/specs/firefox156.json
python tools/hello_capture.py hello firefox156 -n 16 -o ours.json
python tools/hello_capture.py diff hello.json ours.json       # must print: 0 field(s) differ
```

`--driver playwright|selenium` overrides the choice (`auto`: geckodriver for a Firefox that
is not a Playwright build). Stock Firefox needs `geckodriver` on `PATH` and `pip install selenium`.


## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `400 Invalid Site Id` | `x-frg-st` missing (rules off, or a path outside `/api/`) | keep `site_rules=True`; or pass `headers={"x-frg-st": "515637"}` |
| `400 Invalid Site Id` with the rule on | the store changed its site id | read `"siteId"` in a real browser; update `sites.json` |
| `AllBlockedError`, `akamai-behavioral` | an HTML page | use the API, or `earn` + `run` |
| `403 Access Denied` (`akamai-deny`) on every spec | IP/region refused, or spec outdated | re-capture a current browser; try a proxy in the site's market |
| `chromium159` passed, then denies | fingerprint scored down (e.g. after a failed challenge) | wait, use another spec, or a new IP |

## Reproduce

```bash
pip install -e ".[all]"                                    # from the repo root
python tools/ufcstore_bench.py direct -n 50 -c 4           # API, no browser, no cookies
python tools/ufcstore_bench.py edge                        # gate 1 result per spec
python tools/ufcstore_bench.py earn -o ufc_state.json      # HTML: real Brave passes once
python tools/ufcstore_bench.py run --state ufc_state.json --spec brave159 -n 30 -c 4
pytest tests/test_sites.py tests/test_hello.py             # site rules and reference captures
```

## Limits and risks

- **HTML pages need a real browser once.** Gate 2 scores data from Akamai's script running in a
  real browser. reqfind does not generate that data, by design. With a no-cookies requirement,
  the HTML pages are out of reach, and the API is the way to get the data.
- **The site id is a stored constant.** It cannot be discovered without passing the challenge
  (the only page showing it is behind it).
- **Results are per IP, region and date.** All numbers here: NP, 2026-12-22.
- **Specs age.** Akamai refused 14-version-old Chrome and Firefox specs at gate 1; re-capture
  when `reqfind specs` reports them outdated (see
  [Keeping hello specs current](spec-refresh-plan.md)).

## Files

| Path | What |
|---|---|
| `reqfind/sites.py`, `reqfind/data/sites.json` | site rules |
| `reqfind/native/specs/{brave159,chromium159,firefox156}.json` | browser identities |
| `reqfind/vendors.py` | `akamai-deny`, `akamai-behavioral` recognition |
| `reqfind/client.py` | discovery (`FP_DENY`, `DENY_WALL`), site-rule hook |
| `reqfind/strategies.py` | cookieless hosts |
| `tools/ufcstore_bench.py` | benchmark |
| `tools/hello_capture.py` | captures, incl. stock Firefox via geckodriver |
| `tests/test_sites.py`, `tests/test_hello.py`, `tests/data/*159*`, `*156*` | tests and reference captures |

## See also

- [Keeping hello specs current](spec-refresh-plan.md)
- [Capturing a browser](../profiles/capturing.md)
- [Blocks and challenges](../guide/challenges.md)
- [Configuration](../guide/configuration.md)
- [Handshake profiles report](handshake-profiles/report.md)
