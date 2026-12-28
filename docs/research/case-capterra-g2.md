# Capterra and G2 reviews without a browser or proxy

The goal was to fetch software reviews from Capterra and G2 over plain HTTP: no headless
browser, no proxy, no replayed cookies or captured tokens. Capterra now works through one
browser fingerprint that reqfind found; G2's HTML stays closed, but its per-product RSS feed
gives reviews to any client. Later the same day G2 added DataDome, which narrowed even that.

!!! abstract "Summary"
    - **Capterra:** plain HTTP, ~1 s per page, 200 reviews / 8 pages in **4.6 s** (the Camoufox
      spider needed ~4–6 s per page). Only curl_cffi **desktop Safari 26** (`safari2601`) passes.
    - **G2:** every HTML page is a Cloudflare managed challenge for every client. The
      **per-product RSS feed** answers any client; with G2's own review filters, 300 reviews
      take **10–19 s** and up to **1,072** are reachable for Jira.
    - **Credit differs:** for Capterra it is the request client (fingerprint search); for G2 it
      is the open feed, found by manual research (plain `requests` works).
    - **Bursts get the IP blocked** for 60–90 s; search once in dev, then pin the recipe.
    - **Update 2026-12-11:** G2 now runs **DataDome** behind Cloudflare; no fingerprint passes,
      and the feed can return 403 depending on the IP. The official JSON:API is the best route.

    Measured 2026-12-11 from Nepal (direct exit IP, no proxy) with `reqfind` 0.2.0
    (curl_cffi 0.16.0, tls-client 2.0.0).

## Results at a glance

| Site | Before | Now | Key |
|---|---|---|---|
| **Capterra** | Cloudflare challenge; needed Camoufox | plain HTTP, 4.6 s / 200 reviews | `safari2601` fingerprint |
| **G2** | Cloudflare challenge on every page | plain HTTP, 300 reviews in 10–19 s | RSS feed + review filters |

- Capterra: the spider (PR 569) used **Camoufox** (headless browser) at ~4–6 s per page.
- G2 was a card in the Blockage list. reqfind cannot open any G2 HTML page; the feed answers 200
  to *any* HTTP client, plain `requests` included (reqfind used exactly that, its first and
  cheapest recipe). The way in was found by trying the feed URL, then G2's filter parameters,
  not by the library.

## Method

Every probe went through `reqfind`. On the first request to a host it searches for an *access
recipe* (client, TLS/HTTP2 fingerprint, headers, warm-up, proxy), cheapest first, stops at the
first recipe that returns real data, and caches it per host. See
[How it works](../guide/how-it-works.md).

| Layer | Variants |
|---|---|
| Plain clients | `requests`, `httpx` (HTTP/1.1, HTTP/2), with/without warm-up |
| curl_cffi | one profile per real fingerprint cluster |
| tls-client (Go uTLS) | `chrome_152`, `firefox_148`, `safari_ios_26_0`, `safari_16_0`, `okhttp4_android_13` |
| Session | warm-up, `Referer`, forced HTTP/1.1, 403-with-cookie retry |
| Consistency | ordered headers, aligned User-Agent, optional geo headers |

- **curl_cffi** profiles: Chrome 146/131, Firefox 147, Safari 18.4/26 desktop, Safari iOS 18/26,
  Edge, Tor, Android.
