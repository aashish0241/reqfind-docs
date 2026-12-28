# Blocked sites: reqfind vs curl_cffi vs tls-client

This report tests 200 websites that had blocked our scrapers, with three request clients, each
used the way a developer would call it with its defaults. It shows how many sites each client
opens, which protection systems stop them, how long each takes, and which sites only one client
gets through. Read it to choose a client for a hard site, or to see where reqfind still fails.

!!! abstract "Key findings"
    - **reqfind opened the most sites: 146 of 200 (73%)**, against 136 (68%) for curl_cffi and
      105 (52%) for tls-client.
    - **reqfind opened every site that curl_cffi or tls-client opened**, plus 7 that neither
      opened (Acmetools, Funda, Zillow, Petco, Saks Fifth Avenue and a Mauritius government
      site, behind Cloudflare, Akamai, PerimeterX, DataDome and Imperva).
    - **54 sites (27%) stayed closed for all three**, mostly Cloudflare (21), Akamai (6),
      DataDome (3) and Kasada (2) pages that need a real browser, plus 6 unreachable sites.
    - **tls-client's default identifier (`chrome_120`) is old**: it lost 42 sites to Cloudflare
      where curl_cffi lost 23, and got 403 on 24 sites that curl_cffi opened.
    - **reqfind costs more time on hard sites**: it searches (median 1.8 s per site, 12.5
      attempts on average, 13 on a site that stays blocked), while the others make one request
      (under 1 s). On sites it opens, reqfind's median is 1.4 s.

