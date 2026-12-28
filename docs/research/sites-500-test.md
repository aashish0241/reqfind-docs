# 500 sites: reqfind vs curl_cffi vs tls-client vs wreq vs httpx

This report tests 500 of our real scraping targets with five request clients, each used the
way a developer would call it with its defaults. It extends the
[200-site test](blocked-sites-test.md) with more sites and two more clients, **wreq** and
**httpx**. It shows how many sites each client opens, which protection systems stop them, how
long each takes, and which sites only one client gets through.

!!! abstract "Key findings"
    - **reqfind opened the most sites: 392 of 500 (78%).** curl_cffi opened 371 (74%), wreq 365
      (73%), tls-client 276 (55%) and httpx 247 (49%).
    - **No site was opened by any other client and missed by reqfind.** reqfind opened 13 sites
      that none of the other four opened, including eBay (US, UK, AU), Zillow, Neiman Marcus,
      Saks Fifth Avenue, Zoopla, Lululemon AU and Blackwoods.
    - **Akamai is where reqfind's captured specs matter most**: reqfind opened 18 of 30 Akamai
      sites, the others 2 to 11. Its captured `hello/brave159` spec won 8 of those.
    - **curl_cffi and wreq are close** (371 vs 365; both use Chrome 154 impersonation on
      BoringSSL). **tls-client's default `chrome_120` and plain httpx lose most Cloudflare
      sites** (10 and 6 of 125 opened, against 85 for reqfind).
    - **108 sites (22%) stayed closed for all five**: mostly Cloudflare (40), Akamai (12),
      DataDome (7) and Kasada (3) pages that need a real browser, plus 16 bare 403s and 10
      unreachable sites.
    - **reqfind takes longer on hard sites because it searches**: median 1.8 s per site, mean
      12.5 attempts, about 13 on a site that stays closed; the others make one request (median
      0.6–0.7 s).

