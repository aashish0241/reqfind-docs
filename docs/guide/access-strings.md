# Dev: find, Prod: pin

This page explains the workflow reqfind recommends for anything that runs unattended: search
for a working method **once** in development with `reqfind find`, and paste the result into
production code as **one line**, an access string. You learn how to run the search, read its
report, what every field of the access string means, how `Client.from_access` uses it, what
production does when a request is blocked, and how to keep strings working with `reqfind check`.

## Why split dev and prod

Discovery sends many requests from one IP. Protection systems score IPs, and bursts can get an
IP blocked for a while. A production run should look like steady, ordinary traffic and should
not depend on a search succeeding.

| | Development | Production |
|---|---|---|
| Goal | find what can get the page, and how reliably | fetch data with the method found in dev |
| Tool | `reqfind find <url>` | `Client.from_access(ACCESS)`, or the Scrapy settings from `--emit scrapy` |
| Searches recipes | yes, many requests | **never** |
| Output | report table, pass rates, `ACCESS = "..."` | data, or `RecipeBroken` |
| Files | none | none: the string lives in your code |
| Traffic | paced, 1 request per second by default, one recipe at a time | paced by the string's `delay`, `conc` at a time |

```mermaid
sequenceDiagram
    participant Dev as Developer
    participant Find as reqfind find
    participant Code as Production code
    participant Site
    Dev->>Find: reqfind find URL --expect TEXT
    Find->>Site: discovery (paced)
    Find-->>Dev: report + ACCESS = "..."
    Dev->>Code: paste ACCESS
    Code->>Site: Client.from_access(ACCESS).get(url)
    Site-->>Code: data (or RecipeBroken after retries and fallbacks)
    Dev->>Find: reqfind check ACCESS URL (weekly)
```

## 1. Find in development

```bash
reqfind find https://www.capterra.com/p/135003/Slack/reviews/ --expect hybridReviewPage --confirm 3 --fallbacks 2
```

### Options

| Flag | Default | Use |
|---|---|---|
| `-X`, `--method` | `GET` | HTTP method |
| `--expect TEXT` | none | **Always set it.** Text only the real data contains (a JSON key, a field name). A response without it counts as blocked: catches empty app shells and soft blocks |
| `--confirm N` | `1` | requests in a row the winner must pass (1 = stop at the first success). Safe methods only |
| `--fallbacks N` | `0` | other working recipes to keep; each must pass twice. At most 12 candidates are probed |
| `--conc N` | `3` | concurrency to record for production (`conc=`) |
| `--emit string\|scrapy` | `string` | `string`: the access string for reqfind; `scrapy`: scrapy-impersonate settings, see [Scrapy](scrapy.md) |
| `--no-proxy` | proxy allowed | search direct recipes only |
| `--delay S` | `1.0` | seconds between search requests (bursts can get an IP blocked) |
| `--retries N` | `2` | re-tries for a browser fingerprint that met a JavaScript challenge |
| `--retry-wait S` | `5.0` | seconds between those re-tries |
| `--all` | off | also try every remaining direct recipe once, to list **everything** that can get the page. Heavy: only on a rested IP, and only once |
| `--json` | off | also print the search report as JSON |
| `--ip 4\|6` | any | use only IPv4 or IPv6 (recorded as `ipv=`) |

`reqfind find` never reads or writes the cache or cookie files, and it sends one recipe at a
time.

### Read the report

```text
┌───────────┬─────────┬──────┬──────────┬─────────────────┬──────┬─────────┬────────┬────────┬─────────────────────────────────┐
│ PHASE     │ RESULT  │ CODE │ CLIENT   │ PROFILE         │ HTTP │ HEADERS │ WARMUP │ ROUTE  │ NOTE                            │
├───────────┼─────────┼──────┼──────────┼─────────────────┼──────┼─────────┼────────┼────────┼─────────────────────────────────┤
│ discovery │ ✗ block │ 403  │ requests │ -               │ auto │ default │ none   │ direct │ cloudflare cloudflare-challenge │
│ discovery │ ✗ block │ 403  │ curl     │ chrome146       │ auto │ default │ none   │ direct │ cloudflare cloudflare-challenge │
│ discovery │ ✓ ok    │ 200  │ curl     │ safari2601      │ auto │ default │ none   │ direct │                                 │
│ confirm   │ ✓ ok    │ 200  │ curl     │ safari2601      │ auto │ default │ none   │ direct │                                 │
│ fallback  │ ✓ ok    │ 200  │ tls      │ safari_ios_26_0 │ auto │ default │ none   │ direct │                                 │
└───────────┴─────────┴──────┴──────────┴─────────────────┴──────┴─────────┴────────┴────────┴─────────────────────────────────┘

CAN GET IT (2)
  curl/safari2601/auto/default/none/direct
  tls/safari_ios_26_0/auto/default/none/direct
```