Measured 2026-12-28 from one direct connection (no proxy), one run, with reqfind 1.0.0+,
curl_cffi 0.17.1 and tls-client 2.0.0, using
[`tools/blocked_sites_test.py`](#reproduce). Per-site results:
[blocked-sites-test-2026-12-28.csv](blocked-sites-test-2026-12-28.csv).

!!! warning "\"Opened\" means no block page, not \"data verified\""
    A site counts as opened when the response has an acceptable status and reqfind's block
    detection finds no challenge or block page in it (the same rule for all three clients).
    The test does **not** check that the wanted data is in the page, because there is no
    per-site `--expect` text. A login wall (Instagram, X, Facebook Business) or an empty app
    shell can count as opened. The numbers are an upper bound; the
    [blockage report](blockage-report.md) of 2026-12-24 checked the data itself.

## The test

| | |
|---|---|
| Sites | 200 URLs from the 233 blocked tickets of the [blockage report](blockage-report.md): one URL for each of its 180 sites, then 20 more pages of sites with several tickets |
| reqfind | `reqfind.Client(cache=None, cookies=None, use_proxy=False).get(url)`: full discovery, cheapest method first, stops at the first that works |
| curl_cffi | `curl_cffi.requests.get(url, impersonate="chrome")` (resolves to `chrome154`) |
| tls-client | `tls_client.Session().get(url, allow_redirects=True)` (default identifier `chrome_120`; redirects turned on so it is not penalised for not following them) |
| Judging | reqfind's `detect.classify` and `vendors.identify` on every response |
| Pacing | the three clients visit one site one after another with a 2 s pause; 8 sites run in parallel; reqfind has 240 s per site, the others 45 s |
| Network | one direct connection, no proxy |

## Results

| Client | Sites opened | Share |
|---|---|---|
| **reqfind** (default discovery) | **146** | **73%** |
| curl_cffi (`impersonate="chrome"`) | 136 | 68% |
| tls-client (`Session()`) | 105 | 52% |

### Which clients opened each site

| Opened by | Sites |
|---|---|
| all three | 102 |
| reqfind and curl_cffi | 34 |
| reqfind only | 7 |
| reqfind and tls-client | 3 |
| curl_cffi only, tls-client only, or curl_cffi and tls-client | 0 |
| none | 54 |

No site was opened by curl_cffi or tls-client and missed by reqfind.

### By protection system

The protection is the one any of the three clients detected on the site. Sites without a
detected protection either opened for everyone or failed for another reason (see
[below](#why-sites-stayed-closed)).

| Protection | Sites | reqfind | curl_cffi | tls-client |
|---|---|---|---|---|
| none detected | 131 | 112 | 111 | 103 |
| Cloudflare | 44 | **23** | 21 | 1 |
| Akamai | 9 | **3** | 0 | 1 |
| DataDome | 6 | **3** | 1 | 0 |
| AWS WAF | 3 | 2 | 2 | 0 |
| Imperva | 3 | **2** | 1 | 0 |
| PerimeterX | 2 | **1** | 0 | 0 |
| Kasada | 2 | 0 | 0 | 0 |

### Sites only reqfind opened

| Site | reqfind's method | What stopped curl_cffi and tls-client |
|---|---|---|
| www.acmetools.com | plain `requests` | Cloudflare (403) |
| www.funda.nl (2 pages) | plain `requests` | Akamai deny (403) |
| www.zillow.com | plain `requests` | PerimeterX (403) |
| opr.fscmauritius.org | plain `requests` | Imperva challenge page (200) |
| www.petco.com | `curl/safari270` | DataDome (403) |
| www.saksfifthavenue.com | `curl/safari270` | DataDome (403) |

Three sites opened for reqfind and tls-client but not curl_cffi: www.themoviedb.org,
www.walmart.com and world.openfoodfacts.org.

!!! note "Why a plain client wins against a browser fingerprint"
    On Acmetools, Funda and Zillow, curl_cffi's Chrome fingerprint was refused while plain
    `requests` got the page. Some protection rules challenge clients that *look* like a browser
    (TLS and HTTP/2) but cannot run the browser checks, and let ordinary HTTP libraries through
    to API-style handling. reqfind tries plain clients first, so it finds these cases.

### Methods reqfind used

| Method | Sites |
|---|---|
| plain `requests` | 123 |
| `hello/brave159` (captured Brave 159) | 14 |
| `niquests` (incl. HTTP/3 once) | 3 |
| `hello/chromium159` (captured Chromium 159) | 2 |
| `curl/safari270` | 2 |
| `curl/chrome154` | 1 |
| `httpx` HTTP/1.1 | 1 |

The captured browser specs opened sites such as Indeed, Glassdoor, G2, Canadian Tire, Yoox,
Guess and The Knot where curl_cffi's Chrome profile was blocked.

## Why sites stayed closed

What reqfind's last attempt saw on the 54 sites no client opened:

| Reason | Sites |
|---|---|
| Cloudflare challenge or block | 21 |
| 403 without a recognised block page | 8 |
| Akamai | 6 |
| Network error (site unreachable from here) | 6 |
| DataDome | 3 |
| Kasada | 2 |
| reqfind's 240 s limit reached | 2 |
| AWS WAF, Imperva, PerimeterX, 429, 5xx, other | 1 each |

Failure reasons per client:

| Reason | reqfind | curl_cffi | tls-client |
|---|---|---|---|
| Cloudflare | 21 | 23 | **42** |
| Akamai | 6 | 9 | 8 |
| DataDome | 3 | 5 | 6 |
| 403 without a block page | 8 | 8 | 13 |
| Network error | 6 | 8 | 12 |
| Other (Kasada, Imperva, PerimeterX, AWS WAF, 429, 5xx, time limit) | 10 | 11 | 14 |

Most closed sites need a real browser to run the vendor's checks (Cloudflare managed
challenge, Akamai sensor, DataDome device check, Kasada). No request client passes those on its
own; see [Blocks and challenges](../guide/challenges.md).

## Speed

| | reqfind | curl_cffi | tls-client |
|---|---|---|---|
| Median time per site | 1.8 s | 0.8 s | 0.5 s |
| Median on opened sites | 1.4 s | 0.9 s | 0.8 s |
| 90th percentile | 7.4 s | 1.9 s | 1.8 s |
| Total for 200 sites | 31 min | 4 min | 3.5 min |
| Requests per site | 1 to 120 (mean 12.5) | 1 | 1 |

reqfind's extra time is the search: it opened most sites on its first attempt (median 1), but
on a site that stays blocked it tries about 13 methods before it stops early. In production
that search happens once, in development; the found method is then pinned (see
[Dev: find, Prod: pin](../guide/access-strings.md)).

## Compared with the blockage report (2026-12-24)

| Earlier status | Opened now | Still closed |
|---|---|---|
| OK (data was in the page) | 84 | 13 |
| Site opens (no exact page in the ticket) | 35 | 0 |
| Unsolved | 27 | 41 |

- **13 sites that were OK are closed now**: Adidas, Apartments.com, eBay, Lids, UFC Store EU,
  Yoox (one page), Glassdoor (two pages), Crexi and others. Protection changes over time, and
  the earlier report chose the best profile per site, not the defaults.
- **27 earlier-unsolved sites opened**, almost all with plain `requests`: Google, Amazon India,
  Target, Shein AU, Lazada, Poshmark, Thumbtack and others. Several of these (Instagram, X,
  Facebook Business, Google Ads) are login pages, not data; this test cannot tell the
  difference (see the warning above).

## What this means

- **Start with reqfind's discovery** for a new site: it finds the cheapest method that works
  and covered everything the other two clients opened.
- **Do not use tls-client's default identifier** for hard sites; `chrome_120` is too old for
  Cloudflare. Use a current identifier, or reqfind's captured `hello/` specs.
- **Re-check sites with `--expect`** before trusting an "opened" result:
  `reqfind find <url> --expect "<text only the data has>"`.
- **The remaining 54 sites** need a real browser session, a proxy in the site's country, or
  another data source (API, feed, sitemap).

## Reproduce

```bash
python tools/blocked_sites_test.py -o /tmp/blocked                       # 200 sites, about 30 min
python tools/blocked_sites_test.py -o /tmp/blocked --limit 20 -j 4        # a quick run
python tools/blocked_sites_test.py --summary /tmp/blocked/results.json    # print the summary again
```

Needs curl_cffi and the `tls-client` package. **It sends real requests to the 200 sites.**
Results change with the IP, the time and the sites' protection, so compare clients within one
run. An interrupted run continues where it stopped when started again with the same `-o`.

## See also

- [500 sites: five clients compared](sites-500-test.md): the follow-up with 500 sites, plus wreq and httpx
- [Blockage report 2026-12-24](blockage-report.md): the same sites, best profile per site, data checked
- [curl_cffi vs reqfind's engine](curl-cffi-vs-engine.md) and [tls-client vs reqfind's engine](tls-client-vs-engine.md)
- [Choosing a profile](../profiles/choosing.md)
- [Blocks and challenges](../guide/challenges.md)
