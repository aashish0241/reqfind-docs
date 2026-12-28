# Fixing the request client: research

The engine comparisons and the [200-site](blocked-sites-test.md) and
[500-site](sites-500-test.md) tests found eight issues in reqfind's request client. This page
researches the possible fixes for each one, measured on our own code with prototypes, and
recommends what to build and in which order. Nothing here is implemented yet.

!!! abstract "Key findings"
    - **Discovery can be about 57% faster** without losing any site: new stop rules cut 12
      closed sites from 1,019 s to 270 s, and none of the 538 sites opened in the two tests
      needed a later attempt than the rules allow.
    - **Block detection itself costs 3–5 ms on every HTML page.** A literal pre-check makes
      it 25–40× faster; together with two small caches, `Client.get` on a 95 KB page drops
      from 7.4 ms to 1.8 ms.
    - **The engine can match tls-client's speed** (0.8 ms per request) by caching the parsed
      spec in Go and sending it once per session.
    - **Large downloads can use a third of today's memory**: reading straight into C memory
      takes a 50 MB download from 0.48 s / 279 MB to about 0.2 s / 141 MB with no ABI change;
      a streaming API brings it to curl_cffi's level and enables `iter_content()`.
    - **About 9 of reqfind's 392 "opened" sites were really challenge pages** (AWS WAF,
      Fastly, Wildberries, PerimeterX, Akamai) that detection missed; the rules are known.
    - **Windows and older-glibc Linux libraries build from this machine** with zig; the glibc
      2.17 build passes the engine tests. macOS needs macOS CI runners.
    - **WebSockets are already in the tls-client core** we build on (verified with a probe);
      **HTTP/3** would send a Go-style QUIC hello today, so it should stay off for now.

Researched 2026-12-28 with prototypes in throwaway copies of the repository. Times come from
a shared machine (±30% between rounds); every comparison is interleaved before/after, median
of several runs.

## The issues at a glance

<div class="grid cards" markdown>

