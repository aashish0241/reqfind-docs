# Research and case studies

This section collects the measurements and investigations behind reqfind's design: how real
browsers and other scraping clients shape their TLS and HTTP/2 handshakes, how detection vendors
score them, and what happened on specific sites. Each page states when and how it was measured.
Read them to understand *why* the library works the way it does; use the
[User guide](../guide/index.md) and [Reference](../reference/index.md) for how to use it.

!!! warning "Measurements are dated"
    Every result here was measured on a specific date, from a specific network (mostly a direct
    connection from Nepal, without a proxy), against specific browser and library versions.
    Sites change their protection, vendors change their rules, and browsers ship a new major
    version every few weeks. Treat numbers as a snapshot, and re-measure with the
    [tools](../development/tools.md) before relying on them.

## Latest

<div class="grid cards" markdown>

-   :material-wrench:{ .lg .middle } **[Fixing the request client](client-fixes.md)**

    ---

    Research on the eight issues the tests found, with prototypes: discovery about 57%
    faster, pages 4× faster, a third of the memory on large downloads, and a roadmap.

-   :material-web:{ .lg .middle } **[500 sites: five clients compared](sites-500-test.md)**

    ---

    reqfind 392, curl_cffi 371, wreq 365, tls-client 276, httpx 247 of 500 real targets.
    No site opened for another client and not for reqfind.

