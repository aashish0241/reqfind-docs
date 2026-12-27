# Research: Capterra and G2 reviews without a browser or proxy

Date: 2026-12-11 · Tool: `reqfind` 0.2.0 (curl_cffi 0.16.0, tls-client 2.0.0) · Network: direct
(exit IP in Nepal), no proxy · All numbers below were measured in this session.

## 1. Summary

| Site | Before | Now | How |
|---|---|---|---|
| **Capterra** reviews | Cloudflare challenge for plain clients; spider (PR 569) needed **Camoufox** (headless browser), ~4-6 s per page | **Plain HTTP**, ~1 s per page, 200 reviews / 8 pages in **4.6 s** | One TLS fingerprint passes: curl_cffi **desktop Safari 26** (`safari2601`) |
| **G2** reviews | Every page a Cloudflare managed challenge for every client; card in Blockage | **Plain HTTP**, 300 reviews in **10-19 s**, up to 1,072 reachable for Jira | HTML stays blocked (for reqfind too); the **per-product RSS feed** is open to any client, widened with G2's own review filters |

Neither result uses a browser, a proxy, replayed cookies or captured tokens.

**What gets the credit differs per site:**

- **Capterra: the request client.** Only one TLS fingerprint passes (curl_cffi desktop Safari
  26); reqfind's fingerprint search found it. `requests`, Chrome, Firefox and iPhone Safari
  profiles are all blocked.
