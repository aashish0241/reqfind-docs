# tls-client vs reqfind's engine

This report compares the **tls-client** package (bogdanfinn's Go library, used from Python
through the `tls_client` package) with reqfind's own engine, **libreqhello**. The two are
closely related: reqfind's engine is built on tls-client. The report covers how they differ in
structure, whether they put the same bytes on the wire, how fast they are, how much memory they
use, and what each can and cannot do.

!!! abstract "Key findings"
    - **Same bytes on the wire for all 83 tls-client identifiers.** Every ClientHello field and
      the HTTP/2 preface match over 20 connections each.
    - **tls-client is faster on small requests**: 0.82 ms vs 1.21 ms per request on one
      session, and 2,749 vs 1,895 requests/s with 8 threads. Both use the same Go core, so the
      gap is reqfind's per-request work in Python.
    - **New connections are close**: 7.3 ms vs 8.6 ms per TLS handshake.
    - **reqfind is much better on large bodies**: a 50 MB download takes 0.61 s vs 2.38 s
      (about 4× faster), with half the peak memory (279 MB vs 581 MB). The `tls_client` package
      passes the body as base64 inside JSON.
    - **reqfind adds** captured real-browser specs, any handshake from a spec, real ECH,
      measured Apple app clients, response headers in server order and the curl_cffi and wreq
      profiles. tls-client's own identifiers stay available as `tls/<identifier>`.

