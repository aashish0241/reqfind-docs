# TLS handshakes and fingerprints: Firefox in detail, and silent overrides

Date: 2026-12-11 · curl_cffi 0.16.0 · tls-client 2.0.0 · Camoufox (Firefox engine, reports
Firefox 158) · echo service: tls.peet.ws · direct IP (Nepal). All values measured.

## 1. Summary

1. **Our stock Firefox profiles are not current Firefox.** curl_cffi `firefox147` sends 17
   ciphers and tls-client `firefox_148` 19; real Firefox sends 15 (JA4 cipher part
   `5b57614c22b0` / `4d8ed5baf28e` instead of `8daaf6152771`).
2. **Custom handshakes can be silently overridden on curl_cffi.** A JA3 string only replaces
   ciphers, extension order and curves; everything else comes from the base `impersonate`
   profile, and JA3 extensions the base never enables are dropped. A Firefox JA3 on a
   Chrome base gave **12 fields different** from real Firefox.
3. **Fixed in reqfind:** a handshake captured from a real browser now pins every field
   (`extra_fp` on curl_cffi, extension values + HTTP/2 priority on tls-client), uses a base
   of the same family, warns on a mismatched base, and `fingerprint --reference` lists every
   field that differs. Result: `curl/hs:cap` is **identical to real Firefox on every
   field**; `tls/hs:cap` differs only in 2 fields tls-client cannot set.
4. **A perfect Firefox handshake still does not pass Capterra or G2.** Byte-identical real
   Firefox gets the Cloudflare JS challenge 3/3 on both, while Safari 26 passes Capterra
   from the same IP a minute later. Cloudflare challenges the Firefox family there
   regardless of handshake quality (a real Firefox then solves the JS); imitation cannot
   remove that.

## 2. Real Firefox's handshake (what we compare against)

Captured with `reqfind capture -o firefox.json` (Camoufox, `os=linux`):

| Field | Real Firefox 158 (Linux) |
|---|---|
| JA4 | `t13d1517h2_8daaf6152771_3cbfd9057e0d` |
| Ciphers (15) | TLS1.3: AES_128_GCM, CHACHA20, AES_256_GCM; then ECDHE-ECDSA/RSA AES-GCM, CHACHA20, AES-CBC, RSA AES-GCM/CBC. **No GREASE** |
| Extensions (17) | server_name, extended_master_secret, renegotiation_info, supported_groups, ec_point_formats, session_ticket, ALPN, status_request, **delegated_credentials**, SCT, key_share, supported_versions, signature_algorithms, psk_key_exchange_modes, **record_size_limit (16385)**, compress_certificate, **ECH** (outer) |
| Supported groups | X25519MLKEM768 (post-quantum), X25519, P-256, P-384, P-521 (+ffdhe) |
| Key shares | **3**: X25519MLKEM768, X25519, P-256 |
| Supported versions | TLS 1.3, TLS 1.2 (no GREASE) |
| Cert compression | zlib, brotli, zstd |
| HTTP/2 (Akamai) | `1:65536;2:0;4:131072;5:16384\|12517377\|0\|m,p,a,s` |
| HEADERS priority | weight 42, depends_on 0, exclusive 0 |
| Header order | user-agent, accept, accept-language, accept-encoding, upgrade-insecure-requests, sec-fetch-dest, sec-fetch-mode, sec-fetch-site, sec-fetch-user, priority, te |

Firefox-only markers: no GREASE anywhere, delegated_credentials (34), record_size_limit (28),
3 key shares, pseudo-header order `m,p,a,s`, `te: trailers`.

## 3. Stock profiles vs real Firefox

| Recipe | JA4 | Fields different from real |
|---|---|---|
| curl_cffi `firefox147` | `t13d1717h2_5b57614c22b0_3cbfd9057e0d` | 3: cipher list (17, older), JA4, supported groups |
| tls-client `firefox_148` | `t13d1917h2_4d8ed5baf28e_3cbfd9057e0d` | 3-4: cipher list (19), JA4, groups (+ header order without reqfind headers) |

Same extension set (`3cbfd9057e0d`) and HTTP/2 settings as real; the cipher list gives them
away as an older Firefox.

## 4. The override problem (curl_cffi)

curl_cffi applies a request's options in this order (`curl_cffi/requests/utils.py`,
`set_curl_options`):

1. `impersonate=<base>`: the **whole** base profile: ciphers, extensions, GREASE, ALPS,
   cert compression, signature algorithms, key-share count, HTTP/2, default headers.
2. `ja3=`: replaces **only** ciphers, extension order and curves (`set_ja3_options`). A
   trailing padding (21) is dropped with a warning; with extension permutation on, the JA3
   order is ignored. Extensions listed in the JA3 that the base does not enable are not
   sent.
3. `extra_fp=`: signature algorithms, GREASE, cert compression, delegated credentials, record
   size limit, HTTP/2 stream weight/exclusive, ... **only the fields you set**.
4. `akamai=`: HTTP/2 SETTINGS, WINDOW_UPDATE, priority frames, pseudo-header order.

Measured with real Firefox's JA3 + Akamai string on different setups:

