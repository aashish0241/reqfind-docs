# Engine internals

This page covers the details below the [engine overview](index.md): how closely each shipped
hello spec matches its real browser, how a `Browser` tab picks its headers, how stale specs are
detected, and what the engine does and does not reproduce. Read it if you need to judge how far
an identity can be trusted, debug a block, or work on the engine or its specs.

!!! tip "Most users can skip this page"
    `reqfind.Client`, access strings and `reqfind find` use all of this automatically. Start with
    [The engine](index.md) and [HelloSession and Browser](sessions.md).

## Background in two minutes

The engine is one C shared library, `reqfind/native/lib/libreqhello.so`, loaded with `ctypes`.
It is built from `native-src/hello/` (Go: bogdanfinn/utls, fhttp and tls-client internals).
Production does not depend on curl_cffi or the tls_client package.

Every request is driven by a **hello spec**: a JSON file that describes the whole TLS ClientHello
and HTTP/2 preface. Nothing is inherited from a built-in profile. See
[Spec format](../profiles/spec-format.md).

A few terms used on this page (more in
[The fingerprints in plain words](../profiles/index.md#the-fingerprints-in-plain-words)):

- **ClientHello**: the first TLS message a client sends. Its ciphers, extensions and their order
  identify the client.
- **GREASE**: random placeholder values that Chrome and Firefox put in the ClientHello so servers
  stay tolerant of unknown values. Their positions and sizes are part of the fingerprint.
- **GREASE ECH**: a fake Encrypted Client Hello extension sent when a site has no real ECH
  config. Its payload length and cipher suite are browser-specific (see
  [Encrypted Client Hello](ech.md)).
- **JA3 / JA3N / JA4**: hashes of the ClientHello. JA3 includes the extension order, JA3N sorts
  the extensions first, JA4 is stable by design.
- **Akamai HTTP/2 fingerprint**: a hash of the HTTP/2 SETTINGS, WINDOW_UPDATE, priority and
  pseudo-header order. **peetprint** is tls.peet.ws's own combined fingerprint.
- **tls.peet.ws**: a public echo service (`https://tls.peet.ws/api/all`) that reports all of
  the above for whatever connects to it.

## What the engine verifies

Each spec below was compared with the real browser it was captured from: the ClientHello field
by field on a local socket, then JA4, the Akamai HTTP/2 fingerprint and header order on
tls.peet.ws.

| Spec | Captured from | JA4 | Result |
|---|---|---|---|
| `chrome145` | Chromium 145 (Playwright) | | identical |
| `firefox146` | Firefox 146 (Playwright) | | identical, including GREASE ECH |
| `chromium159` | Ubuntu snap Chromium 159 | `t13d1517h2_8daaf6152771_cb7bf5808d99` | identical |
| `brave159` | Brave 159 | `t13d1516h2_8daaf6152771_806a8c22fdea` | identical |
| `firefox156` | installed Firefox 156 (snap) | `t13d1517h2_8daaf6152771_3cbfd9057e0d` | identical |
| `okhttp5` | wreq 0.13.1's OkHttp5 emulation | | identical to wreq |

Notes per spec:

- **`chrome145`**: identical on every ClientHello field, including the extension shuffle,
  GREASE positions, GREASE ECH lengths 144/176/208/240 and record sizes 1723–1819. JA4, Akamai
  HTTP/2 and header order are identical on HTTP/2 and HTTP/1.1, with Cookie and Referer.
- **`firefox146`**: identical, including GREASE ECH (payload 239, AES-128-GCM or
  ChaCha20-Poly1305) and the constant 1898-byte ClientHello size. curl_cffi, tls-client, rnet
  and primp all get these wrong (see
  [ClientHello comparison](../research/clienthello-comparison.md)).
- **`chromium159`**: captured with
  `--executable /snap/chromium/current/usr/lib/chromium-browser/chrome`. It adds extension 51764
  and the ML-DSA signature algorithms 0x0904–0x0906, and has 15 ciphers. JA3N, peetprint,
  Akamai HTTP/2 and header order are identical.
- **`brave159`**: no extension 51764. JA3N, peetprint, Akamai HTTP/2 and header order are
  identical. `Accept-Language` is "farbled" (randomised) per site and session like real Brave,
  through `accept_language_farble` in the spec. This works in `Browser` only.
- **`firefox156`**: the installed Firefox (`/usr/bin/firefox`), captured through geckodriver.
  15 ciphers, GREASE ECH payload 240, constant size 1891 bytes. JA3, JA3N, peetprint, Akamai
  HTTP/2 and header order are identical.
- **`okhttp5`**: **not** a real Android app. ClientHello, JA4 and Akamai HTTP/2 match wreq's
  emulation; header order follows OkHttp's BridgeInterceptor. Family `app`.

!!! note "Why JA3 changes for Chrome specs"
    Chrome-family browsers shuffle their extension order on every connection, so their JA3 hash
    changes every time, for the real browser too. Compare JA3N or JA4, which are stable. Firefox
    does not shuffle, so its plain JA3 matches too.

The second connection in a session resumes TLS 1.3 (`pre_shared_key` sent, `tls_resumed=True`),
as the browsers do.

Measured 2026-12-20 (`chrome145`, `firefox146`) and 2026-12-22 (`chromium159`, `brave159`,
`firefox156`) with `tools/hello_capture.py`; `tests/test_hello.py` keeps checking them.

## Using hello specs

A hello spec is used through an access string like any other client:

```python
import reqfind

ACCESS = "hello/firefox146/auto/default/none/direct|expect=...|delay=1|os=profile"
x = reqfind.Client.from_access(ACCESS)
```

- `reqfind find <url>` tries hello specs first among the browser fingerprints (stage A0, see
  [How it works](../guide/how-it-works.md)) when the library is built.
- `Client(hello=False)` turns them off; `Client(hello=["firefox146"])` picks specs.
- HTTP/1.1 (`hello/<spec>/v1/...`), warm-up, proxies, `ip_version` (v4/v6), the cookie store
  and challenge solving work as for `curl/` recipes.

For full control use `HelloSession` (you give the exact headers) or `Browser` (it picks them for
you), documented in [HelloSession and Browser](sessions.md):

```python
from reqfind.native import HelloSession

with HelloSession("chrome145", proxy="http://user:pass@host:port") as s:
    r = s.request("GET", url, headers=[("user-agent", "..."), ...])   # exact order sent
```

## Browser tab header rules

`HelloSession` sends exactly the headers it is given. `reqfind.native.Browser` decides them from
the tab's state, like a real browser. The rules below were measured on real Chrome 145 and
Firefox 146, and `Browser` reproduces them.

### How they were measured

`tools/h2_echo.py` is a local HTTPS server (HTTP/2 and HTTP/1.1, Python `h2`) that records every
request's headers in wire order. Host names are mapped to it (Chromium
`--host-resolver-rules`, Firefox `network.dns.localDomains`, reqfind `connect_to`), so
same-origin, same-site and cross-site requests are real.

The scenario: a typed navigation to a page that sends `Accept-CH`, its stylesheet, scripts
(same-origin and on a same-site CDN), images (one cross-site), a `fetch()`, a link click,
redirects on origins with and without `Accept-CH`, and a cross-site link.

```bash
python tools/h2_echo.py measure chromium -o real.json        # Playwright, headless
python tools/h2_echo.py measure hello:chrome145 -o ours.json
python tools/h2_echo.py compare real.json ours.json          # 0 request(s) differ
```

Result: `chrome145` and `firefox146` match on every request (names, order and values; headless
differences normalized as in spec generation). The recordings are `tests/data/h2echo_*.json`,
and `tests/test_browser.py` replays the scenario against them. Measured 2026-12-20.

### The rules

| Request | Chrome 145 | Firefox 146 |
|---|---|---|
| `Accept-CH` | honoured, same origin only | ignored |
| Redirect hop | `sec-ch-ua*` moves after `sec-fetch-dest` | order unchanged |
| Stylesheet | `text/css,*/*;q=0.1`, `u=0` | same Accept, `u=2` |
| Script | `*/*`, `u=1` | `*/*`, `u=2` |
| Image | see below, `u=2, i` | see below, `u=5, i` |
| Favicon | not done (headless sends none) | `u=6`, once per origin |
| `fetch()` | `u=1, i` | `u=4` |
| Cross-site subresource | `sec-fetch-storage-access: active` after `sec-fetch-dest` | none |
| Referer | full URL same-origin, origin + `/` otherwise | same |

The `u=...` values are the `priority` header. Details:

- **Accept-CH (Chrome)**: hints are sent from the next request on, to the same origin only (not
  delegated to a same-site CDN). `Critical-CH` restarts the navigation.
- **Hint order (Chrome)**: on navigations the hints sit inside the low-entropy block in this
  order: `sec-ch-ua`, `-mobile`, `-arch`, `-platform`, `-platform-version`, `-model`,
  `-bitness`, `-wow64`, `-full-version-list`, `-form-factors`. Renderer requests use a
  different order, with `user-agent` and `accept` mixed in. Firefox sends no hints.
- **Redirect hop (Chrome)**: every `sec-ch-ua*` header moves after `sec-fetch-dest`, with or
  without `Accept-CH`.
- **Image Accept**:
    - Chrome: `image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8`
    - Firefox: `image/avif,image/webp,image/png,image/svg+xml,image/*;q=0.8,*/*;q=0.5`

High-entropy hint values come from the spec's `client_hints` block, written by
`tools/hello_spec.py --hints <h2_echo measurement>`. A spec without that block (`brave159`, the
Firefox specs) never sends high-entropy hints rather than invent values.

!!! note "Not covered"
    Chrome's favicon, module/async/defer scripts, preloads, fonts, lazy images, anything started
    by JavaScript (there is no rendering or script execution), and HTTP cache revalidation
    (`If-None-Match` on reload): a URL is loaded once per tab.

## Drift and consistency

Browsers ship a new major version every few weeks, and anti-bot vendors refuse old ones. Two
checks tell you when a spec needs attention; both run in `reqfind specs` (also available as
`native.drift.estimate` and `native.consistency.check`):

- **Drift**: the spec's browser version against the current release.
- **Consistency**: contradictions inside an identity: User-Agent family or version vs the
  ClientHello, `sec-ch-ua` vs the User-Agent, hints on Firefox, the claimed OS vs this machine's
  TCP/IP stack.

With Chrome 159 and Firefox 162 as the current releases (the release APIs on 2026-12-22, and
the offline estimate of `reqfind specs` on 2026-12-28):

| Status | Specs |
|---|---|
| current (0–2 behind) | `brave159`, `chromium159` |
| stale (3–6 behind) | `chrome156`, `firefox158`, `firefox156` |
| outdated (more than 6) | `chrome145`, `firefox146` |

Discovery leaves outdated specs out of its default order (`fingerprint.hello_specs()`): Akamai
refused both outdated specs at the first request. Name one explicitly
(`Client(hello=["chrome145"])` or an access string) to use it anyway.

The thresholds, and the `reqfind specs list | refresh | check` commands that capture new
versions behind two verification gates, are described in
[Capturing and refreshing specs](../profiles/capturing.md#reqfind-specs-refresh-and-check-automatically).

## HTTP/3, ECH, TLS resumption

### HTTP/3

Not used. A server's `Alt-Svc: h3` is recorded (`HelloResponse.alt_svc_h3`,
`HelloSession.alt_svc`), while Chrome and Firefox would move later requests to QUIC. Staying on
HTTP/2 is what a browser does on networks that block UDP, so it is not a contradiction by
itself, but a site that sees every visit of a "Chrome" stay on HTTP/2 after advertising h3 can
score it. The QUIC fingerprint is captured but not sent yet: see [HTTP/3 and QUIC](http3.md).

### ECH

GREASE ECH is exact (see [What the engine verifies](#what-the-engine-verifies)). Real ECH is
opt-in with `HelloSession(..., ech="auto")` or `REQFIND_ECH=auto`: the engine looks up the
host's DNS HTTPS record and sends real ECH when it carries a config.
`response.ech_accepted` is `True` / `False` when a real one was sent, `None` otherwise.

The inner ClientHello is built like Chromium's, which needs a patched uTLS and the build tag
`reqfind_utls`. Without them (the Go package `bindings/go`, the Rust library) `ech="auto"` sends
GREASE ECH only. Code: `native-src/hello/ech.go`. On crypto.cloudflare.com/cdn-cgi/trace,
`chromium159` and `firefox156` got `sni=encrypted` over HTTP/2 (2026-12-27).

[Encrypted Client Hello](ech.md) documents the options, DNS lookup, proxy rule, retries, the
inner hello layout, tests, and where reqfind differs from the browsers (no resumption on
real-ECH connections, no ECH after a HelloRetryRequest, DoH over Go's TLS stack, Firefox inner
hellos following Chromium's rules).

### TLS resumption

Within a session the second connection resumes, as the browsers do: `pre_shared_key` is sent
and `tls_resumed=True`. Firefox specs drop `session_ticket` when resuming, like Firefox.

Tickets live in the library's memory. They are not part of `Browser.export_state()`, so a
handed-off tab starts with a full handshake, like a browser restart.

## What the library does

**TLS**

- Every cipher (GREASE placeholders included), compression methods, and every extension with
  explicit values.
- Extension order fixed, or shuffled like Chrome.
- Key shares, including a one-byte GREASE share.
- GREASE ECH cipher-suite and payload-length candidates.
- BoringSSL-style padding, ALPS (old and new codepoint), trust anchors.
- Raw bytes for unknown extensions.
- `pre_shared_key` on resumption only.

**HTTP/2**: SETTINGS in order, WINDOW_UPDATE, pseudo-header order, HEADERS priority, PRIORITY
frames.

**Headers**

- Sent exactly as given. The Python side builds them from the spec's captured headers per
  request kind (navigation, fetch, script) and puts `Cookie` where the browser family does.
- Over HTTP/1.1 they are reshaped from the spec's captured `http1` template: Host first,
  `Connection: keep-alive` in its place, the browser's name case, HTTP/2-only headers dropped
  (Chrome `priority`, Firefox `te`).
- Response headers come back in the order the server sent them. tls-client has no option for
  this, so `tools/build_hello.py` builds with a temporary, patched copy of it.

**Redirects** are followed in Python:

- Every hop gets its cookies and a recomputed `sec-fetch-site` over the whole chain. Per the
  Fetch spec that is `none` for a user navigation, else the least related value of any URL in
  the chain.
- POST to GET drops the body headers and `Origin`.
- `Authorization` stays with its host.

**Cookies**: one `http.cookiejar` per session; the library keeps none. A `Cookie` header given
by the caller is sent together with the jar's cookies and wins over one of the same name. On a
redirect it stays with its origin, and a cookie the server sets replaces it.

**Bodies** are decompressed in the library (gzip, deflate, br, zstd). There is no size limit. A
body that is cut off or does not decode raises `HelloError`; it is never returned as complete.

**Timeout** is per request and covers everything up to the last body byte. Changing it keeps
the open connections.

## Adding or refreshing a spec

The full procedure, with the automated `reqfind specs refresh` and its gates, is in
[Capturing and refreshing specs](../profiles/capturing.md). The manual commands, for reference:

```bash
python tools/build_hello.py                                     # needs Go (GO=/path/to/go)
python tools/hello_capture.py chromium -n 12 --raw -o ch.json   # ClientHellos (local socket)
python tools/hello_capture.py h1 chromium -o h1.json            # HTTP/1.1 headers (local server)
# HTTP/2 + headers: save https://tls.peet.ws/api/all from the same browser as peet.json
python tools/hello_spec.py ch.json --name chrome145 --family chrome --h2 peet.json --h1 h1.json \
    -o reqfind/native/specs/chrome145.json
# an installed browser instead of Playwright's builds:
python tools/hello_capture.py chromium -n 12 --raw --executable /opt/brave.com/brave/brave -o brave.json
python tools/hello_capture.py firefox -n 12 --raw --executable /usr/bin/firefox -o ff.json   # geckodriver
python tools/hello_capture.py peet firefox --executable /usr/bin/firefox -o peet_ff.json
python tools/hello_capture.py hello chrome145 -n 16 -o ours.json
python tools/hello_capture.py diff ch.json ours.json             # must print 0 field(s) differ
```

Headless Chromium is turned back into Chrome when a spec is generated (brand,
`Chrome/MAJOR.0.0.0`, and the `Accept-Language` headless omits). The ClientHello and HTTP/2 of
headless and headed Chromium come from the same network stack.

## What each profile group simulates

reqfind has five groups of profiles (see [Profile families](../profiles/families.md)). They
differ in where the fingerprint comes from and how much of the browser behaviour is reproduced.

| | `hello/` browsers (7) | `hello/okhttp5` | `curl/` (55) | `tls/` (83) | `wreq/` (139) |
|---|---|---|---|---|---|
| Source | real browser | wreq's emulation | curl_cffi | tls-client | wreq 0.13.1 |
| ClientHello, HTTP/2 frames | captured | captured | = curl_cffi | = tls-client | = wreq |
| Headers over HTTP/2 | captured | captured from wreq | = curl_cffi | from matching browser | = wreq ¹ |
| Headers over HTTP/1.1 | captured | captured from wreq | family rules ² | as `curl/` ³ | as `curl/` ⁴ |
| Cookie position, redirects, `sec-fetch-*` | yes | cookie, redirects | yes | yes | yes |
| TLS resumption (`pre_shared_key`) | yes | yes | yes | `_PSK` only | yes |
| `Accept-CH` client hints | `chrome145` only | - | no | no | no |
| Page subresources | yes | - | no | no | yes |
| Real ECH (`ech="auto"`) | yes | no | GREASE-ECH profiles ⁵ | same | same |
| HTTP/3, JavaScript fingerprint | no | no | no | no | no |

1. OkHttp profiles use OkHttp's own default headers, because wreq sends the User-Agent of a real
   app.
2. Chrome and Firefox: family rules derived from the captures. Safari: the order of published
   real requests.
3. Same as `curl/`; app profiles change the name case only.
4. Same as `curl/`; OkHttp uses OkHttp's order.
5. Profiles that carry a GREASE ECH extension (Chrome, Firefox). `okhttp5` has no ECH extension.

`wreq/` page subresources work as in `hello/`.

!!! note "Apple and Safari"
    - Apple app profiles (`tls/urlsession_*`, `tls/alamofire_*`, `tls/cfnetwork_*`) are not in
      the table: see [Apple networking](../profiles/apple-apps.md). Their specs may have three
      more fields: `apple` (whose header order and redirect rules to use), `no_session_id` and
      `no_auto_accept_encoding`.
    - Safari over HTTP/1.1 (`SAFARI_HTTP1` in `hellospec.py`) has three orders: for 16.1 and
      older, 16.4 to 18, and 18.3 to 26.4. On plain `http://` Safari adds
      `Upgrade-Insecure-Requests` and offers only `gzip, deflate`. No Safari could be captured
      here.

## Limits

- Specs exist only for browsers that can be captured on this Linux machine (originally
  Chromium 145 and Firefox 146; now also Chrome 156, Chromium 159, Brave 159 and Firefox 156/158). Safari
  needs a capture from a real Mac or iPhone; `hello_capture.py` and `hello_spec.py` work on any
  captured ClientHello.
- HTTP/3 is disabled: the QUIC fingerprint is not sent yet.
- GREASE ECH lengths are drawn uniformly from the captured set. The set and every size match;
  the per-connection probabilities are not measured.
- The library is built per OS and architecture (cgo); a wheel carries the one it was built on.

## Case study: ufcstore.com

ufcstore.com (Akamai Bot Manager, measured 2026-12-22 from Nepal with
`tools/ufcstore_bench.py`) shows what a byte-exact fingerprint does and does not buy. The full
write-up, with commands and benchmark numbers, is [Case: ufcstore.com](../research/case-ufcstore.md).
In short:

- **Gate 1, the edge**: `chrome145`, `firefox146` and `firefox156` got 403 Access Denied;
  `brave159` and `chromium159` passed to the challenge. Browser age matters.
- **Gates 2 and 3**: a behavioral challenge (`sec-if-cpt`) that only a real browser can pass.
  Even real Chromium 159 and real Firefox 156/158 were refused after it; only real Brave 159
  loaded the store. Firefox is refused even when byte-identical, so the fingerprint is not the
  cause there.
- **The API skips the gates**: `/api/data/v1/team` answered HTTP 200 JSON to reqfind alone (no
  browser, no cookies) with the store's public site id header `x-frg-st: 515637` and a fetch
  shaped like the store's own (`sec-fetch-site: same-origin`, `Referer: /en/`). 50/50 on
  `brave159` and `chromium159`, p50 ≈ 97 ms, about 35 req/s at concurrency 4; 30/30 on
  `firefox156` and `chrome145`.

!!! note "App headers from the store's cookies"
    With cookies earned in a real browser, the API also accepts the store's full app headers,
    taken from those cookies: `x-frg-st` = `st` (site id), `x-frg-ei` = `eci`,
    `x-xsrf-token` = `xsrft`. Without a site id it answers 400 "Invalid Site Id".

## See also

- [The engine](index.md): what libreqhello is and how a request flows through it.
- [HelloSession and Browser](sessions.md): the Python classes and every parameter.
- [Encrypted Client Hello](ech.md): GREASE and real ECH in depth.
- [HTTP/3 and QUIC](http3.md): what is captured and the roadmap.
- [Capturing and refreshing specs](../profiles/capturing.md): tools, gates and the walkthrough.
- [Profile families](../profiles/families.md): every profile group.
- [What a profile contains](../profiles/anatomy.md): the fields behind the fingerprints.
- [Case: ufcstore.com](../research/case-ufcstore.md)
