# What a profile contains

A reqfind profile is a JSON **spec** that describes every byte a server can fingerprint: the TLS
ClientHello (versions, ciphers, every extension and its value, the extension order), the HTTP/2
connection preface (SETTINGS, WINDOW_UPDATE, priorities, pseudo-header order), and the request
headers for HTTP/2 and HTTP/1.1. Nothing is inherited from a built-in default: if a value is not in
the spec, it is not sent. This page walks through each layer with values from a real spec,
`chromium159` (Ubuntu snap Chromium 159), and compares Firefox and OkHttp where they differ. The
field-by-field JSON reference is in [Spec format](spec-format.md).

!!! tip "Look at a spec yourself"
    ```python
    from reqfind.native import hellospec
    spec = hellospec.load("chromium159")      # or "firefox158", "okhttp5", "wreq:Opera131", a path
    print(spec["ciphers"], [e["type"] for e in spec["extensions"]])
    ```
    The shipped files are in `reqfind/native/specs/*.json`.

## The layers at a glance

| Layer | Spec keys | Read by |
|---|---|---|
| Identity | `name`, `family`, `source` | Python (`family` also by the engine) |
| TLS record and version | `tls_min`, `tls_max`, `compression`, `no_session_id` | engine |
| Cipher suites | `ciphers` | engine |
| Extensions and order | `extensions`, `shuffle` | engine |
| HTTP/2 preface | `http2` | engine |
| HTTP/2 request headers | `headers` | Python header builder |
| HTTP/1.1 headers | `http1` | Python header builder |
| Client hints | `client_hints` | `Browser` |
| Brave's Accept-Language | `accept_language_farble` | `Browser` |
| Apple app behaviour | `apple`, `no_auto_accept_encoding` | Python and engine |
| HTTP/3 (QUIC) | `http3` | recorded only, not sent yet |

## TLS version range

```json
"tls_min": "TLS1.2",
"tls_max": "TLS1.3"
```

Every shipped browser spec offers TLS 1.2 to 1.3. The range is also visible in the
`supported_versions` extension (below). The old CFHTTPStream Apple profiles are TLS 1.2 only. The
`compression` list is `[0]` (no compression) in every modern client.

## Cipher suites

Chromium 159 offers 15 cipher suites, with a GREASE placeholder first:

```json
"ciphers": ["GREASE", "0x1301", "0x1302", "0x1303",
            "0xc02b", "0xc02f", "0xc02c", "0xc030", "0xcca9", "0xcca8",
            "0xc013", "0xc014", "0x9c", "0x9d", "0x2f", "0x35"]
```

The first three are the TLS 1.3 suites (AES-128-GCM, AES-256-GCM, ChaCha20-Poly1305). The rest are
TLS 1.2 suites, newest first. Order matters: JA3 keeps it, and so does the server's log.

=== "Chrome family"

    `GREASE` first, then the 15 suites above. Brave 159 and Chrome 156 send the same list.

=== "Firefox"

    No GREASE anywhere. Firefox 158 sends 15 suites and puts ChaCha20 before AES-256:
    `0x1301, 0x1303, 0x1302, 0xc02b, 0xc02f, 0xcca9, 0xcca8, 0xc02c, 0xc030, ...`.
    Firefox 146 sent 17.

=== "OkHttp 5"

    No GREASE. The Chrome-like list plus the old `0xa` (3DES) at the end.

## Extensions

The `extensions` list holds one object per TLS extension, in the order of the first captured
ClientHello. Each has a `type` and, where needed, its values. Here is Chromium 159's list, with the
extension number a server sees:

