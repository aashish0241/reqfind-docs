# Native (Go / Rust / Node) scraping HTTP clients & TLS libraries: how multi-browser impersonation profiles are built (state as of 2026-12-27)

Scope note: all sources were fetched on 2026-12-27. GitHub release pages render dates without a year for the current year; where a year is not printed, I infer it from ordering, asset timestamps, or linked PR dates and mark it "(inferred)". enetx/surf's GitHub page returned 404 at fetch time, but pkg.go.dev serves v1.0.256 (published 2026-11-16), so notes for surf come from its pkg.go.dev README/godoc. No web-search tool was available, only direct page fetches, so some projects (node-tls-client, refraction-networking/uquic, rustls-only efforts besides impit, Cloudflare/Scrapfly blogs) are thinly covered (see Gaps).

## Q1. How is a profile defined, and can users build custom specs from captures?

### Takeaway
The Go ecosystem is built on uTLS. A profile is a `ClientHelloSpec` struct (an ordered list of `TLSExtension` objects) or a named `ClientHelloID` "parrot". Higher-level clients pair it with an HTTP/2 settings, priority and pseudo-header-order bundle, plus a header-order bundle, and optionally an HTTP/3/QUIC bundle. Rust's wreq uses typed "Emulation" enums over a BoringSSL fork (btls). Apify's impit uses patched rustls/h2 "fingerprint" structs. CycleTLS is string-driven (JA3, JA4R, Akamai H2, raw QUIC hex). uTLS can build a spec straight from captured ClientHello bytes.