After the table comes a **SUMMARY** box (confirmed passes, fallbacks, search time, delay,
concurrency, verification date, OS headers, and the expect text and exit IP country when
known), then:

```text
Paste into production code:
ACCESS = "curl/safari2601/auto/default/none/direct|fb=tls/safari_ios_26_0/auto/default/none/direct|expect=hybridReviewPage|delay=1|conc=3|ok=2026-12-11|n=3/3|ip=NP|os=linux"
```

| Column / line | Meaning |
|---|---|
| `PHASE` | `discovery` (search), `confirm` (`--confirm` above 1), `fallback` (`--fallbacks` above 0), `all` (`--all`) |
| `NOTE` | why it was blocked: vendor and challenge kind (e.g. `cloudflare-challenge`, `cloudflare-ip-block`, `akamai-sensor`), `expect-missing`, or `[retry]` for a re-try after a JS challenge |
| `PASS RATE` | real data / tries per recipe, shown when a recipe was tried more than once. `3/3` = reliable, `2/3` = borderline, `0/n` = blocked |
| `CAN GET IT` | every recipe that got real data at least once (shown when more than one did) |

Colours are used only on a terminal, and never when `NO_COLOR` is set.

### Exit codes

| Exit | Printed | Meaning | What to do |
|---|---|---|---|
| `0` | `ACCESS = "..."` | found and verified | paste the line |
| `1` | `NOTHING WORKS` | every recipe blocked | try a proxy (drop `--no-proxy`, set `RE_PROXY_URL`), the site's API, RSS or app API, or a real browser |
| `3` | `THIS IP IS BLOCKED` | the IP is refused, not the fingerprint | wait 5-10 minutes without requests to the site, then run `find` once; or try `--ip 4` / `--ip 6`; or use a proxy |
| `2` | usage message | bad arguments | fix the command |

### Rules for development runs

- **One `find` per site, then rest.** Do not loop `find`. After heavy testing on a site, wait
  5-10 minutes, or results look worse than they are.
- **`--all` only once**, on a rested IP.
- **Always `--expect`.** A `200` is not proof of data.
- **Read the pass rate.** A recipe at `2/3` works in production only because production
  re-tries it.
- The string never holds cookies, tokens, proxy URLs or passwords. It is safe to commit.
- It was verified from your IP (`ip=`). Run [`reqfind check`](#3-keep-strings-working) on the
  production server before relying on it.

You can also run the search from Python:

```python
from reqfind import finder

access, report = finder.find("https://example.com/page", expect="data-id", confirm=3, fallbacks=1)
print(access)            # the access string
print(report["winner"], report["seconds"])
```

`finder.find` raises `AllBlockedError` when nothing works.

## 2. Pin in production

### Production: `Client.from_access`

```python
import reqfind

ACCESS = "curl/safari2601/auto/default/none/direct|fb=tls/safari_ios_26_0/auto/default/none/direct|expect=hybridReviewPage|delay=1|conc=3|ok=2026-12-11|n=3/3|ip=NP|os=linux"

x = reqfind.Client.from_access(ACCESS)

r = x.get("https://www.capterra.com/p/61368/Salesforce/reviews/")
rs = x.map("GET", [f"https://www.capterra.com/p/61368/Salesforce/reviews/?page={n}"
                   for n in range(1, 11)])          # `conc` at a time

try:
    r = x.get(url)
except reqfind.RecipeBroken as e:
    print(e)             # what failed and what to do
    print(e.report())    # every try: recipe, status, vendor, title or error
```

`from_access` sets these defaults (any keyword you pass overrides them):

| Setting | Value |
|---|---|
| `cache` | `None`: no cache file |
| `cookies` | `None`: no cookie file |
| `parallel` | `1` |
| `delay` | the string's `delay=` |
| `use_proxy` | `True` only if one of the recipes is a proxy recipe |
| `platform` | the string's `os=` (`os=profile` keeps each profile's own UA) |
| `ip_version` | the string's `ipv=` |
| `subresources` | the string's `sub=` |
| `jitter` | the string's `jitter=` |
| retry pauses | `retry_waits=` argument, else the string's `retry=`, else 5 s then 15 s |
| `map()` workers | the string's `conc=` |

