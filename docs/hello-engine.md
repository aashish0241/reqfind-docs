# hello: reqfind's own client with full ClientHello control

Production does not depend on curl_cffi or the tls_client package. It loads one C shared
library, `reqfind/native/lib/libreqhello.so`, with ctypes. The library is built from
`native-src/hello/` (Go: bogdanfinn/utls + fhttp + tls-client internals) and is driven by a
**hello spec**: a JSON file that describes the whole TLS ClientHello and HTTP/2 preface.
Nothing is inherited from a built-in profile.

Verified 2026-12-20 (`tools/hello_capture.py`, `tests/test_hello.py`):

| Spec | vs real browser |
|---|---|
| `chrome145` | ClientHello identical on every field, incl. extension shuffle, GREASE positions, GREASE ECH lengths 144/176/208/240, record sizes 1723–1819. JA4 + Akamai HTTP/2 identical on tls.peet.ws; header order identical on HTTP/2 and HTTP/1.1, with Cookie and Referer |
| `firefox146` | ClientHello identical, **including GREASE ECH** (payload 239, AES-128-GCM or ChaCha20-Poly1305) and the constant 1898-byte size, which curl_cffi, tls-client, rnet and primp all get wrong (docs/clienthello-comparison.md). JA4 + Akamai + header order identical |

| `chromium159` | Ubuntu snap Chromium 159 (`--executable /snap/chromium/current/usr/lib/chromium-browser/chrome`): ClientHello identical (adds ext 51764 and ML-DSA 0x0904–0x0906 signature algorithms, 15 ciphers); JA4 `t13d1517h2_8daaf6152771_cb7bf5808d99`, JA3N, peetprint, Akamai H2 and header order identical (2026-12-22) |
| `okhttp5` | wreq 0.13.1's OkHttp5 emulation (**not** a real Android app): ClientHello, JA4 and Akamai H2 identical; header order follows OkHttp's BridgeInterceptor. Family `app` |
| `brave159` | Brave 159: JA4 `t13d1516h2_8daaf6152771_806a8c22fdea` (no ext 51764), JA3N, peetprint, Akamai H2, header order identical. `Accept-Language` is farbled per site and session like Brave (`accept_language_farble` in the spec; Browser only) |
| `firefox156` | the installed Firefox 156 (`/usr/bin/firefox`, snap), captured through geckodriver: ClientHello identical (15 ciphers, GREASE ECH payload **240**, constant 1891 bytes); JA3, JA3N, JA4 `t13d1517h2_8daaf6152771_3cbfd9057e0d`, peetprint, Akamai H2 and header order identical (2026-12-22) |

JA3 hashes of Chrome-family specs change on every connection, as the browsers' do: they shuffle
the extension order. Compare JA3N (sorted extensions) or JA4, which are stable.

Second connection in a session resumes TLS 1.3 (pre_shared_key sent, `tls_resumed=True`),
as the browsers do.

## Use

Access strings take the `hello` client like any other:

```python
ACCESS = "hello/firefox146/auto/default/none/direct|expect=...|delay=1|os=profile"
x = reqfind.Client.from_access(ACCESS)
```

`reqfind find <url>` tries hello specs first among the browser fingerprints (stage A0) when
the library is built. `Client(hello=False)` turns them off; `Client(hello=["firefox146"])`
picks specs. HTTP/1.1 (`hello/<spec>/v1/...`), warm-up, proxies, `ip_version` (v4/v6),
cookie store and challenge solving work as for curl recipes.

Lower level:

```python
from reqfind.native import HelloSession
with HelloSession("chrome145", proxy="http://user:pass@host:port") as s:
    r = s.request("GET", url, headers=[("user-agent", "..."), ...])   # exact order sent
```

## Browser tab (navigation state, subresources, client hints)

`HelloSession` sends exactly the headers it is given. `reqfind.native.Browser` decides them
from the tab's state, like the browser (README, "A browser tab"). Verified with
`tools/h2_echo.py`, a local HTTPS server (HTTP/2 + HTTP/1.1, Python `h2`) that records every
request's headers in wire order. Host names are mapped to it (Chromium
`--host-resolver-rules`, Firefox `network.dns.localDomains`, reqfind `connect_to`), so
same-origin / same-site / cross-site are real. One scenario: typed navigation to a page that
sends `Accept-CH`, its stylesheet, scripts (same-origin and same-site CDN), images (one
cross-site), a `fetch()`, a link click, redirects on origins with and without Accept-CH, a
cross-site link.

```bash
python tools/h2_echo.py measure chromium -o real.json        # Playwright, headless
python tools/h2_echo.py measure hello:chrome145 -o ours.json
python tools/h2_echo.py compare real.json ours.json          # 0 request(s) differ
```

