# Firefox TLS handshakes, and how custom handshakes get silently overridden

Can an HTTP client look exactly like current Firefox, and does that get it past real anti-bot
checks? This page compares real Firefox's handshake with the stock Firefox profiles of curl_cffi
and tls-client, shows how a custom handshake on curl_cffi can be quietly overridden by its base
profile, and tests a byte-perfect Firefox copy against Capterra and G2.

!!! abstract "Key findings"
    - **The stock Firefox profiles are not current Firefox.** curl_cffi `firefox147` sends 17
      ciphers and tls-client `firefox_148` 19; real Firefox sends 15.
    - **Custom handshakes can be silently overridden on curl_cffi.** A JA3 string only replaces
      ciphers, extension order and curves; everything else comes from the base profile. A Firefox
      JA3 on a Chrome base differed from real Firefox in **12 fields**.
    - **Fixed in reqfind:** a handshake captured from a real browser now pins every field.
      `curl/hs:cap` is **identical to real Firefox on every field**; `tls/hs:cap` differs only in
      2 fields tls-client cannot set.
    - **A perfect Firefox handshake still does not pass Capterra or G2.** It got the Cloudflare JS
      challenge 3/3 on both, while Safari 26 passed Capterra from the same IP a minute later.

    Measured 2026-12-11 with curl_cffi 0.16.0, tls-client 2.0.0 and Camoufox (Firefox engine,
    reports Firefox 158), echo service tls.peet.ws, direct IP (Nepal).

Terms used below (JA3/JA4, GREASE, ECH, key shares, Akamai HTTP/2 fingerprint) are explained in
[What a profile contains](../profiles/anatomy.md).

## Real Firefox's handshake

This is the reference everything else is compared against. Captured with
`reqfind capture -o firefox.json` (Camoufox, `os=linux`):

| Field | Real Firefox 158 (Linux) |
|---|---|
| JA4 | `t13d1517h2_8daaf6152771_3cbfd9057e0d` |
| Ciphers | 15, **no GREASE** (1) |
| Extensions | 17 (2) |
| Supported groups | X25519MLKEM768 (post-quantum), X25519, P-256, P-384, P-521 (+ffdhe) |
| Key shares | **3**: X25519MLKEM768, X25519, P-256 |
| Supported versions | TLS 1.3, TLS 1.2 (no GREASE) |
| Cert compression | zlib, brotli, zstd |
| HTTP/2 (Akamai) | `1:65536;2:0;4:131072;5:16384\|12517377\|0\|m,p,a,s` |
| HEADERS priority | weight 42, depends_on 0, exclusive 0 |
| Header order | (3) |

1. TLS 1.3: AES_128_GCM, CHACHA20, AES_256_GCM; then ECDHE-ECDSA/RSA AES-GCM, CHACHA20, AES-CBC,
   RSA AES-GCM/CBC.
2. server_name, extended_master_secret, renegotiation_info, supported_groups, ec_point_formats,
   session_ticket, ALPN, status_request, **delegated_credentials**, SCT, key_share,
   supported_versions, signature_algorithms, psk_key_exchange_modes, **record_size_limit
   (16385)**, compress_certificate, **ECH** (outer).
3. user-agent, accept, accept-language, accept-encoding, upgrade-insecure-requests,
   sec-fetch-dest, sec-fetch-mode, sec-fetch-site, sec-fetch-user, priority, te.

**Firefox-only markers:** no GREASE anywhere, delegated_credentials (34), record_size_limit (28),
3 key shares, pseudo-header order `m,p,a,s`, `te: trailers`.

## Stock profiles vs real Firefox

| Recipe | JA4 | Fields different from real |
|---|---|---|
| curl_cffi `firefox147` | `t13d1717h2_5b57614c22b0_3cbfd9057e0d` | 3: cipher list (17, older), JA4, supported groups |
| tls-client `firefox_148` | `t13d1917h2_4d8ed5baf28e_3cbfd9057e0d` | 3–4: cipher list (19), JA4, groups (1) |

1. Plus header order when sent without reqfind's headers.

Both have the same extension set (`3cbfd9057e0d`) and HTTP/2 settings as real Firefox; the cipher
list (JA4 part `5b57614c22b0` / `4d8ed5baf28e` instead of `8daaf6152771`) gives them away as an
older Firefox.

## The override problem in curl_cffi

curl_cffi applies a request's options in this order (`curl_cffi/requests/utils.py`,
`set_curl_options`):

1. `impersonate=<base>`: the **whole** base profile: ciphers, extensions, GREASE, ALPS, cert
   compression, signature algorithms, key-share count, HTTP/2, default headers.
2. `ja3=`: replaces **only** ciphers, extension order and curves (`set_ja3_options`).
    - A trailing padding extension (21) is dropped with a warning.
    - With extension permutation on, the JA3 order is ignored.
    - Extensions listed in the JA3 that the base does not enable are not sent.
3. `extra_fp=`: signature algorithms, GREASE, cert compression, delegated credentials, record size
   limit, HTTP/2 stream weight/exclusive, ... **only the fields you set**.
4. `akamai=`: HTTP/2 SETTINGS, WINDOW_UPDATE, priority frames, pseudo-header order.

Measured with real Firefox's JA3 + Akamai string on different setups:

| Setup | Fields different from real Firefox |
|---|---|
| base `chrome146` + JA3 + Akamai | **12** (1) |
| no base + JA3 + Akamai | **10** (2) |
| base `chrome146` + JA3 + Akamai + full `extra_fp` | **1**: key shares (2 instead of 3) (3) |
| **base `firefox147` + JA3 + Akamai** | **0** |
| tls-client custom (reqfind, before fixes) | 4 (4) |