| # | `type` | Number | Value in `chromium159` | What it is |
|---|---|---|---|---|
| 1 | `grease` | random | none | A GREASE extension. Chrome sends two: one first, one last before `pre_shared_key`. |
| 2 | `supported_groups` | 10 | `GREASE, X25519MLKEM768, X25519, P-256, P-384` | Key-exchange groups the client accepts. `X25519MLKEM768` (4588) is the post-quantum hybrid that current Chrome and Firefox lead with. |
| 3 | `renegotiation_info` | 65281 | none | Secure renegotiation marker. |
| 4 | `key_share` | 51 | `GREASE, X25519MLKEM768, X25519` | Groups the client already sends a key for. The GREASE share is one zero byte; the ML-KEM hybrid key is 1216 bytes. Firefox sends three shares (adds P-256), OkHttp one (X25519). |
| 5 | `alps` | 17613 | codepoint `17613`, protocols `["h2"]` | Application-Layer Protocol Settings. Chrome-only. Chrome uses the **new** codepoint 17613; older Chrome profiles use the old one, 17513. |
| 6 | `sct` | 18 | none | Asks for Certificate Transparency timestamps. |
| 7 | `supported_versions` | 43 | `GREASE, TLS1.3, TLS1.2` | The real version negotiation in TLS 1.3. Firefox has no GREASE here. |
| 8 | `psk_key_exchange_modes` | 45 | `[1]` (PSK with DHE) | Needed for session resumption. |
| 9 | `raw` | 51764 (0xCA34) | hex bytes | **Trust anchors.** New in recent Chrome builds: a list of trust-anchor IDs. Brave 159 does not send it. See the note below. |
| 10 | `ec_point_formats` | 11 | `[0]` | Uncompressed points only. |
| 11 | `ems` | 23 | none | Extended master secret. |
| 12 | `signature_algorithms` | 13 | `GREASE, 2308, 2309, 2310, ecdsa_secp256r1_sha256, rsa_pss_rsae_sha256, ...` | Signature schemes the client accepts. 2308-2310 (0x0904-0x0906) are the ML-DSA post-quantum schemes; a GREASE value leads the list. |
| 13 | `compress_certificate` | 27 | `["brotli"]` | Certificate compression. Firefox offers `zlib, brotli, zstd`. |
| 14 | `alpn` | 16 | `["h2", "http/1.1"]` | Protocols offered. HTTP/2 first. |
| 15 | `grease_ech` | 65037 | cipher suite `{kdf 1, aead 1}`, `payload_lens` `[128, 160, 192, 224]` | A fake Encrypted Client Hello. See below. |
| 16 | `sni` | 0 | none (filled with the host) | Server Name Indication. |
| 17 | `session_ticket` | 35 | none | TLS 1.2-style session ticket. |
| 18 | `status_request` | 5 | none | OCSP stapling. |
| 19 | `grease` | random | none | The second GREASE extension. |
| 20 | `pre_shared_key` | 41 | none | Sent **only** when a session is resumed (second connection onward). Always last. |

Extensions that only Firefox sends:

| `type` | Number | Value in `firefox158` |
|---|---|---|
| `delegated_credentials` | 34 | `ecdsa_secp256r1_sha256, ecdsa_secp384r1_sha384, ecdsa_secp521r1_sha512, ecdsa_sha1` |
| `record_size_limit` | 28 | `16385` |

And one that BoringSSL-based clients such as OkHttp (and older Chrome, Safari) send:

| `type` | Number | Behaviour |
|---|---|---|
| `padding` | 21 | Pads the ClientHello the way BoringSSL does. The second ClientHello after a HelloRetryRequest is not padded, as in BoringSSL. |

### GREASE ECH

Encrypted Client Hello (ECH) hides the real server name. A browser that has no ECH config for a
site still sends a *GREASE* ECH extension with random contents, so that real ECH does not stand
out. Its cipher suite and payload length are fingerprintable, and most libraries get them wrong.

| Spec | Cipher suites (`kdf`, `aead`) | `payload_lens` | Payload on the wire |
|---|---|---|---|
| `chromium159`, `brave159`, `chrome145` | HKDF-SHA256, AES-128-GCM | 128, 160, 192, 224 | 144, 176, 208 or 240 bytes, picked per connection |
| `chrome156` | HKDF-SHA256, AES-128-GCM | 128, 160, 224 | 144, 176 or 240 bytes (its 12 captured connections did not show the fourth length) |
| `firefox158`, `firefox156` | HKDF-SHA256 with AES-128-GCM **or** ChaCha20-Poly1305 | 224 | always 240 bytes |
| `firefox146` | the same two | 223 | always 239 bytes |

