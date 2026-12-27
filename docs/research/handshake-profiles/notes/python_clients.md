# Python-facing scraping HTTP clients: multi-profile browser impersonation (TLS + HTTP/2 + headers), state as of late Dec 2026

Scope note: All sources were fetched on 2026-12-27 (live GitHub/PyPI/readthedocs). Version numbers and dates come from those pages. When a fact comes from older material or from my own background knowledge rather than a fetched source, it is labelled as such and listed under Gaps or Inferences. Pages served from the target projects are self-descriptions (marketing-adjacent READMEs). They are not independent fidelity audits.

Families at a glance (all from the sources cited below):
- **curl-impersonate family (BoringSSL + patched curl/nghttp2/ngtcp2):** curl_cffi, scrapy-impersonate, httpx-curl-cffi, curl-adapter, scrapy-curl-cffi, scrapy-fingerprint.
- **wreq family (Rust, BoringSSL):** `wreq` on PyPI. This is the renamed `rnet`; the GitHub URL `0x676e67/rnet` now serves the `wreq-python` README.
- **primp (Rust, forked rustls "primp-rustls" + aws-lc-rs, forked h2):** `primp` on PyPI.
- **bogdanfinn/tls-client family (Go, fhttp + bogdanfinn/utls fork):** Florian Zager's `tls-client`, `noble-tls`, and `hrequests`, whose bridge/server.go is adapted from tls-client.
- **niquests / urllib3-future:** pluggable TLS backends. The optional `utls` backend is a BoringSSL-based Chrome profile, and it is Chrome-only.

---

## 1. How is a profile represented, and can users define custom profiles?

### Takeaway
Each family stores profiles in its own native form: C option presets in patched curl/BoringSSL, Rust enums mapped to typed TLS and HTTP/2 option structs, or Go `ClientProfile` structs wrapping a uTLS `ClientHelloID`. Custom profiles work in two ways. String-based families (curl_cffi, tls-client wrappers, hrequests) accept JA3 plus Akamai strings with extra knobs. wreq deliberately refuses to parse fingerprint strings and exposes fine-grained typed options instead.

