# ClientHello: real browsers vs curl_cffi, tls-client, rnet, primp

Measured 2026-12-20 with `tools/hello_capture.py`: every client connects to a local socket,
the raw ClientHello bytes are recorded and decoded field by field (more than echo services
show: record version, session id, key-share sizes, GREASE positions, padding, the GREASE ECH
payload, ALPS bytes, total size). 6–20 fresh connections per client; fields that change per
connection are compared as the *set* of values seen. Extension order is not compared
directly: Chrome shuffles it, and every Chrome emulation below shuffles too.

References (kept in `tests/data/hello_real_*.json`):

| Reference | How |
|---|---|
| Chromium 145.0.7632.6 (Linux) | Playwright build. Same BoringSSL net stack as Chrome |
| Firefox 146.0.1 (Linux) | Playwright build. Gecko + NSS. Only the first hello per visit is kept: after a cut handshake Firefox retries with a reduced hello (no post-quantum key share, no cert compression) |
| Safari | **none available** on Linux; Safari rows only compare the engines with each other |

Engines: curl_cffi 0.16.0 (libcurl 8.21.0-IMPERSONATE, BoringSSL), tls-client 2.0.0 (Go,
uTLS), rnet 2.4.2 and primp 2.0.2 (Rust wreq/rquest, BoringSSL).

Since then reqfind has its own library (`docs/hello-engine.md`): hello specs generated from
the captures below are byte-identical to the real browsers on every field, Firefox's GREASE
ECH included.

## Chrome

| Client / profile | vs real Chromium 145 |
|---|---|
| reqfind hello `chrome145` | **identical** |
| curl_cffi `chrome145`, `chrome146` | **identical** (all fields, incl. GREASE ECH lengths 144/176/208/240, record lengths) |
| rnet `Chrome137` | **identical** |
| tls-client `chrome_146`, `chrome_146_PSK` | extra extension **51764 (0xCA34, 2 bytes)** that Chromium 145 does not send |
| tls-client `chrome_152` | same extra 51764, plus **GREASE + 0x0904/0x0905/0x0906 (ML-DSA) in signature_algorithms** |
| primp `chrome_145`, `chrome_146` | **ALPS value is malformed**: `03 c9 bb 32` instead of `02 68 32` ("h2"); **GREASE ECH payload length is any value 146–240**, Chrome only uses 144/176/208/240 |

Unverified: 51764 and the ML-DSA signature algorithms may belong to Chrome ≥ 146/152. They
are absent from curl_cffi's `chrome146` too. A real Chrome 146+ capture decides it.

## Firefox

| Client / profile | vs real Firefox 146 |
|---|---|
| reqfind hello `firefox146` | **identical**, GREASE ECH and the 1898-byte size included |
| curl_cffi `firefox147` | **GREASE ECH only**: Chrome-style payload lengths 144/176/208/240 and AES-128-GCM only. Real Firefox: payload length always **239**, AEAD randomly **AES-128-GCM or ChaCha20-Poly1305** |
| rnet `Firefox139` | GREASE ECH: lengths 144–240 (Chrome-style), AEAD AES-128 or ChaCha |
| primp `firefox_146`, `firefox_147` | GREASE ECH: arbitrary lengths 147–239, AES-128 only |
| tls-client `firefox_147` | GREASE ECH lengths 144 / 239 and AES-256-GCM (Firefox never offers it); **signature_algorithms misses `ecdsa_sha1` (0x0203)**; **delegated_credentials misses `ecdsa_sha1`** |
| tls-client `firefox_148` | GREASE ECH as above; **19 ciphers** (adds DHE 0x0033, 0x0039; Firefox 146 has 17) |

The GREASE ECH difference is visible in the total ClientHello size too: real Firefox is a
constant 1898 bytes (this SNI); curl_cffi varies 1803–1899, primp 1804–1896.

No engine reproduces Firefox's GREASE ECH. In curl-impersonate and wreq it is hard-coded in
BoringSSL (`ssl_grease_ech` payload lengths); in uTLS it is configurable
(`GREASEEncryptedClientHelloExtension{CandidateCipherSuites, CandidatePayloadLens}`) but
tls-client's identifiers and its JSON custom profile do not set Firefox's values.

## Safari (engines only, no reference)

| Field | curl `safari2601` | curl `safari260_ios` | tls `safari_ios_26_0` | primp `safari_26` | rnet `SafariIos18_1_1` |
|---|---|---|---|---|---|
| GREASE (ciphers, groups, versions, 2 extensions) | yes | yes | yes | **no** | yes |
| X25519MLKEM768 key share | yes | **no** | yes | yes | no |
| padding extension | no | **190 bytes** | no | no | yes (iOS 18) |
| session_ticket | no | yes | no | no | |
| cert compression | zlib | zlib | zlib | **brotli, zlib, zstd** | |

They disagree with each other on every iOS/macOS 26 field, so at least some of them are wrong
for current Safari; which ones needs a capture from a real Safari 26 (macOS or iOS).

## What this means for production

1. **Chrome is solved** by curl-impersonate (the C library curl_cffi wraps) and by wreq (rnet).
2. **Firefox has one gap everywhere: GREASE ECH.** Fixing it needs a TLS stack where GREASE
   ECH is configurable. **Decision (2026-12-20): reqfind's own uTLS library** (`libreqhello`,
   docs/hello-engine.md) driven by captured hello specs, with Firefox's candidate lengths
   (239 → 223-byte plaintext + 16-byte tag) and AEADs. Its `chrome145` and `firefox146` specs
   match the real browsers on every field, GREASE ECH included, so production needs neither
   curl_cffi nor a ctypes binding to libcurl-impersonate (that library stays a dev reference).
3. **Avoid primp for Chrome** (malformed ALPS is trivially detectable) and **tls-client for
   Firefox** (missing ecdsa_sha1, AES-256 in GREASE ECH).
4. **Safari needs a real reference** before any engine is trusted for it.

Re-run after any library upgrade:

```bash
python tools/hello_capture.py chromium -n 12 -o real_chromium.json
python tools/hello_capture.py curl chrome146 -n 12 -o curl.json
python tools/hello_capture.py diff real_chromium.json curl.json      # exit 1 on any difference
```

## Other request clients in reqfind (measured 2026-12-22, tls.peet.ws)

None of these imitates a browser; they are cheap first tries for sites that do not check
fingerprints, and alternative front ends. Same JA4 / Akamai = same bytes for a fingerprinting site.

| Client | HTTP | JA4 | Akamai HTTP/2 |
|---|---|---|---|
| `requests` | 1.1 | `t13d1712h1_ab0a1bf427ad_882d495ac381` | – |
| `niquests` | 2 (3 with `/v3`, confirmed by Cloudflare `http=http/3`) | `t13d1212h2_eac1b15b5477_882d495ac381` | `52d84b11…` |
| `httpx` (`/v2`) | 2 | `t13d1712h1_ab0a1bf427ad_8e6e362c5eac` (offers http/1.1 first) | `29e6a0e9…` |
| `httpx2` (`/v2`) | 2 | `t13d1712h2_ab0a1bf427ad_8e6e362c5eac` (offers h2 first) | `29e6a0e9…` |
| `curl/chrome146` | 2 | `t13d1516h2_8daaf6152771_d8a2da3f94cd` | `52d84b11…` |

Caveat: with urllib3-future installed over `urllib3` (niquests' dependency without
`URLLIB3_NO_OVERRIDE=true`), `requests` measured HTTP/2 and a different JA4: the environment
changes what `requests` sends.
