# ClientHello comparison: real browsers vs curl_cffi, tls-client, rnet and primp

When a client opens a TLS connection, its first message, the **ClientHello**, lists the ciphers,
extensions and key shares it supports. Anti-bot systems fingerprint that message, so a client
that claims to be Chrome must send exactly the bytes Chrome sends. This page compares, field by
field, what real Chromium and Firefox send with what the popular impersonation libraries send.
(Terms such as GREASE, ECH, ALPS and JA4 are explained in
[What a profile contains](../profiles/anatomy.md).)

!!! abstract "Key findings"
    - **Chrome is solved**: curl_cffi `chrome145`/`chrome146`, rnet `Chrome137` and reqfind's own
      `chrome145` spec are byte-identical to real Chromium 145.
    - **Firefox has one gap in every third-party library: GREASE ECH.** Only reqfind's own
      `firefox146` spec reproduces it (constant 239-byte payload, 1898-byte hello).
    - **primp's Chrome profiles are trivially detectable** (malformed ALPS value).
    - **tls-client's Firefox profiles miss `ecdsa_sha1`** and offer AES-256-GCM in GREASE ECH,
      which Firefox never does.
    - **Safari cannot be judged yet**: the engines disagree with each other on every Safari 26
      field and no real Safari capture is available on Linux.

    Measured 2026-12-20 with `tools/hello_capture.py` (other request clients: 2026-12-22, tls.peet.ws).

## How it was measured

Every client connected to a local socket. `tools/hello_capture.py` recorded the raw ClientHello
bytes and decoded them field by field. This shows more than echo services do: record version,
session id, key-share sizes, GREASE positions, padding, the GREASE ECH payload, ALPS bytes and
total size.

