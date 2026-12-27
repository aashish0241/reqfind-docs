# Spec format

A **hello spec** is a plain JSON object that describes one client completely: its TLS ClientHello,
its HTTP/2 connection preface, and its request headers. reqfind's engine (`libreqhello`) builds every
handshake from the spec and inherits nothing from a built-in profile. Specs are normally generated
from a capture, not written by hand (see [Capturing and refreshing specs](capturing.md)), but the
format is simple and stable. This page is the complete reference: every top-level key, every
extension type the engine accepts, the HTTP/2 and HTTP/3 blocks, and how specs are loaded and
validated. For what the values *mean* on the wire, read [What a profile contains](anatomy.md).

## Where specs live

| Location | Contents |
|---|---|
| `reqfind/native/specs/<name>.json` | The captured `hello/` specs, one file each |
| `reqfind/native/data/engine_specs.json` | The ported `curl/`, `tls/`, `wreq/` and Apple specs, deduplicated, with a name table per client |

## Loading a spec

```python
from reqfind.native import hellospec, hello

hellospec.names()                    # ['brave159', 'chrome145', ..., 'okhttp5']
spec = hellospec.load("chromium159") # a shipped spec by name
spec = hellospec.load("wreq:Opera131")         # a ported wreq profile (any case), with wreq's headers
spec = hellospec.load("/path/to/mine.json")    # a file: the path must end in .json and exist
hellospec.family(spec)               # "chrome" (or "other" when the key is missing)
hello.validate(spec)                 # raises HelloError("invalid hello spec: ...") if the engine rejects it
```

`load` raises `FileNotFoundError` for an unknown name, listing the known ones. The ported
`curl/` and `tls/` specs are reached with `reqfind.engine.bundled("curl", "chrome146")` or
`bundled("tls", "urlsession_ios_26_5")`.

`HelloSession` and `Browser` accept a name, `wreq:<Profile>`, a path, or (`HelloSession` only) a
dict, and validate it at construction:

```python
from reqfind.native import HelloSession
with HelloSession("/path/to/mine.json") as s:
    r = s.request("GET", "https://example.com/", headers=[("user-agent", "...")])
```

## Top-level keys