```python
x = reqfind.Client.from_access(ACCESS, retry_waits=(10.0, 30.0), proxy="http://user:pass@gw:8000")
```

A pinned access string can be as short as a recipe key:

```python
x = reqfind.Client.from_access("hello/chromium159")
x = reqfind.Client.from_access("tls/urlsession_ios_26_5")
```

### What production does on every request

```mermaid
flowchart TD
    A[Request] --> P[Wait for the host's pacing gap]
    P --> S[Send with pinned recipe]
    S --> OK{ok and<br/>expect found?}
    OK -- yes --> R[Return Response]
    OK -- no --> IP{IP block?}
    IP -- no --> W["Wait 5 s, fresh session, re-send<br/>then wait 15 s, re-send"]
    W --> OK2{ok?}
    OK2 -- yes --> R
    OK2 -- no --> FB
    IP -- yes --> FB[Each fallback once]
    FB --> OK3{ok?}
    OK3 -- yes --> R
    OK3 -- no --> X[Raise RecipeBroken]
```

1. Wait until at least `delay` seconds (spread by `jitter`) have passed since the last request
   to the host.
2. Send with the **pinned recipe**.
3. Blocked? Wait **5 s**, re-send on a fresh session (new cookies, new proxy session); still
   blocked, wait **15 s** and re-send. Borderline recipes get through here. An IP block skips
   these waits, because seconds do not help.
4. Still blocked: each **fallback** once, in order.
5. Still blocked: raise **`RecipeBroken`**. There is never a search.

A response without the `expect` text counts as blocked at every step. A `429` adds a back-off
of at least 3 seconds. `Response.recipe` tells you which recipe produced the data, and
`Response.retries` how many re-tries it took. A run whose data mostly comes from fallbacks is a
sign to run `find` again.

### What production needs installed

Production only needs the package of the pinned client and of its fallbacks:

| Client in the recipe | Needs in production |
|---|---|
| `requests` | `requests` |
| `niquests` | `niquests` (install with `URLLIB3_NO_OVERRIDE=true`, see [Installation](../getting-started/installation.md)) |
| `httpx`, `httpx2` | `httpx` / `httpx2` |
| `hello/<spec>` | nothing extra: `libreqhello` and the spec JSON ship in the wheel |
| `curl/<profile>` | nothing extra (own engine) |
| `tls/<identifier>` | nothing extra (own engine) |

### When production raises `RecipeBroken`

| Situation | Likely cause | Do |
|---|---|---|
| right after heavy testing from the same IP | IP rate-limited for a while | wait 5-10 minutes, then `reqfind check` |
| every run, only from the production server | that server's IP is blocked or in another country | `reqfind check` on that server; add a proxy recipe as a fallback |
| suddenly, everywhere | the site changed its protection | `reqfind find` again, paste the new string |
| `expect-missing` in the report | the page layout changed, or an app shell | update `--expect` and your parser, then `find` |

## 3. Keep strings working

```bash
reqfind check "<ACCESS>" https://www.capterra.com/p/61368/Salesforce/reviews/ --repeat 3
```

```text
OK    200  pinned   curl/safari2601/auto/default/none/direct  https://...
all good
```