- 6–20 fresh connections per client.
- Fields that change per connection are compared as the *set* of values seen.
- Extension order is not compared directly: Chrome shuffles it, and every Chrome emulation below
  shuffles too (see [Extension order and the Chrome shuffle](../profiles/anatomy.md#extension-order-and-the-chrome-shuffle)).

**Reference browsers** (captures kept in `tests/data/hello_real_*.json`):

| Reference | Source |
|---|---|
| Chromium 145.0.7632.6 (Linux) | Playwright build, same BoringSSL net stack as Chrome |
| Firefox 146.0.1 (Linux) | Playwright build, Gecko + NSS |
| Safari | **none available** on Linux |

- For Firefox only the first hello per visit is kept: after a cut handshake Firefox retries with
  a reduced hello (no post-quantum key share, no cert compression).
- Safari rows only compare the engines with each other.

**Engines tested:**

| Engine | Version | TLS stack |
|---|---|---|
| curl_cffi | 0.16.0 (libcurl 8.21.0-IMPERSONATE) | BoringSSL |
| tls-client | 2.0.0 | Go, uTLS |
| rnet | 2.4.2 | Rust wreq, BoringSSL |
| primp | 2.0.2 | Rust rquest, BoringSSL |

Since then reqfind has its own library ([engine internals](../engine/internals.md)): hello specs
generated from the captures below are byte-identical to the real browsers on every field,
Firefox's GREASE ECH included.

## Chrome

| Client / profile | vs real Chromium 145 |
|---|---|
| reqfind hello `chrome145` | **identical** |
| curl_cffi `chrome145`, `chrome146` | **identical** (1) |
| rnet `Chrome137` | **identical** |
| tls-client `chrome_146`, `chrome_146_PSK` | extra extension (2) |
| tls-client `chrome_152` | extra extension + ML-DSA (3) |
| primp `chrome_145`, `chrome_146` | malformed ALPS, wrong ECH lengths (4) |

1. All fields, including GREASE ECH lengths 144/176/208/240 and record lengths.
2. Sends extension **51764 (0xCA34, 2 bytes)**, which Chromium 145 does not send
   (see [Trust anchors](../profiles/anatomy.md#trust-anchors-0xca34)).
3. Same extra 51764, plus **GREASE + 0x0904/0x0905/0x0906 (ML-DSA) in signature_algorithms**.
4. The **ALPS value is malformed**: `03 c9 bb 32` instead of `02 68 32` ("h2"). The **GREASE ECH
   payload length is any value 146–240**; Chrome only uses 144/176/208/240.

!!! note "Unverified"
    51764 and the ML-DSA signature algorithms may belong to Chrome ≥ 146/152. They are absent from
    curl_cffi's `chrome146` too. A real Chrome 146+ capture decides it.

## Firefox

| Client / profile | GREASE ECH payload length | GREASE ECH AEAD | Other differences |
|---|---|---|---|
| **real Firefox 146** | always **239** | AES-128-GCM or ChaCha20-Poly1305 (random) | – |
| reqfind hello `firefox146` | 239 | as real | **identical**, 1898-byte size included |
| curl_cffi `firefox147` | 144/176/208/240 (Chrome-style) | AES-128-GCM only | – |
| rnet `Firefox139` | 144–240 (Chrome-style) | AES-128 or ChaCha | – |
| primp `firefox_146`, `firefox_147` | arbitrary 147–239 | AES-128 only | – |
| tls-client `firefox_147` | 144 / 239 | AES-256-GCM | misses `ecdsa_sha1` (1) |
| tls-client `firefox_148` | 144 / 239 | AES-256-GCM | 19 ciphers (2) |

1. `signature_algorithms` misses `ecdsa_sha1` (0x0203), and so does `delegated_credentials`.
   Firefox never offers AES-256-GCM in GREASE ECH.
2. Adds DHE 0x0033 and 0x0039; Firefox 146 has 17 ciphers.

The GREASE ECH difference shows in the total ClientHello size too: real Firefox is a constant
**1898 bytes** (for this SNI); curl_cffi varies 1803–1899, primp 1804–1896.

Why no engine gets it right:

- In curl-impersonate and wreq, GREASE ECH is hard-coded in BoringSSL (`ssl_grease_ech` payload
  lengths).
- In uTLS it is configurable
  (`GREASEEncryptedClientHelloExtension{CandidateCipherSuites, CandidatePayloadLens}`), but
  tls-client's identifiers and its JSON custom profile do not set Firefox's values.

See [GREASE ECH](../profiles/anatomy.md#grease-ech) and [ECH](../engine/ech.md) for background.

## Safari (engines only, no reference)

| Field | curl `safari2601` | curl `safari260_ios` | tls `safari_ios_26_0` | primp `safari_26` | rnet `SafariIos18_1_1` |
|---|---|---|---|---|---|
| GREASE (1) | yes | yes | yes | **no** | yes |
| X25519MLKEM768 key share | yes | **no** | yes | yes | no |
| padding extension | no | **190 bytes** | no | no | yes (iOS 18) |
| session_ticket | no | yes | no | no | |
| cert compression | zlib | zlib | zlib | **brotli, zlib, zstd** | |

1. GREASE in ciphers, groups, versions and 2 extensions.

They disagree with each other on every iOS/macOS 26 field, so at least some are wrong for current
Safari. Which ones needs a capture from a real Safari 26 (macOS or iOS).

## Other request clients in reqfind

None of these imitates a browser. They are cheap first tries for sites that do not check
fingerprints, and alternative front ends. To a fingerprinting site, the same JA4 and the same
Akamai HTTP/2 fingerprint mean the same bytes. Measured 2026-12-22 on tls.peet.ws.

| Client | HTTP | JA4 | Akamai HTTP/2 |
|---|---|---|---|
| `requests` | 1.1 | `t13d1712h1_ab0a1bf427ad_882d495ac381` | – |
| `niquests` | 2 (1) | `t13d1212h2_eac1b15b5477_882d495ac381` | `52d84b11…` |
| `httpx` (`/v2`) | 2 | `t13d1712h1_ab0a1bf427ad_8e6e362c5eac` (2) | `29e6a0e9…` |
| `httpx2` (`/v2`) | 2 | `t13d1712h2_ab0a1bf427ad_8e6e362c5eac` (3) | `29e6a0e9…` |
| `curl/chrome146` | 2 | `t13d1516h2_8daaf6152771_d8a2da3f94cd` | `52d84b11…` |

1. HTTP/3 with `/v3`, confirmed by Cloudflare `http=http/3`.
2. Offers http/1.1 first in ALPN.
3. Offers h2 first in ALPN.

!!! warning "The environment changes what `requests` sends"
    With urllib3-future installed over `urllib3` (niquests' dependency, without
    `URLLIB3_NO_OVERRIDE=true`), `requests` measured HTTP/2 and a different JA4.

## What this means for you

1. **For Chrome**, curl-impersonate (the C library curl_cffi wraps), wreq (rnet) and reqfind's own
   engine are all exact.
2. **For Firefox**, only a TLS stack with configurable GREASE ECH can match. **Decision
   (2026-12-20):** reqfind uses its own uTLS library (`libreqhello`, see
   [engine internals](../engine/internals.md)), driven by captured hello specs with Firefox's
   candidate lengths (239 → 223-byte plaintext + 16-byte tag) and AEADs. Its `chrome145` and
   `firefox146` specs match the real browsers on every field, GREASE ECH included, so production
   needs neither curl_cffi nor a ctypes binding to libcurl-impersonate (that library stays a dev
   reference).
3. **Avoid primp for Chrome** (malformed ALPS) and **tls-client for Firefox** (missing
   `ecdsa_sha1`, AES-256 in GREASE ECH).
4. **Do not trust any engine for Safari** until a real Safari reference exists.

Re-run the comparison after any library upgrade:

```bash
python tools/hello_capture.py chromium -n 12 -o real_chromium.json
python tools/hello_capture.py curl chrome146 -n 12 -o curl.json
python tools/hello_capture.py diff real_chromium.json curl.json      # exit 1 on any difference
```

## See also

- [What a profile contains](../profiles/anatomy.md): every ClientHello field explained
- [Capturing and refreshing specs](../profiles/capturing.md): `hello_capture.py` and friends
- [Engine internals](../engine/internals.md) and [ECH](../engine/ech.md)
- [Firefox TLS handshakes](firefox-tls-handshakes.md): real Firefox against stock profiles, and silent handshake overrides
- [How curl_cffi impersonation works](curl-cffi-impersonate.md)
