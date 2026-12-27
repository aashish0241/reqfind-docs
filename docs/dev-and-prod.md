# reqfind in development and in production

**Rule:** find the working access method in **development**, once, gently. Pin the result in
**production** code as one line, and production never searches.

| | Development | Production |
|---|---|---|
| Goal | find what can get the page, and how reliably | fetch data with the method found in dev |
| Command / API | `reqfind find <url>` | `Client.from_access(ACCESS)`, or the Scrapy settings from `--emit scrapy` |
| Searches recipes | yes, many requests | **never** |
| Output | report table, pass rates, `ACCESS = "..."` | data, or `RecipeBroken` |
| Files | none needed | none: the access string lives in the spider/script |
| Traffic | paced: 1 request/s, one recipe at a time | paced by the string's `delay`, `conc` at a time |

Why: searching sends dozens of requests from one IP. Cloudflare-type walls score the IP, and
bursts get it blocked for a while (measured on Capterra, 2026-12-11). A production run should
look like steady, ordinary traffic and should not depend on a search succeeding.

---

## 1. Development: find the access string

### 1.1 Run it

```bash
cd reqfind
reqfind find https://www.capterra.com/p/135003/Slack/reviews/ --expect hybridReviewPage --confirm 3 --no-proxy
```

| Flag | Default | Use |
|---|---|---|
| `--expect TEXT` | none | **Always set it.** Text that only the real data contains (a JSON key, a field name). A 200 without it counts as blocked: catches empty app shells (Canadian Tire product pages) and soft blocks |
| `--confirm N` | 1 | the winner must pass N requests (1: stop at the first success) |
| `--fallbacks N` | 0 | other working recipes to keep; each needs 2 passes |
| `--retries N` / `--retry-wait S` | 2 / 5 s | a browser fingerprint that meets a JS challenge is re-tried before it counts as blocked (borderline recipes pass only some requests) |
| `--delay S` | 1.0 | pause between search requests |
| `--all` | off | also try every remaining recipe once, to list **everything** that can get the page. Heavy (~80 requests): only on a rested IP, and only once |
| `--emit scrapy` | string | print scrapy-impersonate settings instead of the reqfind string (see 2.2) |
| `--no-proxy` | proxy allowed | search direct recipes only |
| `--json` | off | also print the full report as JSON |

### 1.2 Read the report (real run, Capterra, 2026-12-11)

```
┌───────────┬─────────┬──────┬──────────┬────────────────────┬──────┬─────────┬────────┬────────┬─────────────────────────────────────────┐
│ PHASE     │ RESULT  │ CODE │ CLIENT   │ PROFILE            │ HTTP │ HEADERS │ WARMUP │ ROUTE  │ NOTE                                    │
├───────────┼─────────┼──────┼──────────┼────────────────────┼──────┼─────────┼────────┼────────┼─────────────────────────────────────────┤
│ discovery │ ✗ block │ 403  │ requests │ -                  │ auto │ default │ none   │ direct │ cloudflare cloudflare-challenge         │
│ discovery │ ✗ block │ 403  │ curl     │ chrome146          │ auto │ default │ none   │ direct │ cloudflare cloudflare-challenge         │
│ discovery │ ✗ block │ 403  │ curl     │ chrome146          │ auto │ default │ none   │ direct │ cloudflare cloudflare-challenge [retry] │
│ discovery │ ✓ ok    │ 200  │ curl     │ safari2601         │ auto │ default │ none   │ direct │                                         │
│ confirm   │ ✓ ok    │ 200  │ curl     │ safari2601         │ auto │ default │ none   │ direct │                                         │
│ fallback  │ ✗ block │ 403  │ tls      │ safari_ios_26_0    │ auto │ default │ none   │ direct │ cloudflare cloudflare-challenge         │
│ fallback  │ ✓ ok    │ 200  │ tls      │ safari_ios_26_0    │ auto │ default │ none   │ direct │                                         │
│ fallback  │ ✓ ok    │ 200  │ tls      │ okhttp4_android_13 │ auto │ default │ none   │ direct │                                         │
└───────────┴─────────┴──────┴──────────┴────────────────────┴──────┴─────────┴────────┴────────┴─────────────────────────────────────────┘

PASS RATE
    3/3  curl/safari2601/auto/default/none/direct
    2/2  tls/okhttp4_android_13/auto/default/none/direct
    2/3  tls/safari_ios_26_0/auto/default/none/direct
    0/4  curl/firefox147/auto/default/none/direct
    ...

CAN GET IT (3)
  curl/safari2601/...
  tls/okhttp4_android_13/...
  tls/safari_ios_26_0/...

ACCESS = "curl/safari2601/auto/default/none/direct|fb=tls/safari_ios_26_0/auto/default/none/direct|fb=tls/okhttp4_android_13/auto/default/none/direct|expect=hybridReviewPage|delay=1|conc=3|ok=2026-12-11|n=3/3|ip=NP|os=linux"
```