`payload_lens` are plaintext lengths. The engine adds the 16-byte AEAD tag, so `224` becomes a
240-byte payload. Firefox's constant length is why a real Firefox 146 ClientHello is always
exactly 1898 bytes long, while curl_cffi's Firefox varies. Real ECH, with a config from DNS, is
opt-in: see [Encrypted Client Hello](../engine/ech.md).

### Trust anchors (0xCA34)

Recent Chrome builds send extension 51764 with a list of trust-anchor IDs. The shipped specs keep it
as a `raw` extension with the captured bytes. The engine treats code 51764 specially: Chrome before
version 154 shuffles this list once per browser process, so an unsorted capture gets one new order
per reqfind process instead of everybody replaying the same order. Sorted captures are sent as
they are. The engine also accepts a typed `trust_anchors` extension with `ids` (see
[Spec format](spec-format.md#extension-types)).

### Session resumption

From the second connection to the same site within one session, the engine resumes the TLS 1.3
session and sends `pre_shared_key`, as browsers do (`HelloResponse.tls_resumed` is then `True`).
Firefox-family specs also drop `session_ticket` from a resuming ClientHello, which is what Firefox
does; Chrome keeps it, empty. This is automatic for `family: "firefox"`.

## Extension order and the Chrome shuffle

Since version 110, Chrome sends its extensions in a new random order on every connection. A spec
with `"shuffle": "chrome"` does the same: the engine rebuilds the ClientHello for each handshake and
shuffles every extension except GREASE, `padding` and `pre_shared_key`, which keep their places.

```json
"shuffle": "chrome"
```

Firefox, OkHttp and Safari do not shuffle: their specs have `"shuffle": "none"` and send the list
in the order written. The spec generator sets `chrome` when the captured connections showed more
than one order (`source.extension_orders_seen` is 12 of 12 for Chromium, 1 for Firefox).

!!! note "Compare JA4, not JA3"
    Because of the shuffle, a Chrome-family spec gets a new JA3 hash on every connection, exactly
    like real Chrome. Compare JA3N or JA4, which sort the extensions.

## What varies per connection and what is fixed

```mermaid
flowchart LR
    subgraph Fixed["Fixed by the spec"]
        F1["cipher list and order"]
        F2["extension set and values"]
        F3["GREASE positions"]
        F4["HTTP/2 SETTINGS, window, priority,<br/>pseudo-header order"]
        F5["header names, order, case"]
    end
    subgraph Varies["Random per connection, like the browser"]
        V1["GREASE values"]
        V2["extension order (shuffle: chrome)"]
        V3["GREASE ECH payload length<br/>and cipher suite (from the candidates)"]
        V4["key shares, client random,<br/>session id"]
    end
    subgraph Proc["Random per process"]
        P1["trust-anchor order<br/>(unsorted 0xCA34 captures)"]
    end
```

| Field | Varies? | How |
|---|---|---|
| GREASE values | per connection | random, in the fixed GREASE positions |
| Extension order | per connection, if `shuffle` is `chrome` | GREASE, padding and `pre_shared_key` stay in place |
| GREASE ECH payload length and cipher suite | per connection | drawn from the spec's candidates (the set matches the browser; the per-connection probabilities were not measured) |
| Total ClientHello size | follows from the above | Chromium 159: 1921, 1953, 1985 or 2017 bytes to the test host. Firefox: constant |
| `pre_shared_key` | from the second connection | only when resuming |
| Everything else in TLS, HTTP/2 and headers | fixed | as in the spec |

## HTTP/2 connection preface

When the server picks HTTP/2, the client first sends a preface: a SETTINGS frame, a WINDOW_UPDATE,
optionally PRIORITY frames, then the first HEADERS frame. Each browser does this differently. The
`http2` block describes it:

```json
"http2": {
  "settings": [[1, 65536], [2, 0], [4, 6291456], [6, 262144]],
  "window_update": 15663105,
  "pseudo_order": [":method", ":authority", ":scheme", ":path"],
  "header_priority": {"stream_id": 0, "stream_dep": 0, "exclusive": true, "weight": 256},
  "priority_frames": []
}
```

| Field | Chromium 159 | Firefox 158 | OkHttp 5 |
|---|---|---|---|
| `settings` (id:value, in order) | `1:65536; 2:0; 4:6291456; 6:262144` | `1:65536; 2:0; 4:131072; 5:16384` | `4:16777216` |
| `window_update` | 15663105 | 12517377 | 16711681 |
| `pseudo_order` | `:method :authority :scheme :path` (m,a,s,p) | `:method :path :authority :scheme` (m,p,a,s) | m,p,a,s |
| `header_priority` on HEADERS | exclusive, depends on 0, weight 256 | not exclusive, depends on 0, weight 42 | none (`null`) |
| `priority_frames` | none | none | none |
| Akamai string | `1:65536;2:0;4:6291456;6:262144|15663105|0|m,a,s,p` | `1:65536;2:0;4:131072;5:16384|12517377|0|m,p,a,s` | `4:16777216|16711681|0|m,p,a,s` |

SETTINGS ids are the HTTP/2 ones: 1 header table size, 2 enable push, 3 max concurrent streams,
4 initial window size, 5 max frame size, 6 max header list size, 8 enable CONNECT protocol, 9 no
RFC 7540 priorities. The `weight` is written as 1-256 (the wire byte plus one, as in RFC 9113), and
`header_priority: null` means the HEADERS frame carries no priority at all.

## Request headers

The spec's `headers` list is the browser's own top-level page navigation over HTTP/2, in wire
order, with names in lower case as HTTP/2 requires. Chromium 159's:

```text
sec-ch-ua: "Chromium";v="159", "Not/A)Brand";v="8"
sec-ch-ua-mobile: ?0
sec-ch-ua-platform: "Linux"
upgrade-insecure-requests: 1
user-agent: Mozilla/5.0 (X11; Ubuntu; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36
accept: text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7
sec-fetch-site: none
sec-fetch-mode: navigate
sec-fetch-user: ?1
sec-fetch-dest: document
accept-encoding: gzip, deflate, br, zstd
accept-language: en-US,en;q=0.9
priority: u=0, i
```

The engine sends headers exactly as it is given them. The Python side builds the right list for
each request from this captured navigation, the request kind and the page it comes from:

| Kind | When | What changes (Chrome / Firefox) |
|---|---|---|
| `navigate` | a typed URL, a link click, a form | `sec-fetch-site` from the referrer (`none` for a typed URL), Referer placed where the family puts it (Chrome after `sec-fetch-dest`, Firefox after `accept-encoding`) |
| `xhr` (fetch) | API calls: a POST, a JSON body, a JSON `Accept` | Navigation-only headers dropped; `accept: */*`, `sec-fetch-mode: cors`, `sec-fetch-dest: empty`, `Origin` when needed, `priority: u=1, i` (Chrome) or `u=4` (Firefox), and the browser's real fetch() order |
| `script`, `style`, `image`, `favicon` | subresources a page loads (`Browser`) | `sec-fetch-mode: no-cors`, the destination, and that destination's own `Accept` and `priority` (for example Chrome scripts `*/*`, `u=1`; Firefox images `u=5, i`) |

Firefox navigations end with `te: trailers`, and OkHttp sends only `accept-encoding: gzip` and
`user-agent: okhttp/5.1.0`. Your own headers replace known ones in place; unknown ones go where the
browser puts page-set headers.

### Cookie position

The library keeps no cookies; reqfind's Python side keeps a cookie jar and inserts the `Cookie`
header where the browser family puts it:

| Family | Cookie goes |
|---|---|
| `chrome` | before `priority` |
| `firefox` | after `referer`, or after `accept-encoding` when there is no Referer |
| `app` (OkHttp) | before `user-agent` |
| others | last |

### HTTP/1.1 template

When a server answers over HTTP/1.1 (or you force it), browsers send a different header list: a
`Host` header, `Connection: keep-alive`, capitalized names, and no HTTP/2-only headers. The `http1`
block holds a template captured from the real browser on a local plain-HTTP server, including where
`Referer` and `Cookie` go:

```json
"http1": {"headers": [
  ["Host", "{host}"], ["Connection", "keep-alive"],
  ["sec-ch-ua", "..."], ["sec-ch-ua-mobile", "?0"], ["sec-ch-ua-platform", "\"Linux\""],
  ["Upgrade-Insecure-Requests", "1"], ["User-Agent", "..."], ["Accept", "..."],
  ["Sec-Fetch-Site", "same-origin"], ["Sec-Fetch-Mode", "navigate"], ["Sec-Fetch-User", "?1"],
  ["Sec-Fetch-Dest", "document"], ["Referer", "..."], ["Accept-Encoding", "gzip, deflate, br, zstd"],
  ["Accept-Language", "en-US,en;q=0.9"], ["Cookie", "sid=abc"]
]}
```

The template supplies order and name case; the values come from the request. Note that Chrome keeps
`sec-ch-ua*` in lower case even over HTTP/1.1, drops `priority`, and that Firefox drops `te`.
`{host}` is replaced with the real host. The engine always gets both lists, so it can switch when
ALPN picks HTTP/1.1 on a given connection.

Specs without an `http1` block (most ported profiles) use family rules: Chrome and Firefox rules
derived from the captures, Safari's order from published real requests (three variants by version),
and for other clients only the name case changes.

## Client hints

Chrome sends only low-entropy hints (`sec-ch-ua`, `-mobile`, `-platform`) by default. When a site
asks with an `Accept-CH` response header, Chrome sends high-entropy ones (architecture, bitness,
full version list, model, platform version, ...) on later requests to that origin. The
[`Browser`](../engine/sessions.md) class does this per origin, including `Critical-CH` retries.

The values must come from a real measurement, so they live in the spec:

```json
"client_hints": {
  "arch": "\"x86\"", "bitness": "\"64\"", "model": "\"\"", "wow64": "?0",
  "platform_version": "\"\"", "form_factors": "\"Desktop\"",
  "full_version_list": "\"Not:A-Brand\";v=\"99.0.0.0\", \"Google Chrome\";v=\"145.0.7632.6\", \"Chromium\";v=\"145.0.7632.6\""
}
```

!!! warning "Only `chrome145` has measured hint values"
    The other specs never send high-entropy hints rather than invent values. A site that sends
    `Accept-CH` and then expects the hints will see them missing on every other spec.

Brave has one more key, `accept_language_farble` (`{"base": "en-US,en", "q": ["0.5", ..., "0.9"]}`):
Brave varies the `q` value of Accept-Language per site and session, and `Browser("brave159")` does
the same.

## Apple app fields

The Apple app profiles (`tls/urlsession_*`, `tls/alamofire_*`, `tls/cfnetwork_*`) can carry three
extra fields:

| Field | Meaning |
|---|---|
| `apple` | `"urlsession"`, `"alamofire"` or `"cfnetwork"`: which Apple client's per-request header order and redirect rules to use (GET, POST, with cookies, after a redirected POST, HTTP/1.1). |
| `no_session_id` | Send an empty legacy session ID, as CFHTTPStream does. |
| `no_auto_accept_encoding` | Send no `Accept-Encoding` when the caller sets none. |

The details are on [Apple app profiles](../apple-networking.md).

## The `http3` block (captured, not sent)

Browsers switch to HTTP/3 over QUIC when a site advertises it. QUIC has its own fingerprint: the
Initial packet layout, a separate ClientHello (ALPN `h3`, no TCP-only extensions) and QUIC transport
parameters. `chromium159` and `firefox156` carry a captured `http3` block:

| | `chromium159` | `firefox156` |
|---|---|---|
| Connections captured | 8 | 8 |
| Destination / source connection ID length | 8 / 0 | 8, 9, 10 or 14 / 3 |
| First packet number | 1 | random, 4-845 |
| Datagram size | 1250 | 1252 |
| Padding | PADDING frames | trailing zeros |
| CRYPTO frame layout | `chaos` (random pieces, PING and PADDING mixed in) | `split` |
| Extension order | shuffled | shuffled, last 2 pinned |
| Transport parameter order | shuffled, with GREASE | fixed |

!!! info "Not sent yet"
    The engine builds its clients with HTTP/3 disabled, and the Go side ignores the `http3` block.
    reqfind records a server's `Alt-Svc: h3` but stays on HTTP/2. See
    [HTTP/3 and QUIC](../engine/http3.md).