Result 2026-12-20: `chrome145` and `firefox146` match on every request (names, order,
values; headless differences normalized as in spec generation). The recordings are
`tests/data/h2echo_*.json`; `tests/test_browser.py` replays the scenario against them.

What the measurement showed and reqfind now does:

| | Chrome 145 | Firefox 146 |
|---|---|---|
| Accept-CH | hints sent from the next request on, to the same origin only (not delegated to a same-site CDN); `Critical-CH` restarts the navigation | ignored |
| hint order | navigation: inside the low-entropy block (`sec-ch-ua, -mobile, -arch, -platform, -platform-version, -model, -bitness, -wow64, -full-version-list, -form-factors`); renderer requests: a different order with user-agent/accept mixed in | none |
| redirect hop | every `sec-ch-ua*` moves after `sec-fetch-dest` (with or without Accept-CH) | unchanged order |
| stylesheet | `text/css,*/*;q=0.1`, `u=0` | same Accept, `u=2` |
| script | `*/*`, `u=1` | `*/*`, `u=2` |
| image | `image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8`, `u=2, i` | `image/avif,image/webp,image/png,image/svg+xml,image/*;q=0.8,*/*;q=0.5`, `u=5, i` |
| favicon | (headless sends none: not done) | `u=6`, once per origin |
| fetch() | `u=1, i` | `u=4` |
| cross-site subresource | `sec-fetch-storage-access: active` after sec-fetch-dest | — |
| Referer | full URL same-origin, origin + "/" otherwise | same |

High-entropy hint values come from the spec's `client_hints` block, written by
`tools/hello_spec.py --hints <h2_echo measurement>`. A spec without it (brave159, firefox)
never sends high-entropy hints rather than invent values.

Not covered: Chrome's favicon, module/async/defer scripts, preloads, fonts, lazy images and
anything started by JavaScript (no rendering or script execution), HTTP cache revalidation
(`If-None-Match` on reload): a URL is loaded once per tab.

## Drift and consistency

`reqfind specs` (or `native.drift.estimate`, `native.consistency.check`) reports a spec's
browser version against the current release and contradictions in an identity (UA family or
version vs ClientHello, sec-ch-ua vs UA, hints on Firefox, claimed OS vs this machine's TCP/IP
stack). On 2026-12-22 the APIs said Chrome 159 and Firefox 162: `brave159` and `chromium159`
are current, `firefox158` and `firefox156` stale (4–6 behind), `chrome145` and `firefox146`
**outdated**.

Discovery leaves **outdated** specs out of its default order (`fingerprint.hello_specs()`):
Akamai refused both outdated specs at the first request. Name one explicitly
(`Client(hello=["chrome145"])`, an access string) to use it anyway.

### Refresh: `reqfind specs list | refresh | check` (dev)

```bash
reqfind specs list               # installed browsers vs shipped specs, and the action for each
reqfind specs refresh            # capture every browser newer than its brand's newest spec
reqfind specs refresh --only firefox
reqfind specs check              # re-capture installed browsers, diff against their specs;
                                 # exit 1 on any drift (weekly job)
```

It finds Brave, Google Chrome, Edge, Chromium (snap / deb), Firefox (system, snap, Playwright)
and Chrome for Testing, keeps the newest per brand and source, and names specs
`<brand><major>` (`brave159`, `chromium159`, `firefox158`, `chrome156`). A spec is **written
only after two gates**:

1. ClientHello: 16 connections of the spec against 12 of the real browser, `0 field(s) differ`;
2. tls.peet.ws: JA3N, JA4, peetprint, Akamai HTTP/2 hash and header order equal (plain JA3 too
   for Firefox, which does not shuffle extensions).

A failed gate deletes the new file; shipped specs never change silently. A passed one also
saves `tests/data/{hello,h1,peet}_real_<spec>.json`, so the test suite keeps checking it.
Browsers are only run, never installed. A stock Firefox is driven by geckodriver, the
Playwright builds by Playwright. Prod needs no browser: the spec JSON is what ships.
Code: `tools/spec_refresh.py`.

## HTTP/3, ECH, TLS resumption

* **HTTP/3**: not used. A server's `Alt-Svc: h3` is recorded (`HelloResponse.alt_svc_h3`,
  `HelloSession.alt_svc`); Chrome and Firefox would move later requests to QUIC. Staying on
  HTTP/2 is what a browser does on networks that block UDP, so it is not a contradiction by
  itself, but a site that sees every visit of a "Chrome" on HTTP/2 after advertising h3 can
  score it. A QUIC fingerprint (transport parameters, initial packet) is not in specs yet.