- **tls-client** is a different TLS stack, so it sends different ClientHellos (e.g. JA4
  `t13d1517` vs curl's `t13d1516`).
- **Session:** home-page warm-up on the same session/IP.
- **Consistency:** browser-ordered headers, User-Agent aligned with the TLS version, Linux OS in
  the UA, optional exit-IP `Accept-Language` / timezone (`geoip=True`).

How a block is judged: a 200 can still be a block (challenge/captcha page), a 404 is not a
block, and the vendor/challenge kind is identified (`cloudflare-challenge` = Cloudflare managed
JS challenge, which no fingerprint alone passes).

```bash
reqfind https://www.capterra.com/p/135003/Slack/reviews/ --no-cache --no-proxy
reqfind https://www.g2.com/products/jira/reviews --no-cache --no-proxy
reqfind --fingerprint curl/safari2601 tls/chrome_152     # what a recipe sends (JA3/JA4/Akamai)
```

## Capterra

### Only desktop Safari 26 passes

`/p/<id>/<slug>/reviews/` answered **HTTP 403 Cloudflare challenge** to every recipe except one:

| Recipe | Result |
|---|---|
| `requests`, `httpx` (all variants) | 403 `cloudflare-challenge` |
| curl_cffi `chrome146`, `firefox147` | 403 `cloudflare-challenge` |
| curl_cffi `safari184` (Safari 18.4 desktop) | 403 |
| curl_cffi `safari18_0_ios`, `safari260_ios` (iPhone) | 403 |
| tls-client `safari_16_0`, `chrome_152` | 403 |
| **curl_cffi `safari2601` (Safari 26.0.1 desktop)** | **200, ~545 KB, reviews present** |

- Cloudflare's decision is fingerprint-based: the same IP, path and timing pass with the Safari
  26 desktop ClientHello + HTTP/2 settings + header order, and fail with all others, including
  Safari 26 on iOS.
- Earlier (2026-12-06, memory note) chrome/firefox/safari-iOS were all blocked and only Camoufox
  passed; `safari2601` had not been tried.
- Stability: 5 consecutive pages (`?page=1..5`) all 200 in ~1 s each; a new process reusing the
  cached recipe also got 200.

### Where the reviews are in the page

The page is Next.js. Reviews sit in the flight payload pushed by `self.__next_f.push(...)` under
`"hybridReviewPage"`, 25 per page. This is the same parsing as the Camoufox spider; only the page
now comes from plain HTTP.

- Long texts are referenced chunks `"$<hex>"`, resolved from the stream.
- `"unifiedReviewFeed":{"totalCount":N}` gives the total (Slack: 24,686).
- Paging is `?page=N`.

Fields (200 Slack reviews): review id, type (full/summary), reviewer name, job title, usage
duration, title, date, overall rating, ease of use, customer service, likelihood to recommend,
review text, pros/cons (full reviews only), source. `industry`, `features` and
`value_for_money` are always null in Capterra's current feed (same as the spider).

### Speed

`tools/capterra_reviews.py`:

| Run | Time |
|---|---:|
| 200 reviews, 8 pages, 1 page at a time | 9.7 s |
| 200 reviews, 8 pages, 3 pages at a time | **4.6 s** |
| Camoufox spider, same 8 pages (≈4–6 s/page) | ≈40 s |

### Bursts get the IP blocked for a while

Found later on 2026-12-11. After a burst of search requests (`find --all` plus racing, dozens
of requests in seconds) Capterra blocked **every** recipe, `safari2601` included; one profile
even got Cloudflare's "Attention Required!" IP page. 60–90 s later the same `safari2601` request
passed again (home page and reviews 200). The fingerprint result holds; the IP's reputation
drops for a while after bursts.

- Search in dev once, paced (`reqfind find`, 1 s between requests, one recipe at a time), and
  pin the result for production (`Client.from_access`), which sends steady, paced traffic. See
  [Access strings](../guide/access-strings.md).
- A production `RecipeBroken` right after heavy testing from the same IP is usually this, not a
  site change: wait a few minutes and `reqfind check` before re-running `find`.

Verified: pinned `ACCESS` string, new product (Salesforce, 19,020 reviews on site), after a 90 s
cool-down: 75 reviews / 3 pages in 3.3 s, no search.

## G2

### HTML is closed

Every HTML path is a Cloudflare managed challenge for **every** recipe (requests, httpx, all
curl_cffi profiles including `safari2601`, all tls-client profiles including okhttp):

| Path | Result |
|---|---|
| `/products/jira/reviews`, `?page=2`, `/products/jira` | 403 challenge |
| `/categories/...`, `/search?...` | 403 challenge |
| `/sitemaps/sitemap_index.xml` | 403 challenge |
| `/robots.txt` | 200 |
| `/products/jira/reviews.json`, `/reviews/feed` | 403 challenge |
| **`/products/jira/reviews.rss`** | **200 for every client** |

Proxies could not be tested that day (Apify residential: CONNECT 403; Decodo datacenter: 407),
so "HTML closed" is for a direct Nepal IP.

### The open RSS feed

`https://www.g2.com/products/<slug>/reviews.rss` (`application/rss+xml`) returns the **newest
25 reviews with full text**. It works for any product slug; an unknown slug is 404. Each item
has:

- title, "Review from <name>", "<x.x> Stars", role, company size;
- the three question answers (like best / dislike / problems solved);
- pubDate and the review URL (whose id is the G2 review id).

### Getting more than 25 reviews

| Parameter on the feed | Effect |
|---|---|
| `?page=N` | **403** (WAF rule), not worked around |
| `per_page`, `limit`, `offset`, `order`, `sort` | ignored (same 25) |
| `filters[nps_score][]=1..5` | **different 25 per value** |
| `filters[company_segment][]=179/180/181` | **different 25 per value** |
| `filters[role][]=1,2,3,4,6,7,8` | **different 25 per value** |
| `star_rating`, `user_location`, `time_used`, `region`, `industry` | ignored or empty |

- `?page=N` is treated as a deliberate block.
- `nps_score` acts as the star bucket.
- Other `company_segment` values are empty; `role` 0, 5 and 9+ are empty.

Each filter slice returns its own newest 25, and filters combine. Widening the combinations for
Jira (`tools/g2_reviews.py`, 4 feeds at a time, all responses 200):

| Level | Feeds | New reviews | Total unique | Time |
|---|---:|---:|---:|---:|
| base | 1 | 25 | 25 | 1.2 s |
| each filter alone | 15 | 269 | 294 | 7.0 s |
| star × segment | 15 | 172 | 466 | 11.0 s |
| star × role | 35 | 179 | 645 | 20.6 s |
| star × segment × role | 105 | 427 | **1,072** | 68.9 s |

The scraper only goes as deep as `--limit` needs: 300 Jira reviews used 31 feeds (19 s); 300
Slack reviews used 16 feeds (10 s).

### Data quality

Measured on 300 Jira and 300 Slack reviews:

- Always filled: review id, url, title, date (ISO), reviewer name (299/300 Slack), rating, role,
  likes, dislikes, problems solved.
- Company size: 264/300 (Jira), 192/300 (Slack).
- Ratings run 0.0–5.0 in 0.5 steps; `0.0` is what the feed itself says for the lowest bucket
  (checked against the raw XML).
- A "recommendations" question never appears in the feed.

### Rules followed

`robots.txt` does not disallow `/products/*/reviews.rss` or the review filters. The scraper
never sends the disallowed parameters (`utf8=`, `focus_review`, `utm_*`, `ref=` ...) and does
not touch `?page=`. Requests are plain GETs at 4 in flight; no 429s were seen.

### Update 2026-12-11: DataDome on the product page

**Protection has changed.** G2 now runs **DataDome** behind Cloudflare, not only Cloudflare's
managed challenge. Since 2026-12-11 the RSS feed and sitemaps can also return 403, depending on
the IP.

- **Fingerprints.** Each was tested on a fresh residential IP. No fingerprint passes; the best
  get DataDome's JavaScript device check (`rt=i`), and several are banned. Full matrix in
  [How curl_cffi impersonation works](curl-cffi-impersonate.md) (fingerprint matrix through a
  residential proxy, G2).
- **Real browser.** Camoufox on our home IP ran the device check, then DataDome escalated to a
  slider captcha. It was not solved: captcha solving is out of scope. Through the rotating
  residential proxy the page load timed out.
- **Probing makes G2 stricter.** The home IP went from device check to ban, and the sitemaps went
  from 200 to 403 within one day of testing. Keep any further tests to a few requests.

Routes that avoid DataDome:

| Route | Status | Verdict |
|---|---|---|
| Official JSON:API on `data.g2.com` | 401 without a token; no DataDome | **best route**, needs a token |
| Internet Archive raw copy | 200, full original page | popular products only |
| `?render_agent=user` (Markdown version) | 403, device check, every IP tested | ideal from a trusted IP |
| `/products/<slug>/` | 301 to `/products/<slug>/reviews` | `/reviews` is the real page |

- **JSON:API:** `data.g2.com/api/v1/products`, `/products/:id`, `/categories`, `/vendors`,
  `/survey-responses`. The API token comes from a G2 account (my.g2.com → Integrations).
- **Internet Archive:** `web.archive.org/web/<ts>id_/https://www.g2.com/products/<slug>/reviews`
  returns the page with `SoftwareApplication` JSON-LD (name, rating, review count, categories,
  reviews). HubSpot Marketing Hub has 102 copies, the newest 3 days old; only 1 of 10 random
  products has any copy since 2025.
- **`?render_agent=user`** is G2's official Markdown version, announced in `/ai-instructions`.

Proxies on that day: `RE_PROXY_URL_2` is a rotating residential proxy with no known sticky
session; reqfind does not read it yet. `RE_PROXY_URL` (Apify) refuses connections
(`CONNECT 403`). `PROXY_URL` is dead.

## What made the client fast enough

The first Capterra request took **15.7 s** before the changes below; profiling showed most of
it was waiting, not network.

| Cause | Fix | Effect |
|---|---|---|
| cookie retry on every 403 | no cookie retry on a browser-only challenge | −4.4 s of sleeps |
| more plain-client tries after a JS challenge | skip the other plain clients | −4 attempts |
| one fingerprint at a time | race 3 fingerprint recipes at once | fewer round trips |
| each Cloudflare host starts from scratch | remember the recipe that beat each vendor | `safari2601` tried first |
| fixed 1 s pauses | shorter pauses | |
| a site no fingerprint can pass | stop after 8 fingerprints hit the same challenge | ~70 s → ~5 s |

- Cloudflare sets `__cf_bm` on its 403, so every blocked try used to be retried twice with
  pauses; the fix saves those sleeps and the extra requests.
- Racing uses GET/HEAD; the first success in candidate order wins.
- The vendor memory is the cache's `_vendors` entry: the next Cloudflare site tries
  `safari2601` first.
- Pauses are now 0.3 s between tries, 0.25 s after warm-up, none after a connection error.
- Example of the early stop: himalayas `/jobs` went from 40+ tries / ~70 s to 13 tries / ~5 s.

Capterra first request: **15.7 s → 1.35 s** (7 → 3 attempts). Cached requests cost ~1 ms more
than raw curl_cffi; the remaining ~1 s per page is Capterra's own response time, so pages are
fetched concurrently with `Client.map()`.

## Reproduce

```bash
cd reqfind
python tools/capterra_reviews.py https://www.capterra.com/p/135003/Slack/reviews/ --limit 200 --workers 3 -o slack.jsonl
python tools/g2_reviews.py https://www.g2.com/products/jira/reviews --limit 500 --workers 4 -o jira.jsonl
REQFIND_LIVE=1 pytest tests/test_live_capterra.py tests/test_live_g2.py   # live checks
pytest tests/test_g2_parse.py                                             # offline parsing
```

`tests/test_live_g2.py` also asserts that G2's HTML is still challenged; if that test starts
failing, G2 changed and the HTML route should be re-checked.

## Limits and risks

- **Fingerprint luck can change.** Capterra passes on one profile (`safari2601`); a Cloudflare
  rule update can close it. reqfind re-discovers automatically when the cached recipe stops
  working, and the Camoufox spider remains the fallback.
- **IP matters.** Measured from a direct Nepal IP. The QA/Apify servers use other IPs; check
  there before switching the production spider from Camoufox to `safari2601`.
- **G2 coverage is partial.** The RSS route returns the union of filter slices (Jira: 1,072 of
  several thousand reviews), not every review, and only review data: product details (Trello
  "G2 Discovery" / "G2 ProductInfo" cards) are HTML-only and remain blocked.
- **G2 now has DataDome.** The RSS feed itself can return 403 depending on the IP, and probing
  makes G2 stricter.
- **No proxy result for G2 HTML.** Both team proxies were down on 2026-12-11.

## Next steps

- [ ] Run `tools/capterra_reviews.py` (or `scrapy-impersonate` with `safari2601`) on the QA
      server; if it passes, replace Camoufox in `capterra_reviews_spider` (faster, no browser).
- [ ] Build a G2 reviews spider on the RSS + filter approach, with input product URLs and
      `item_limit`, and document the coverage limit on the card.
- [ ] When the residential proxy works again, re-test G2 HTML through it.

## See also

- [How curl_cffi impersonation works](curl-cffi-impersonate.md): the G2 fingerprint matrix
- [Blockage report](blockage-report.md)
- [Blocks and challenges](../guide/challenges.md)
- [Access strings](../guide/access-strings.md): pinning a found recipe for production