### Cited Findings
**uTLS (refraction-networking/utls) — base layer for most Go clients**
- uTLS is a fork of `crypto/tls`. The handshake is still performed by crypto/tls, and uTLS "merely changes ClientHello part of it", so "there is no parroting beyond ClientHello." — [uTLS README](https://raw.githubusercontent.com/refraction-networking/utls/master/README.md)
- Profile kinds:
  - `HelloRandomized` (with ALPN/NoALPN variants)
  - `HelloGolang`
  - `HelloCustom` (empty extensions that the user fills)
  - named parrots such as `HelloChrome_Auto`, `HelloChrome_58`, `HelloChrome_155`, `HelloFirefox_Auto`, `HelloFirefox_55`
  — [uTLS README](https://raw.githubusercontent.com/refraction-networking/utls/master/README.md)
- Custom handshakes: use `HelloCustom` and add `TLSExtension`s, which "will be marshaled in order". Fake extensions can embed `*tls.GenericExtension`. You can also hand-marshal raw bytes by setting `HandshakeStateBuilt = true`. — [uTLS README](https://raw.githubusercontent.com/refraction-networking/utls/master/README.md)
- Capture to spec: `Fingerprinter.FingerprintClientHello(rawCapturedClientHelloBytes)` (full TLS record) returns a `ClientHelloSpec`, which is applied with `uConn.ApplyPreset(spec)`. `TrustAnchorsExtension` preserves trust-anchor IDs when fingerprinting a capture, and it does not change `Config.RootCAs`. — [uTLS README](https://raw.githubusercontent.com/refraction-networking/utls/master/README.md)
- Minimum Go version is Go 1.27 (master README). — [uTLS README](https://raw.githubusercontent.com/refraction-networking/utls/master/README.md)

**bogdanfinn/tls-client (Go; also a shared library and standalone API used by Python/Node wrappers)**
- Profiles are named constants (`profiles.Chrome_133`, `chrome_150`, `chrome_150_PSK`, …).
- Custom profiles come from a JA3 string via `GetSpecFactoryFromJa3String`. In v1.16.0 it gained a mandatory extra `trustAnchorsPayload` parameter, which is required "when your ja3String lists extension 51764" (0xCA34). The shared library exposes this as `customTlsClient.trustAnchorsPayload`.
- v1.16.0 added `profiles.BuildTrustAnchorsPayload`; v1.18 deprecated it in favor of a `trust_anchors` package generated from the Chrome Root Store.
— [tls-client releases](https://github.com/bogdanfinn/tls-client/releases)
- Dependency stack in v1.18.1: utls `v1.8.2-barnius` (rebased on upstream), fhttp v0.7.3, quic-go-utls `v1.0.13-utls`, websocket v1.5.9-barnius. Go 1.27+ is required. The license changed to BSD-3-Clause. — [tls-client releases](https://github.com/bogdanfinn/tls-client/releases)

**Noooste/azuretls-client (Go)**
- Profiles are Go functions that return `*tls.ClientHelloSpec` (`GetLastChromeVersion`, `GetLastFirefoxVersion`, `GetLastIosVersion`, `GetLastSafariVersion`, `GetLastChromeVersionForHTTP3`), built on forks `Noooste/utls`, `Noooste/uquic-go` and `Noooste/fhttp`. `session.Browser = azuretls.Firefox` switches the preset. Edge and Opera map to the Chrome spec. — [azuretls profiles.go](https://raw.githubusercontent.com/Noooste/azuretls-client/main/profiles.go); [azuretls README](https://github.com/Noooste/azuretls-client)
- Supports JA3/JA4 customization, HTTP/2 and HTTP/3 customization, and `OrderedHeaders`. A CFFI build exists for other languages. — [azuretls README](https://github.com/Noooste/azuretls-client)

**Danny-Dasilva/CycleTLS (Go core, Node wrapper)**
- Profiles are configured by strings, not presets:
  - `ja3`
  - `ja4r` (raw JA4: cipher, extension and sigalg lists). The README warns that a JA4 hash "is a report-only value; configuring with a JA4 hash will not change your fingerprint."
  - `http2Fingerprint` (Akamai format, e.g. Firefox `1:65536;2:0;4:131072;5:16384|12517377|0|m,p,a,s`, Chrome `1:65536;2:0;4:6291456;6:262144|15663105|0|m,a,s,p`)
  - `quicFingerprint` (hex of a captured ClientHello)
  - `ja4h`
  - `headerOrder`
  — [CycleTLS README](https://raw.githubusercontent.com/Danny-Dasilva/CycleTLS/main/README.md)
- The Node package spawns a Go subprocess. — [CycleTLS README](https://raw.githubusercontent.com/Danny-Dasilva/CycleTLS/main/README.md)
- Apify's benchmark lists CycleTLS profiles as "raw JA3", with a 133.0 MB install and "Go subprocess" backend. — [impit README benchmark](https://github.com/apify/impit)

**enetx/surf (Go)**
- Builder API: `Impersonate().Chrome()`, `.Firefox()`, `.IOS().Chrome()`, `.Android().Chrome()`, `.RandomOS()`; `JA().Chrome158()`, `JA().Firefox160()`, `JA().Firefox148()`, `JA().Safari26_3()`. "Custom JA3/JA4: Configure precise TLS fingerprints with HelloID and HelloSpec".
- Each browser has "one authoritative header declaration" containing identity values, navigation/fetch defaults, ordered fields, pseudo-header order and protocol settings.
- Built on `enetx/http` (HTTP/1 and HTTP/2), `enetx/quic-go` (HTTP/3) and a "minimal enetx/utls fork". Go 1.27+.
— [surf on pkg.go.dev, v1.0.256, 2026-11-16](https://pkg.go.dev/github.com/enetx/surf)

**imroc/req (Go)**
- Built-in methods: `SetTLSFingerprintChrome`, `SetTLSFingerprintFirefox`, `SetTLSFingerprintEdge`, `SetTLSFingerprintQQ`, `SetTLSFingerprintSafari`, `SetTLSFingerprint360`, `SetTLSFingerprintIOS`, `SetTLSFingerprintAndroid`, `SetTLSFingerprintRandomized`. `SetTLSFingerprint(utls.ClientHelloID)` selects a specific parrot, and `SetTLSHandshake` accepts a fully custom uTLS handshake function. — [req TLS fingerprint docs](https://req.cool/docs/tutorial/tls-fingerprint/)

**wreq / wreq-util (Rust)**
- Profiles are an `Emulation` enum in wreq-util, e.g. `Client::builder().emulation(Emulation::Chrome147)`, covering "Chrome, Firefox, Safari, Opera, OkHttp". — [wreq-util README](https://github.com/0x676e67/wreq-util)
- Since the 0.16 rebuild, "emulation, header order, redirects, and other behavior can be adjusted per request or through custom Tower middleware". Low-level config goes through `Http1Options`, `Http2Options` and `TlsOptions`. "The TLS backend moved to btls" (it replaced boring2 in a 6.0.0-rc build, PR #1083, released 03 Jun (inferred 2026)). — [wreq releases](https://github.com/0x676e67/wreq/releases)

**impit (Apify, Rust core with Node and Python bindings)**
- impit is "a somewhat thin wrapper around reqwest". Its "real strength" is "patched versions of rustls and other libraries": users must `[patch.crates-io]` rustls → `apify/rustls` and h2 → `apify/h2`, or "the project won't build".
- Profiles are fingerprint modules, e.g. `fingerprints::firefox_144::fingerprint()`. The Node API takes `browser: "chrome" | "firefox"`.
— [impit README](https://github.com/apify/impit)

**got-scraping / header-generator (Apify, Node)**
- header-generator produces "random realistic" header sets from options:
  - `browsers` (chrome/firefox/safari, with min/max version)
  - `browserListQuery`
  - `operatingSystems` (windows/macos/linux/android/ios)
  - `devices` (desktop/mobile)
  - `locales`
  - `httpVersion` (1 or 2)
- It excludes request-dependent headers such as Host and HTTP/2 pseudo-headers. `orderHeaders(headers, order)` sets ordering, which is "deducted from user-agent" if omitted.
— [header-generator README](https://raw.githubusercontent.com/apify/fingerprint-suite/master/packages/header-generator/README.md)
- got-scraping uses Node.js's own TLS with "3" profiles (per Apify's 2026-12-01 benchmark table). — [impit README benchmark](https://github.com/apify/impit)

### Inferences
- There are three generations of profile definition:
  1. String fingerprints (JA3, Akamai). These are lossy: they cannot express GREASE placement, key-share contents, ECH payload lengths or extension shuffling.
  2. Structured specs, i.e. uTLS `ClientHelloSpec` plus separate H2/H3 settings structs.
  3. Whole-browser "emulation" objects that also own header/HPACK/QPACK policy. wreq-util, surf and tls-client profiles are examples.
- CycleTLS's string-first design is the most "capture-to-config" friendly. It is also the least faithful for modern Chrome, because JA3/JA4R cannot carry key-share data, ECH lengths or trust-anchor payloads. tls-client had to add a separate `trustAnchorsPayload` parameter for exactly that reason.

### Gaps
- I could not fetch wreq's `TlsOptions` or the per-field emulation-trait docs (the docs.rs URL I tried returned 404). The exact struct shape of a wreq emulation (e.g. extension permutation and key-share fields) is not documented here.
- I did not verify whether CycleTLS's `quicFingerprint` replays the captured bytes verbatim or parses them into a uQUIC spec.

## Q2. Which browser/app profiles and versions exist now, and how quickly are new releases added? Mobile coverage?

### Takeaway
As of late 2026 the newest desktop profiles differ widely by library:

| Library | Newest Chrome | Newest Firefox | Newest Safari / other |
|---|---|---|---|
| surf | 158 | 160 | Safari 26.3 template |
| uTLS master | `HelloChrome_155` | — | — |
| tls-client v1.18.1 (2026-11-11) | 154 | 148 | Safari 27.2 desktop, Safari iOS 26.0 |
| wreq-util 0.2.x | 149 (released) | 151 (152 unreleased) | Safari 26.x, Opera 131, OkHttp |
| azuretls `profiles.go` | 133 (comment) | 138 (comment) | — |

Mobile-app coverage is thin. wreq-util has OkHttp, uTLS/req have iOS/Android ClientHellos, and surf/tls-client have iOS Safari/Chrome-iOS. None of the sources showed an explicit iOS URLSession/CFNetwork app profile.

### Cited Findings
**uTLS**
- Master README: `HelloChrome_Auto` "currently selects `HelloChrome_155`", which "parrots a fresh Chrome 155.0.8059.40 connection on macOS". It includes GREASE, ML-DSA signature schemes and "the 28 trust anchor IDs observed in a fresh Chrome capture". — [uTLS README](https://raw.githubusercontent.com/refraction-networking/utls/master/README.md)
- Tagged releases lag far behind master:

  | Version | Date | Fingerprint changes |
  |---|---|---|
  | v1.6.5 | 02 May 2024 | Firefox 120 parrot updated "to a more popular version" |
  | v1.7.0 | 20 Apr 2025 | Chrome 131 parrot + ML-KEM (#322) |
  | v1.8.0 | 22 Jul (inferred 2025) | Chrome 133 spec (#333), Edge 106 fix, more up-to-date randomized spec |
  | v1.8.1 | 14 Oct (inferred 2025) | bug fixes (see Q5) |
  | v1.8.2 | 13 Jan (inferred 2026) | "Latest"; Chrome 120 padding fix |

  — [uTLS releases](https://github.com/refraction-networking/utls/releases); the v1.7.0 date is confirmed by [PR #331 merge date Apr 20, 2025](https://github.com/refraction-networking/utls/pull/331)
- The README's compatibility table still lists only old parrots (Chrome 62–83, Firefox 56/65, iOS 11.1/12.1), and the README notes it "could be obsolete". — [uTLS README](https://raw.githubusercontent.com/refraction-networking/utls/master/README.md)

**tls-client (bogdanfinn)**

| Version | Date | Profiles added / default change |
|---|---|---|
| v1.13.1 | 10 Jan (inferred 2026) | chrome_133 PSK fix |
| v1.14.0 | 04 Feb (inferred 2026) | Firefox 146/147, Safari iOS 26.0, Chrome 146 + 146 PSK |
| v1.15.0 | 05 Jun 2026 (inferred) | Firefox 148 (148 PSK added then removed "since it is not working"), Brave 146; default → Chrome 146 |
| v1.16.0 | 02 Sep 2026 (inferred) | Chrome 150/150 PSK, Chrome 152/152 PSK; default → Chrome 150 |
| v1.18.1 | 11 Nov 2026 (assets timestamped 2026-11-11) | Chrome 154 + 154 PSK "with sorted trust anchors like real Chrome 154+", Safari 27.2 desktop |

— [tls-client releases](https://github.com/bogdanfinn/tls-client/releases)
- Apify's benchmark counts 83 tls-client profiles, 75 rnet (a Python wrapper of wreq), 47 curl_cffi and 21 impit (measured 2026-12-01). — [impit README](https://github.com/apify/impit)

**wreq-util**

| Version | Date | Profiles |
|---|---|---|
| 3.0.0-rc.12 | 2026-06-03 | Chrome/Edge 146–148, Opera 120–131, Firefox 148–151, Safari 26.2/26.4 |
| 3.0.0-rc.13 | 2026-06-19 | Chrome 149 |
| 0.2.0 (version reset) | 2026-08-22 | — |
| 0.2.1 | 2026-11-10 | — |
| Unreleased | — | Firefox 152 |

— [wreq-util CHANGELOG](https://raw.githubusercontent.com/0x676e67/wreq-util/main/CHANGELOG.md)
- The README mentions Chrome 150+ and 152+ behaviour, so profiles past 149 exist on main. — [wreq-util README](https://github.com/0x676e67/wreq-util)
- wreq itself: 0.16.0 (stable, 2026-08-22; replaces the 6.0.0-rc line, MSRV 1.98), latest 0.16.5 (25 Nov 2026). — [wreq releases](https://github.com/0x676e67/wreq/releases)

**surf**
- Chrome v158 (desktop/Android), Chrome v158 (iOS branding over a "separate captured WebKit TLS/HTTP2 shape"), and Firefox v160 desktop. "Android and iOS keep their existing 148 placeholders until verified mobile captures are available." "The public Chrome version-specific API exposes 158 only" (one current profile per platform). — [surf pkg.go.dev](https://pkg.go.dev/github.com/enetx/surf)

**azuretls**
- `profiles.go` comments still say "Current Chrome version : 133" and Firefox "version 138". HTTP/3 presets exist only for Chrome/Edge/Opera; other browsers `panic("browser for HTTP/3 ... is not yet implemented")`. — [azuretls profiles.go](https://raw.githubusercontent.com/Noooste/azuretls-client/main/profiles.go)

**impit**
- 21 profiles. The README example uses `firefox_144`. — [impit README](https://github.com/apify/impit)

**req**
- iOS and Android are offered as generic utls fingerprints; QQ and 360 browsers are covered. — [req docs](https://req.cool/docs/tutorial/tls-fingerprint/)

**header-generator**
- Supports `android`/`ios` OS and `mobile` device header sets, but only for chrome/firefox/safari browser families. — [header-generator README](https://raw.githubusercontent.com/apify/fingerprint-suite/master/packages/header-generator/README.md)

### Inferences
- Cadence: tls-client and wreq-util ship new Chrome majors in batches every few months, typically 0–2 majors behind. Batches visible in the releases: 146 in Feb, 150/152 in Sep, 154 in Nov 2026. surf (single current profile, source-audited) was furthest ahead at 158 in Nov 2026. azuretls looks stale (Chrome 133 last ~early 2025). uTLS tagged releases are about a year behind master.
- Community PRs drive most profile additions in tls-client (contributors such as nihiloid and reverseSHA256 add profiles). Freshness depends on volunteers.
- Mobile apps are a real gap. OkHttp is the only explicit Android-app stack I found (wreq-util). No library documented a CFNetwork/URLSession app profile distinct from Safari.

### Gaps
- I found no authoritative list of current tls-client profile names beyond what the release notes mention (the 83 count comes from Apify's benchmark).
- I found no list of impit's 21 profiles.
- I did not check the current Chrome stable version against these numbers.
- I did not confirm whether wreq-util has an iOS-app/CFNetwork emulation.

## Q3. Layer coverage (TLS extensions, PQ, ECH, ALPS, trust anchors, H2, headers, H3/QUIC, resumption)

### Takeaway
Most mature Go clients now cover these TLS features:
- Chrome extension shuffle, GREASE, X25519MLKEM768 key share
- GREASE ECH, ALPS new codepoint (17613), brotli cert compression
- Firefox record_size_limit (0x4001)
- trust_anchors 0xCA34 (in tls-client, wreq-util, uTLS master and surf from late 2026)

HTTP/2 SETTINGS, window, priority and pseudo-header order, plus ordered headers, are standard features.

HTTP/3 is the weak layer:
- tls-client: only 5 profiles carry real H3 SETTINGS.
- azuretls: H3 presets for Chrome only.
- surf: the only library found with fine-grained QUIC Initial-layout controls (ClientHello scrambling, random Initial splits, PINGs; i.e. Chrome-style "chaos protection").

Real ECH in upstream uTLS encrypts a Go-stdlib-generated inner ClientHello, not the spec's. surf's fork adds browser-specific inner policies.

### Cited Findings
**TLS ClientHello features (azuretls `profiles.go` as a concrete uTLS example)**
- Chrome spec:
  - extensions wrapped in `tls.ShuffleChromeTLSExtensions(...)`
  - `UtlsGREASEExtension` at start and end
  - key shares `{GREASE, X25519MLKEM768, X25519}`
  - `ApplicationSettingsExtensionNew` (ALPS new codepoint) for h2
  - `UtlsCompressCertExtension{Brotli}`
  - `GREASEEncryptedClientHelloExtension` with HKDF-SHA256/AES-128-GCM and `CandidatePayloadLens {128,160,192,224}`
  - `UtlsPaddingExtension{BoringPaddingStyle}`
- Firefox spec:
  - `FakeRecordSizeLimitExtension{Limit: 0x4001}`
  - `DelegatedCredentialsExtension`
  - cert compression {zlib, brotli, zstd}
  - key shares {X25519MLKEM768, X25519, P256}
  - GREASE ECH with three AEADs and payload lens {128, 223}
  - no extension shuffle (fixed order)
- iOS/Safari specs: no PQ key share, zlib cert compression, fixed order.
— [azuretls profiles.go](https://raw.githubusercontent.com/Noooste/azuretls-client/main/profiles.go)

**Post-quantum key shares (uTLS)**
- v1.7.0 added ML-KEM (#322). v1.7.3 "generate different ecdhe key for pq key" (#343), titled "Fix PQ fingerprint". v1.8.0 exported `Mlkem`/`MlkemEcdhe` in `KeySharePrivateKeys` (#358) and removed the dependency on Cloudflare circl (#352). — [uTLS releases](https://github.com/refraction-networking/utls/releases)

**ML-DSA signature algorithms, sigalg GREASE, trust_anchors**
- wreq-util: "Chrome 150 and newer advertise ML-DSA signature algorithms. Chrome 152 and newer also enable signature algorithm GREASE and send an empty trust_anchors extension by default." The `emulation-chromium-pki` feature sends "Chromium's Trust Anchor IDs" and enables a matching Chromium root store, with the caveat that "the bundled roots do not provide Chromium's complete certificate verification policy." — [wreq-util README](https://github.com/0x676e67/wreq-util)
- wreq-util unreleased: "randomize Chrome 152/153 Trust Anchor ID order per native configuration and retain raw-byte sorted order for Chrome 154". — [wreq-util CHANGELOG](https://raw.githubusercontent.com/0x676e67/wreq-util/main/CHANGELOG.md)
- tls-client:
  - v1.16.0 accepts sigalgs `MLDSA44/65/87` and `GREASE` in custom specs and adds ML-DSA verification.
  - v1.18.1 makes chrome_150/150_PSK send trust_anchors, matching "real Chrome 150 (JA4 t13d1517h2_8daaf6152771_cb7bf5808d99)". chrome_150 is the default, so "the default fingerprint changes".
  - Chrome 154 profiles use "sorted trust anchors".
  — [tls-client releases](https://github.com/bogdanfinn/tls-client/releases)
- uTLS master `HelloChrome_155` includes GREASE, ML-DSA and 28 trust anchor IDs. — [uTLS README](https://raw.githubusercontent.com/refraction-networking/utls/master/README.md)
- surf: "Chrome presets supply candidates for advertised Trust Anchor IDs" via `CertificateIntermediates`. — [surf pkg.go.dev](https://pkg.go.dev/github.com/enetx/surf)

**ECH (GREASE vs real; whose inner ClientHello)**
- uTLS PR #331 (merged 2025-04-20, shipped in v1.7.0) enables real ECH when the spec contains an extension implementing `EncryptedClientHelloExtension` (e.g. the GREASE ECH extension used by all browser parrots) and `EncryptedClientHelloConfigList` is set in the config. "When ECH is enabled, we generate another ClientHello as the ClientHelloInner using the standard library's handshake marshaling functions and encode it in our ClientHelloOuter." Outer extensions referenced from the inner hello take the uTLS-generated outer values, reordered per the outer spec. — [uTLS PR #331](https://github.com/refraction-networking/utls/pull/331)
  - So upstream uTLS's real-ECH inner hello is Go's default, not the browser spec.
- uTLS v1.7.2 "prevent copying outer server name in inner" (#341). — [uTLS releases](https://github.com/refraction-networking/utls/releases)
- surf: "Chrome 158 and Firefox 160 provide real-ECH inner ClientHello policies from their browser profile packages. The minimal enetx/utls fork preserves their cipher order and complete shared extension payloads, including fields unknown to Go." Custom templates can pass `utls.ECHClientHelloInnerFunc` via `JA().ECHClientHelloInner` or `QUICSettings().ECHClientHelloInner`. "Rejected ECH is not retried without ECH." ECH configs come from HTTPS DNS records. "Real ECH supports TLS 1.3 session resumption on TCP and QUIC." — [surf pkg.go.dev](https://pkg.go.dev/github.com/enetx/surf)

**HTTP/2**
- CycleTLS takes the Akamai string (`SETTINGS | WINDOW_UPDATE | PRIORITY frames | pseudo-header order`), e.g. `1:65536;4:131072;5:16384|12517377|3:0:0:201,5:0:0:101,...|m,p,a,s`, which includes Firefox-style PRIORITY frames. — [CycleTLS README](https://raw.githubusercontent.com/Danny-Dasilva/CycleTLS/main/README.md)
- surf HTTP/2 settings builder exposes `PriorityFrames`, `PriorityParam`, `HeaderPriority`, `InitialWindowSize`, `InitialStreamID`, `ChainStreamDependencies`, and HPACK policy controls. Per-browser HPACK differences: Chrome indexes Authorization while Firefox never indexes it; Firefox always uses Huffman. — [surf pkg.go.dev](https://pkg.go.dev/github.com/enetx/surf)
- tls-client v1.16.0: the HPACK encoder honors the peer's `SETTINGS_HEADER_TABLE_SIZE` (capped at 4096), and fixed "Header order ... corrupted by a pooled sorter". v1.15.0 re-added `WithInitialStreamID`. v1.18.1 handles HTTP/2 connections "when its first stream ID is not 1". — [tls-client releases](https://github.com/bogdanfinn/tls-client/releases)
- wreq-util rc.12 "fix HTTP2 configuration for OkHttp" (#94) and "fix chrome grease value and brand order" (#91). 0.2.0 "correct header order and add missing headers in emulation profiles" (#104). rc.14 fixed the Chrome Accept `q` value. Unreleased: Firefox 147+ `Accept-Language` q=0.9. — [wreq-util CHANGELOG](https://raw.githubusercontent.com/0x676e67/wreq-util/main/CHANGELOG.md)

**Header order and Client Hints**
- surf auto-negotiates Accept-CH / Critical-CH per origin, plus ALPS-delivered hints. Fetch vs Navigation request contexts change Accept, Sec-Fetch-* and Priority defaults. Headers are protocol-specific (HTTP/1.1 vs 2 vs 3). — [surf pkg.go.dev](https://pkg.go.dev/github.com/enetx/surf)
- tls-client v1.18.1: CONNECT headers follow `http.HeaderOrderKey`; Content-Length, Transfer-Encoding and Trailer keep the caller's spelling; default Accept-Encoding is now `gzip, deflate, br, zstd`. v1.16.0: `Header-Order:` is honored over HTTP/3. — [tls-client releases](https://github.com/bogdanfinn/tls-client/releases)

**HTTP/3 / QUIC**
- tls-client:
  - HTTP/3 arrived in v1.11.0 (18 Jul, inferred 2025, by Dharmey747).
  - v1.11.2 switched to the `bogdanfinn/quic-go-utls` fork.
  - v1.13.1 added Chrome-style "happy eyeballs" protocol racing (`WithProtocolRacing()`).
  - v1.14.0 added "HTTP/3 fingerprinting for Chrome 144 and Firefox 147".
  - v1.16.0 added HTTP/3 via SOCKS5 UDP ASSOCIATE and rejects racing with non-SOCKS5 proxies, because the H3 leg "went out directly and leaked your real IP".
  - Known issue (v1.18.1): only chrome_144, chrome_144_PSK, firefox_147, firefox_147_PSK and firefox_148 carry their own HTTP/3 settings. "Every other profile sends a minimal SETTINGS frame that does not match the browser it imitates, and its two settings go out in random order per connection."
  — [tls-client releases](https://github.com/bogdanfinn/tls-client/releases)
- azuretls Chrome H3 spec:
  - TLS 1.3-only ClientHello, shuffled Chrome extensions
  - `quic.ShuffleQUICTransportParameters` ("Order of QTPs are always shuffled")
  - transport parameters such as `initial_max_streams_uni 103`, `max_idle_timeout 30000`, `initial_max_data 15728640`
  - version_information with GREASE version
  - fake `google_quic_version 0x4752` and `google_connection_options 0x3128 = "B2ON"`
  - `VariableLengthGREASEQTP`, `max_udp_payload_size 1472`
  - ALPS for h3, GREASE ECH
  — [azuretls profiles.go](https://raw.githubusercontent.com/Noooste/azuretls-client/main/profiles.go)
- surf QUIC controls:
  - `InitialCryptoLayout` "chooses ordered ranges of the first ClientHello for each Initial packet from its SNI/ECH positions … and live packet budget"
  - `ResetInitialPacketProtection` "clears random Initial splits, PINGs and prefix sizing"
  - a `DisableClientHelloScrambling` option
  - Initial packet size and padding, Initial packet number, DCID length
  - Chrome vs Firefox ACK scheduling
  - QPACK policies, HTTP/3 GREASE frames, PRIORITY_UPDATE
  - Sources are "pinned to Chrome 158's QUICHE revision and Firefox 160.0", with the caveat that these "do not establish complete packet timing, loss recovery or browser workload equivalence".
  — [surf pkg.go.dev](https://pkg.go.dev/github.com/enetx/surf)
- impit: HTTP/3 is behind the `http3` feature and requires `--cfg reqwest_unstable`. — [impit README](https://github.com/apify/impit)
- CycleTLS: `forceHTTP3` and `quicFingerprint`. — [CycleTLS README](https://raw.githubusercontent.com/Danny-Dasilva/CycleTLS/main/README.md)

**Session resumption / PSK**
- uTLS:
  - v1.6.6 "QUIC must not send non-empty session ID by RFC".
  - v1.6.7 "Allow BuildHandshakeState to inspect ClientHello before setting SessionTicket/PSK" (#301).
  - v1.7.0 "Fixes session ticket / PSK not set" (#302).
  - Fake session tickets are supported via `SetSessionState`; real reuse needs a shared `SetSessionCache`.
  — [uTLS releases](https://github.com/refraction-networking/utls/releases); [uTLS README](https://raw.githubusercontent.com/refraction-networking/utls/master/README.md)
- tls-client ships separate `_PSK` profiles (e.g. chrome_154_PSK). v1.13.1 "fixed correct usage of PSK (41) extension in chrome_133". v1.16.0 added `WithDisableSessionTickets`. — [tls-client releases](https://github.com/bogdanfinn/tls-client/releases)
- surf: `Session()` enables resumption. "Chrome desktop and Android add PSK on a new TLS 1.3 connection with a cached ticket"; the "verified iOS profile keeps full handshakes even with Session()". — [surf pkg.go.dev](https://pkg.go.dev/github.com/enetx/surf)
- wreq 0.16.0 added "a pluggable session cache" and certificate compression. — [wreq releases](https://github.com/0x676e67/wreq/releases)

### Inferences
- Answer to the ECH question: upstream uTLS real ECH (since v1.7.0) encrypts a Go-stdlib-marshaled inner ClientHello. A real-ECH connection therefore has a browser-like outer hello but a Go-like inner hello, which a client-facing server (e.g. Cloudflare) can see after decryption. surf's fork is the only source found that explicitly supplies browser-specific inner hellos.
- Chrome's QUIC "chaos protection" (ClientHello scrambling across CRYPTO frames, random PINGs/padding in Initials) is explicitly modeled only in surf. azuretls and tls-client document shuffled TLS extensions and QUIC transport parameters, not Initial-packet layout.

### Gaps
- I could not confirm whether upstream uTLS master has adopted an `ECHClientHelloInner` API like surf's fork.
- I did not verify old ALPS codepoint (17513) support per library. azuretls uses the "New" (17613) type for Chrome 133.
- I did not obtain the refraction-networking/uquic and bogdanfinn/quic-go-utls docs (the uquic README fetched was the generic quic-go README), so their Initial-packet/QUIC spec APIs are undocumented here.
- No source found on wreq's HTTP/3 support.

## Q4. Profile rotation, multiple profiles per client, randomization and cross-layer consistency

### Takeaway
Rotation mechanisms exist at several levels: uTLS's `Roller` and `HelloRandomized`, wreq-util's `Emulation::weighted_random`, surf's `RandomOS()`, wreq per-request emulation via Tower extensions, and header-generator's random header synthesis. Layer consistency is achieved by bundling TLS, H2, H3 and headers into one profile object (tls-client, wreq-util, surf). It breaks in string-based clients and where H3 data is missing (tls-client's non-H3 profiles send minimal, randomly ordered H3 SETTINGS).

### Cited Findings
- uTLS:
  - "It is highly recommended to use multiple fingeprints, including randomized ones"
  - `utls.Roller` cycles HelloIDs "until a working/unblocked one is found" and then reuses it
  - `HelloRandomized` randomizes ciphers and extensions; the README recommends reusing a working randomized ID rather than "constantly changing fingerprints"
  - v1.8.0 "Add entropy in generateRandomizedSpec()" (#354)
  — [uTLS README](https://raw.githubusercontent.com/refraction-networking/utls/master/README.md); [uTLS releases](https://github.com/refraction-networking/utls/releases)
- wreq-util rc.13 (2026-06-19) added `Emulation::weighted_random` "for traffic-weighted profile selection" (#97). wreq 0.16 lets emulation be set per request through request extensions/Tower middleware. — [wreq-util CHANGELOG](https://raw.githubusercontent.com/0x676e67/wreq-util/main/CHANGELOG.md); [wreq releases](https://github.com/0x676e67/wreq/releases)
- surf: `RandomOS()` "Randomly selects Windows, macOS, Linux, Android, or iOS". Defaults "describe the selected profile, independent of the Go host OS". Fallback from H3 to H2/H1.1 "retains the configured TCP TLS fingerprint and protocol-specific header defaults". "Each platform keeps one current profile and its own golden reference." — [surf pkg.go.dev](https://pkg.go.dev/github.com/enetx/surf)
- req: `SetTLSFingerprintRandomized`. — [req docs](https://req.cool/docs/tutorial/tls-fingerprint/)
- header-generator: each `getHeaders` call returns a fresh random but realistic set constrained by browser, OS, device and locale; ordering is derived from the UA. — [header-generator README](https://raw.githubusercontent.com/apify/fingerprint-suite/master/packages/header-generator/README.md)
- tls-client consistency issues: non-H3-profile clients send a minimal H3 SETTINGS frame whose "two settings go out in random order per connection". v1.15.0 stopped sending `SETTINGS_MAX_FIELD_SECTION_SIZE` for Firefox profiles; v1.16.0 regressed this for other profiles and v1.18.1 fixed it. — [tls-client releases](https://github.com/bogdanfinn/tls-client/releases)
- CycleTLS lets users mix any JA3/JA4R with any `http2Fingerprint` and UA. Its README example pairs a Chrome JA4R with a Firefox H2 fingerprint and Firefox UA ("Complete Chrome browser fingerprint with JA4R" alongside Firefox H2/UA values). — [CycleTLS README](https://raw.githubusercontent.com/Danny-Dasilva/CycleTLS/main/README.md)
- azuretls Edge and Opera reuse the Chrome ClientHello. — [azuretls profiles.go](https://raw.githubusercontent.com/Noooste/azuretls-client/main/profiles.go)

### Inferences
- Per-connection randomization that browsers really do (Chrome extension order, GREASE values, QUIC transport-parameter order, trust-anchor order for Chrome 152/153) is distinct from cross-profile rotation. Libraries now model the former inside a single profile, e.g. wreq-util's unreleased trust-anchor-order randomization and azuretls's `ShuffleQUICTransportParameters`.
- String-config clients (CycleTLS) put consistency entirely on the user. Their own docs show an inconsistent pairing.

### Gaps
- Whether tls-client or azuretls provide built-in multi-profile rotation per session was not found in the fetched material.

## Q5. Known fidelity gaps and bugs from issues, PRs and release notes

### Takeaway
Recent release notes show a steady stream of fingerprint-fidelity fixes:
- uTLS: Chrome GREASE-ECH cipher, Chrome 120 padding, PQ key share.
- tls-client: trust_anchors missing in Chrome 150, H3 SETTINGS mismatches, PSK extension misuse, header-order corruption.
- wreq-util: header order, Accept q-values, Firefox cipher lists, OkHttp H2.

The structural gaps: uTLS does not parrot beyond the ClientHello; real-ECH inner hellos are Go-default; HTTP/3 fidelity is partial; mobile-app profiles are mostly missing.

### Cited Findings
**uTLS**
- v1.8.1 (14 Oct, inferred 2025): "users of Chrome>=120 parrots should update ASAP". Fix: "use AES in GREASE ECH for Chrome fingerprint" (#375).
- v1.8.2 (13 Jan, inferred 2026, "Latest"): "Fixes a fingerprint mismatch on the Chrome 120 fingerprint … add missing padding extension" (#381).
- v1.8.0 fixed the Edge 106 spec.
- The repo shows 46 open issues and 38 open PRs at fetch time.
— [uTLS releases](https://github.com/refraction-networking/utls/releases)
- uTLS self-described limits: parroting "could be imperfect, and there is no parroting beyond ClientHello"; parrots may offer ciphers/extensions crypto/tls doesn't support. — [uTLS README](https://raw.githubusercontent.com/refraction-networking/utls/master/README.md)

**tls-client**
- Known issues in v1.16.0 and v1.18.1:
  - H3 SETTINGS mismatch for all but 5 profiles.
  - "Both racing legs share one *http.Request, which is a data race on the header map … can crash the process."
- Earlier fixes: Firefox 148 PSK removed as "not working" (v1.15.0); chrome_133 PSK (41) extension fixed (v1.13.1).
- v1.18.1 notes: before the fix, "every one of them leaked a UDP socket" for sessionless shared-library requests using HTTP/3.
— [tls-client releases](https://github.com/bogdanfinn/tls-client/releases)

**wreq-util**
- Fix list: "Fix Firefox 150 and 151 cipher suite lists"; Firefox 147+ Accept-Language q=0.9; Chrome Accept `q` (rc.14); "fix chrome grease value and brand order" (rc.12); OkHttp HTTP/2 config (rc.12); header order and missing headers (0.2.0). — [wreq-util CHANGELOG](https://raw.githubusercontent.com/0x676e67/wreq-util/main/CHANGELOG.md)
- The PKI caveat: bundled roots lack Chromium's full verification policy. — [wreq-util README](https://github.com/0x676e67/wreq-util)

**surf (self-documented limits)**
- H2/H3 header tests "are local wire regressions, not native multiplexed-browser captures".
- Mobile Firefox and Chrome-iOS are placeholders.
- QPACK audits do "not establish complete packet timing, loss recovery or browser workload equivalence".
— [surf pkg.go.dev](https://pkg.go.dev/github.com/enetx/surf)

**impit**
- Requires patched rustls/h2 forks via `[patch.crates-io]`; HTTP/3 depends on reqwest's unstable cfg. — [impit README](https://github.com/apify/impit)

**Performance (Apify benchmark, 2026-12-01, 2000 sequential requests over warm HTTP/2)**

| Language | Client | Backend | req/s |
|---|---|---|---|
| Python | primp | Rust | 3927 |
| Python | rnet | Rust | 3806 |
| Python | impit | Rust | 3376 |
| Python | curl_cffi | libcurl | 2665 |
| Python | tls-client | Go | 2250 |
| Node | impit | Rust | 2162 |
| Node | got-scraping | Node.js TLS | 1719 |
| Node | cycletls | Go subprocess | 397 |

This benchmark is from a vendor (Apify, impit's author), so treat it with some caution. — [impit README](https://github.com/apify/impit)

### Inferences
- Many fidelity bugs are only caught after the fact by users comparing against tls.peet.ws or JA4 databases. The uTLS Chrome 120 padding bug was found by a Telegram user. That suggests no project has automated diffing against fresh browser captures, except surf, which claims golden references and source audits, and uTLS master's Chrome 155 capture test data.
- The trust_anchors (0xCA34) rollout in Chrome (empty in 152, IDs and ordering changes by 154) caused coordinated updates across uTLS master, tls-client and wreq-util in Sep–Nov 2026. It is a current fingerprinting differentiator: out-of-date profiles are detectable.

### Gaps
- I did not read individual GitHub issues, only release notes and changelogs. Open-issue contents for uTLS (46), azuretls (26), impit (12) and wreq (15) were not reviewed.
- node-tls-client: the README fetch failed (404 at the guessed path `Sahil1337/node-tls-client`). Its architecture is not covered beyond being a Node wrapper (believed to wrap bogdanfinn's shared library; unverified).
- rustls-based impersonation beyond impit's `apify/rustls` fork: no additional sources found.
- Cloudflare, Scrapfly and Apify blog analyses of JA4/QUIC fingerprinting were not fetched.
