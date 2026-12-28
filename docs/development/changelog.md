# Changelog

This page lists what changed in each version of reqfind, newest first, grouped by topic. It is
the project's only changelog. **1.0.0 is the first release distributed privately through GitHub
releases**; 0.2.0 and 0.1.0 are the earlier pre-1.0 versions. Release steps and versioning rules
are in [Releasing](publishing.md).

!!! note "Where the version lives"
    Five places, listed in [Releasing](publishing.md#1-bump-the-version); `tools/build_release.py`
    refuses to run when they differ. Add an *Unreleased* section at the top for new work, and move
    it under the new version number on release day.

## Unreleased

- The documentation is public again (GitHub Pages on the docs repository), without internal data: `tools/publish_docs.py` copies `docs/` and refuses when it finds data files or internal markers; per-site results and research notes live in `research-data/`, which is never published.
These changes are on `main` after the `v1.0.0` tag and are not yet in the 1.0.0 release files.

- Research: Capterra/G2 case study removed; per-site research data and research notes moved out
  of the published docs to `research-data/` (internal).
- Docs audited against the code: profile totals (357 names), discovery's stage A picks, the
  `chrome` alias (`chrome154`), CLI help texts, environment variables, the test-file table and
  the tools list (`bench_server/`, `gen_docs.py --fingerprints`, `build_release.py
  --no-bindings`); user pages link the 500-site and engine-comparison results.
- Docs: known issues from the research are documented where users meet them: empty-body
  responses are always `ok=False` (quick start, how it works, response reference), no early stop
  on bare 403s / API errors / network errors, missed challenge pages, large-body memory; a
  *Known issues* table in [Troubleshooting](../guide/troubleshooting.md#known-issues).
- Research: [Fixing the request client](../research/client-fixes.md), prototypes and measurements
  for discovery stop rules, empty-4xx handling, detection gaps, per-request overhead, large
  bodies, new sessions, vendor priors, platforms, WebSockets, HTTP/3 and asyncio, with a roadmap.
- `tools/blocked_sites_test.py` also tests wreq and httpx (`--clients`) and reads any site list
  (`--sites`). Run on 500 of our targets:
  [500 sites: five clients compared](../research/sites-500-test.md).
- `tools/blocked_sites_test.py`: tests blocked websites with reqfind, curl_cffi and tls-client
  (each with its defaults, same block detection, resumable). First run, 200 sites:
  [Blocked sites: reqfind vs curl_cffi vs tls-client](../research/blocked-sites-test.md).
- **12 new `curl/` profiles from curl_cffi 0.17.1**, all byte-identical on reqfind's engine:
  `chrome150`, `chrome151`, `chrome151_macos`, `chrome152`, `chrome152_macos`, `chrome154`,
  `safari270`, `safari270_ios`, `firefox153`, `firefox154`, `firefox155`, `firefox160` (55 in
  total). The aliases follow curl_cffi: `chrome` → `chrome154`, `safari` → `safari270`,
  `safari_ios` → `safari270_ios`, `firefox` → `firefox160`; discovery tries these first.
  `reqfind/data/profiles.json` and `engine_specs.json` are re-measured; the Go package and both C
  libraries embed the new data.
- `tls/` identifiers no longer inherit the `Cache-Control: max-age=0` that curl_cffi 0.17's
  `chrome152`+ append to every request (real Chrome sends it only on a reload). `curl/` recipes
  still copy curl_cffi exactly.
- `tools/engine_compare.py` and `tools/bench_server/`: compare curl_cffi or tls-client
  (`--library curl|tls`) with reqfind's engine (handshake bytes of every profile, speed and
  memory). Results: [curl_cffi vs reqfind's engine](../research/curl-cffi-vs-engine.md) and
  [tls-client vs reqfind's engine](../research/tls-client-vs-engine.md).

## 1.0.0 (2026-12-28)

First private release, installed from the GitHub release (see
[Installation](../getting-started/installation.md)). Everything since 0.2.0 is below.

### Packaging

- Version 1.0.0, distributed as a wheel and source archive attached to a private GitHub release.
  The wheel contains the native engine `libreqhello` built for Linux x86-64.
- Fix: `reqfind[all]` and `reqfind[httpx2]` could not be installed on Python 3.10 (httpx2 needs
  3.11). On 3.10 those extras now skip httpx2; discovery skips clients whose package is missing.
- The `dev` extra includes `cryptography`, which the QUIC tests need.
- The all-in-one C libraries are versioned with the package: `libreqfind.so` (Rust,
  `reqfind-so/1.0.0`) and `libreqfind-go.so` (Go, `reqfind-go/1.0.0`), rebuilt on the 1.0.0
  engine and attached to the release with `reqfind.h`. The Rust crate `reqhello` is 1.0.0 too.

### Code quality

- `Client`, `HelloSession` and `Browser`: options after the first argument are keyword-only, and invalid
  values (negative delays, `parallel=0`, unknown `subresources` scope, `timeout<=0`, unknown
  `ip_version`) raise `ValueError` at construction instead of failing later.
- `Browser` passes `ech_configs`, `server_name` and `session_tickets` through to its `HelloSession`.
- `Client._discover` split into named steps (`_won`, `_promote_vendor_winners`, `_learn_from_block`)
  with its state in a `_Discovery` dataclass; a dead variable removed. Behaviour unchanged.
- ruff configuration in `pyproject.toml` (120 columns; pyflakes, pycodestyle, bugbear, pyupgrade,
  simplify, unused arguments, return style, pylint warnings); the code base passes it.
- Fixed: `tools/hello_capture.py native` (used a removed class); stale help texts (`--ip`, `replay`),
  the `Browser` subresources docstring, the Go version in `build_hello.py`, README install lines.
- New: profile search page on the docs site, with JA3 / JA3N / JA4 measured from the engine
  (`tools/gen_docs.py --fingerprints`).

### New features

- **HTTP/3 groundwork.** `tools/quic_capture.py` captures and decodes the QUIC Initial packets of
  any client on a local UDP socket (Initial keys per RFC 9001, QUIC v1 and v2): packet layout,
  frame layout (Chrome's "chaos protection"), the ClientHello sent over QUIC and the QUIC transport
  parameters. `tools/hello_spec.py --h3` turns a capture into a spec's `http3` block, and
  `--h3 ... --into <spec>` replaces only that block. The specs `chromium159` and `firefox156` now
  carry measured `http3` blocks (`tests/test_quic.py`, fixtures `quic_real_*`). The engine does
  **not** send HTTP/3 yet: it stays on HTTP/2 and records `Alt-Svc`. See
  [HTTP/3 and QUIC](../engine/http3.md).
- **Real Encrypted Client Hello.** `ech="auto"` (or `REQFIND_ECH=auto`) looks up the host's DNS
  HTTPS record and, if it carries an ECHConfigList, sends a real ECH extension in place of the
  spec's GREASE ECH. `ech_configs=` supplies configs directly, `ech_resolver=` selects a DoH
  resolver, and `HelloResponse.ech_accepted` reports the server's answer. The inner ClientHello is
  built from the spec the way Chromium builds it, through a patched uTLS
  (`tools/patches/utls_reqfind_ech.go`, build tag `reqfind_utls`, applied by
  `tools/build_hello.py`). `tools/ech_capture.py` and `tools/ech_lab` (Go) capture a browser's
  outer and decrypted inner hello on loopback; `tests/test_ech.py` compares the engine with a
  Chromium 159 capture, and `python tools/build_hello.py --test` runs the Go ECH tests. Default
  stays GREASE ECH. Real ECH is reachable from the Python package (libreqhello); the pure Go
  package, the Rust bindings and the `reqfind_*` C functions send GREASE ECH. See [Encrypted Client Hello](../engine/ech.md).
- **This documentation site.** MkDocs Material configuration (`mkdocs.yml`) and the pages under
  `docs/`; `tools/gen_docs.py` generates the [profile catalog](../profiles/catalog.md) from the
  shipped specs.
- **Go package generator.** `tools/build_go.py` regenerates `bindings/go/internal/` from the engine
  and the profiles.
- **Labs.** `tools/apple_lab.py` and `tools/so_lab.py` compare the Apple profiles (through Python
  or through a shared library) with captures of the native clients; `tests/test_apple.py`,
  `tests/test_shared_libraries.py` and `tests/test_first_http1.py` were added.

### Removed

- The request clients `grequests`, `httpx_curl` and `curlimp`, the extras `grequests` and
  `httpx-curl`, and `tools/vendor_libcurl.py` (also `reqfind/native/curlimp.py` and
  `tools/cffi_try.py`). These clients were added earlier in this same unreleased cycle and removed
  again before any release, so no released version had them. Old recipes and access strings that
  name them keep working: they run as `requests` (for `grequests`) or `curl` (for `httpx_curl`
  and `curlimp`), which put the same bytes on the wire. `Client.map` always uses threads.

### Request clients and discovery

- New request clients `niquests` (HTTP/1.1, 2 and **HTTP/3**, own TLS stack) and `httpx2`
  (pydantic's httpx successor), with extras `niquests` and `httpx2`. Both are new fingerprints
  (measured on tls.peet.ws).
- Discovery order: `requests`, `requests` + warm-up, `niquests`; then niquests HTTP/3, httpx and
  httpx2 (1.1 / 2), niquests 1.1, warm-ups; then hello specs, curl, tls. Same-wire clients are not
  tried twice; clients whose package is missing are skipped.
- Fix: urllib3-future (pulled in by niquests) replaces the `urllib3` module unless installed with
  `URLLIB3_NO_OVERRIDE=true`, which silently changed what `requests` sends (HTTP/2). Documented;
  the dev tool is installed that way.
- Site rules (`reqfind/data/sites.json`): per-site API headers and cookieless hosts;
  `Client(site_rules=False)` turns them off. `reqfind.request(url)` defaults to GET.
- `Client(subresources=..., jitter=...)`, access-string fields `sub=` and `jitter=`;
  `Client.arequest/aget/apost/amap`.
- Discovery: an Akamai edge deny on a plain client is no longer taken for an IP block
  (`DENY_WALL` browser fingerprints first); Akamai `sec-if-cpt` is `akamai-behavioral`,
  browser-only (no fake sandbox answer).
- Fix: `ip_version` no longer removes `tls` recipes from discovery on the own engine.

### Own engine (libreqhello) and bindings

- `curl/`, `tls/` and `hs:` recipes, `replay` and the geoip lookup run on reqfind's own engine;
  curl_cffi and tls-client are no longer needed in production (`reqfind/engine.py`,
  `tools/port_profiles.py`).
- All 139 wreq 0.13.1 profiles on the own engine, without the package (`wreq/Safari26_4`,
  `wreq/Opera131`, `wreq/Edge148`, `wreq/OkHttp4_12`, ...; `reqfind.engine.names("wreq")`). By
  name only: discovery does not try them.
- libreqhello 4: another header list when the server picks HTTP/1.1, specs with an empty session
  ID, specs without an automatic `Accept-Encoding`.
- libreqhello 5: large bodies cross to the engine as plain bytes instead of base64 in JSON, in all
  bindings. New C functions `reqfind_request_bytes` and `reqfind_free_body`. Rebuild with
  `python tools/build_hello.py`.
- `libreqfind.so` (`bindings/rust-so`, Rust) and `libreqfind-go.so` (`bindings/go-so`, Go): one
  file with the engine and all profiles, usable from any language without Python.
- Go package with an API like curl_cffi's (`bindings/go`): `reqfind.Get(url,
  reqfind.Impersonate("chrome"))`, sessions, all profiles, no cgo.
- Rust bindings over the same library and spec files (`bindings/rust`). Rust and Go browser
  profiles send `fetch()` headers for API calls and page-visit headers otherwise, as Python does.
- Fixes found by comparing with curl_cffi, tls-client and wreq (`tests/test_transport.py`): a
  cut-off body was returned as a normal 200; bodies were cut at 64 MB; the caller's `Cookie`
  header was dropped; another `timeout` closed open connections; response headers came in random
  order.
- Fix: a spec without HEADERS priority sent Chrome's; it now sends none (affected `okhttp5`).
- Fix: `ip_version` was ignored for plain `http://` URLs.
- Fix: the first request to an HTTPS server that only speaks HTTP/1.1 had HTTP/2-style headers
  (lower-case names, `Host` last, no `Connection`).

### Profiles and specs

- Hello specs `chromium159`, `firefox156` (installed Firefox via geckodriver), `firefox158` and
  `chrome156`, all verified with 0 differing fields against the real browser. The outdated
  `chrome145` and `firefox146` leave the default discovery order (still usable by name).
- Hello spec `okhttp5`: Android OkHttp on the own library. Replaces tls-client's okhttp in
  discovery when libreqhello is available; pinned `tls/okhttp4_android_*` recipes still work.
- `reqfind specs list / refresh / check` (dev): installed browsers vs specs, capture with
  byte-exact gates, weekly drift check. `tools/hello_capture.py --executable` for any installed
  browser, including stock Firefox (geckodriver).
- `reqfind specs [--online]`: spec drift and consistency.
- Apple clients measured on an iPhone, the Simulator and a Mac
  ([Apple app profiles](../profiles/apple-apps.md)): new profiles `urlsession_macos_26_4`,
  `alamofire_macos_26_4`, `cfnetwork_ios_26_5`, `cfnetwork_macos_26_4` and four `*_local`;
  `reqfind.apple_profiles()` lists all Apple names. By name only. Rust has the same header order,
  redirect and cookie rules.
- iPhone app profiles for 32 iOS versions (15.5 to 27.2), each as `urlsession_ios_*` and
  `alamofire_ios_*`; earlier `urlsession_ios_26_0` and `urlsession_ios_18_5`.
- Handshake: Firefox profiles leave `session_ticket` out when resuming a TLS 1.3 session, as
  Firefox does. Safari, iPhone app and OkHttp profiles send no padding in the second ClientHello
  after a HelloRetryRequest, as BoringSSL does.
- Safari profiles have Safari's own HTTP/1.1 header order. Brave `Accept-Language` farbling per
  site and session (`brave159`, Browser).
- Fixes: `urlsession_ios_26_5` and `alamofire_ios_26_5` had one header order for all requests,
  sent `Priority` over HTTP/1.1 and stopped after 10 redirects (now 20); Alamofire sent
  `priority: u=3` instead of `u=3, i`. The two old `urlsession_ios_*` sent Safari's HTTP/2 frames
  and 20 ciphers. tls-client's iOS app identifiers sent the Android `okhttp` User-Agent.
  `tls/okhttp4_*` had no `Connection: Keep-Alive` over HTTP/1.1; Safari profiles lost Safari's
  HTTP/1.1 order when the caller set another User-Agent. `tls/chrome_152` sent the same
  trust-anchor order from every process. `curl/` and `tls/` profiles sent lower-case header names
  over HTTP/1.1.

### Browser tab and hello sessions

- `reqfind.native.Browser` / `AsyncBrowser`: a stateful tab on the hello engine (navigation state,
  referrer policy, subresources, Accept-CH, pacing, multiplexed `map`, handoff to and from
  Playwright, consistency check). Every request of the test scenario matches real Chromium 145 and
  Firefox 146 (`tools/h2_echo.py`).
- Hello sessions remember `Accept-CH` per origin, send Chrome's high-entropy hints (spec field
  `client_hints`), retry once on `Critical-CH`, and order `sec-ch-ua*` on redirect hops as Chrome
  does.
- Subresource kinds `style`, `image`, `favicon`; Chrome adds `sec-fetch-storage-access` on
  cross-site subresources.
- Fix: hello recipes whose spec name equals a curl_cffi profile (`chrome145`) used that profile's
  macOS headers; spec names are now looked up as `hello:<name>`.
- Fix: cross-origin fetch `Origin` is the calling page's origin. Firefox `fetch()` priority is
  `u=4` (measured).

### Block detection

- Fix: Akamai's "Challenge Validation" page (status 200) was reported as success; it is now a
  block (`akamai-behavioral`).
- Fix: after answering a challenge with a POST, the page's fallback meta refresh was requested too.
- Fix: Kasada pages behind Akamai's CDN were labelled `akamai`; DataDome behind Cloudflare's CDN
  (g2.com) was labelled `cloudflare` in the attempts list.

## 0.2.0

TLS handshakes, JS challenges, geoip.

- **Packaging:** the JS sandbox (`reqfind/js/sandbox.js`) now ships in the
  wheel (installed copies could not run it before); `geoip` and `all` extras; proprietary licence.
- **geoip:** the IP echo matches the IP family (`api64` / `api` / `api6`); country time zone
  fallback when GeoLite2 has no city. Firefox `Accept-Language` keeps each version's own `q`
  format (147+ `q=0.9`, older `q=0.5`).
- **JavaScript challenges without a browser** documented (Python PoW solver + Node sandbox), with
  `tests/test_challenges.py`.
- **Vendors:** DataDome behind Cloudflare is named `datadome`; new challenge kind `datadome-ban`
  (blocked visitor) treated as an IP block, so discovery stops after one request.
- **IP family:** `Client(ip_version="v4"|"v6")`, CLI `--ip 4|6`, access-string field `ipv=`.
- **tls client:** tls-client (Go uTLS) identifiers in discovery, with browser-ordered headers, UA
  aligned to the TLS version, Cookie placed per browser, Chrome extension shuffling.
- **Custom handshakes:** `Handshake(name, ja3, akamai, base, ...)`, `Handshake.from_echo(...)`,
  `register_handshake`, `Client(handshakes=...)`; `reqfind capture` (real browser via Camoufox),
  `fingerprint(reference=)` / `--reference` field diff, `--handshake <echo.json>`.
- **Fingerprints:** `Client.fingerprint(recipe)` and `reqfind --fingerprint`; CLI
  `--ja3/--akamai/--no-tls`; `Recipe.from_key`.
- **Dev find / prod pin:** `reqfind find` (report of every recipe tried, `CAN GET IT`, `--all`,
  `--expect`, `--emit scrapy`), access strings, `Client.from_access` with fallbacks and
  `RecipeBroken`, `reqfind check`, `expect` check that rejects 200 app shells.
- **Faster discovery:** `delay` 1.0 to 0.3 s, shorter warm-up and cookie-retry pauses, early stop
  on browser-only JS walls, curl/tls candidates racing three at a time, per-vendor winner memory in
  the cache. Capterra's first request went from 15.7 s to 1.35 s.
- `Client.map()` for many URLs of one site; `geoip=True`; `tools/capterra_reviews.py` and an
  opt-in live test (`REQFIND_LIVE=1`).
- Desktop Chrome/Edge/Firefox profiles claim Linux by default (`platform="linux"`).
- `max_attempts` default 80 to 120.

## 0.1.0: first version

- Discovery over `requests`, `httpx` and every `curl_cffi` profile, with HTTP version and
  header-mode variants.
- Session warm-up, proxy stages, per-host recipe cache, `AllBlockedError`, and the CLI.
- A 403 that sets cookies is retried on the same session, cookie jar and IP (`cookie_retries`).
- `requests` and `httpx` keep pooled sessions like `curl_cffi`.