- **G2: the open RSS feed, not the client.** reqfind cannot open any G2 HTML page (every
  fingerprint gets the challenge). The feed answers 200 to *any* HTTP client, plain
  `requests` included (reqfind used exactly that, its first and cheapest recipe). The way
  in was found by manual research (trying the feed URL, then G2's filter parameters), not
  by the library.

## 2. Method

Every probe went through `reqfind`, our request client. On the first request to a host it
searches for an *access recipe* (client, TLS/HTTP2 fingerprint, headers, warm-up, proxy),
cheapest first, stops at the first recipe that returns real data, and caches it per host.

What it tries:

| Layer | Variants |
|---|---|
| Plain clients | `requests`, `httpx` (HTTP/1.1, HTTP/2), with/without home-page warm-up |
| curl_cffi | one profile per real fingerprint cluster: Chrome 146/131, Firefox 147, Safari 18.4/26 desktop, Safari iOS 18/26, Edge, Tor, Android |
| tls-client (Go uTLS) | `chrome_152`, `firefox_148`, `safari_ios_26_0`, `safari_16_0`, `okhttp4_android_13`; a different TLS stack, so different ClientHellos (e.g. JA4 `t13d1517` vs curl's `t13d1516`) |
| Session | home-page warm-up on the same session/IP, `Referer`, forced HTTP/1.1, 403-with-cookie retry |
| Consistency | browser-ordered headers, User-Agent aligned with the TLS version, Linux OS in the UA, optional exit-IP `Accept-Language` / timezone (`geoip=True`) |

How a block is judged: a 200 can still be a block (challenge/captcha page), a 404 is not a
block, and the vendor/challenge kind is identified (`cloudflare-challenge` = Cloudflare
managed JS challenge, which no fingerprint alone passes).

Commands used:

```bash
reqfind https://www.capterra.com/p/135003/Slack/reviews/ --no-cache --no-proxy
reqfind https://www.g2.com/products/jira/reviews --no-cache --no-proxy
reqfind --fingerprint curl/safari2601 tls/chrome_152     # what a recipe sends (JA3/JA4/Akamai)
```

## 3. Capterra

### 3.1 Finding

`/p/<id>/<slug>/reviews/` answered **HTTP 403 Cloudflare challenge** to every recipe except one:

| Recipe | Result |
|---|---|
| `requests`, `httpx` (all variants) | 403 `cloudflare-challenge` |
| curl_cffi `chrome146`, `firefox147` | 403 `cloudflare-challenge` |
| curl_cffi `safari184` (Safari 18.4 desktop) | 403 |
| curl_cffi `safari18_0_ios`, `safari260_ios` (iPhone) | 403 |
| tls-client `safari_16_0`, `chrome_152` | 403 |
| **curl_cffi `safari2601` (Safari 26.0.1 desktop)** | **200, ~545 KB, review data present** |

Cloudflare's decision here is fingerprint-based: the same IP, path and timing pass with the
Safari 26 desktop ClientHello + HTTP/2 settings + header order, and fail with all others,
including Safari 26 on iOS. Earlier (2026-12-06, memory note) chrome/firefox/safari-iOS were
all blocked and only Camoufox passed; `safari2601` had not been tried.

Stability: 5 consecutive pages (`?page=1..5`) all 200 in ~1 s each; a new process reusing the
cached recipe also 200.

### 3.2 Data

The page is Next.js; reviews sit in the flight payload pushed by `self.__next_f.push(...)`
under `"hybridReviewPage"` (25 per page; long texts are referenced chunks `"$<hex>"` that are
resolved from the stream). `"unifiedReviewFeed":{"totalCount":N}` gives the total (Slack:
24,686). Paging is `?page=N`. This is the same parsing as the Camoufox spider, only the page
now comes from plain HTTP.

Fields (200 Slack reviews): review id, type (full/summary), reviewer name, job title, usage
duration, title, date, overall rating, ease of use, customer service, likelihood to recommend,
review text, pros/cons (full reviews only), source. `industry`, `features`, `value_for_money`
are always null in Capterra's current feed (same as the spider).

### 3.3 Result

`tools/capterra_reviews.py`:

| Run | Time |
|---|---|
| 200 reviews, 8 pages, 1 page at a time | 9.7 s |
| 200 reviews, 8 pages, 3 pages at a time | **4.6 s** |
| Camoufox spider, same 8 pages (≈4-6 s/page) | ≈40 s |

## 4. G2

### 4.1 Finding: HTML is closed

Every HTML path is a Cloudflare managed challenge for **every** recipe (requests, httpx, all
curl_cffi profiles incl. `safari2601`, all tls-client profiles incl. okhttp):

| Path | Result |
|---|---|
| `/products/jira/reviews`, `?page=2`, `/products/jira` | 403 challenge |
| `/categories/...`, `/search?...` | 403 challenge |
| `/sitemaps/sitemap_index.xml` | 403 challenge |
| `/robots.txt` | 200 |
| `/products/jira/reviews.json`, `/reviews/feed` | 403 challenge |
| **`/products/jira/reviews.rss`** | **200 for every client, including plain `requests`** |

Proxies could not be tested that day (Apify residential: CONNECT 403; Decodo datacenter: 407),
so "HTML closed" is for a direct Nepal IP.

### 4.2 The open RSS feed

`https://www.g2.com/products/<slug>/reviews.rss` (`application/rss+xml`) returns the
**newest 25 reviews with full text**: title, "Review from <name>", "<x.x> Stars", role,
company size, the three question answers (like best / dislike / problems solved), pubDate and
the review URL (whose id is the G2 review id). Works for any product slug; an unknown slug is
404.

### 4.3 Getting more than 25

| Parameter on the feed | Effect |
|---|---|
| `?page=N` | **403** (WAF rule). Treated as a deliberate block: not worked around |
| `per_page`, `limit`, `offset`, `order`, `sort` | ignored (same 25) |
| `filters[nps_score][]=1..5` | **different 25 per value** (acts as the star bucket) |
| `filters[company_segment][]=179/180/181` | **different 25 per value** (other values empty) |
| `filters[role][]=1,2,3,4,6,7,8` | **different 25 per value** (0, 5, 9+ empty) |
| `star_rating`, `user_location`, `time_used`, `region`, `industry` | ignored or empty |

Each filter slice returns its own newest 25, and filters combine. Widening the combinations
for Jira (`tools/g2_reviews.py`, 4 feeds at a time, all responses 200):

| Level | Feeds | New reviews | Total unique | Time |
|---|---|---|---|---|
| base | 1 | 25 | 25 | 1.2 s |
| each filter alone | 15 | 269 | 294 | 7.0 s |
| star × segment | 15 | 172 | 466 | 11.0 s |
| star × role | 35 | 179 | 645 | 20.6 s |
| star × segment × role | 105 | 427 | **1,072** | 68.9 s |

The scraper only goes as deep as `--limit` needs: 300 Jira reviews used 31 feeds (19 s);
300 Slack reviews used 16 feeds (10 s).

### 4.4 Data quality (300 Jira / 300 Slack)

Always filled: review id, url, title, date (ISO), reviewer name (299/300 Slack), rating, role,
likes, dislikes, problems solved. Company size 264/300 (Jira), 192/300 (Slack). Ratings run
0.0-5.0 in 0.5 steps; `0.0` is what the feed itself says for the lowest bucket (checked
against the raw XML). A "recommendations" question never appears in the feed.

### 4.5 Rules followed

`robots.txt` does not disallow `/products/*/reviews.rss` or the review filters; the scraper
never sends the disallowed parameters (`utf8=`, `focus_review`, `utm_*`, `ref=` ...) and does
not touch `?page=`. Requests are plain GETs at 4 in flight; no 429s were seen.

## 5. What made the client fast enough for this

The first Capterra request took **15.7 s** before the changes below; profiling showed most of
it was waiting, not network.

| Cause | Fix | Effect |
|---|---|---|
| Cloudflare sets `__cf_bm` on its 403, so every blocked try was retried twice with pauses | no cookie retry when the block is a browser-only JS challenge | −4.4 s of sleeps and the extra requests |
| after `requests` hit the JS challenge, 4 more plain-client tries | skip the other plain clients after a browser-only challenge | −4 attempts |
| one fingerprint at a time | race 3 browser-fingerprint recipes at once (GET/HEAD); first success in candidate order wins | fewer round trips |
| every new Cloudflare host starts from scratch | cache remembers which recipe beat each vendor (`_vendors`) and tries it first | `safari2601` first on the next Cloudflare site |
| fixed 1 s pauses (between tries, after warm-up) | 0.3 s between tries, 0.25 s after warm-up, none after a connection error | |
| a site no fingerprint can pass (e.g. himalayas `/jobs`) | stop direct tries after 8 browser fingerprints hit the same JS challenge | 40+ tries / ~70 s → 13 tries / ~5 s |

Capterra first request: **15.7 s → 1.35 s** (7 → 3 attempts). Cached requests cost ~1 ms more
than raw curl_cffi; the remaining ~1 s per page is Capterra's own response time, so pages are
fetched concurrently with `Client.map()`.

## 6. Reproduce

```bash
cd reqfind
python tools/capterra_reviews.py https://www.capterra.com/p/135003/Slack/reviews/ --limit 200 --workers 3 -o slack.jsonl
python tools/g2_reviews.py https://www.g2.com/products/jira/reviews --limit 500 --workers 4 -o jira.jsonl
REQFIND_LIVE=1 pytest tests/test_live_capterra.py tests/test_live_g2.py   # live checks
pytest tests/test_g2_parse.py                                             # offline parsing
```

`tests/test_live_g2.py` also asserts that G2's HTML is still challenged; if that test starts
failing, G2 changed and the HTML route should be re-checked.

## 7. Bursts get the IP blocked for a while (found later the same day)

After a burst of search requests (`find --all` plus racing, dozens of requests in seconds)
Capterra blocked **every** recipe, `safari2601` included, one profile even got Cloudflare's
"Attention Required!" IP page. 60-90 s later the same `safari2601` request passed again
(home page and reviews 200). The fingerprint result holds; the IP's reputation drops for a
while after bursts. Consequences:

- search in dev once, paced (`reqfind find`, 1 s between requests, one recipe at a time) and
  pin the result for production (`Client.from_access`), which sends steady, paced traffic;
- a production `RecipeBroken` right after heavy testing from the same IP is usually this,
  not a site change: wait a few minutes and `reqfind check` before re-running `find`.

Verified: pinned `ACCESS` string, new product (Salesforce, 19,020 reviews on site), after a
90 s cool-down: 75 reviews / 3 pages in 3.3 s, no search.

## 8. Limits and risks

- **Fingerprint luck can change.** Capterra passes on one profile (`safari2601`); a Cloudflare
  rule update can close it. reqfind re-discovers automatically when the cached recipe stops
  working, and the Camoufox spider remains the fallback.
- **IP matters.** Measured from a direct Nepal IP. The QA/Apify servers use other IPs; check
  there before switching the production spider from Camoufox to `safari2601`.
- **G2 coverage is partial.** The RSS route returns the union of filter slices (Jira: 1,072 of
  several thousand reviews), not every review, and only review data: product details
  (Trello "G2 Discovery" / "G2 ProductInfo" cards) are HTML-only and remain blocked.
- **No proxy result for G2 HTML.** Both team proxies were down on 2026-12-11.

## 9. Next steps

1. Run `tools/capterra_reviews.py` (or `scrapy-impersonate` with `safari2601`) on the QA
   server; if it passes, replace Camoufox in `capterra_reviews_spider` (faster, no browser).
2. Build a G2 reviews spider on the RSS + filter approach, with input product URLs and
   `item_limit`, and document the coverage limit on the card.
3. When the residential proxy works again, re-test G2 HTML through it.

## Update 2026-12-11: G2 product page (DataDome)

**Protection has changed.** G2 now runs **DataDome** behind Cloudflare, not only
Cloudflare's managed challenge. Since 2026-12-11 the RSS feed and sitemaps can also return
403, depending on the IP.

**Fingerprints.** Each was tested on a fresh residential IP. No fingerprint passes; the best
get DataDome's JavaScript device check (`rt=i`), and several are banned. Full matrix in
`docs/curl-cffi-impersonate.md` §6.

**Real browser.** Camoufox on our home IP ran the device check, then DataDome escalated to a
slider captcha. It was not solved: captcha solving is out of scope. Through the rotating
residential proxy the page load timed out.

**Routes that avoid DataDome:**

| Route | Status | Notes |
|---|---|---|
| `data.g2.com/api/v1/products`, `/products/:id`, `/categories`, `/vendors`, `/survey-responses` (official JSON:API) | 401 without a token; no DataDome | **Best route.** Needs an API token from a G2 account (my.g2.com → Integrations) |
| Internet Archive raw copy: `web.archive.org/web/<ts>id_/https://www.g2.com/products/<slug>/reviews` | 200, full original page with `SoftwareApplication` JSON-LD (name, rating, review count, categories, reviews) | Popular products only: HubSpot Marketing Hub has 102 copies, the newest 3 days old; only 1 of 10 random products has any copy since 2025 |
| `?render_agent=user` (official Markdown version, from `/ai-instructions`) | 403, device check, from every IP tested | Would be ideal from a trusted IP |
| `/products/<slug>/` | 301 to `/products/<slug>/reviews` | `/reviews` is the real product page |

**Proxies.** `RE_PROXY_URL_2` is a rotating residential proxy with no sticky session known;
reqfind does not read it yet. `RE_PROXY_URL` (Apify) refuses connections (`CONNECT 403`).
`PROXY_URL` is dead.

**Probing makes G2 stricter.** The home IP went from device check to ban, and the sitemaps
went from 200 to 403 within one day of testing. Keep any further tests to a few requests.