1. GREASE added (ciphers, groups, versions), Chrome signature algorithms, brotli-only compression,
   delegated_credentials and record_size_limit missing, 2 key shares, HTTP/2 priority weight 256
   exclusive, Chrome headers.
2. No cert compression, no ECH, no delegated credentials, no record size limit, 2 key shares,
   priority 256.
3. The key-share count comes only from the base family.
4. Cert compression (only 1 of 3), record size limit, HTTP/2 weight 43 instead of 42 (tls-client
   writes weight+1), header order.

Rules that follow:

- **The base must be the same browser family** as the handshake: key-share count, ECH behaviour
  and defaults come from it.
- **Everything the JA3 cannot express must be set in `extra_fp`**, or it is inherited.
- **Never trust a custom handshake without measuring it** on an echo service.

## What reqfind does now

All in `reqfind/handshakes.py` unless noted:

- **`Handshake.from_echo(name, echo)` pins everything.** Besides JA3, Akamai and User-Agent it
  sets a full curl `extra_fp` (GREASE on/off, signature algorithms, `zlib,brotli,zstd`, delegated
  credentials, record size limit, HTTP/2 stream weight/exclusive) and the tls-client options
  (signature algorithms, versions, key shares, cert compression, ALPS, delegated credentials,
  HTTP/2 header priority with the weight−1 correction).
- **The base defaults to the same family** as the captured User-Agent (`family_of_ua`).
- **A mismatched base warns:** a hand-written `Handshake` whose JA3 looks Firefox/Chrome
  (`ja3_family`) on a base of another family raises a warning.
- **`reqfind capture -o firefox.json`** captures a real-browser handshake through Camoufox
  (`handshakes.capture`, CLI).
- **`Client.fingerprint(recipe, reference=echo)`** / `reqfind --fingerprint ... --reference
  firefox.json` lists every field that differs (`echo_details`, `compare_echo` in `client.py`,
  CLI).
- **`reqfind --handshake firefox.json`** registers the capture as `hs:cap` (recipes `curl/hs:cap`,
  `tls/hs:cap`).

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
| `tls/hs:cap` | 2 fields differ (1) |

1. Cert compression (tls-client sends one algorithm) and record size limit (no tls-client option).
   Not fixable from Python.

So for an exact copy of a browser use **curl_cffi with a same-family base + `from_echo`**.
tls-client is a second, slightly different stack: useful as a distinct fingerprint, not as a
perfect copy of Firefox.

## Does a perfect Firefox handshake pass?

Three requests each to Capterra and G2 reviews, 5 s apart, then a control:

| Site | `curl/hs:cap` (identical to real Firefox) | `tls/hs:cap` | `curl/firefox147` |
|---|---|---|---|
| Capterra reviews | 403 challenge ×3 | 403 ×3 | 403 ×3 |
| G2 reviews | 403 challenge ×3 | 403 ×3 | 403 ×3 |

**Control:** `curl/safari2601` on Capterra, same IP, right after: **200 with review data**.

The handshake was perfect, the IP was not blocked, and Firefox was still challenged. On these
Cloudflare configurations the **browser family decides**, not handshake fidelity: Firefox gets the
JS challenge (which a real Firefox solves by running it), Safari 26 does not (on Capterra). A
plausible reason is that Cloudflare can attest Safari with Apple's Private Access Tokens and
challenges it less; that part is an inference.

### Why Safari 26 passes and other Safari profiles do not (Capterra)

All Safari profiles share ciphers (`a09f3c656075`), signature algorithms, HTTP/2 settings and
header order; only the extension set differs:

| Recipe | Capterra | JA4 | `X25519MLKEM768` | `padding` | `session_ticket` |
|---|---|---|---|---|---|
| curl `safari2601` (Safari 26 macOS) | 3/3 | `t13d2013h2_a09f3c656075_7f0f34a4126d` | yes | no | no |
| tls `safari_ios_26_0` | 2/3 | identical to the above | yes | no | no |
| curl `safari260_ios` ("iOS 26") | 0/4 | `t13d2015h2_…_c258b721e490` | **no** | yes | yes |
| curl `safari184` (18.4) | 0/n | `t13d2014h2_…_e42f34c56612` | no | yes | no |

curl_cffi's `safari260_ios` sends an iOS 26 User-Agent over an older Safari ClientHello (no
post-quantum key share, with padding). The passing handshake is real Safari 26's, produced
identically by two different libraries.

## Recommendations

- **To copy a browser exactly:** `reqfind capture` (or tls.peet.ws in that browser) →
  `Handshake.from_echo` → check with `--fingerprint ... --reference`. Expect **0 diffs on curl**
  before using it.
- **Do not put a JA3 of one family on a base of another**; reqfind now warns.
- **Do not expect handshake fidelity alone to beat a JS challenge** that a site applies to a whole
  browser family. Measure which families pass (`reqfind find`, pass rates) and pin that
  ([Dev: find, Prod: pin](../guide/access-strings.md)).
- **Refresh the captured handshake when the browser updates**: cipher lists change between
  versions, as the stock Firefox profiles show.

## See also

- [Custom handshakes](../profiles/custom-handshakes.md): building and checking `Handshake` objects
- [What a profile contains](../profiles/anatomy.md)
- [How curl_cffi impersonation works](curl-cffi-impersonate.md)
- [ClientHello comparison](clienthello-comparison.md): Firefox's GREASE ECH gap in every library
- [Case: Capterra and G2](case-capterra-g2.md)