### Cited Findings
**curl-impersonate / curl_cffi**
- curl-impersonate is curl patched and compiled against BoringSSL. The modifications cover TLS extension configuration, new TLS extensions, and HTTP/2 settings. Patches live in `patches/curl.patch` and `patches/boringssl.patch`, and the actual curl changes are kept in the `lexiforest/curl-chrome` `impersonate-chrome` branch. — [curl-impersonate README](https://github.com/lexiforest/curl-impersonate)
- Browser signatures are kept in a YAML database (`tests/signatures`), and `scripts/generate_fingerprints.py` generates or removes profiles, wrappers, and test expectations. The README says the old `browsers.json` "needs to be updated". — [curl-impersonate README](https://github.com/lexiforest/curl-impersonate)
- curl_cffi custom fingerprints use these parameters:
  - `ja3=`
  - `akamai=` (format `SETTINGS|WINDOW_UPDATE|PRIORITY|pseudo-header-order`)
  - `extra_fp=`, a dict with the following keys:
    - `tls_signature_algorithms`
    - `tls_min_version`
    - `tls_grease`
    - `tls_permute_extensions`
    - `tls_cert_compression` (zlib/brotli)
    - `http2_stream_weight`
    - `http2_stream_exclusive`
    - `header_order`
    - `redirect_header_order`
    - `tls_grease_sigalgs`
    - `tls_delegated_credential` (ext 34)
    - `tls_record_size_limit` (ext 28)
    - `quic_initial_packet_number`
    - `http3_tls_signature_hashes`
  - `perk=` for HTTP/3, as `settings|pseudo-header-order|QUIC transport params`.
  - The docs give an OkHttp4/Android 10 example built with JA3 and Akamai strings. — [curl_cffi docs: customize](https://curl-cffi.readthedocs.io/en/latest/impersonate/customize.html)
- Low-level non-standard CURLOPTs:
  - TLS: `SSL_ENABLE_ALPS`, `SSL_SIG_HASH_ALGS`, `SSL_CERT_COMPRESSION`, `SSL_ENABLE_TICKET`, `SSL_PERMUTE_EXTENSIONS`, `TLS_GREASE_SIGALGS`, `TLS_EXTENSION_ORDER`
  - HTTP/2: `HTTP2_PSEUDO_HEADERS_ORDER`, `HTTP2_SETTINGS`, `HTTP2_WINDOW_UPDATE`
  - QUIC/HTTP3: `QUIC_TRANSPORT_PARAMETERS`, which supports a `GREASE` token and `15:AUTO`; `QUIC_CID_LENGTH`, with "webkit" and "firefox" modes; `QUIC_INITIAL_PACKET_NUMBER`, where -1 gives Firefox/Neqo-style randomization; `HTTP3_SETTINGS`; `HTTP3_PSEUDO_HEADERS_ORDER`; `HTTP3_TLS_EXTENSION_ORDER`; `HTTP3_SSL_EC_CURVES`; `HTTP3_HTTPHEADER` and its order — [curl_cffi docs: customize](https://curl-cffi.readthedocs.io/en/latest/impersonate/customize.html)
- A `Fingerprint` object exposes the HTTP/3 fields: `http3_settings`, `http3_pseudo_headers_order`, `http3_tls_extension_order`, `http3_headers`, `quic_transport_parameters`, `quic_cid_length`, and others. — [curl_cffi docs: customize](https://curl-cffi.readthedocs.io/en/latest/impersonate/customize.html)
- Commercial "impersonate.pro" fingerprints are pulled into curl_cffi with `curl-cffi config --api-key …` and `curl-cffi update`. Profiles are therefore data that can be downloaded and updated without a new binary. `curl-cffi list` shows the targets present locally. — [curl_cffi README](https://github.com/lexiforest/curl_cffi)

**wreq (formerly rnet)**
- README: "browser fingerprints such as JA3, JA4, and Akamai cannot be reliably emulated using simple fingerprint strings. Instead of parsing and emulating these string-based fingerprints, wreq provides fine-grained control over TLS and HTTP/2 extensions and settings." — [wreq-python README](https://github.com/0x676e67/rnet)
- Profiles are a Python `Profile` enum backed by the Rust `wreq` crate. `Emulation(profile, platform, http2=True, headers=True)` lets you turn off the profile's HTTP/2 settings or header preset independently. `Platform` is one of Windows, MacOS, Linux, Android or IOS, and "mainly affects platform-specific headers and user-agent". — [wreq docs: emulation](https://python.wreq.org/en/latest/api/emulation/)

**primp**
- Profiles are a Rust `Impersonate` enum (e.g. `Impersonate::ChromeV146`). In Python they are strings (`impersonate="chrome_146"`) plus `impersonate_os`. — [primp README](https://github.com/deedy5/primp); [primp-python impersonate docs](https://raw.githubusercontent.com/deedy5/primp/main/crates/primp-python/docs/impersonate.md)
- primp 2.0.3 depends on forked crates: `primp-rustls` (rustls 0.23.49 fork with an `impersonate` feature and the `aws-lc-rs` and `zlib` backends) and `primp-h2` (h2 0.4.21 fork). Optional `http3` uses quinn/h3. — [primp Cargo.toml](https://raw.githubusercontent.com/deedy5/primp/main/crates/primp/Cargo.toml)
- The fetched primp docs describe no JA3/Akamai string input or custom profile API. — [primp-python impersonate docs](https://raw.githubusercontent.com/deedy5/primp/main/crates/primp-python/docs/impersonate.md)

**bogdanfinn/tls-client and Python wrappers**
- A Go `ClientProfile` struct holds the following fields:
  - `clientHelloId` (uTLS `ClientHelloID`, converted with `ToSpec()` to a `ClientHelloSpec`)
  - HTTP/2 `settings`, `settingsOrder`, `priorities`, `headerPriority`, `pseudoHeaderOrder`, `connectionFlow` (WINDOW_UPDATE), `streamID`
  - HTTP/3 `http3Settings`, `http3SettingsOrder`, `http3PriorityParam`, `http3PseudoHeaderOrder`, `http3SendGreaseFrames`
  - Profile files are split into internal and contributed browser/custom profile files.
  — [tls-client profiles.go](https://raw.githubusercontent.com/bogdanfinn/tls-client/master/profiles/profiles.go); [profiles dir](https://github.com/bogdanfinn/tls-client/tree/master/profiles)
- tls-client is built on the Carcraftz fhttp/utls forks, which are now `bogdanfinn/fhttp` and `bogdanfinn/utls`, with refraction-networking uTLS upstream. — [tls-client README](https://github.com/bogdanfinn/tls-client)
- Python `tls-client` 2.0.0 (Florian Zager, released 2026-10-10) offers two modes:
  - **Presets:** `client_identifier=`, with an option to randomize TLS extension order.
  - **Custom mode:** `client_identifier=None` plus these fields: `ja3_string`, `h2_settings` and `h2_settings_order`, `supported_signature_algorithms`, `supported_versions` (including GREASE), `key_share_curves`, `cert_compression_algo`, `alpn_protocols`, `alps_protocols`, `pseudo_header_order`, `connection_flow`, `header_order`.
  — [PyPI tls-client](https://pypi.org/project/tls-client/)
- noble-tls 0.1.9 (2026-02-27) has all of the above plus:
  - H3 settings, settings order, pseudo-header order, and grease frames
  - `ech_candidate_payloads` and `ech_candidate_cipher_suites`
  - `key_share_curves` including `X25519MLKEM768`
  - `record_size_limit`
  - `alps_protocols`
  - It auto-downloads updated tls-client native libraries (`update_if_necessary()`).
  — [PyPI noble-tls](https://pypi.org/project/noble-tls/)
- hrequests `Session` accepts `ja3_string`, `h2_settings`, `pseudo_header_order`, `priority_frames`, `header_order`, `force_http1`. Requests go through bogdanfinn's tls-client via a Go bridge. — [hrequests README](https://github.com/daijro/hrequests)

**niquests**
- The `utls` extra (PyPI package `utls`) is a BoringSSL backend. It is selected per session with `TLSConfiguration(backend="utls")` (since 3.20.0; TLS fingerprinting since 3.19.0). Chrome is the only supported browser, and the profile is `chrome:stable`, bundled with the installed `utls` version. The fetched docs describe no custom JA3/Akamai API. — [niquests docs: fingerprints](https://niquests.readthedocs.io/markdown/guide/fingerprints.md); [niquests docs: backends](https://niquests.readthedocs.io/en/latest/guide/backends/)

### Inferences
- String formats (JA3/Akamai) cannot express everything that is now fingerprinted. Examples are GREASE in sigalgs, trust-anchor ordering, delegated credentials, record_size_limit, and QUIC transport params. That is why curl_cffi grew `extra_fp`/`perk` and why wreq avoids strings entirely. Typed structs are the more future-proof representation.

### Gaps
- I did not read wreq's Rust profile source, so I cannot list its internal struct fields. I also could not confirm whether wreq-python exposes a fully custom TLS/H2 builder in Python, as opposed to enum-only selection.
- primp's internal profile representation (data files vs code) and any custom-fingerprint API are not documented in the fetched pages.

---

## 2. Which profiles exist today, and how often are they updated?

### Takeaway
As of December 2026, the newest preset per library is:
- curl-impersonate/curl_cffi: Chrome 154 (macOS), Firefox 160, Safari 27.0.
- wreq: Chrome 154, Edge 148, Firefox 152, Safari 26.4/iOS 26.2, Opera 131, OkHttp 5.
- primp: Chrome/Edge 159, Firefox 153, Safari 26.4, Opera 142.
- bogdanfinn/tls-client: Chrome 154, Safari 27.3, Firefox 148, OkHttp4/Android 13.

Open-source curl_cffi deliberately skips versions that bring nothing new. Weekly updates are a paid tier.

### Cited Findings
**curl-impersonate 2.4.2 / curl_cffi 0.17.1**
- 0.17.1 "adds Chrome 154 on macOS with HTTP/3 fingerprints and Firefox 160 on Windows via curl-impersonate 2.4.2". The badge shows 48 preset fingerprints. — [curl_cffi README](https://github.com/lexiforest/curl_cffi)
- Full target list:
  - **Chrome:** 99, 100, 101, 104, 107, 110, 116 (Win10); 119, 120, 123, 124, 131 (macOS Sonoma); 133a, 136 (Sequoia); 142, 145, 146, 150 (Tahoe); 151 and 152 (Windows 10, plus `_macos` variants for macOS 26); 154 (macOS 26)
  - **Chrome Android:** chrome99_android, chrome131_android
  - **Edge:** 99, 101
  - **Safari:** 15.3, 15.5, 17.0, iOS 17.2, 18.0 and iOS 18.0, 18.4 and iOS 18.4, 26.0 and iOS 26.0, 26.0.1, 27.0 and iOS 27.0
  - **Firefox:** 133, 135, 144, 147 (macOS); 153, 154, 155, 160 (Windows 10)
  - **Tor:** 14.5
  - H3 fingerprints are available for chrome145/146/150/151/152/154, safari270/270_ios and firefox147. A suffix `a` means an A/B-test alternative.
  — [curl-impersonate README](https://github.com/lexiforest/curl-impersonate)
- "If you see a version, e.g. chrome135, was skipped, it's simply because there's nothing new… impersonate it with your own headers and the previous browser target." Weekly updated fingerprints are sold via impersonate.pro. — [curl_cffi README](https://github.com/lexiforest/curl_cffi)
- scrapy-impersonate 1.11.0 (2026-11-17) mirrors curl_cffi ≥0.17.0 targets, up to chrome152, firefox155, safari270. Floating `impersonate="chrome"` resolves to the Windows chrome152 profile. — [PyPI scrapy-impersonate](https://pypi.org/project/scrapy-impersonate/)
- Update lag is visible in issues:
  - "Is there any plan to update to Chrome 150.x?" (#288, closed 2026-08-21, milestone v2.1).
  - "New Fingerprint: Firefox v152 and above does not match curl-cffi v147" (#286, closed 2026-10-20).
  — [curl-impersonate issues](https://github.com/lexiforest/curl-impersonate/issues?q=is%3Aissue+fingerprint)

**wreq (rnet)**
- Profiles:
  - **Chrome:** 100–154 (with gaps)
  - **Edge:** 101, 122, 127, 131, 134–148
  - **Firefox:** 109, 117, 128, 133, 135, 136, 139, 142–152, plus FirefoxPrivate135/136 and FirefoxAndroid135
  - **Safari:** 15.3–26.4, including iOS 16.5/17.2/17.4.1/18.1.1/26/26.2 and iPad 18/26/26.2
  - **OkHttp:** 3.9, 3.11, 3.13, 3.14, 4.9, 4.10, 4.12, 5
  - **Opera:** 116–131
  — [wreq docs: emulation](https://python.wreq.org/en/latest/api/emulation/)
- README claims "100+ browser device emulation profiles". The README example uses `Emulation.Chrome154`. — [wreq-python README](https://github.com/0x676e67/rnet)

**primp**
- Profiles:
  - **Chrome:** 144–159
  - **Edge:** 144–159
  - **Firefox:** 140, 146–151, 153
  - **Safari:** 18.5, 26, 26.3, 26.4
  - **Opera:** 126–142
  - plus family aliases and `random`
  - OS options: android, ios, linux, macos, windows, random
  - Rust crate version 2.0.3.
  — [primp README](https://github.com/deedy5/primp); [primp Cargo.toml](https://raw.githubusercontent.com/deedy5/primp/main/crates/primp/Cargo.toml)

**bogdanfinn/tls-client (Go master)**
- `DefaultClientProfile = Chrome_150`. — [profiles.go](https://raw.githubusercontent.com/bogdanfinn/tls-client/master/profiles/profiles.go)
- Profiles:
  - **Chrome:** 103–112, 116_PSK, 116_PSK_PQ, 117, 120, 124, 130_PSK, 131 (+PSK), 133 (+PSK), 144, 146, 150, 152, 154 (each with PSK variants)
  - **Brave:** 146
  - **Safari:** 15.6.1, 16.0, 27.2, 27.3, iPad 15.6, iOS 15.5–26.0
  - **Firefox:** 102–135, 146_PSK, 147 (+PSK), 148
  - **Opera:** 89–91
  - **App profiles:** zalando, nike, mms, mesh, confirmed, cloudscraper
  - **OkHttp4:** Android 7–13
  — [profiles.go](https://raw.githubusercontent.com/bogdanfinn/tls-client/master/profiles/profiles.go)
- noble-tls 0.1.9 (2026-02-27) lists 76 presets topping out at CHROME_146_PSK, FIREFOX_147_PSK, and SAFARI_IOS_26_0, and it removed CHROME_141/142. It is therefore behind Go master by Dec 2026 unless the auto-update pulls newer libs. — [PyPI noble-tls](https://pypi.org/project/noble-tls/)
- noble-tls release history shows irregular releases: 0.1.5 (Apr 2025), 0.1.8 (2026-02-22), 0.1.9 (2026-02-27). — [PyPI noble-tls](https://pypi.org/project/noble-tls/)

**hrequests**
- Sessions are only `firefox` or `chrome`, with `version` randomized by default and `os` (win/mac/lin) randomized. The README's Python badge lists 3.8–3.13. — [hrequests README](https://github.com/daijro/hrequests)

**niquests**
- Single Chrome profile `chrome:stable`, tied to the installed `utls` version. — [niquests docs: fingerprints](https://niquests.readthedocs.io/markdown/guide/fingerprints.md)

### Inferences
- Coverage strategies differ:
  - primp and wreq publish one enum per browser version, often reusing identical TLS/H2 handshakes with different headers. wreq says so explicitly: TLS/H2 "are often identical across various browser models".
  - curl-impersonate only adds a target when the handshake changes.
  - A higher version count therefore does not mean more distinct handshakes.
- primp listing Chrome/Edge up to 159 while curl-impersonate lists 154 suggests primp labels newer UA versions on reused handshakes. This is unverified, because I could not see primp's diff per version.

### Gaps
- PyPI release dates and cadence for wreq, primp, curl_cffi 0.17.x, and hrequests were not retrieved.
- The exact OS each wreq/primp profile was captured on is not documented. The platform enum only changes headers/UA, according to wreq docs.
- Whether the tls-client Python wrapper 2.0.0 bundles a Go build including Chrome_154/Safari_27_3 was not verified. Its settings.py was not fetched.

---

## 3. Which layers does each profile cover?

### Takeaway
curl-impersonate/curl_cffi documents the deepest coverage. It handles TLS, HTTP/2, HTTP/3/QUIC (transport params, CID length, initial packet number), header order, redirect header order, ECH, ALPS, cert compression, delegated credentials, record_size_limit, trust anchors, and PSK. tls-client covers TLS, H2, H3 settings and grease frames, ECH, PQ key shares, and PSK profiles. wreq and primp cover TLS, H2, and headers. primp also has an optional HTTP/3 feature without a documented H3 fingerprint. niquests' utls covers the Chrome TLS handshake plus default headers.

### Cited Findings
**curl-impersonate / curl_cffi**
- Fork enhancements:
  - ECH since Chrome 119
  - zstd
  - X25519Kyber768 and X25519MLKEM key shares (Chrome 124/130)
  - extra Akamai H2 options for Safari
  - extension-order control and GREASE toggle
  - single binary for Chrome/Safari/Firefox
  - HTTP/3 and QUIC fingerprints
  - based on curl 8.23.0 since curl-impersonate 2.3.0
  — [curl-impersonate README](https://github.com/lexiforest/curl-impersonate)
- Profiles carry default headers, and those headers differ between H2 and H3 for some targets. — [curl-impersonate README](https://github.com/lexiforest/curl-impersonate)
- The docs list a separate "TLS PSK(41) Extension" page and options for ext 34 (delegated credentials) and ext 28 (record_size_limit), which Firefox needs. — [curl_cffi docs: customize](https://curl-cffi.readthedocs.io/en/latest/impersonate/customize.html)
- JA3N exists because Chrome permutes extension order per connection. curl_cffi supports `tls_permute_extensions`. — [curl_cffi docs: customize](https://curl-cffi.readthedocs.io/en/latest/impersonate/customize.html)
- Trust-anchor extension (0xca34/51764) support exists via `CURLOPT_TLS_TRUST_ANCHORS`. Chrome's order is fixed since Chrome 154, while 152/153 are randomized and specially treated. A sigalgs-GREASE option was added in Dec 2026 (#375). — [curl-impersonate issue #363](https://github.com/lexiforest/curl-impersonate/issues/363)
- WebSocket handshakes reuse the session's impersonation. — [curl_cffi README](https://github.com/lexiforest/curl_cffi)
- Session resumption: scrapy-impersonate states "TLS sessions are never resumed" (a deliberate choice, to avoid linking requests across proxies), and connections are reused per host, impersonate target, and proxy. — [PyPI scrapy-impersonate](https://pypi.org/project/scrapy-impersonate/)
- `CURLOPT_SSL_ENABLE_TICKET` exists in curl_cffi. — [curl_cffi docs](https://curl-cffi.readthedocs.io/en/latest/impersonate/customize.html)

**wreq**
- Covers TLS, HTTP/2, and request headers. Features include "Original Header" (header case and order) and "HTTPS via BoringSSL". — [wreq docs](https://python.wreq.org/en/latest/api/emulation/); [wreq-python README](https://github.com/0x676e67/rnet)
- No HTTP/3 support is listed in the Python README feature list. — [wreq-python README](https://github.com/0x676e67/rnet)

**primp**
- TLS coverage: "cipher suites, signature algorithms, named groups, extension order".
- HTTP/2 coverage: "SETTINGS order, pseudo-header order, header priority, header order, initial window sizes".
- Header coverage: UA, sec-ch-ua, Accept*, sec-fetch-*.
- Compression: gzip/br/zstd per browser.
- No ECH, ALPS, GREASE, or HTTP/3 fingerprint is mentioned.
— [primp impersonate docs](https://raw.githubusercontent.com/deedy5/primp/main/crates/primp-python/docs/impersonate.md)
- HTTP/3 is an optional cargo feature (quinn/h3), so it uses quinn's QUIC stack. — [primp Cargo.toml](https://raw.githubusercontent.com/deedy5/primp/main/crates/primp/Cargo.toml)

**tls-client family**
- Features: HTTP/1.1, 2 and 3 with Chrome-like "Happy Eyeballs" protocol racing between H2 and H3, "Accurate QUIC/HTTP/3 fingerprints", WebSocket with fingerprinting, header ordering, and certificate pinning. — [tls-client README](https://github.com/bogdanfinn/tls-client)
- Repo files include `http3_settings_order_test.go`, `ja3_trust_anchors_test.go`, and a `trust_anchors` package, so trust anchors are supported. — [tls-client repo](https://github.com/bogdanfinn/tls-client)
- Custom options for ECH payload/cipher suites, ALPS, PQ curves, and record_size_limit are exposed in noble-tls. — [PyPI noble-tls](https://pypi.org/project/noble-tls/)
- PSK profiles (e.g. `chrome_154_PSK`) represent resumed-session ClientHellos with ext 41. — [profiles.go](https://raw.githubusercontent.com/bogdanfinn/tls-client/master/profiles/profiles.go)

**niquests**
- Chrome profile "covers both the TLS handshake and the default HTTP headers". Session/request headers override them. — [niquests docs: fingerprints](https://niquests.readthedocs.io/markdown/guide/fingerprints.md)
- HTTP/3 goes through qh3 (rustls verification), not through utls. The examples set `disable_http3=True` to force BoringSSL over TCP. — [niquests docs: backends](https://niquests.readthedocs.io/en/latest/guide/backends/); [fingerprints](https://niquests.readthedocs.io/markdown/guide/fingerprints.md)
- niquests lists ECH and post-quantum among its features. — [niquests README](https://github.com/jawah/niquests)

### Inferences
- In niquests, when HTTP/3 is negotiated the QUIC ClientHello comes from qh3 and not from the Chrome utls profile. That likely creates an H2/H3 fingerprint inconsistency.
- In primp, an H3 connection would present a quinn/rustls QUIC fingerprint, since no H3 impersonation is documented.

### Gaps
- No fetched source documents primp's or wreq's handling of GREASE ECH, ALPS codepoint (old 17513 vs new 17613), cert compression, or X25519MLKEM768. These are likely present for Chrome-family profiles, but that is unverified.
- Real (non-GREASE) ECH: curl-impersonate supports `CURLOPT_ECH`. Issue #204 ("Encrypted SNI not encrypted when CURLOPT_ECH is grease") was closed 2026-02-13, but I did not read its resolution. — [issue list](https://github.com/lexiforest/curl-impersonate/issues?q=is%3Aissue+fingerprint)
- HTTP/2 PRIORITY frame / priority flag details per library were not compared.

---

## 4. Profile rotation, randomization, and UA vs TLS consistency

### Takeaway
Every major library can select profiles per session or client, and several offer built-in randomization: primp `random` and family aliases, wreq `Emulation.random()`, hrequests random version and OS, and scrapy-impersonate's RandomBrowserMiddleware. curl_cffi and the Scrapy handlers can also switch per request. hrequests decouples UA version from TLS version on purpose. curl-impersonate users have reported UA/OS mismatches.

### Cited Findings
- **curl_cffi:** `impersonate=` per request or per Session. Floating aliases are "chrome", "safari", "safari_ios" and "firefox". Async supports "proxy rotation on each request". — [curl_cffi README](https://github.com/lexiforest/curl_cffi); [PyPI scrapy-impersonate](https://pypi.org/project/scrapy-impersonate/)
- **scrapy-impersonate:** the per-request `meta["impersonate"]` and `RandomBrowserMiddleware` rotate across chrome, firefox, safari, edge, and tor by default, configurable via `IMPERSONATE_BROWSERS`. With `USER_AGENT = ""`, curl_cffi picks the UA matching the impersonated browser. — [PyPI scrapy-impersonate](https://pypi.org/project/scrapy-impersonate/)
- **primp:** family selectors pick a random version, `random` picks any browser, and `impersonate_os` defaults to `random`. — [primp impersonate docs](https://raw.githubusercontent.com/deedy5/primp/main/crates/primp-python/docs/impersonate.md)
- **wreq:** `Emulation.random()` gives "different random emulation for each client". — [wreq docs](https://python.wreq.org/en/latest/api/emulation/)
- **hrequests:** version and OS are randomized by default, with headers generated by BrowserForge. The README explicitly says the UA version may differ from the TLS browser version, claiming that "bot detection systems typically do not correlate the TLS fingerprint browser version with the browser header." This claim is unsupported and contestable. — [hrequests README](https://github.com/daijro/hrequests)
- **tls-client wrappers:** `random_tls_extension_order=True`. noble-tls adds `is_rotating_proxy` to force a new connection per request. — [PyPI tls-client](https://pypi.org/project/tls-client/); [PyPI noble-tls](https://pypi.org/project/noble-tls/)
- **Consistency bugs reported:**
  - "chrome146 impersonation on Windows reports macOS User-Agent" (#293, closed 2026-08-04).
  - curl-impersonate now ships separate Windows/macOS targets for Chrome 151/152 (`chrome151` vs `chrome151_macos`) and warns that "Headers can differ between profiles and between HTTP/2 and HTTP/3".
  — [issues](https://github.com/lexiforest/curl-impersonate/issues?q=is%3Aissue+fingerprint); [curl-impersonate README](https://github.com/lexiforest/curl-impersonate)
- **TCP/IP OS fingerprint matching:** requested as a feature in curl-impersonate (#268, open since 2026-06-02). It is not implemented, so the TCP-layer OS can contradict the profile OS. — [issues](https://github.com/lexiforest/curl-impersonate/issues?q=is%3Aissue+fingerprint)

### Inferences
- primp's and wreq's `platform`/OS parameters mostly change headers and UA (stated for wreq). If the TLS stack does not also vary per OS, picking e.g. Safari iOS + Windows yields incoherent combinations. None of the libraries documents a built-in UA-vs-TLS consistency validator.

### Gaps
- No library-level "fingerprint consistency check" feature was found in any fetched docs.

---

## 5. Underlying TLS stack and consequences

### Takeaway
BoringSSL underlies curl-impersonate/curl_cffi, wreq, and niquests' utls, which matches Chrome natively. primp now uses a patched rustls with aws-lc-rs. tls-client uses Go crypto/tls via the bogdanfinn uTLS fork. Firefox impersonation on BoringSSL requires extra patching, because real Firefox uses NSS.

### Cited Findings
- curl-impersonate compiles with BoringSSL, "Google's TLS library, which is used by Chrome and Safari". It credits @penumbra-x "for the boringssl patch on firefox". — [curl-impersonate README](https://github.com/lexiforest/curl-impersonate)
- wreq uses "HTTPS via BoringSSL", and building requires the BoringSSL build environment. — [wreq-python README](https://github.com/0x676e67/rnet)
- primp 2.0.3 uses `primp-rustls` (fork of rustls 0.23.49 with the `impersonate` feature, `aws-lc-rs` crypto, and `zlib` cert compression) plus a forked h2. — [primp Cargo.toml](https://raw.githubusercontent.com/deedy5/primp/main/crates/primp/Cargo.toml)
- tls-client is built on fhttp and uTLS. ClientHellos come from `tls.ClientHelloID.ToSpec()` in `bogdanfinn/utls`. — [tls-client README](https://github.com/bogdanfinn/tls-client); [profiles.go](https://raw.githubusercontent.com/bogdanfinn/tls-client/master/profiles/profiles.go)
- niquests backends: `ssl` (OpenSSL stdlib), `rtls` (Rustls + aws-lc-rs), `utls` (BoringSSL). These are per-session and can run concurrently. They require urllib3-future ≥2.22.900. — [niquests docs: backends](https://niquests.readthedocs.io/en/latest/guide/backends/)
- A BoringSSL limitation surfaced in #363: the bundled BoringSSL "appears to have GREASE indices only for ciphers, groups, versions and extensions". It could not GREASE signature_algorithms until a new option was added (closed via #375 on 2026-12-04). — [issue #363](https://github.com/lexiforest/curl-impersonate/issues/363)
- A concurrency bug in the patched BoringSSL: "SIGABRT in ssl_set_extension_order: non-reentrant strtok + unbounded order[idx] write crashes multi-threaded Firefox impersonation" (#278, closed 2026-07-16). — [issues](https://github.com/lexiforest/curl-impersonate/issues?q=is%3Aissue+fingerprint)

### Inferences
- Background knowledge, not verified in fetched sources: earlier primp versions (0.x, 2024–2025) were built on rquest/BoringSSL. The move to a rustls fork means Chrome-specific BoringSSL behaviors must be re-implemented in rustls, such as extension permutation and GREASE placement. That is a plausible source of subtle mismatches.
- Go uTLS-based clients also emulate the handshake in a non-browser TLS stack, so post-handshake behavior can differ from Chrome. Examples are record sizes and alert behavior.

### Gaps
- No independent benchmark comparing these stacks against tls.peet.ws, browserleaks, or scrapfly was retrieved within budget.

---

## 6. Known fidelity bugs and mismatches vs real browsers

### Takeaway
Even the most rigorous project (curl-impersonate) continuously trails browsers. Documented 2026 gaps include missing sigalgs GREASE, shuffled trust anchors, stale default headers, Safari 26.x and Firefox 152+/154+ mismatches, and HTTP/2 priority-frame problems. The maintainer has stopped checking peetprint hashes because they lack trust-anchor support.

### Cited Findings
- **#363 (opened 2026-10-25, closed 2026-12-04):** chrome152 vs real Chrome 155/156.
  - What matched: JA3n `bd4930bd9b000ee684830e44bab76fdf`, JA4 `t13d1517h2_8daaf6152771_cb7bf5808d99`, Akamai H2 `1:65536;2:0;4:6291456;6:262144|15663105|0|m,a,s,p`, ciphers, groups, key shares, ALPN, and ALPS.
  - What differed: (1) Chrome sends GREASE first in signature_algorithms, followed by `mldsa44, mldsa65, mldsa87, …`; chrome152 does not. (2) Trust anchors (51764) are fixed-order in Chrome but shuffled in chrome152, even when the order is set explicitly. (3) Headers: Chrome 156 accept includes `image/jxl`, sends no `cache-control: max-age=0` on fresh navigation, and uses a new sec-ch-ua.
  - The maintainer said they "won't be reviewing peet's hash anymore" and pointed users to fp.impersonate.pro/api/auto.
  — [issue #363](https://github.com/lexiforest/curl-impersonate/issues/363)
- **Safari:**
  - "TLS fingerprint difference observed with impersonate safari26_0 and Safari v26.3 on a Mac" (#220) and on iPhone (#221), both closed 2026-09-16.
  - Earlier Safari 26.0 mismatches: #186/#187, closed Feb 2026.
  - The original upstream lwthiker Safari fingerprints are "not correct" (upstream #215).
  — [issues](https://github.com/lexiforest/curl-impersonate/issues?q=is%3Aissue+fingerprint); [curl-impersonate README](https://github.com/lexiforest/curl-impersonate)
- **Firefox:**
  - "Firefox v152 and above does not match curl-cffi v147" (#286, closed 2026-10-20).
  - "Firefox v154 and above…" (#308, closed as duplicate 2026-09-08).
  — [issues](https://github.com/lexiforest/curl-impersonate/issues?q=is%3Aissue+fingerprint)
- **HTTP/2:** "Every other request fails, closed by server due to sending frequent HTTP2 priority frames" (#233, still open, opened 2026-03-17). — [issues](https://github.com/lexiforest/curl-impersonate/issues?q=is%3Aissue+fingerprint)
- **Options and behavior:**
  - "Fingerprint extension order is not permuted if order is set" (#306, closed 2026-09-16).
  - "--impersonate silently overrides explicit fingerprint CLI flags (--http2-settings…)" (#311, closed 2026-09-15).
  - "Single sig_hash_algs for h2 vs h3" (#229, closed Mar 2026). That led to separate `HTTP3_SIG_HASH_ALGS`.
  — [issues](https://github.com/lexiforest/curl-impersonate/issues?q=is%3Aissue+fingerprint); [customize docs](https://curl-cffi.readthedocs.io/en/latest/impersonate/customize.html)
- **Platform split:** "iOS Chrome 141's TLS & H2 fingerprints are different from Windows desktop Chrome 141" (#191, closed Feb 2026). — [issues](https://github.com/lexiforest/curl-impersonate/issues?q=is%3Aissue+fingerprint)
- **Cookie ordering:** "make cookie ordering browser-like" (#369, closed 2026-11-28). — [issues](https://github.com/lexiforest/curl-impersonate/issues?q=is%3Aissue+fingerprint)
- **ECH:** "Encrypted SNI (ESNI/ECH) not encrypted when CURLOPT_ECH is grease" (#204, closed 2026-02-13). — [issues](https://github.com/lexiforest/curl-impersonate/issues?q=is%3Aissue+fingerprint)

### Inferences
- Fingerprint test sites diverge. peet's hash lacks trust anchors, so impersonation projects are building their own checkers (fp.impersonate.pro), which could bias self-reported fidelity.
- Libraries copying curl-impersonate-style handshakes would inherit the same gaps unless they fixed them independently: wreq, primp, and tls-client had Chrome 154 profiles around the same period. This is unverified.

### Gaps
- I did not retrieve issue trackers for wreq, primp, tls-client, hrequests, or niquests utls. Comparable fidelity bugs for those projects are therefore undocumented here. In particular, no source was found for GREASE ECH payload-length mismatches.
- No third-party benchmark (scrapfly, browserleaks blog posts) was fetched.

---

## 7. Shims and wrappers, real-browser contrast, and libraries not covered

### Takeaway
Most "Scrapy/requests/httpx integrations" add no handshake logic of their own. They delegate to curl_cffi and inherit its profiles. Real-browser tools (Camoufox, Patchright) avoid handshake emulation entirely.

### Cited Findings
- curl_cffi lists these integrations: scrapy-curl-cffi (divtiply), scrapy-impersonate (jxlil), scrapy-fingerprint (tieyongjie), requests adapter `el1s7/curl-adapter`, and httpx transport `vgavro/httpx-curl-cffi`. It also announces "webuse", a scraping framework built on curl_cffi, and says "Stop using curl_cffi directly!" — [curl_cffi README](https://github.com/lexiforest/curl_cffi)
- scrapy-impersonate handles its own connection reuse and never resumes TLS sessions. It forces `allow_redirects=False` so Scrapy handles redirects, and it passes `extra_fp`, `http_version="v3"`, and raw `impersonate_curl_options` such as `HTTPHEADER_ORDER`. — [PyPI scrapy-impersonate](https://pypi.org/project/scrapy-impersonate/)
- hrequests also offers browser automation via Camoufox (Firefox, anti-detect with fingerprint rotation) and Patchright (Chrome). There the real browser engine produces the TLS and H2 handshake. — [hrequests README](https://github.com/daijro/hrequests)
- niquests notes "A browser controls TLS itself" when explaining backend choice. — [niquests docs: backends](https://niquests.readthedocs.io/en/latest/guide/backends/)

### Inferences
- Real-browser approaches (Camoufox and similar) get handshake fidelity for free, including ECH, H3, resumption, and future extensions. They trade this for CPU and memory cost and for JS-level fingerprint surfaces. Emulation libraries trade the opposite way.

### Gaps
- botasaurus: not researched within the tool budget. It is unknown whether its requests mode does its own TLS or wraps another client.
- httpx-curl-cffi and curl-adapter: no READMEs fetched. They are described only via curl_cffi's ecosystem list.
- The rnet → wreq rename date and PyPI version numbers for `wreq`/`rnet` were not retrieved.