Measured 2026-12-28 on Linux x86-64 (16 cores), Python 3.13, `tls_client` 2.0.0 (tls-client
v1.16.0 inside), libreqhello `reqhello/5` (tls-client v1.18.1, patched), with
[`tools/engine_compare.py`](#reproduce). Everything ran against local servers; nothing was sent
to the internet.

## How each engine is built

```mermaid
flowchart LR
    subgraph tls_client["tls_client package"]
        A1["Python<br/>tls_client.Session"] -->|"ctypes, JSON<br/>(bodies as base64)"| B1["tls-client-linux-*.so<br/>(Go, tls-client v1.16.0)"]
        B1 --> C1["uTLS v1.7.8<br/>(built-in profiles)"]
        B1 --> D1["fhttp v0.6.9<br/>(HTTP/2, HTTP/1.1)"]
    end
    subgraph reqfind
        A2["Python<br/>reqfind / HelloSession"] -->|"ctypes, JSON<br/>+ raw body bytes"| B2["libreqhello.so<br/>(Go, tls-client v1.18.1, patched)"]
        B2 --> C2["uTLS v1.8.3<br/>(ClientHello from the spec)"]
        B2 --> D2["fhttp v0.7.4<br/>(HTTP/2, HTTP/1.1)"]
    end
```

| | `tls_client` package | reqfind's engine |
|---|---|---|
| Native library | `tls-client-linux-ubuntu-amd64.so` (17 MB), tls-client v1.16.0 | `libreqhello.so` (14 MB), tls-client v1.18.1 with reqfind's patches |
| TLS and HTTP | bogdanfinn uTLS v1.7.8 and fhttp v0.6.9 | bogdanfinn uTLS v1.8.3 and fhttp v0.7.4 |
| Where a profile lives | A `ClientIdentifier` compiled into the Go library, or a custom profile from `ja3_string`, `h2_settings`, `supported_versions` and similar options | A **hello spec** (JSON) that writes out every ClientHello field and the HTTP/2 preface. See [Spec format](../profiles/spec-format.md) |
| Python boundary | One ctypes call per request: JSON in, JSON out; request and response bodies are base64 strings inside the JSON | One ctypes call per request: JSON in, JSON out, with the body passed as raw bytes next to it |
| Redirects and cookies | Followed in Python by the package (`followRedirects` is off in the Go call) | Followed in Python by reqfind, so every redirect hop gets browser-correct headers |
| Headers | The caller sends the header set and `header_order` | reqfind builds the browser's headers per request kind (page, `fetch()`, image) |

reqfind's patches to tls-client add response headers in the order the server sent them, a
separate header list when the server picks HTTP/1.1, ClientHellos with an empty session ID, and
real ECH. See [Building the native library](../development/building.md#the-patches).

## Same bytes on the wire

Every tls-client identifier was sent 20 times through the `tls_client` library and 20 times
through reqfind's engine, using the bundled `tls/<identifier>` spec, to a local TLS server that
records the raw ClientHello and the HTTP/2 preface. All fields were compared; random fields
(GREASE values, GREASE ECH length, Chrome's extension shuffle) are compared as the set of values
seen.

| Group | Identifiers | Result |
|---|---|---|
| Chrome | `chrome_103` … `chrome_152`, with `_PSK` and `_PSK_PQ` variants | identical |
| Brave | `brave_146`, `brave_146_PSK` | identical |
| Safari and iOS | `safari_15_6_1`, `safari_16_0`, `safari_ios_15_5` … `safari_ios_26_0`, `safari_ipad_15_6` | identical |
| Firefox | `firefox_102` … `firefox_148`, with `_PSK` variants | identical |
| Opera | `opera_89`, `opera_90`, `opera_91` | identical |
| OkHttp | `okhttp4_android_7` … `okhttp4_android_13` | identical |
| Apps and others | `zalando_*`, `nike_*`, `mms_ios*`, `mesh_*`, `confirmed_*`, `cloudscraper` | identical |
| **Total** | | **83 of 83 identical** |

!!! note "One deliberate difference"
    tls-client's `chrome_133` offers `h3` in its ALPN over TCP. No browser does that, so the
    port leaves it out, and this comparison ignores it. Everything else is copied exactly,
    including tls-client's own mistakes against real browsers (see
    [ClientHello comparison](clienthello-comparison.md)).

## Speed and memory

Both engines used the same identifier (`chrome_146`, extension order shuffled per connection)
against a local Go HTTP/2 server (`tools/bench_server`), each in its own process. The numbers
are the median of 3 runs.

| Workload | tls-client | reqfind | Better |
|---|---|---|---|
| Sequential, one session: median latency | **0.82 ms** | 1.21 ms | **tls-client, −0.4 ms** |
| Sequential, one session: 95th percentile | **1.30 ms** | 1.91 ms | tls-client |
| Sequential, one session: requests/s | **1,231** | 797 | tls-client, +54% |
| 8 threads on one shared session: requests/s | **2,749** | 1,895 | tls-client, +45% |
| New session per request (TLS handshake), median | **7.26 ms** | 8.58 ms | tls-client, −1.3 ms |
| One 50 MB download | 2.38 s | **0.61 s** | **reqfind, 3.9× faster** |
| Memory after the small-request tests | 47 MB | 51 MB | about equal |
| Peak memory with the 50 MB download | 581 MB | **279 MB** | **reqfind, half** |

What the numbers mean:

- **Small requests:** both engines run the same tls-client core in Go, so the 0.4 ms gap per
  request is reqfind's own work on each call. reqfind sends the whole spec as JSON with every
  request, and its Python layer does more per request (header building, cookie jar, response
  object). This is the main thing to improve, and it is tracked as a follow-up.
- **New connections:** the gap of 1.3 ms per handshake has the same cause plus building the
  ClientHello from the spec. It only matters when every request opens a new session.
- **Large bodies:** the `tls_client` package base64-encodes the body inside the JSON reply, so
  Python decodes about 67 MB of text into 50 MB of bytes, and several copies exist at once.
  reqfind passes the body as raw bytes (libreqhello 5), which is why it is 4× faster and needs
  half the memory. reqfind still copies the body more than curl_cffi does (see
  [curl_cffi vs reqfind's engine](curl-cffi-vs-engine.md)).
- **Typical scraping** (pages and API responses up to a few MB, network round trips of tens of
  milliseconds) is dominated by the network: a 0.4 ms difference per request is rarely
  visible.

## Capabilities

| Feature | `tls_client` package | reqfind's engine |
|---|---|---|
| tls-client's 83 identifiers | **Yes** | **Yes** (ported, byte-identical) |
| Custom fingerprint from a description | Partly: JA3 string, HTTP/2 settings and a few extension options | **Yes**, the spec is the whole handshake, including raw unknown extensions |
| Profiles captured from real browsers and checked field by field | No | **Yes** (`brave159`, `chromium159`, `chrome156`, `firefox156`, `firefox158`, …) |
| Firefox GREASE ECH and cipher list as real Firefox | No ([ClientHello comparison](clienthello-comparison.md)) | **Yes** |
| Real ECH from the site's DNS record | No | **Yes**, `ech="auto"` ([Encrypted Client Hello](../engine/ech.md)) |
| Measured iPhone and Mac app clients (URLSession, Alamofire, CFNetwork) | No | **Yes** ([Apple app profiles](../profiles/apple-apps.md)) |
| curl_cffi and wreq profiles | No | **Yes** (55 and 139, ported) |
| Response headers in server order | No (random order) | **Yes** |
| Browser headers built per request kind, client hints, subresources | No, the caller supplies them | **Yes** (`Browser`, [HelloSession and Browser](../engine/sessions.md)) |
| Same engine from Go, Rust and C | Go library only | **Yes** ([Bindings](../bindings/index.md)) |
| Raw bytes for large bodies | No (base64 in JSON) | **Yes** |
| Asyncio | `AsyncSession`, worker threads | `AsyncHelloSession`, worker threads |
| Platforms (Python package) | Linux, macOS and Windows libraries | Linux x86-64 only (built in this repository) |
| Extra install needed | The package and its 17 MB library | None: the 14 MB engine ships inside the reqfind wheel |

## What this means for reqfind

The `tls_client` package is not needed: reqfind sends every tls-client identifier with the same
bytes, adds what tls-client lacks, and handles large bodies far better. tls-client remains the
fallback only where libreqhello is missing or `REQFIND_ENGINE=packages` is set.

Gaps worth closing, most useful first:

1. **Cut reqfind's per-request overhead.** Send the spec to the engine once per session instead
   of with every request, and profile the Python side of `HelloSession.request`. Target:
   match tls-client's 0.8 ms per request on one session.
2. **Faster new sessions**, by caching the parsed spec and the prepared ClientHello per spec.
3. **Fewer body copies**, to come closer to curl_cffi on large downloads.
4. **macOS and Windows builds** of the engine, which the `tls_client` package already has.

## Reproduce

```bash
python tools/engine_compare.py fingerprints --library tls        # handshake comparison
python tools/engine_compare.py bench --library tls --runs 3      # speed and memory, needs Go
```

Both need the `tls-client` package (`pip install tls-client==2.0.0`) and a built `libreqhello`
(`python tools/build_hello.py`). The benchmark builds `tools/bench_server` (Go) and runs it on
`127.0.0.1`. Results change with the machine, so compare engines within one run.

## See also

- [curl_cffi vs reqfind's engine](curl-cffi-vs-engine.md)
- [ClientHello comparison](clienthello-comparison.md)
- [Profile families](../profiles/families.md): how the `tls/` profiles were ported and verified
- [The engine: libreqhello](../engine/index.md) and [Engine internals](../engine/internals.md)