| Column / line | Meaning |
|---|---|
| `PHASE` | `discovery` (search), `confirm` (`--confirm` above 1), `fallback` (`--fallbacks` above 0), `all` (`--all` only) |
| `[retry]` | re-try of a fingerprint after a JS challenge |
| `NOTE` | why it was blocked: `cloudflare-challenge` (JS check), `cloudflare-ip-block` (the IP itself), `akamai-sensor` (needs Akamai's sensor JS), `expect-missing` (200 without the data) |
| `PASS RATE` | real data / tries per recipe, shown when a recipe was tried more than once. **3/3** = reliable, **2/3** = borderline, **0/n** = blocked |
| `CAN GET IT` | every recipe that got real data at least once, best first (shown when more than one did) |
| `ACCESS = ...` | **the line to paste into production code** |

### 1.3 Exit codes and what to do

| Exit | Printed | Meaning | Action |
|---|---|---|---|
| 0 | `ACCESS = "..."` | found and verified | paste the line (section 2) |
| 1 | `CAN GET IT (0)` + `NOTHING WORKS` | every recipe blocked | try a proxy (`reqfind find` without `--no-proxy`, needs `RE_PROXY_URL`), the site's API/RSS/app API, or a browser spider |
| 3 | `THIS IP IS BLOCKED` | Cloudflare "Attention Required" page: the IP, not the fingerprint | stop sending to the site for 5-10 min, then run `find` once; or use a proxy |

### 1.4 Rules for development runs

- **One `find` per site, then rest.** Do not loop `find` (each run is ~10-40 requests). After
  heavy testing on a site, wait 5-10 minutes before `find`, or results look worse than they
  are.
- **`--all` only once**, on a rested IP, when you need the full list.
- **Always `--expect`.** A 200 is not proof of data.
- **Read the pass rate, not just WORKS.** A recipe at 2/3 works in production only because
  production re-tries it (section 2.3); plan for it.
- The string never holds cookies, tokens, proxy URLs or passwords; it is safe to commit.
- Verified from one IP (`ip=NP`). Production servers (QA, Apify) have other IPs: run
  `reqfind check` there before relying on it (section 3).

---

## 2. Production: use the access string

### 2.1 Python / reqfind (scripts, tools, services)

```python
import reqfind

ACCESS = "curl/safari2601/auto/default/none/direct|fb=tls/safari_ios_26_0/auto/default/none/direct|fb=tls/okhttp4_android_13/auto/default/none/direct|expect=hybridReviewPage|delay=1|conc=3|ok=2026-12-11|n=3/3|ip=NP|os=linux"

x = reqfind.Client.from_access(ACCESS)

r = x.get("https://www.capterra.com/p/61368/Salesforce/reviews/")      # one page
rs = x.map("GET", [f"https://www.capterra.com/p/61368/Salesforce/reviews/?page={n}"
                   for n in range(1, 11)])                              # many pages, `conc` at a time

try:
    r = x.get(url)
except reqfind.RecipeBroken as e:
    print(e)            # what failed and what to do
    print(e.report())   # every try: recipe, status, vendor, error
```

The two review tools take the same string: `--access "$ACCESS"`:

```bash
python tools/capterra_reviews.py https://www.capterra.com/p/61368/Salesforce/reviews/ --limit 75 --access "$ACCESS"
# {"recipe": "curl/safari2601/...", "total_on_site": 19020, "pages": 3, "failed_pages": 0, "items": 75, "seconds": 3.27}
```

### 2.2 Scrapy spiders (no reqfind installed in production)

Production spiders run on Scrapy, and the Apify sync copies only the spider file. Run `find`
with `--emit scrapy` and paste the output into the spider:

```bash
reqfind find https://www.capterra.com/p/135003/Slack/reviews/ --expect hybridReviewPage --emit scrapy
```

```python
# reqfind access, verified 2026-12-11 (3/3, IP NP). Re-run `reqfind find <url>` when it breaks.
ACCESS = "curl/safari2601/auto/default/none/direct|...|os=profile"
IMPERSONATE = "safari2601"
EXPECT = 'hybridReviewPage'  # real data contains this; anything else is a block

custom_settings = {
    "DOWNLOAD_HANDLERS": {
        "http": "scrapy_impersonate.ImpersonateDownloadHandler",
        "https": "scrapy_impersonate.ImpersonateDownloadHandler",
    },
    "USER_AGENT": None,
    "DEFAULT_REQUEST_HEADERS": {},
    "DOWNLOADER_MIDDLEWARES": {  # keep the browser headers intact
        "scrapy.downloadermiddlewares.useragent.UserAgentMiddleware": None,
        "scrapy.downloadermiddlewares.defaultheaders.DefaultHeadersMiddleware": None,
    },
    "TWISTED_REACTOR": "twisted.internet.asyncioreactor.AsyncioSelectorReactor",
    "CONCURRENT_REQUESTS": 3,
    "CONCURRENT_REQUESTS_PER_DOMAIN": 3,
    "DOWNLOAD_DELAY": 1,
    "COOKIES_ENABLED": False,
}
# every request: meta={"impersonate": IMPERSONATE}
# in parse(): if EXPECT not in response.text -> treat as blocked (retry / log), not as data
```

Notes:
- `--emit scrapy` verifies with each profile's **own** headers (`os=profile`), because that is
  what scrapy-impersonate sends. The plain string (`os=linux`) was verified with reqfind's
  Linux User-Agent: do not mix them.
- Only `curl/...` (named profiles) and `requests` recipes can run on Scrapy.
  `tls/...` (tls-client), `hello/...`, `niquests`, `httpx`, `httpx2` and `hs:` custom
  handshakes need reqfind; the export picks the first recipe Scrapy can reproduce and says
  which ones it skipped.
- In the spider, re-try a response without `EXPECT` with a pause (5 s, then 15 s), the same
  way reqfind production does (2.3).

### 2.3 What production does on every request

1. Send with the **pinned recipe** (spaced by `delay` per host).
2. Blocked? Wait **5 s**, re-try on a fresh session; still blocked, wait **15 s**, re-try.
   Borderline recipes (pass rate below 100%) get through here. (`retry=` in the string, or
   `Client.from_access(..., retry_waits=(...))`, changes the pauses.) An IP block
   (`cloudflare-ip-block`) skips these waits: seconds do not help.
3. Still blocked: each **fallback** once, in order.
4. Still blocked: raise **`RecipeBroken`** (no search, ever).
5. A 200 **without the `expect` text** counts as blocked at every step.

`Response.recipe` tells which recipe produced the data; `Response.retries` how many re-tries
it took. A run whose data mostly comes from fallbacks is a sign to re-run `find`.

### 2.4 When production raises `RecipeBroken`

| Situation | Likely cause | Do |
|---|---|---|
| right after heavy testing from the same IP | IP rate-limited for a while | wait 5-10 min, `reqfind check` |
| every run, from the production server only | that server's IP is blocked or in another country | `reqfind check` on that server; proxy (`fb=` a `.../proxy` recipe) |
| suddenly, everywhere | the site changed its protection | `reqfind find` again, paste the new `ACCESS` |
| `expect-missing` in the report | the page layout changed, or an app shell | update `--expect` / the parser, then `find` |

---

## 3. Keeping access strings working

```bash
reqfind check "<ACCESS>" https://www.capterra.com/p/61368/Salesforce/reviews/ --repeat 3
# OK    200  pinned   curl/safari2601/auto/default/none/direct  https://...
# all good                                                     (exit 0; 1 = broken)
```

- Run `check` **on the production/QA server** before the first production run: the string
  was verified from the developer's IP.
- Run it **weekly**, or when a run fails, with 1-2 URLs per site and `--repeat 3`. Do not run
  `find` on a schedule: `check` is a few requests, `find` is dozens.
- When `check` fails twice, a few minutes apart: `reqfind find` again, paste the new line,
  commit with the date (the string's `ok=` field holds it).
- `pinned` vs `FALLBACK` in the output: a string that only works through fallbacks should be
  re-found, so the best recipe is pinned first.

---

## 4. The access string, field by field

```
curl/safari2601/auto/default/none/direct | fb=tls/safari_ios_26_0/... | fb=... | expect=hybridReviewPage | delay=1 | conc=3 | retry=5,15 | ok=2026-12-11 | n=3/3 | ip=NP | os=linux
```

| Field | Meaning |
|---|---|
| first field | pinned recipe: `client/profile/http-version/header-mode/warm-up/proxy` |
| `fb=` | fallback recipe (repeatable, tried in order, once each) |
| `expect=` | text the real data contains (percent-encoded) |
| `delay=` | minimum seconds between requests to the host |
| `conc=` | requests in flight that worked (`Client.map` default) |
| `retry=` | pauses before re-trying the pinned recipe (default `5,15`) |
| `ok=` / `n=` / `ip=` | verified on that date, passed/sent, from that IP country |
| `os=` | User-Agent OS it was verified with: `linux` (reqfind) or `profile` (scrapy-impersonate) |
| `ipv=` | IP family it was verified on (`v4` / `v6`, from `find --ip`); production uses the same family. Absent = any |

Unknown fields are kept unchanged, so older code can read newer strings.

---

## 5. Real examples (2026-12-11)

| Site | Development result | Production use |
|---|---|---|
| Capterra reviews | `curl/safari2601` 3/3, fallbacks `tls/safari_ios_26_0` 2/3, `tls/okhttp4_android_13` 2/2; others 0/n | `from_access`: 75 Salesforce reviews / 3 pages in 3.3 s; borderline, so production re-tries matter |
| G2 reviews | HTML: nothing works for any client (Cloudflare). RSS `/products/<slug>/reviews.rss`: `requests` 200 | e.g. `requests/-/auto/default/none/direct\|expect=%3Crss` for the feed (not yet pinned in a tool; `tools/g2_reviews.py` uses a normal Client), see `docs/research-capterra-g2.md` |
| Canadian Tire product | page 200 but an app shell (`--expect` rejects it); product API Akamai-blocked for this IP even in a browser | no string: needs a Canadian proxy |
| himalayas.app `/jobs` | Cloudflare JS check for all, early stop after 13 tries | none; the public JSON API `/jobs/api` works with `requests` |

See also: `docs/research-capterra-g2.md` (how Capterra and G2 were reached) and the README
sections "Dev: find · Prod: pin" and "Command line".

## Request clients in a recipe

The first part of a recipe key is the client. Prod needs only the package of the pinned
client (and of its fallbacks):

| Client | Needs in prod |
|---|---|
| `requests` | requests |
| `niquests` | niquests (install with `URLLIB3_NO_OVERRIDE=true`, see README) |
| `httpx`, `httpx2` | httpx / httpx2 |
| `hello/<spec>` | nothing extra: `libreqhello.so` and the spec JSON ship in the wheel |
| `curl/<profile>` | nothing extra (own engine); curl_cffi only without `libreqhello` or for a profile that is not bundled |
| `tls/<identifier>` | nothing extra (own engine); tls-client only in the same two cases |