-   :material-scale-balance:{ .lg .middle } **[tls-client vs reqfind's engine](tls-client-vs-engine.md)**

    ---

    All 83 identifiers byte-identical; tls-client faster on small requests, reqfind 4×
    faster on large bodies.

-   :material-compare:{ .lg .middle } **[curl_cffi vs reqfind's engine](curl-cffi-vs-engine.md)**

    ---

    All 55 profiles byte-identical after porting curl_cffi 0.17.1; speed, memory and
    features compared.

</div>

## All pages

| Page | Measured | Topic |
|---|---|---|
| [Fixing the request client (research)](client-fixes.md) | 2026-12-28 | Fixes for the eight issues found by the tests, prototyped and measured, with a roadmap |
| [Client handshake profiles (report)](handshake-profiles/report.md) | 2026-12-27 | Where reqfind stands against other clients and detectors; prioritised roadmap |
| [ClientHello comparison](clienthello-comparison.md) | 2026-12-20 / 22 | Real Chromium and Firefox vs curl_cffi, tls-client, rnet, primp, field by field |
| [curl_cffi impersonate profiles](curl-cffi-impersonate.md) | 2026-12-11 | What each curl_cffi profile sends, and the G2 DataDome case |
| [tls-client vs reqfind's engine](tls-client-vs-engine.md) | 2026-12-28 | Byte-for-byte check of all 83 tls-client identifiers, speed, memory and features |
| [curl_cffi vs reqfind's engine](curl-cffi-vs-engine.md) | 2026-12-28 | Architecture, byte-for-byte handshake check of all 55 curl_cffi profiles, speed, memory and features |
| [Firefox TLS handshakes](firefox-tls-handshakes.md) | 2026-12-11 | Real Firefox vs stock profiles; silent overrides of custom handshakes |
| [Spec refresh plan](spec-refresh-plan.md) | 2026-12-22 | Keeping hello specs current with browser releases |
| [Case: Capterra and G2](case-capterra-g2.md) | 2026-12-11 | Reviews from both sites over plain HTTP, no browser, no proxy |
| [Case: ufcstore (Akamai)](case-ufcstore.md) | 2026-12-22 | What passes Akamai Bot Manager without a browser |
| [500 sites: five clients compared](sites-500-test.md) | 2026-12-28 | 500 target sites with reqfind, curl_cffi, tls-client, wreq and httpx: 392 / 371 / 276 / 365 / 247 |
| [Blocked sites: reqfind vs curl_cffi vs tls-client](blocked-sites-test.md) | 2026-12-28 | 200 blocked sites with each client's defaults: reqfind 146, curl_cffi 136, tls-client 105 |
| [Blockage report 2026-12-24](blockage-report.md) | 2026-12-24 | 233 blocked scraping tickets re-tested with reqfind |

## Client handshake profiles

[**Report: Reqfind's handshakes already win; sessions decide the rest**](handshake-profiles/report.md)

A survey of how Python and native scraping clients build browser profiles, how detectors grade
them, and where reqfind stands. The conclusion: reqfind's own engine already replays byte-exact
ClientHello and HTTP/2 prefaces of real Chromium 159, Brave 159 and Firefox 156/158, serves 337
third-party profile names from 194 wire-distinct specs, and sends real ECH with a Chromium-shaped
inner hello. The blocks it still meets (DataDome device checks, Kasada, Akamai sensor gates,
Cloudflare managed challenges, the Linux TCP stack behind a Windows or iOS claim) are not
handshake problems. The report ends with a ranked roadmap of twelve items, led by a browser
solve-and-hand-off stage, a cookie re-challenge policy, a sticky identity and proxy manager, and
discovery hygiene on protected hosts.

The report is built on five research notes (sources fetched on 2026-12-27):

| Note | Abstract |
|---|---|
| [Python clients](handshake-profiles/notes/python_clients.md) | The Python-facing families (curl-impersonate/curl_cffi, wreq, primp, bogdanfinn tls-client and its wrappers, niquests/urllib3-future): how each represents a profile, which profiles exist and how often they are updated, which layers they cover, and how they rotate profiles |
| [Native libraries](handshake-profiles/notes/native_libraries.md) | Go, Rust and Node clients and TLS libraries (uTLS and its users, wreq, impit, CycleTLS, surf and others): profile definitions, custom specs from captures, version coverage, PQ/ECH/ALPS/QUIC support, rotation |
| [reqfind current state](handshake-profiles/notes/reqfind_current_state.md) | reqfind itself, from the local codebase: the seven client kinds, discovery order and recipe counts, porting third-party profiles onto the own engine, what reqfind measured about other clients' fidelity, and runtime profile handling |
| [Detection side](handshake-profiles/notes/detection_side.md) | JA3 vs JA4 and the JA4+ suite, Cloudflare's JA4 Signals, new signals of 2023 to 2026 (extension shuffle, post-quantum key shares, ECH, ALPS, trust anchors, QUIC, TCP), cross-layer consistency checks, and the limits of TLS impersonation against JavaScript device checks and IP reputation |
| [Improvement options](handshake-profiles/notes/improvement_options.md) | Techniques and open-source components to get past current blocks: browser solve-and-hand-off and cookie binding, HTTP/3 impersonation in practice, TCP/IP fingerprint alignment, profile management (refresh, weighted selection, stickiness, geo alignment) |

!!! note "Research method"
    The notes were written with direct page fetches only (no web search). Each note separates
    cited findings from inferences and lists gaps it could not verify. Vendor READMEs are
    self-descriptions, not independent audits.

## Handshake measurements

[**ClientHello comparison: real browsers vs curl_cffi, tls-client, rnet and primp**](clienthello-comparison.md)
: Raw ClientHello bytes of each client, recorded on a local socket with
  `tools/hello_capture.py` and decoded field by field over 6 to 20 connections. Chrome is
  reproduced exactly by curl_cffi and rnet; tls-client adds an extension Chromium 145 does not
  send; primp sends a malformed ALPS value and wrong GREASE ECH lengths. Firefox had one gap in
  every library, GREASE ECH, which led to reqfind's own engine. Safari had no real reference.

[**How curl_cffi impersonation works (and how reqfind uses it)**](curl-cffi-impersonate.md)
: What one `impersonate=` value changes (TLS ClientHello, HTTP/2 preface, default headers), the
  measured JA4 and Akamai fingerprint of each profile family, how reqfind drove curl_cffi, and why
  a fingerprint alone could not pass G2's DataDome protection, including a fingerprint matrix
  through a residential proxy.

[**curl_cffi vs reqfind's engine**](curl-cffi-vs-engine.md)
: How curl_cffi (libcurl-impersonate, BoringSSL) and reqfind's engine (Go, uTLS) are built, a
  byte-for-byte check of all 55 curl_cffi profiles (all identical after porting the 12 newest),
  a local benchmark (reqfind 59% faster with 8 threads; curl_cffi faster on new connections and
  large bodies, with far less memory), a feature comparison, and the gaps to close.

[**tls-client vs reqfind's engine**](tls-client-vs-engine.md)
: reqfind's engine is built on tls-client, so this compares two generations of the same Go core.
  All 83 tls-client identifiers are byte-identical on reqfind's engine. tls-client is faster on
  small requests (0.82 vs 1.21 ms), reqfind about 4× faster on a 50 MB download with half the
  memory, because the `tls_client` package passes bodies as base64 in JSON.

[**Firefox TLS handshakes, and how custom handshakes get silently overridden**](firefox-tls-handshakes.md)
: Real Firefox 158 compared with curl_cffi and tls-client Firefox profiles (wrong cipher counts),
  and how a JA3-based custom handshake on curl_cffi was silently overridden by its base profile
  (12 fields different). reqfind now pins every field from a captured browser. Even a
  byte-identical Firefox handshake met Cloudflare's JS challenge on Capterra and G2, while Safari 26
  passed Capterra.

[**Keeping hello specs current**](spec-refresh-plan.md)
: Specs freeze one browser version, and vendors refuse old ones (Akamai refused `chrome145` and
  `firefox146` on ufcstore.com). The plan and status of capturing new versions from installed
  browsers with byte-exact gates, dropping outdated specs from discovery, and a weekly drift check
  (`reqfind specs`, `tools/spec_refresh.py`).

## Case studies

[**Capterra and G2 reviews without a browser or proxy**](case-capterra-g2.md)
: Capterra's reviews, previously scraped with a headless browser, came through plain HTTP once
  discovery found the one TLS fingerprint Cloudflare let through (curl_cffi desktop Safari 26):
  200 reviews in 4.6 s. G2's HTML stayed blocked for every client; its open per-product RSS feed,
  widened with G2's own review filters, gave up to 1,072 reviews for one product. Includes the
  lesson that request bursts get an IP blocked for a while.

[**ufcstore.com: what works without a browser**](case-ufcstore.md)
: The store's JSON API works from plain Python with a site rule that adds one public header. HTML
  pages sit behind three Akamai gates: an edge check that refuses outdated and Firefox identities,
  a behavioural challenge that needs a real browser, and cookie validation afterwards. Covers the
  benchmark tool and capturing your own browser.

[**500 sites: reqfind vs curl_cffi vs tls-client vs wreq vs httpx**](sites-500-test.md)
: 500 of our real targets (blockage report, Trello lists, spider start URLs), five clients with
  their defaults, same block detection. reqfind opened 392, curl_cffi 371, wreq 365, tls-client
  276 and httpx 247. No site opened for another client and not for reqfind; reqfind alone opened
  13 (eBay US/UK/AU, Zillow, Neiman Marcus, Saks, Zoopla, ...). 108 stayed closed for all five.

[**Blocked sites: reqfind vs curl_cffi vs tls-client**](blocked-sites-test.md)
: 200 websites from the blockage report, tested with each client's defaults and judged by the
  same block detection. reqfind opened 146, curl_cffi 136 and tls-client 105; reqfind opened
  every site the others did plus 7 more, and 54 stayed closed for all three (mostly
  Cloudflare, Akamai, DataDome and Kasada pages that need a real browser).

[**Blockage report 2026-12-24**](blockage-report.md)
: All 233 blocked scraping tickets of one board re-tested without a proxy. 102 pages opened,
  44 sites opened but the ticket named no exact page, and 86 stayed unsolved, mostly behind
  Cloudflare, DataDome and site-specific checks, or unreachable from the test network.