| Key | Type | Needed | Read by | Meaning |
|---|---|---|---|---|
| `name` | string | yes | both | Spec name, used in errors and logs |
| `family` | `"chrome"` \| `"firefox"` \| `"safari"` \| `"app"` \| `"other"` | recommended | both | Browser family. Decides cookie position, HTTP/1.1 rules without a template, discovery order. `firefox` also drops `session_ticket` from a resuming ClientHello. Missing = `other` |
| `source` | object | no | Python | Provenance: `connections`, `extension_orders_seen`, `client`, `profile`, and sometimes `browser`, `version`, `origin`, `note` |
| `tls_min`, `tls_max` | string | no | engine | `"TLS1.0"`, `"TLS1.1"`, `"TLS1.2"`, `"TLS1.3"` (also `"1.2"`, `"1.3"`). Defaults `TLS1.2` and `TLS1.3` |
| `ciphers` | array | yes | engine | Cipher suites in order: numbers, `"0x1301"`-style strings, or `"GREASE"` |
| `compression` | array of int | no | engine | Compression methods. Default `[0]` |
| `shuffle` | `"none"` \| `"chrome"` | no | engine | `chrome` = new random extension order per connection, GREASE, `padding` and `pre_shared_key` fixed. Default: no shuffle |
| `extensions` | array of objects | yes | engine | The extensions in order, see [Extension types](#extension-types) |
| `http2` | object | yes for HTTP/2 | engine | The HTTP/2 preface, see [The `http2` block](#the-http2-block) |
| `no_session_id` | bool | no | engine | Send an empty legacy session ID (CFHTTPStream). Needs reqfind's patched build |
| `no_auto_accept_encoding` | bool | no | engine | Send no `Accept-Encoding` when the caller gives none (the HTTP stack would add one) |
| `headers` | array of `[name, value]` | recommended | Python | The browser's top-level navigation headers over HTTP/2, in wire order, lower-case names |
| `http1` | object | no | Python | `{"headers": [[name, value], ...]}`: the HTTP/1.1 template, see [Headers](#headers-http1-and-client-hints) |
| `client_hints` | object | no | Python (`Browser`) | Measured high-entropy client-hint values |
| `accept_language_farble` | object | no | Python (`Browser`) | Brave's per-site Accept-Language: `{"base": "en-US,en", "q": ["0.5", ...]}` |
| `apple` | `"urlsession"` \| `"alamofire"` \| `"cfnetwork"` | no | Python | Apple client whose per-request header order and redirect rules apply |
| `http3` | object | no | nobody yet | The captured QUIC fingerprint, see [The `http3` block](#the-http3-block) |

*Needed* is what a usable profile should have; the engine itself fills defaults (TLS 1.2-1.3, compression `[0]`, no shuffle) and accepts a spec without the others. The engine ignores keys it does not know, so the Python-only keys are safe.

## Value names

Lists of groups, signature algorithms and versions accept a JSON number, a `"0x..."` or decimal
string, or a name. A name followed by a space and anything else (`"X25519 (29)"`) is also accepted.

| Kind | Names |
|---|---|
| Groups (`supported_groups`, `key_share`) | `GREASE`, `X25519MLKEM768` (4588), `X25519` (29), `X448` (30), `P-256` (23), `P-384` (24), `P-521` (25), `ffdhe2048` (256), `ffdhe3072` (257), `ffdhe4096` (258), `X25519Kyber768Draft00` (25497), `SecP256r1MLKEM768` (4587) |
| Signature algorithms | `GREASE`, `ecdsa_secp256r1_sha256`, `ecdsa_secp384r1_sha384`, `ecdsa_secp521r1_sha512`, `rsa_pss_rsae_sha256`, `rsa_pss_rsae_sha384`, `rsa_pss_rsae_sha512`, `rsa_pkcs1_sha256`, `rsa_pkcs1_sha384`, `rsa_pkcs1_sha512`, `ecdsa_sha1`, `rsa_pkcs1_sha1`, `ed25519`, `ed448`, `rsa_pss_pss_sha256`, `rsa_pss_pss_sha384`, `rsa_pss_pss_sha512`, `mldsa44` (0x0904), `mldsa65` (0x0905), `mldsa87` (0x0906) |
| Versions (`supported_versions`) | `GREASE`, `TLS1.3`, `TLS1.2`, `TLS1.1`, `TLS1.0`, `1.3`, `1.2` |
| Certificate compression | `zlib` (1), `brotli` (2), `zstd` (3) |
| Ciphers | numbers, `"0x..."` strings, or `GREASE` |

`GREASE` is a placeholder: the engine puts a random GREASE value there on each connection.

## Extension types

Each item of `extensions` is an object with a `type` and the fields that type needs. The order of
the list is the order on the wire (unless `shuffle` is `chrome`). An unknown type is rejected with
`unknown extension type "<type>"`.

| `type` (aliases) | Number | Fields | Notes |
|---|---|---|---|
| `grease` | random GREASE | none | A GREASE extension; place it where the browser does |
| `sni` | 0 | none | Filled with the request host (or the `server_name` override) |
| `status_request` | 5 | none | OCSP stapling |
| `supported_groups` | 10 | `groups` | See [Value names](#value-names) |
| `ec_point_formats` | 11 | `formats` | Default `[0]` |
| `signature_algorithms` | 13 | `algorithms` | |
| `alpn` | 16 | `protocols` | For example `["h2", "http/1.1"]` |
| `sct` (`signed_certificate_timestamp`) | 18 | none | |
| `padding` | 21 | none | BoringSSL-style padding; the second ClientHello after a HelloRetryRequest is not padded |
| `ems` (`extended_master_secret`) | 23 | none | |
| `compress_certificate` | 27 | `algorithms` | `zlib`, `brotli`, `zstd` |
| `record_size_limit` | 28 | `limit` | Firefox: 16385 |
| `delegated_credentials` | 34 | `algorithms` | Signature algorithm names |
| `session_ticket` | 35 | none | Dropped from resuming hellos when `family` is `firefox` |
| `pre_shared_key` | 41 | none | Sent only when a session is resumed. Keep it last |
| `supported_versions` | 43 | `versions` | |
| `psk_key_exchange_modes` | 45 | `modes` | Default `[1]` (PSK with DHE) |
| `signature_algorithms_cert` | 50 | `algorithms` | |
| `key_share` | 51 | `shares` | Group names; a `GREASE` share gets a one-byte key, others a real key |
| `alps` (`application_settings`) | 17513 / 17613 | `codepoint`, `protocols` | `codepoint` 17513 = old ALPS codepoint; any other value = the new one (17613) |
| `trust_anchors` | 51764 | `ids` | Trust-anchor IDs as hex strings |
| `grease_ech` (`encrypted_client_hello`) | 65037 | `cipher_suites`, `payload_lens` | `cipher_suites`: `[{"kdf": 1, "aead": 1}, ...]`; `payload_lens`: plaintext lengths (the 16-byte tag is added on the wire). One suite and one length are drawn per connection. This is also the slot where a real ECH extension goes when ECH is on |
| `renegotiation_info` | 65281 | none | |
| `raw` | `code` | `code`, `data` | Any extension as bytes: `data` is hex. Code 51764 (trust anchors) gets one order per process when the captured list is unsorted, like Chrome before 154 |

`ExtSpec` also has a `style` field that the engine does not read. The spec generator writes every
extension it does not know as `raw` with the captured bytes, so a capture never loses data. Shipped
Chrome specs carry their trust anchors as `{"type": "raw", "code": 51764, "data": "..."}`.

Example items:

```json
{"type": "supported_groups", "groups": ["GREASE", "X25519MLKEM768", "X25519", "P-256", "P-384"]}
{"type": "key_share", "shares": ["GREASE", "X25519MLKEM768", "X25519"]}
{"type": "alps", "codepoint": 17613, "protocols": ["h2"]}
{"type": "grease_ech", "cipher_suites": [{"kdf": 1, "aead": 1}, {"kdf": 1, "aead": 3}], "payload_lens": [224]}
{"type": "record_size_limit", "limit": 16385}
{"type": "raw", "code": 51764, "data": "00b80582df13..."}
```

## The `http2` block

```json
"http2": {
  "settings": [[1, 65536], [2, 0], [4, 6291456], [6, 262144]],
  "window_update": 15663105,
  "pseudo_order": [":method", ":authority", ":scheme", ":path"],
  "header_priority": {"stream_id": 0, "stream_dep": 0, "exclusive": true, "weight": 256},
  "priority_frames": []
}
```

| Key | Type | Meaning |
|---|---|---|
| `settings` | array of `[id, value]` | The SETTINGS frame, in this order. Ids: 1 header table size, 2 enable push, 3 max concurrent streams, 4 initial window size, 5 max frame size, 6 max header list size, 8 enable CONNECT protocol, 9 no RFC 7540 priorities |
| `window_update` | int | Connection WINDOW_UPDATE increment |
| `pseudo_order` | array of strings | Pseudo-header order. Default `[":method", ":authority", ":scheme", ":path"]` |
| `header_priority` | object or `null` | Priority on the first HEADERS frame: `stream_id`, `stream_dep`, `exclusive`, `weight`. `null` = no priority on the HEADERS frame |
| `priority_frames` | array of the same objects | PRIORITY frames sent after the preface (none in the shipped browser specs) |

`weight` is 1 to 256: the value on the wire plus one, as RFC 9113 defines it. A tls.peet.ws reply
shows the same 1-256 value.

## Headers, `http1` and client hints

`headers` is the captured navigation as `[name, value]` pairs, lower-case names, wire order, without
pseudo-headers and without `cookie`. reqfind's header builder derives every request kind from it
(see [What a profile contains](anatomy.md#request-headers)). `HelloSession` itself sends exactly the
headers you pass; `Browser` and `Client` recipes build them from this list.

`http1.headers` is the HTTP/1.1 template: the same navigation over plain HTTP, with the browser's
name case, `Connection` at its place, and `Referer` and `Cookie` at theirs. The `Host` value is
`"{host}"` (or `""`) and is replaced. Only names, order and case are taken from it; values come from
the request. Without the block, family rules apply.

`client_hints` keys (values exactly as sent, quotes included):

| Key | Header |
|---|---|
| `arch` | `sec-ch-ua-arch` |
| `bitness` | `sec-ch-ua-bitness` |
| `full_version_list` | `sec-ch-ua-full-version-list` |
| `model` | `sec-ch-ua-model` |
| `platform_version` | `sec-ch-ua-platform-version` |
| `wow64` | `sec-ch-ua-wow64` |
| `form_factors` | `sec-ch-ua-form-factors` |

## The `http3` block

Written by `tools/hello_spec.py --h3` from a QUIC capture. The engine does not read it yet (HTTP/3
is not sent); it documents the browser's QUIC fingerprint for future use. A value that varied
between captured connections is stored as a sorted list of the values seen.

| Key | Meaning |
|---|---|
| `source` | `connections`, `client`, `profile` of the capture |
| `quic.version` | QUIC version, for example `"0x1"` |
| `quic.dcid_len`, `quic.scid_len` | Destination and source connection ID lengths |
| `quic.pn_len` | Packet-number length |
| `quic.first_pn` | First packet number, or `{"random": [min, max]}` |
| `quic.datagram_size` | UDP datagram size of the first flight |
| `quic.packets_per_datagram` | Coalesced packets per datagram |
| `quic.padding` | `"frames"` (PADDING frames) or `"trailing_zeros"` |
| `quic.crypto_layout` | How the ClientHello is cut into CRYPTO frames: `"chaos"` (Chrome: random pieces in random order with PING and PADDING), `"split"` (Firefox: tail and head in one packet, middle in the next), `"ordered"` |
| `tls_min`, `tls_max`, `ciphers`, `compression` | The ClientHello sent over QUIC (TLS 1.3 only) |
| `shuffle` | `"all"` (every extension shuffled) or `"none"`. QUIC hellos carry no GREASE extension |
| `shuffle_pinned_tail` | Number of trailing extensions that keep their place (Firefox: 2) |
| `extensions` | As above, plus `{"type": "quic_transport_parameters"}` (57) |
| `transport_parameters.order` | `"shuffle"` or `"fixed"` |
| `transport_parameters.params` | Each parameter: `id`, `name`, `id_hex`, and `hex` (exact value bytes) and/or `value`; `{"type": "grease"}` for a GREASE parameter. `initial_source_connection_id` has `value: "scid"`; `version_information` has `chosen`, `available` and `grease_position` |
| `transport_parameters.grease_value_lens` | `[min, max]` length of GREASE parameter values |

## A minimal spec

This is enough for the engine to connect (it passes `hello.validate`). It is not a browser: real
profiles should come from a capture.

```json
{
  "name": "mini",
  "family": "other",
  "tls_min": "TLS1.2",
  "tls_max": "TLS1.3",
  "ciphers": ["0x1301", "0x1302", "0xc02f"],
  "extensions": [
    {"type": "sni"},
    {"type": "ems"},
    {"type": "supported_groups", "groups": ["X25519", "P-256"]},
    {"type": "ec_point_formats"},
    {"type": "signature_algorithms", "algorithms": ["ecdsa_secp256r1_sha256", "rsa_pss_rsae_sha256", "rsa_pkcs1_sha256"]},
    {"type": "alpn", "protocols": ["h2", "http/1.1"]},
    {"type": "key_share", "shares": ["X25519"]},
    {"type": "psk_key_exchange_modes"},
    {"type": "supported_versions", "versions": ["TLS1.3", "TLS1.2"]},
    {"type": "pre_shared_key"}
  ],
  "http2": {
    "settings": [[1, 65536], [4, 131072]],
    "window_update": 12517377,
    "pseudo_order": [":method", ":path", ":authority", ":scheme"],
    "header_priority": null,
    "priority_frames": []
  },
  "headers": [["user-agent", "mini/1.0"], ["accept", "*/*"], ["accept-encoding", "gzip"]]
}
```

## Validation

`hello.validate(spec)` asks the engine to build the ClientHello and HTTP/2 profile without
connecting (the C function `rh_validate`). It returns nothing on success and raises
`HelloError("invalid hello spec: ...")` otherwise, for example:

```text
invalid hello spec: unknown extension type "bogus"
invalid hello spec: unknown value "nope"
invalid hello spec: unknown TLS version "TLS1.4"
```

Validation checks what the engine reads. It does not check that the spec matches any real browser:
for that, capture it and diff (see [Capturing and refreshing specs](capturing.md#verify-byte-exactness)).
`tests/test_hello.py` validates every shipped spec.