* **ECH**: GREASE ECH is exact (see the table above). Real ECH is opt-in: `HelloSession(...,
  ech="auto")` (or `REQFIND_ECH=auto`) looks up the host's DNS HTTPS record (RFC 9460; system DNS
  from resolv.conf, or `ech_resolver="https://.../dns-query"` / `REQFIND_ECH_RESOLVER`) and sends a
  real ECH extension when it carries an ECHConfigList; `ech_configs={host: base64}` gives the list
  instead. `response.ech_accepted` is True / False when a real one was sent, None otherwise. As in
  Chrome: no lookup through a proxy, a port other than 443 is looked up as `_<port>._https.<host>`,
  a rejection with retry configs is retried once with them, one without is retried once without ECH
  (and the host is skipped for an hour). Code: `native-src/hello/ech.go`.

  The inner ClientHello is built like Chromium's, measured with `tools/ech_capture.py` (a local
  DoH server gives Chromium an ECH config, `tools/ech_lab` decrypts what it sends;
  `tests/data/ech_real_chromium159.json`): server_name, the inner marker and supported_versions
  (GREASE, TLS 1.3) in full and in the outer order, every other extension in one
  ech_outer_extensions (last), TLS 1.2-only extensions left out, the outer GREASE values, TLS 1.3
  ciphers, 32-byte padding. Stock uTLS would encrypt Go's default hello (3 ciphers, no ALPN, so
  HTTP/1.1) instead: `tools/build_hello.py` patches it (`tools/patches/utls_reqfind_ech.go`) and
  builds with the tag `reqfind_utls`; without that tag (the Go package `bindings/go`) and in the Rust
  library, `ech="auto"` sends GREASE ECH only. `tests/test_ech.py` compares the engine with the
  Chromium capture; `python tools/build_hello.py --test -run ECH` runs the engine against Go's
  crypto/tls ECH server. On crypto.cloudflare.com/cdn-cgi/trace: `sni=encrypted` over HTTP/2
  (chromium159, firefox156; 2026-12-27).

  Not like the browsers: a connection with real ECH does not resume a TLS session (uTLS cannot put
  a pre_shared_key in the inner hello); after a HelloRetryRequest the connection is made again
  without ECH; the DoH resolver is reached with Go's own TLS stack; Firefox's inner hello follows
  Chromium's rules (only Chromium was measured).
* **TLS resumption**: within a session, as the browsers do (Firefox drops session_ticket then; pre_shared_key on the second
  connection, `tls_resumed=True`). Tickets live in the library's memory: they are not part of
  `Browser.export_state()`, so a handed-off tab starts with a full handshake (like a browser
  restart).

## What the library does

* **TLS**: every cipher (GREASE placeholders included), compression methods, every
  extension with explicit values; order fixed or shuffled like Chrome; key shares (GREASE
  share of one byte); GREASE ECH cipher-suite and payload-length candidates; Boring-style
  padding; ALPS old/new codepoint; trust anchors; raw bytes for unknown extensions;
  pre_shared_key on resumption only.
* **HTTP/2**: SETTINGS in order, WINDOW_UPDATE, pseudo-header order, HEADERS priority,
  PRIORITY frames.
* **Headers**: sent exactly as given. The Python side builds them from the spec's captured
  headers per request kind (navigation / fetch / script), puts Cookie where the browser
  family does, and over **HTTP/1.1** reshapes them from the spec's captured `http1`
  template: Host first, Connection: keep-alive at its place, the browser's name case,
  HTTP/2-only headers dropped (Chrome `priority`, Firefox `te`).
* **Redirects** are followed in Python: every hop gets its cookies and a recomputed
  `sec-fetch-site` over the whole chain (Fetch spec: "none" for a user navigation, else the
  least related value of any URL in the chain), POST→GET drops body headers and Origin,
  Authorization stays with its host.
* **Cookies**: one `http.cookiejar` per session; the library keeps none. A `Cookie` header given
  by the caller is sent together with the jar's cookies and wins over one of the same name. On a
  redirect it stays with its origin, and a cookie the server sets replaces it.
* **Bodies** are decompressed (gzip, deflate, br, zstd) in the library. There is no size limit. A
  body that is cut off or does not decode raises `HelloError`; it is never returned as complete.
* **Response headers** come in the order the server sent them. tls-client has no option for this, so
  `tools/build_hello.py` builds with a temporary, patched copy of it.
* **Timeout** is per request and covers everything up to the last body byte. Changing it keeps the
  open connections.

## Add or refresh a spec (dev)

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
`Chrome/MAJOR.0.0.0`, the Accept-Language headless omits). The ClientHello and HTTP/2 of
headless and headed Chromium are the same network stack.

## What each profile group simulates