Measured 2026-12-28 from one direct connection (no proxy), one run, with reqfind 1.0.0+,
curl_cffi 0.17.1, tls-client 2.0.0, wreq 0.13.1 and httpx, using
[`tools/blocked_sites_test.py`](#reproduce). Per-site results:
[sites-500-test-2026-12-28.csv](sites-500-test-2026-12-28.csv); site list:
[sites-500-list.json](sites-500-list.json).

!!! warning "\"Opened\" means no block page, not \"data verified\""
    A site counts as opened when the response has an acceptable status and reqfind's block
    detection finds no challenge or block page in it (the same rule for all five clients). The
    test does **not** check that the wanted data is in the page, because there is no per-site
    `--expect` text. A login wall or an empty app shell can count as opened, so the numbers are
    an upper bound. Example of the difference: on ufcstats.com every client got status 200, but
    curl_cffi and wreq got a 3 KB "Loading…" page while reqfind got the 38 KB event page.

## The test

### Sites

500 distinct sites (one URL each) from 1,418 sites our team targets, hardest first:

| Group | Source | Sites |
|---|---|---|
| Blockage report | the 233 blocked tickets of the [blockage report](blockage-report.md) (2026-12-24) | 178 |
| Trello Blockage | other sites on the GetDataForMe board's Blockage list | 2 |
| In Maintenance | sites on the board's In Maintenance list | 42 |
| Spider targets | `start_urls` of the spiders in the `aashish_webscraping_team` repository | 212 |
| Other targets | `target url:` of other cards on the GetDataForMe board (live actors) | 66 |

### Clients

| Client | Call | Fingerprint |
|---|---|---|
| **reqfind** | `reqfind.Client(cache=None, cookies=None, use_proxy=False).get(url)` | full discovery: plain clients first, then captured browser specs and ported profiles, stops at the first that works |
| **curl_cffi** 0.17.1 | `curl_cffi.requests.get(url, impersonate="chrome")` | Chrome 154 (BoringSSL) |
| **tls-client** 2.0.0 | `tls_client.Session().get(url, allow_redirects=True)` | its default `chrome_120` (Go, uTLS) |
| **wreq** 0.13.1 | `wreq.blocking.Client(emulation=Profile.Chrome154, redirect=Policy.limited(10)).get(url)` | Chrome 154 (Rust, BoringSSL) |
| **httpx** | `httpx.get(url, follow_redirects=True)` | none: a plain HTTP/1.1 client with its own User-Agent |

Redirects are turned on for tls-client, wreq and httpx (their default is off), so no client is
penalised for not following them. Every response is judged by reqfind's `detect.classify` and
`vendors.identify`. The five clients visit one site one after another with a 2 s pause; 10
sites run in parallel; reqfind has 240 s per site, the others 45 s.

## Results

| Client | Sites opened | Share |
|---|---|---|
| **reqfind** | **392** | **78%** |
| curl_cffi | 371 | 74% |
| wreq | 365 | 73% |
| tls-client | 276 | 55% |
| httpx | 247 | 49% |

### Which clients opened each site

| Opened by | Sites |
|---|---|
| all five | 230 |
| reqfind, curl_cffi, wreq | 88 |
| reqfind, curl_cffi, tls-client, wreq | 35 |
| **reqfind only** | **13** |
| reqfind, curl_cffi, wreq, httpx | 9 |
| other combinations with reqfind | 17 |
| any combination **without** reqfind | **0** |
| none | 108 |

curl_cffi opened 9 sites that wreq did not, and wreq 3 that curl_cffi did not.

### By protection system

The protection is the one any client detected on the site. "None detected" sites either
opened for everyone or failed for another reason (see [below](#why-sites-stayed-closed)).

| Protection | Sites | reqfind | curl_cffi | tls-client | wreq | httpx |
|---|---|---|---|---|---|---|
| none detected | 309 | 271 | 268 | 252 | 265 | 239 |
| Cloudflare | 125 | **85** | 80 | 10 | 78 | 6 |
| Akamai | 30 | **18** | 10 | 11 | 11 | 2 |
| DataDome | 14 | **7** | 4 | 1 | 3 | 0 |
| AWS WAF | 9 | 6 | 6 | 0 | 6 | 0 |
| PerimeterX | 5 | **3** | 2 | 2 | 2 | 0 |
| Imperva | 5 | **2** | 1 | 0 | 0 | 0 |
| Kasada | 3 | 0 | 0 | 0 | 0 | 0 |

### By site group

| Group | Sites | reqfind | curl_cffi | tls-client | wreq | httpx |
|---|---|---|---|---|---|---|
| Spider targets | 212 | **167** | 158 | 110 | 158 | 96 |
| Blockage report | 178 | **134** | 126 | 95 | 124 | 89 |
| Other targets | 66 | **63** | 60 | 49 | 56 | 42 |
| In Maintenance | 42 | **28** | 27 | 22 | 27 | 20 |
| Trello Blockage | 2 | 0 | 0 | 0 | 0 | 0 |

### Sites only reqfind opened

| Site | reqfind's method | What stopped the other four |
|---|---|---|
| ebay.com | `tls/safari_ios_26_0` | Akamai |
| ebay.co.uk | plain `requests` | Akamai |
| ebay.com.au | plain `requests` | Akamai |
| lululemon.com.au | `hello/brave159` | Akamai (httpx: network error) |
| blackwoods.com.au | `hello/brave159` | Akamai |
| zillow.com | plain `requests` | PerimeterX |
| neimanmarcus.com | plain `requests` | DataDome |
| saksfifthavenue.com | `curl/safari270` | DataDome |
| stylerunner.com | `curl/safari270_ios` | DataDome / Cloudflare |
| zoopla.co.uk | `curl/safari270` | Cloudflare |
| acmetools.com | plain `requests` | Cloudflare |
| opr.fscmauritius.org | plain `requests` | Imperva challenge page (200) |
| ufcstats.com | plain `requests` | a 3 KB "Loading…" page (200) |

### Methods reqfind used

| Method | Sites |
|---|---|
| plain `requests` | 332 |
| `hello/brave159` (captured Brave 159) | 32 |
| `httpx` | 10 |
| `hello/chromium159` (captured Chromium 159) | 8 |
| `niquests` (incl. HTTP/3) | 4 |
| `curl/safari270` | 3 |
| `curl/safari270_ios`, `tls/safari_ios_26_0`, `hello/firefox158` | 1 each |

!!! note "Plain `requests` beat plain httpx on 93 sites"
    reqfind's first try is plain `requests` with a Linux Chrome User-Agent and a small set of
    browser-like headers. Plain httpx sends its own `python-httpx` User-Agent. On 93 sites the
    first got the page and the second was refused, so headers alone already matter. Several
    protection rules also challenge clients that *look* like a browser (TLS and HTTP/2) but cannot
    run browser checks, while letting ordinary HTTP libraries through; reqfind tries plain
    clients first and so finds these cases.

## Why sites stayed closed

What reqfind's last attempt saw on the 108 sites no client opened:

| Reason | Sites |
|---|---|
| Cloudflare challenge or block | 40 |
| 403 without a recognised block page | 16 |
| Akamai | 12 |
| Network error (unreachable from here) | 10 |
| DataDome | 7 |
| Other status (e.g. 200 judged blocked) | 4 |
| AWS WAF, Kasada, reqfind's 240 s limit | 3 each |
| Imperva, PerimeterX, 5xx, 401 | 2 each |
| 429, 404 | 1 each |

Failure reasons per client:

| Reason | reqfind | curl_cffi | tls-client | wreq | httpx |
|---|---|---|---|---|---|
| Cloudflare | 40 | 45 | **114** | 46 | **120** |
| Akamai | 12 | 20 | 18 | 18 | 25 |
| DataDome | 7 | 10 | 12 | 11 | 12 |
| 403 without a block page | 16 | 16 | 26 | 15 | 36 |
| Network error | 10 | 12 | 17 | 18 | 20 |

Most closed sites need a real browser to run the vendor's checks (Cloudflare managed
challenge, Akamai sensor, DataDome device check, Kasada). No request client passes those on its
own; see [Blocks and challenges](../guide/challenges.md).

## Speed

| | reqfind | curl_cffi | tls-client | wreq | httpx |
|---|---|---|---|---|---|
| Median time per site | 1.8 s | 0.7 s | 0.6 s | 0.6 s | 0.6 s |
| Median on opened sites | 1.5 s | 0.9 s | 0.9 s | 0.7 s | 0.9 s |
| 90th percentile | 18.0 s | 1.7 s | 1.6 s | 1.6 s | 1.7 s |
| Total time, all 500 sites | 73 min | 8 min | 8 min | 8 min | 12 min |
| Requests per site | 1 to 120 (median 1, mean 12.5) | 1 | 1 | 1 | 1 |

reqfind opened most sites on its first attempt; the extra time is the search on hard sites. In
production that search runs once, in development, and the found method is pinned (see
[Dev: find, Prod: pin](../guide/access-strings.md)).

## What this means

- **Use reqfind's discovery for a new site.** It opened everything the other four did, plus 13
  more, and tells you which method worked so you can pin it.
- **Between the single-fingerprint libraries, curl_cffi and wreq are equivalent** on these
  sites; both are far ahead of tls-client's default identifier and plain httpx.
- **Do not judge a site by status 200 alone**: confirm with
  `reqfind find <url> --expect "<text only the data has>"`.
- **The 108 closed sites** need a real browser session, a proxy in the site's country, or
  another data source (API, feed, sitemap).

## Reproduce

```bash
python tools/blocked_sites_test.py -o /tmp/sites500 \
    --sites docs/research/sites-500-list.json --limit 500 -j 10       # about 30 min wall time
python tools/blocked_sites_test.py --summary /tmp/sites500/results.json
python tools/blocked_sites_test.py -o /tmp/quick --clients reqfind,curl_cffi,wreq --limit 20
```

Needs curl_cffi, `tls-client`, `wreq` and `httpx` installed. **It sends real requests to the
500 sites.** Results change with the IP, the time and the sites' protection, so compare
clients within one run. An interrupted run continues where it stopped when started again with
the same `-o`.

## See also

- [Blocked sites: reqfind vs curl_cffi vs tls-client](blocked-sites-test.md): the first run, 200 sites, three clients
- [Blockage report 2026-12-24](blockage-report.md): best profile per site, data checked
- [curl_cffi vs reqfind's engine](curl-cffi-vs-engine.md) and [tls-client vs reqfind's engine](tls-client-vs-engine.md)
- [Choosing a profile](../profiles/choosing.md)