`check` uses `Client.from_access` exactly as production does and fetches each URL `--repeat`
times (default 3). Lines say `pinned` or `FALLBACK`; a broken URL prints `BROKE` and the
report. It exits `0` when all good and `1` when anything broke ("BROKEN: run `reqfind find`
again and update the string").

- Run `check` **on the production server** before the first run there.
- Run it **weekly**, or when a run fails, with 1-2 URLs per site. Never schedule `find`:
  `check` is a few requests, `find` is dozens.
- A string that only works through fallbacks should be re-found so the best recipe is pinned
  first.

## Real examples

Results from development runs on 2026-12-11. Sites change their protection, so treat these as
illustrations, not current facts.

| Site | Development result | Production use |
|---|---|---|
| Capterra reviews | `curl/safari2601` passed 3/3; fallbacks `tls/safari_ios_26_0` (2/3) and `tls/okhttp4_android_13` (2/2) | `from_access`: 75 reviews over 3 pages in 3.3 s. Borderline recipe, so the production retries matter |
| G2 reviews | HTML pages: nothing works for any client (Cloudflare). RSS feed `/products/<slug>/reviews.rss`: `requests` returns 200 | `requests/-/auto/default/none/direct\|expect=%3Crss` for the feed. See [Case: Capterra and G2](../research/case-capterra-g2.md) |
| Canadian Tire product page | `200`, but an empty app shell (`--expect` rejects it); the product API is Akamai-blocked for this IP even in a browser | no string: needs a Canadian proxy |
| himalayas.app `/jobs` | Cloudflare JS check for every recipe; early stop after 13 tries | none; the public JSON API `/jobs/api` works with `requests` |

## The access string, field by field

The first field is a recipe key. The other fields are `key=value`, joined by `|`. Values are
percent-encoded where needed (`|`, `=`, `%`, newlines and other unsafe characters).

```text
curl/safari2601/auto/default/none/direct|fb=tls/safari_ios_26_0/auto/default/none/direct|expect=hybridReviewPage|delay=1|conc=3|retry=5,15|ok=2026-12-11|n=3/3|ip=NP|os=linux
```

| Field | Example | Meaning |
|---|---|---|
| first field | `curl/safari2601/auto/default/none/direct` | the pinned recipe: `client/profile/http-version/header-mode/warm-up/route` |
| `fb=` | `fb=tls/safari_ios_26_0/...` | fallback recipe; may repeat; tried in order, once each |
| `expect=` | `expect=hybridReviewPage` | text the real data contains; a response without it is a failure |
| `delay=` | `delay=1` | minimum seconds between requests to the host |
| `conc=` | `conc=3` | requests in flight that the site tolerated (`map()` default) |
| `retry=` | `retry=5,15` | pauses before re-trying the pinned recipe (default `5,15`) |
| `ok=` | `ok=2026-12-11` | date it was verified |
| `n=` | `n=3/3` | verification count: passed / sent |
| `ip=` | `ip=NP` | country of the IP it was verified from |
| `os=` | `os=linux` | OS claimed in desktop User-Agents when verified: `linux`, `windows`, `macos`, or `profile` (each profile's own, what scrapy-impersonate sends) |
| `ipv=` | `ipv=v4` | IP family it was verified on; production pins the same family. Absent = any |
| `sub=` | `sub=same-site` | hello recipes: load each page's subresources (`same-origin`, `same-site`, `all`) |
| `jitter=` | `jitter=0.5` | random spread of `delay` (log-normal, median `delay`) |

Unknown fields are kept unchanged on a round trip, so older code can read newer strings.

!!! note "No secrets"
    No cookies, tokens, proxy URLs or credentials are ever part of the string.

### Working with `Access` in Python

```python
from reqfind import Access

a = Access.parse(ACCESS)
a.recipe            # the pinned Recipe
a.fallbacks         # tuple of Recipes
a.recipes           # pinned + fallbacks, no duplicates
a.expect, a.delay, a.conc, a.retry, a.os, a.ipv, a.sub, a.jitter
str(a)              # back to the string

b = a.with_(delay=2.0, conc=1)   # a changed copy
```

`Access.parse` raises `ValueError` for an empty string, a first field that is not a recipe
key, a field without `=`, an unknown client, or a `sub=` value other than `same-origin`,
`same-site` or `all`. The full reference is in [Access strings](../reference/access-strings.md).

## Emit formats

| `--emit` | Output | Verified with |
|---|---|---|
| `string` (default) | `ACCESS = "..."` for `Client.from_access` | reqfind's Linux User-Agent (`os=linux`) |
| `scrapy` | `ACCESS`, `IMPERSONATE`, `EXPECT` and `custom_settings` for a scrapy-impersonate spider | each profile's own headers (`os=profile`) |

Do not mix them: a string verified with `os=linux` was tested with different headers from what
scrapy-impersonate sends. See [Scrapy](scrapy.md).