-   :material-timer-sand:{ .lg .middle } **1. Discovery wastes time**

    ---

    73% of search time goes to sites that never open. **Fix:** three stop rules.
    **Gain:** about −57% search time. **Effort:** M

    [Details](#1-discovery-stops-too-late)

-   :material-api:{ .lg .middle } **2. Empty API errors count as blocks**

    ---

    An empty 404/405 runs 120 attempts. **Fix:** treat it as reached.
    **Gain:** 111 s → 1.4 s on those APIs. **Effort:** S

    [Details](#2-empty-4xx-api-responses)

-   :material-shield-alert:{ .lg .middle } **3. Detection gaps**

    ---

    16 unlabelled 403s, 9 missed challenge pages. **Fix:** new rules from saved bodies.
    **Gain:** honest results. **Effort:** S–M

    [Details](#3-block-detection-gaps)

-   :material-speedometer:{ .lg .middle } **4. Slow per request**

    ---

    Detection regexes, repeated work, spec JSON on every call. **Fix:** fast classify,
    caches, spec once. **Gain:** 7.4 → 1.8 ms per page. **Effort:** S–M

    [Details](#4-per-request-overhead)

-   :material-memory:{ .lg .middle } **5. Large bodies use 3–5× memory**

    ---

    Body copied in Go, C and Python. **Fix:** read into C memory, then streaming.
    **Gain:** 279 → 141 MB, later ~90 MB. **Effort:** S, then M

    [Details](#5-large-response-bodies)

-   :material-connection:{ .lg .middle } **6. New sessions**

    ---

    Spec re-validated, slow value parsing. **Fix:** validate once, fast parser.
    **Gain:** −0.3 ms CPU per session. **Effort:** S

    [Details](#6-new-session-cost)

-   :material-sort:{ .lg .middle } **7. Vendor-aware order**

    ---

    Captured Brave 159 wins Akamai sites. **Fix:** shipped priors per challenge.
    **Gain:** small time, clearer behaviour. **Effort:** S

    [Details](#7-vendor-aware-ordering)

-   :material-devices:{ .lg .middle } **8. Platforms and features**

    ---

    Linux-only, no WebSockets, no HTTP/3. **Fix:** zig + CI matrix, `ws_connect`,
    HTTP/3 later. **Effort:** M to L

    [Details](#8-platforms-websockets-http3-asyncio)

</div>

## 1. Discovery stops too late

=== "Problem"

    In the 500-site test reqfind spent 72.5 minutes searching, **53 minutes on sites it never
    opened**. Early stopping only fires for a recognised challenge:

    - `ip_blocked(challenge)` (`reqfind/client.py:513`, kinds in `reqfind/vendors.py:42`),
    - the Akamai deny wall (`client.py:506-512`),
    - the browser-only wall (`client.py:520-530`, `vendors.BROWSER_ONLY`).

    A bare 403, a network error or an API error has no challenge, so discovery runs until
    `max_attempts` (120, `client.py:149`). Network failures also keep only the exception class
    name (`reqfind/strategies.py:176`), so "connection refused" and "read timeout" look the
    same, and each one can cost the full 25 s timeout (`strategies.py:54`).

=== "What the data says"

    Of 538 sites opened across both tests, when did the winning recipe come?

    | Attempt | Sites |
    |---|---|
    | 1 | 449 |
    | 2–6 | 74 |
    | 10–17 | 9 |
    | 56 (eBay, warm-up recipe after `akamai-cookie`) | 1 |

    By stage: plain clients 473, captured `hello/` specs 57, `curl/` 7, warm-up 1, later
    stages **0**. Every win that saw no vendor page came within 5 browser fingerprints.

    Network errors that every client hit the same way, so no fingerprint can fix them:
    connection refused, certificate failure, TCP connect timeout, malformed host, DNS
    NXDOMAIN. Read timeouts, resets and TLS alerts **do** depend on the client and must not
    stop discovery.

=== "Proposed rules"

    | Rule | Fires when | Then |
    |---|---|---|
    | **(a) Unrecognised wall** | blocked, no vendor, same `(status, title)` from ≥ 8 distinct fingerprints covering `hello` and `curl` (and `tls`) | skip the remaining direct recipes, with a note (optionally one last warm-up try) |
    | **(b) Network wall** | 2 different clients fail with the same kind: `dns-nx`, `refused`, `connect-timeout`, `cert` | skip direct recipes; also use a shorter connect timeout (10 s) |
    | **(c) Time budget** | the direct phase passes 120 s (longest real win: 87 s) | stop, as a backstop |
    | **(d) Imperva wall** | `imperva-block` from 4 fingerprints | like the Akamai deny wall |

    All respect `early_stop=False`. A 429 that carries a challenge page counts as a challenge,
    not a rate limit.

=== "Measured"

    Prototype, 12 closed sites, each discovered once:

    | Site | Before | After | Rule |
    |---|---|---|---|
    | cityofsancarlos.org | 120 attempts / 74 s | 23 / 24 s | (a) |
    | paulsmith.com | 120 / 174 s | 23 / 57 s | (a) |
    | acorn.tv | 120 / 110 s | 23 / 31 s | (a) |
    | okx.com | 120 / 2 s | 3 / 0.3 s | (b) refused |
    | rowme.com | 120 / 28 s | 3 / 1.6 s | (b) certificate |
    | api.judge.me | 120 / 111 s | **1 / 1.4 s, opened** | fix 2 |
    | **12 sites total** | **1,320 / 1,019 s** | **192 / 270 s** | |

    Estimate for the whole 500-site run: reqfind's total time from about 85 to about 36
    minutes, with no opened site affected.

!!! tip "Recommendation"
    Implement rules (a), (b) and (c) with a shorter connect timeout. **Effort M.** New tests:
    an always-403 endpoint stops in under 30 attempts; a cookie-gated endpoint still wins with
    a warm-up; a refused port stops in 3.

## 2. Empty 4xx API responses

`detect.classify` marks any empty body (except 204) as blocked before it looks at the status
(`reqfind/detect.py:61`). An API that answers 404 or 405 with an empty body (api.judge.me,
tcgplayer search) therefore looks blocked, and discovery runs 120 attempts. The docs also
disagree with each other (`getting-started/quickstart.md` says a 404 is ok, the empty-body row
says it is not).

| Response | Today | Proposed |
|---|---|---|
| empty 404 / 405 / 410 / 422, no vendor, no WAF header | blocked | **reached the site** |
| empty 404 with `x-amzn-waf-action` or another WAF marker | blocked | blocked |
| empty 401 / 407 | blocked | blocked, with an "auth required" note and a quick stop |
| empty 200 | blocked | blocked (some WAFs send empty 200s), capped by rule (a) |

**Measured:** api.judge.me and tcgplayer open in 1 attempt (1.4 s and 1.7 s instead of 111 s
and 88 s). **Effort S.** Update the two docs pages and add tests for each row.

## 3. Block detection gaps

The 16 closed sites with a bare 403 were fetched once with `requests` and once with
curl_cffi, and the bodies saved:

| Sites | What they are | Proposed rule |
|---|---|---|
| lids.com, ufcstore.eu, stepstone.de, woolworths.com.au | Akamai deny pages the vendor regex misses (`/_es_/fo/customdeny/`, `id="referenceId"`, `Reference #18.…`) | extend the Akamai regex; fill `vendor` from the challenge kind |
| paginegialle.it, jobs.cz, bcf.com.au, allabolag.se | CloudFront "Request blocked." (AWS WAF) | new `cloudfront-block` (vendor `aws-waf`), deny wall after 4 fingerprints |
| paulsmith.com | Vercel Security Checkpoint (`x-vercel-mitigated: challenge`) | new `vercel-challenge` |
| babybunting.com.au | Peakhour browser challenge | new vendor `peakhour`, browser-only |
| ozon.ru | Ozon's own anti-bot (`abt-challenge`) | `ozon-abt`, browser-only |
| three APIs | JSON auth errors ("Missing Authentication Token", invalid API key) | `api-auth`: stop after plain and one browser batch agree |
| cityofsancarlos.org, catch.com.au | plain nginx 403, site maintenance | no vendor; rule (a) |

Challenge pages that were **counted as opened**, about 9 of reqfind's 392:

| Site | Missed page | Rule |
|---|---|---|
| officeworks, bidspotter, kununu, govplanet | AWS WAF challenge (202) and captcha (405) | `x-amzn-waf-action` header blocks at any status |
| khanacademy | Fastly "Client Challenge" (`/_fs-ch-…/`) | new rule; fingerprint-gated |
| wildberries | status 498, `/__wbaas/challenges/antibot/` | new rule |
| skyscanner | redirect to `/sttc/px/captcha-v2/` | judge the final URL too |
| rakuten (2) | 43-byte Akamai `Reference #…` body with 200 | small-body Akamai rule |

### Soft blocks and data checks

"Opened" does not prove the data is there. Two tiers are proposed:

1. **Hard blocks** (above): flip `ok` to false.
2. **Suspect flag**: `r.suspect = "<reason>"` without changing `ok`, for titles like
   *Loading*, *Please wait*, *Sign in*, HTML under 3 KB, an empty single-page-app root, or a
   meta refresh on a small page. JSON API bodies are exempt. On the 500-site data this flags
   23 of reqfind's 392 opens (5.9%). `reqfind find` reports suspects and prefers a
   non-suspect recipe.

An **auto-expect** for `reqfind find` would suggest a token found in every good response and
in no blocked one (a JSON key, `__NEXT_DATA__`, `og:title`, a repeated `data-testid`), shown as
*Expect (suggested)* and applied only with `--auto-expect`.

!!! tip "Recommendation"
    Ship the hard-block rules and the empty-4xx fix first (**effort S**, they fix wrong
    answers), the new vendor names next, then the suspect flag and auto-expect (**M**).

## 4. Per-request overhead

Where the time goes today (one request on a kept session, local server):

| Part | Cost | Where |
|---|---|---|
| **`detect.classify` on an HTML page** | **2.7–5.1 ms** | `reqfind/detect.py:46`: case-insensitive regex alternations over 20 KB, all 8 vendor regexes even when not blocked |
| Go `clientKey`: re-encodes the whole spec and hashes it, every request | 27–150 µs | `native-src/hello/engine.go:77`, `:151` |
| Go `json.Unmarshal` of the request incl. spec | 50–60 µs (10 µs without spec) | `native-src/hello/main.go:79` |
| `handshakes.header_base`: about 80 regex lookups, twice per request | 190 µs | `reqfind/handshakes.py:258`, `strategies.py:578`, `:668` |
| Python payload, headers, cookies | ~80 µs | `reqfind/native/hello.py:275-320` |
| HTTP/2 round trip in fhttp (same as tls-client) | 270–330 µs | |

=== "Fast block detection"

    Lower-case the first 20 KB once, check each literal with `in`, run the original regex only
    to confirm a hit, and compute the vendor only when blocked. Same answers on 41 test
    cases.

    | Body | Today | Prototype |
    |---|---|---|
    | 11 B JSON | 17–45 µs | 3 µs |
    | 6 KB HTML | 2.7–3.5 ms | 84 µs |
    | 462 KB HTML | 3.5–4.6 ms | 128 µs |

    `Client.get` of a 95 KB page: **7.3–7.6 ms → 1.8 ms**.

=== "Caches"

    - `header_base` cached per built-in profile (`lru_cache`; custom `hs:` profiles stay
      uncached): 95 µs → 1.1 µs.
    - Go caches the parsed spec by hash and uses the hash in `clientKey`.
    - Python sends the spec only until the first reply (library version `reqhello/6`, with a
      safe retry when the engine has forgotten the session).

    | `HelloSession`, warm request | |
    |---|---|
    | today | 1.12–1.34 ms |
    | spec cache in Go | 0.91–1.00 ms |
    | spec cache + sent once | **0.80–0.92 ms** (tls-client: 0.73–0.87) |

=== "Together"

    | `Client.get`, small response | |
    |---|---|
    | today | 1.65–1.80 ms |
    | all prototypes | **1.27–1.35 ms** |

    | 8 threads, one shared session | Today | Prototypes |
    |---|---|---|
    | `HelloSession` | 1,408–1,549 req/s | 1,595–2,423 req/s |
    | `Client` | 631–766 req/s | 925–1,120 req/s (+45%) |

    `Client` throughput is bound by the GIL, so every microsecond of Python removed turns into
    parallel throughput.

!!! tip "Recommendation"
    Fast `classify` and the `header_base` cache first (**S**, low risk), then the Go spec cache
    with spec-once (**M**, needs a bounded cache and the version gate). Older Python with the
    new library, and the Rust bindings, get the Go-side gain unchanged.

## 5. Large response bodies

A 50 MB body is held **3×** at peak when the size is known and **4.5×** without it or when
compressed:

| # | Copy | Where |
|---|---|---|
| 1 | read into a growing Go buffer (doubling, zeroing, garbage) | `native-src/hello/engine.go:210-228` |
| 2 | copied into C memory with `C.CBytes` | `native-src/hello/main.go:63` |
| 3 | copied into a Python `bytes` | `reqfind/native/hello.py:106` |
| 4 | decoded to `str` for `.text` while the bytes are still alive | `hello.py:160`, `strategies.py:647` |

Prototypes, 50 MB over HTTP/2 (peak memory growth during the request):

| Variant | Size known | Size unknown | gzip |
|---|---|---|---|
| today | 437 ms, +152 MB | 518 ms, +232 MB | 494 ms, +230 MB |
| **A**: Go reads straight into C memory | 224 ms, +101 MB | 248 ms, +101 MB | 125 ms, +100 MB |
| A + `ctypes.string_at` | 176 ms, +101 MB | 222 ms, +101 MB | 129 ms, +101 MB |
| **D1**: one-shot built on a streaming API | 144 ms, +51 MB | 195 ms, +70 MB | 108 ms, +64 MB |
| streaming (`iter_content`) | 167 ms, **+2 MB** | 179 ms, +2 MB | 43 ms, +1 MB |
| curl_cffi | 164 ms, +50 MB | 136 ms, +50 MB | 177 ms, +50 MB |

A zero-copy `memoryview` was also tested; it is safe but not a `bytes` object (no
`json.loads`, no `.decode()`), so it would only be an opt-in raw API.

!!! tip "Recommendation"
    **Step 1 (S):** variant A inside the existing `rh_request_bytes` and `reqfind_request_bytes`,
    Python switched to `string_at`. No ABI change: the Rust crate and the C libraries get the
    gain for free. Expected: about 0.2 s and 141 MB for 50 MB (today 0.48 s / 279 MB).

    **Step 2 (M):** a streaming ABI (`rh_stream_open`, `rh_stream_read`, `rh_stream_close`)
    and `HelloSession.request(..., stream=True)` with `iter_content()`, `iter_lines()` and
    lazy `content`; the one-shot path builds on it. Needs an idle timeout, a handle table,
    `max_body_size` per read and cleanup of unclosed streams.

## 6. New-session cost

A new session costs about 6–7 ms locally, mostly the TLS handshake itself (the local server
signs with RSA-2048), on par with curl_cffi and tls-client in the same run. Client-side CPU to
build the hello is 600–665 µs: half of it X25519 work (GREASE ECH does a full HPKE
encapsulation), 130 µs ML-KEM key generation, 32–63 µs our spec code.

| Change | Gain | Effort |
|---|---|---|
| Fast path in the spec value parser | `clientHelloSpec` 63 → 32 µs | S |
| Validate each spec once and reuse it | `newClient` 130–150 → 66–70 µs, `rh_validate` 190 → 50 µs | S |
| Patch uTLS GREASE ECH to one key pair (check against BoringSSL first) | about −95 µs per handshake (estimate) | M |

Caching whole ClientHello templates is **not** safe: uTLS extensions keep per-handshake state
and Chrome reshuffles extensions per connection.

## 7. Vendor-aware ordering

reqfind already moves recipes that beat a vendor to the front (`_promote_vendor_winners`,
`client.py:491-498`), but only from the user's own cache, and only when the block page carried
a vendor, which `akamai-deny` pages often do not.

| Challenge | Recipes to try first (from the 500-site winners) |
|---|---|
| `akamai-cookie` | `requests` + home warm-up, `hello/brave159` + warm-up, `tls/safari_ios_26_0` + warm-up |
| DataDome | `curl/safari270`, `curl/safari270_ios` |
| Akamai, Cloudflare, PerimeterX | `hello/brave159`, `hello/chromium159` |

**Gain:** small in time (about 0.5% of all attempts; DataDome sites 10 → 4 attempts), but it
handles `akamai-cookie` warm-ups and makes the reliance on the captured Brave spec explicit.
**Effort S.** It also shows why fresh captured specs matter most: run `tools/spec_refresh.py`
on every browser release.

## 8. Platforms, WebSockets, HTTP/3, asyncio

=== "Platforms"

    Built on this machine with zig 0.15.2 and the same patches as `tools/build_hello.py`:

    | Target | Result |
    |---|---|
    | Windows amd64 | `reqhello.dll`, 13.3 MB, correct exports, only system DLLs; **not run** yet |
    | Linux x86_64, glibc 2.17 | 14.3 MB; **66 engine tests pass** |
    | Linux aarch64, glibc 2.17 | 14.4 MB; not run (no arm64 here) |
    | macOS arm64 / x86_64 | links only with hand-made SDK stubs; **use macOS runners** |

    Wheel tags: `manylinux_2_17_*.manylinux2014_*`, `macosx_12_0_arm64/x86_64`, `win_amd64`.
    A plain GitHub Actions matrix (not cibuildwheel: the wheel is `py3-none`, the same for
    every Python) builds each platform, smoke-tests the installed wheel and attaches it to the
    release. `tools/build_release.py` needs per-OS library names and tags (it would mistag a
    glibc 2.17 build as `manylinux_2_3`) and must accept an existing tag in CI.
    `bindings/rust-so` uses `memfd_create`, so on macOS/Windows it should ship next to the
    engine library instead of embedding it.

=== "WebSockets"

    The pinned tls-client already has WebSockets over the impersonated TLS connection
    (`NewWebsocket`, HTTP/1.1 upgrade); a local probe with Chrome 146 sent a Chrome
    ClientHello and echoed a message. To expose it:

    ```c
    char* rh_ws_open(const char* req_json);   // -> {"ws": id, status, headers, protocol}
    char* rh_ws_send(uint64 ws, int opcode, const void* p, size_t n, int timeout_ms);
    char* rh_ws_recv(uint64 ws, int timeout_ms, void** out, size_t* n);
    char* rh_ws_close(uint64 ws, int code, const char* reason);
    ```

    Python: `HelloSession.ws_connect(url, ...)` returning `send()`, `recv()`, `close()`, like
    curl_cffi's `ws_connect` and wreq's `websocket()`. Open points: the
    `permessage-deflate` offer is itself a fingerprint, and reqfind's ECH patch does not
    cover the WebSocket dial yet. **Effort M.**

=== "HTTP/3"

    tls-client can speak HTTP/3, but its QUIC handshake is not impersonated: a plain Go
    ClientHello, fixed transport-parameter order, random connection-ID length, no Chrome
    "chaos protection". Turning it on would make reqfind *more* detectable than staying on
    HTTP/2. A browser-like version needs a patched quic-go-utls (uTLS QUIC client from our
    `http3` spec blocks, packet layout, chaos protection), captured HTTP/3 SETTINGS, and a
    browser policy: only after `Alt-Svc`, raced against TCP, never through HTTP proxies.
    **Effort L (3–6 weeks). Recommendation: keep it off.**

=== "asyncio"

    `AsyncHelloSession` runs requests in the loop's default thread pool (20 workers here),
    and cancelling a task does not stop the Go request. A per-session executor plus
    `rh_cancel(request_id)` fixes both (**S**). A true async design (submit, then an
    eventfd the loop watches) only pays off for thousands of simultaneous slow requests
    (**M**, later).

## Roadmap

| # | Change | Issue | Gain | Effort | Risk |
|---|---|---|---|---|---|
| 1 | Empty 4xx counts as reached; AWS WAF, Fastly, Wildberries, PerimeterX-redirect, Akamai-reference rules | 2, 3 | correct answers | S | low |
| 2 | Fast `detect.classify` | 4 | −3 to −5 ms per HTML page | S | low |
| 3 | `header_base` cache | 4 | −190 µs per request | S | low |
| 4 | Discovery stop rules (a), (b), (c) + 10 s connect timeout | 1 | about −57% search time | M | low |
| 5 | Body read straight into C memory + `string_at` | 5 | 279 → 141 MB, 2× faster | S | low |
| 6 | Go spec cache + spec once per session (`reqhello/6`) | 4 | engine at tls-client speed | M | low |
| 7 | Validate once + fast value parser | 6 | −0.3 ms CPU per session | S | low |
| 8 | New vendor names (CloudFront, Vercel, Peakhour, Ozon, api-auth) + challenge→vendor map | 3 | clearer reports, earlier stops | S–M | low |
| 9 | Shipped vendor priors | 7 | `akamai-cookie` warm-ups | S | low |
| 10 | Suspect flag + auto-expect | 3 | honest "opened" | M | medium |
| 11 | Streaming API + `stream=True` | 5 | constant memory, downloads, SSE | M | medium |
| 12 | Windows + glibc 2.17 + aarch64 + macOS wheels in CI | 8 | more platforms | M | medium |
| 13 | `rh_cancel` + per-session executor | 8 | real cancellation | S | low |
| 14 | WebSockets (`ws_connect`) | 8 | feature parity | M | medium |
| 15 | uTLS GREASE ECH key-pair patch | 6 | −95 µs per handshake | M | medium |
| 16 | HTTP/3 | 8 | parity, little gain behind proxies | L | high |

Items 1–5 are small, low-risk and fix the problems users see most (wrong answers, long
searches, slow pages, memory); they are the suggested first batch.

## Not a request-client problem

The 108 sites closed for every client in the 500-site test mostly need a real browser to run
the vendor's checks (Cloudflare managed challenge, Akamai sensor, DataDome device check,
Kasada). Making the request client faster or more accurate does not change that; those sites
need a real browser session with a cookie handoff, a proxy in the site's country, or another
data source.

## See also

- [500 sites: five clients compared](sites-500-test.md)
- [curl_cffi vs reqfind's engine](curl-cffi-vs-engine.md) and [tls-client vs reqfind's engine](tls-client-vs-engine.md)
- [How it works](../guide/how-it-works.md): discovery order and early stops
- [Blocks and challenges](../guide/challenges.md)
- [HTTP/3 and QUIC](../engine/http3.md)