| | `hello/` browsers (7) | `hello/okhttp5` | `curl/` (43) | `tls/` (83) | `wreq/` (139) |
|---|---|---|---|---|---|
| Source | captured from the real browser | wreq's emulation | curl_cffi | tls-client | wreq 0.13.1 |
| ClientHello, HTTP/2 frames | yes | yes | equal to curl_cffi | equal to tls-client | equal to wreq |
| Headers over HTTP/2 | captured | captured from wreq | equal to curl_cffi | built from the matching browser profile | equal to wreq; OkHttp: OkHttp's own defaults, because wreq sends the User-Agent of a real app |
| Headers over HTTP/1.1 | captured | captured from wreq | Chrome and Firefox: family rules from the captures; Safari: order of published real requests | same as `curl/`; apps: name case only | same as `curl/`; OkHttp: OkHttp's order |
| Cookie position, redirects, `sec-fetch-*` | yes | cookie and redirects | yes | yes | yes |
| TLS resumption (pre_shared_key) | yes | yes | yes | only the `_PSK` identifiers | yes |
| `Accept-CH` client hints | `chrome145` only | - | no | no | no |
| Page subresources | yes | - | no | no | yes, as `hello` |
| Real ECH (`ech="auto"`) | yes | no (no ECH extension) | profiles with GREASE ECH (Chrome, Firefox) | same | same |
| HTTP/3, JavaScript fingerprint | no | no | no | no | no |

Apple app profiles (`tls/urlsession_*`, `tls/alamofire_*`, `tls/cfnetwork_*`) are not in the table: see
`apple-networking.md`. Their specs may have three more fields: `apple` (whose header order and redirect rules to
use), `no_session_id` and `no_auto_accept_encoding`.

Safari over HTTP/1.1 (`SAFARI_HTTP1` in `hellospec.py`): three orders, for 16.1 and older, 16.4 to 18, and 18.3 to
26.4. On plain `http://` Safari adds `Upgrade-Insecure-Requests` and offers only `gzip, deflate`. No
Safari could be captured here.

## Limits

* Specs exist for what can be captured here: Chromium 145 and Firefox 146 on Linux. Safari
  needs a capture from a real Mac or iPhone (`hello_capture.py` + `hello_spec.py` work on
  any captured ClientHello).
* HTTP/3 is disabled (the QUIC fingerprint is not part of specs yet).
* GREASE ECH lengths are drawn uniformly from the captured set; the set and every size
  match, the per-connection probabilities are not measured.
* The library is built per OS/arch (cgo); the wheel carries the one it was built on.

## Case: ufcstore.com (Akamai Bot Manager), 2026-12-22, from NP

`tools/ufcstore_bench.py`. Three gates:

| Gate | What decides it | Result |
|---|---|---|
| 1. edge, first request | TLS + HTTP/2 + headers, browser age | `chrome145`, `firefox146`, `firefox156`: 403 Access Denied. `brave159`, `chromium159`: pass to the challenge |
| 2. behavioral challenge (`sec-if-cpt`) | Akamai's script in a real browser | not run by reqfind (vendors.py: needs a real browser) |
| 3. after the challenge | sensor data of the browser that ran it | real Brave 159: store loads. Real Chromium 159 and real Firefox 156/158: Access Denied |

Firefox is refused even when byte-identical to the installed Firefox, because the real
Firefox is refused too. The fingerprint is not the cause there.

**The API path is not behind the challenge.** `/api/data/v1/team` answers HTTP 200 JSON to
reqfind alone, no browser and no cookies, with the store's public site id header
(`x-frg-st: 515637`, `"siteId"` in the page config) and the fetch shaped as the store's own
(`sec-fetch-site: same-origin`, `Referer: /en/`). Measured 2026-12-22: 50/50 on `brave159` and
`chromium159`, p50 ≈ 97 ms, ~35 req/s at concurrency 4; also 30/30 on `firefox156` and
`chrome145` (the API does not apply gate 1).

```bash
python tools/ufcstore_bench.py direct -n 50 -c 4      # no browser, no saved cookies
```

The HTML pages still need gates 2–3. For those, earn the cookies once in the installed Brave
and reuse them:

```bash
python tools/ufcstore_bench.py earn -o ufc_state.json
python tools/ufcstore_bench.py run --state ufc_state.json --spec brave159 -n 30 -c 4
python tools/ufcstore_bench.py edge          # gate 1 only, per spec, no cookies
```

Measured: `/api/data/v1/team` 30/30 HTTP 200 JSON on `brave159` and `chromium159`, p50 ≈ 97 ms
over one HTTP/2 connection. The API needs the store's own app headers, taken from its cookies:
`x-frg-st` = `st` (site id), `x-frg-ei` = `eci`, `x-xsrf-token` = `xsrft`. Without them it
answers 400 "Invalid Site Id".