| Setup | Fields different from real Firefox |
|---|---|
| base `chrome146` + JA3 + Akamai | **12**: GREASE added (ciphers, groups, versions), Chrome signature algorithms, brotli-only compression, delegated_credentials and record_size_limit missing, 2 key shares, HTTP/2 priority weight 256 exclusive, Chrome headers |
| no base + JA3 + Akamai | **10**: no cert compression, no ECH, no delegated credentials, no record size limit, 2 key shares, priority 256 |
| base `chrome146` + JA3 + Akamai + full `extra_fp` | **1**: key shares (2 instead of 3): the count comes only from the base family |
| **base `firefox147` + JA3 + Akamai** | **0** |
| tls-client custom (reqfind, before fixes) | 4: cert compression (only 1 of 3), record size limit, HTTP/2 weight 43 instead of 42 (tls-client writes weight+1), header order |

Rules that follow:
- **The base must be the same browser family** as the handshake (key-share count, ECH
  behaviour and defaults come from it).
- **Everything the JA3 cannot express must be set in `extra_fp`**, or it is inherited.
- **Never trust a custom handshake without measuring it** on an echo service.

## 5. What reqfind does now

| Change | Where |
|---|---|
| `Handshake.from_echo(name, echo)` pins JA3, Akamai, User-Agent **and** a full curl `extra_fp` (GREASE on/off, signature algorithms, `zlib,brotli,zstd`, delegated credentials, record size limit, HTTP/2 stream weight/exclusive) and tls-client options (signature algorithms, versions, key shares, cert compression, ALPS, delegated credentials, HTTP/2 header priority with the weight−1 correction) | `reqfind/handshakes.py` |
| base defaults to the same family as the captured User-Agent (`family_of_ua`) | same |
| a hand-written `Handshake` whose JA3 looks Firefox/Chrome (`ja3_family`) on a base of another family raises a warning | same |
| `reqfind capture -o firefox.json`: real-browser handshake through Camoufox | `handshakes.capture`, CLI |
| `Client.fingerprint(recipe, reference=echo)` / `reqfind --fingerprint ... --reference firefox.json`: every field that differs (`echo_details`, `compare_echo`) | `client.py`, CLI |
| `reqfind --handshake firefox.json`: register the capture as `hs:cap` (recipes `curl/hs:cap`, `tls/hs:cap`) | CLI |

Result through reqfind's whole request path (TLS + HTTP/2 + its header builder):

```bash
reqfind capture -o firefox.json
reqfind --no-cache --handshake firefox.json --reference firefox.json \
        --fingerprint curl/firefox147 tls/firefox_148 curl/hs:cap tls/hs:cap
```

| Recipe | vs real Firefox |
|---|---|
| `curl/firefox147` | 3 fields differ (ciphers, JA4, groups) |
| `tls/firefox_148` | 3 fields differ |
| **`curl/hs:cap`** | **IDENTICAL** (every TLS, HTTP/2 and header field) |
| `tls/hs:cap` | 2 fields differ: cert compression (tls-client sends one algorithm) and record size limit (no tls-client option). Not fixable from Python |

So for an exact copy of a browser use **curl_cffi with a same-family base + `from_echo`**;
tls-client is a second, slightly different stack (useful as a distinct fingerprint, not as
a perfect copy of Firefox).

## 6. Does a perfect Firefox handshake pass? (Capterra, G2)

3 requests each, 5 s apart, then a control:

| Site | `curl/hs:cap` (identical to real Firefox) | `tls/hs:cap` | `curl/firefox147` |
|---|---|---|---|
| Capterra reviews | 403 challenge ×3 | 403 ×3 | 403 ×3 |
| G2 reviews | 403 challenge ×3 | 403 ×3 | 403 ×3 |
| **Control** (same IP, right after): `curl/safari2601` on Capterra | **200 with review data** | | |

The handshake was perfect, the IP was not blocked, and Firefox was still challenged. On these
Cloudflare configurations the **browser family decides**, not handshake fidelity: Firefox gets
the JS challenge (which a real Firefox solves by running it), Safari 26 does not (on
Capterra). A plausible reason is that Cloudflare can attest Safari with Apple's Private Access
Tokens and challenges it less; that part is an inference.

### Why Safari 26 passes and other Safari profiles do not (Capterra)

All Safari profiles share ciphers (`a09f3c656075`), signature algorithms, HTTP/2 settings and
header order; the extension set differs:

| Recipe | Capterra | JA4 | Post-quantum `X25519MLKEM768` | `padding` | `session_ticket` |
|---|---|---|---|---|---|
| curl `safari2601` (Safari 26 macOS) | 3/3 | `t13d2013h2_a09f3c656075_7f0f34a4126d` | yes | no | no |
| tls `safari_ios_26_0` | 2/3 | identical to the above | yes | no | no |
| curl `safari260_ios` ("iOS 26") | 0/4 | `t13d2015h2_…_c258b721e490` | **no** | yes | yes |
| curl `safari184` (18.4) | 0/n | `t13d2014h2_…_e42f34c56612` | no | yes | no |

curl_cffi's `safari260_ios` sends an iOS 26 User-Agent over an older Safari ClientHello (no
post-quantum key share, with padding); the passing handshake is real Safari 26's, produced
identically by two different libraries.

## 7. Recommendations

- To copy a browser exactly: `reqfind capture` (or tls.peet.ws in that browser) →
  `Handshake.from_echo` → check with `--fingerprint ... --reference`. Expect **0 diffs on
  curl** before using it.
- Do not put a JA3 of one family on a base of another; reqfind now warns.
- Do not expect handshake fidelity alone to beat a JS challenge that a site applies to a
  whole browser family. Measure which families pass (`reqfind find`, pass rates) and pin
  that (`docs/dev-and-prod.md`).
- Refresh the captured handshake when the browser updates (cipher lists change between
  versions, as the stock Firefox profiles show).
