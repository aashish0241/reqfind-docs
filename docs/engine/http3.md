# HTTP/3 and QUIC

reqfind's engine does **not** send HTTP/3 yet. Every engine request goes over HTTP/2 or
HTTP/1.1 on TCP. What exists today is the measurement side: a tool that decrypts the QUIC Initial
packets of real browsers, and `http3` blocks in two specs that describe Chrome's and Firefox's
QUIC first flight. This page explains the current behaviour, what was built, the one HTTP/3
client in discovery, and the roadmap.

## Current behaviour

- The engine builds its clients with HTTP/3 disabled (`WithDisableHttp3()` in
  `native-src/hello/engine.go`). The `http3` block of a spec is ignored by the Go engine.
- A server's `Alt-Svc` header is **recorded, not used**:
    - `HelloResponse.alt_svc_h3` is `True` when any `Alt-Svc` value mentions `h3`.
    - `HelloSession.alt_svc` maps each origin to the last `Alt-Svc` value it sent.

```python
from reqfind.native import HelloSession

with HelloSession("chromium159") as s:
    r = s.request("GET", "https://example.com/")
    print(r.http_version)     # "HTTP/2.0" (or "HTTP/1.1"), never HTTP/3
    print(r.alt_svc_h3)       # True when the site advertises h3
    print(s.alt_svc)          # {"https://example.com": "<last Alt-Svc value>"}
```

!!! warning "Why this can matter"
    Chrome and Firefox move later requests to QUIC after they see `Alt-Svc: h3`. Staying on
    HTTP/2 is what a browser does on a network that blocks UDP, so it is not a contradiction by
    itself. But a site that sees every visit of a "Chrome" stay on HTTP/2 after advertising h3 can
    score it.

## What has been built

### tools/quic_capture.py

The QUIC counterpart of `tools/hello_capture.py`. A local UDP socket records a client's first
datagrams. Their Initial packets are decrypted with the keys anyone can derive from the
destination connection ID (RFC 9001, section 5.2; QUIC v1 and v2). Nothing is answered and
nothing leaves the machine. It decodes:

- the packet layer: version, connection ID lengths, token, packet-number length and value,
  datagram sizes, coalesced packets, and the frame layout (CRYPTO split and order, PING and
  PADDING, which Chrome scrambles on purpose: "chaos protection")
- the TLS ClientHello, reassembled from the CRYPTO frames
- the `quic_transport_parameters` extension (57): every parameter with its id, GREASE ids and
  values

```bash
python tools/quic_capture.py chromium -n 5                   # Playwright Chromium
python tools/quic_capture.py chromium -n 5 --executable /path/to/chrome
python tools/quic_capture.py firefox -n 5 --executable /usr/bin/firefox   # stock, via geckodriver
python tools/quic_capture.py curl chrome146 -n 3             # curl_cffi with http_version v3
python tools/quic_capture.py file capture.bin                # decode saved datagrams
python tools/quic_capture.py diff A.json B.json              # field-by-field comparison
```

`-n N` captures N fresh connections; fields that vary show as `{"varies": [...]}`. `-o` saves the
result and `--raw` keeps every packet. Turn a `--raw` capture into a spec block with:

```bash
python tools/hello_spec.py --h3 q.json --into reqfind/native/specs/chromium159.json
```

`--into` replaces only the `http3` block of an existing spec.

### The http3 spec block

`chromium159` and `firefox156` carry an `http3` block (8 captured connections each). Its keys:
`source`, `quic` (packet layout), `tls_min`, `tls_max`, `ciphers`, `compression`, `shuffle`,
`shuffle_pinned_tail`, `extensions` (including `quic_transport_parameters`) and
`transport_parameters`. See [Spec format](../profiles/spec-format.md).

The QUIC ClientHello differs from the TCP one: ALPN and ALPS are `h3`, there is no TLS GREASE
extension, and there are fewer extensions.

| | Chromium 159 | Firefox 156 |
|---|---|---|
| QUIC version | `0x1` | `0x1` |
| Destination CID length | 8 | varies: 8, 9, 10, 14 |
| Source CID length | 0 | 3 |
| Packet-number length | 1 | varies: 1 or 2 |
| First packet number | 1 | random, 4 to 845 seen |
| Datagram size | 1250 | 1252 |
| Padding | PADDING frames | trailing zero bytes |
| CRYPTO frame layout | `chaos` (scrambled) | `split` |
| TLS versions | TLS 1.3 only | TLS 1.3 only |
| Ciphers | `0x1301, 0x1302, 0x1303` | `0x1301, 0x1303, 0x1302` |
| Extension order | every extension shuffled | shuffled, with the last 2 extensions pinned |
| Transport parameter order | shuffled, with a GREASE parameter (value length 3 to 14) | fixed |
| Notable transport parameters | `google_connection_options` (`ORIG`), `version_information` (versions `0x1`) | `version_information` (versions `0x6b3343cf`, `0x1`), `min_ack_delay` (old draft id `0xff02de1a`), `max_ack_delay`, `active_connection_id_limit`, an unknown `0x1d` |

So Chrome randomizes the order of extensions and transport parameters and the CRYPTO layout,
while Firefox randomizes connection ID length, packet-number length and the first packet number,
but keeps its transport parameters in a fixed order.

Tests: `tests/test_quic.py` decodes the fixtures `tests/data/quic_real_*.json` and checks that the
spec blocks match them (`test_spec_http3_block_matches_fixture`).

## HTTP/3 in discovery today

The only HTTP/3 client reqfind uses is **niquests**, as the recipe `niquests/-/v3`. It goes
straight to QUIC, as if an `Alt-Svc: h3` had been seen. It is a plain client (no browser
fingerprint) and is tried only when the niquests extra is installed and `quick=False`.

```bash
URLLIB3_NO_OVERRIDE=true pip install "reqfind[niquests]"
```

```python
import reqfind
x = reqfind.Client.from_access("niquests/-/v3")
```

## Roadmap

- Send HTTP/3 from the engine with the QUIC first flight described by the `http3` spec block.
  `bogdanfinn/quic-go-utls` is already in the engine's dependency tree (pulled in by tls-client),
  so the building blocks are there.
- Switch to QUIC after `Alt-Svc: h3`, like the browsers.

Until then, HTTP/3 is listed as "not included" in every binding as well (see
[Bindings](../bindings/index.md)).

## See also

- [Engine internals](../hello-engine.md#http3-ech-tls-resumption)
- [Capturing and refreshing specs](../profiles/capturing.md)
