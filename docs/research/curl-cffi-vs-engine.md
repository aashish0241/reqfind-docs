# curl_cffi vs reqfind's engine

This report compares the two ways reqfind can send a browser fingerprint: the **curl_cffi**
package (curl-impersonate) and reqfind's own engine, **libreqhello**. It covers how each one is
built, whether they put the same bytes on the wire, how fast they are, how much memory they use,
and what each can and cannot do. Read it when deciding which engine to use, or what to improve
in reqfind's engine next.

!!! abstract "Key findings"
    - **Same bytes on the wire for all 55 curl_cffi profiles.** Every ClientHello field and the
      HTTP/2 preface match over 20 connections each. The 12 newest (Chrome 150–154, Safari 27,
      Firefox 153–160) were ported from curl_cffi 0.17.1 on 2026-12-28; before that the engine
      had 43 of 55.
    - **Speed is close for normal requests**, and reqfind is **about 60% faster with 8 threads**
      on one session (2,731 vs 1,719 requests/s).
    - **curl_cffi is faster for new connections and large downloads**: a new TLS session takes
      4.4 ms vs 6.0 ms, and a 50 MB body 0.14 s vs 0.48 s.
    - **reqfind uses much more memory on large bodies**: 279 MB peak vs 86 MB for a 50 MB
      download, because the body is copied several times between Go, C and Python.
    - **Capabilities differ**: reqfind can send any handshake described in a spec, and adds
      captured real-browser specs, Firefox's exact GREASE ECH, real ECH and Apple app profiles.
      curl_cffi has HTTP/3, WebSockets, streaming responses and native asyncio, which reqfind's
      engine does not.

Measured 2026-12-28 on Linux x86-64 (16 cores, kernel 7.0), Python 3.13, curl_cffi 0.17.1,
libreqhello `reqhello/5`, with [`tools/engine_compare.py`](#reproduce). Everything ran against
local servers; nothing was sent to the internet.

## How each engine is built

```mermaid
flowchart LR
    subgraph curl_cffi
        A1["Python<br/>curl_cffi.requests"] -->|cffi| B1["_wrapper.abi3.so<br/>libcurl-impersonate"]
        B1 --> C1["BoringSSL<br/>(TLS)"]
        B1 --> D1["nghttp2 / ngtcp2 + nghttp3<br/>(HTTP/2, HTTP/3)"]
    end
    subgraph reqfind
        A2["Python<br/>reqfind / HelloSession"] -->|"ctypes, JSON + raw body"| B2["libreqhello.so<br/>(Go, native-src/hello)"]
        B2 --> C2["uTLS<br/>(TLS, built from the spec)"]
        B2 --> D2["patched tls-client / fhttp<br/>(HTTP/2, HTTP/1.1)"]
    end
```

| | curl_cffi | reqfind's engine |
|---|---|---|
| Native library | `libcurl/8.23.0-IMPERSONATE` (C), statically linked into `_wrapper.abi3.so` | `libreqhello.so` (Go 1.27.5, cgo), loaded with `ctypes` |
| TLS | **BoringSSL**, Chrome's own TLS library | **uTLS** (bogdanfinn fork v1.8.3), Go's TLS rewritten so every ClientHello field can be set |
| HTTP | nghttp2 (HTTP/2), ngtcp2 + nghttp3 (HTTP/3) | patched fhttp and tls-client (HTTP/2, HTTP/1.1) |
| Where a profile lives | Compiled-in settings per browser (cipher list, curves, extension order, HTTP/2 settings). Custom fingerprints through `ja3=`, `akamai=` and `extra_fp=` | A **hello spec** (JSON): every ClientHello field and the HTTP/2 preface, written explicitly. See [Spec format](../profiles/spec-format.md) |
| How profiles are made | Written by the curl-impersonate maintainers | Captured from real installed browsers (`hello/`), or copied byte-for-byte from curl_cffi, tls-client and wreq and checked (`curl/`, `tls/`, `wreq/`) |
| Python boundary | cffi calls into libcurl; the response body is passed back through write callbacks | One call per request: JSON in, JSON plus the raw body out |
| Who follows redirects and keeps cookies | libcurl | Python (the engine never does), so every redirect hop gets browser-correct headers |

## Same bytes on the wire

Every profile in curl_cffi's `BrowserType` was sent 20 times through curl_cffi and 20 times
through reqfind's engine, using the bundled `curl/<profile>` spec, to a local TLS server that
records the raw ClientHello and the HTTP/2 preface. All fields were compared: version, ciphers,
extensions and their values, order, key shares, GREASE, padding, GREASE ECH, record sizes,
HTTP/2 SETTINGS, WINDOW_UPDATE, priority and pseudo-header order. Random fields are compared as
the set of values seen.

| Result | Profiles | Count |
|---|---|---|
| **Identical** (ported earlier, curl_cffi 0.16.0) | `chrome99` … `chrome146`, `chrome99_android`, `chrome131_android`, `edge99`, `edge101`, `safari153` … `safari2601` (desktop and iOS), `firefox133` … `firefox147`, `tor145`, and the `safari15_3`-style aliases | **43** |
| **Identical** (ported 2026-12-28, curl_cffi 0.17.1) | `chrome150`, `chrome151`, `chrome151_macos`, `chrome152`, `chrome152_macos`, `chrome154`, `safari270`, `safari270_ios`, `firefox153`, `firefox154`, `firefox155`, `firefox160` | **12** |
| Differs | none | 0 |

The first run of this comparison, before porting, showed the 12 newest as *not ported*.
`tools/port_profiles.py` then recorded them from curl_cffi 0.17.1 and wrote a spec for each
only after reqfind's engine reproduced it with 0 differing fields. The aliases now point to
the newest profiles: `chrome` → `chrome154`, `safari` → `safari270`, `firefox` →
`firefox160`, so discovery tries those first.

!!! note "One apparent difference that is not real"
    In a first run, `chrome146` showed different GREASE ECH lengths. Chrome picks one of 144,
    176, 208 or 240 at random for each connection, and curl_cffi's 20 connections happened
    never to draw 208. Both engines send the same four lengths.

The ported specs copy curl_cffi exactly, including its mistakes against real browsers (see
[ClientHello comparison](clienthello-comparison.md)). reqfind's `hello/` specs are captured
from real browsers instead, and curl_cffi has no equivalent of those.

## Speed and memory

Both engines used the same profile (`chrome145`) against a local Go HTTP/2 server
(`tools/bench_server`), each in its own process. The numbers are the median of 3 runs.

| Workload | curl_cffi | reqfind | Better |
|---|---|---|---|
| Sequential, one session: median latency | 1.00 ms | 1.13 ms | about equal |
| Sequential, one session: 95th percentile | 1.38 ms | 1.55 ms | about equal |
| Sequential, one session: requests/s | 992 | 902 | about equal (curl_cffi +10%) |
| 8 threads on one shared session: requests/s | 1,719 | **2,731** | **reqfind, +59%** |
| New session per request (TLS handshake), median | **4.37 ms** | 6.02 ms | **curl_cffi, −1.7 ms** |
| One 50 MB download | **0.14 s** | 0.48 s | **curl_cffi, 3.4× faster** |
| Memory after the small-request tests | 35 MB | 51 MB | curl_cffi (Go runtime adds ~16 MB) |
| Peak memory with the 50 MB download | **86 MB** | 279 MB | **curl_cffi** |

What the numbers mean:

- **Threads:** the Go engine handles requests on many goroutines and `ctypes` releases the
  GIL during the call, so 8 threads share one session well. A curl_cffi `Session` serialises
  more of its work.
- **New connections:** the gap of about 1.7 ms per TLS handshake comes from building the
  ClientHello from the spec and setting up a new Go client. It only matters when every request
  opens a new session.
- **Large bodies:** reqfind's engine reads the whole body into Go memory, copies it into a C
  buffer (`C.CBytes`), and Python copies it again into a `bytes` object. With decoding, a
  50 MB body briefly takes about 4–5 times its size. curl_cffi writes the body straight into
  one Python buffer.
- **Typical scraping** (pages and API responses up to a few MB on a kept session) is
  dominated by the network, where the two engines are effectively the same.

## Capabilities

| Feature | curl_cffi | reqfind's engine |
|---|---|---|
| Any ClientHello from a description (every extension value, order, raw unknown extensions) | Partly (`ja3`, `akamai`, `extra_fp`; the base profile overrides some fields, see [Firefox TLS handshakes](firefox-tls-handshakes.md)) | **Yes**, the spec is the whole handshake |
| Profiles captured from real browsers and checked field by field | No | **Yes** (`brave159`, `chromium159`, `chrome156`, `firefox156`, `firefox158`, …) |
| Firefox GREASE ECH (payload length, cipher, constant hello size) | Wrong, like the other libraries ([ClientHello comparison](clienthello-comparison.md)) | **Correct** |
| Real ECH from the site's DNS record | No | **Yes**, `ech="auto"` ([Encrypted Client Hello](../engine/ech.md)) |
| iPhone and Mac app clients (URLSession, Alamofire, CFNetwork) | No | **Yes** ([Apple app profiles](../profiles/apple-apps.md)) |
| tls-client and wreq profiles | No | **Yes** (83 and 139, ported) |
| Same engine from Go, Rust and C | No | **Yes** ([Bindings](../bindings/index.md)) |
| Browser-tab header rules (client hints, subresources, referrer) | No | **Yes** (`Browser`, [HelloSession and Browser](../engine/sessions.md)) |
| HTTP/3 (QUIC) | **Yes** | No (captures exist, see [HTTP/3 and QUIC](../engine/http3.md)) |
| WebSockets | **Yes** | No |
| Streaming responses (read the body in chunks) | **Yes** | No, the whole body is kept in memory |
| Native asyncio | **Yes** (`AsyncSession`) | Through worker threads (`AsyncHelloSession`) |
| Newest browser profiles | `chrome154`, `firefox160`, `safari270` | The same (all 55 ported), plus captured Chrome 159, Brave 159 and Firefox 158 |
| Platforms | Linux, macOS, Windows wheels | Linux x86-64 only (built in this repository) |
| Extra install needed | The package (a 39 MB native library) | None: the 14 MB engine ships inside the reqfind wheel |

## What this means for reqfind

reqfind keeps its own engine as the default. It matches curl_cffi byte for byte where
curl_cffi is right, goes further where curl_cffi is wrong or has no profile, and handles
concurrent scraping faster. curl_cffi remains the fallback when the library is missing or
`REQFIND_ENGINE=packages` is set.

Gaps worth closing, most useful first:

1. ~~Port the 12 newer curl_cffi profiles.~~ Done on 2026-12-28 (see above).
2. **Cut the large-body copies.** Let Python read the body directly from the Go buffer, or
   stream it in chunks, so a download costs about one copy of its size. This closes the memory
   and speed gap on big bodies.
3. **Faster new sessions.** Cache the parsed spec and the uTLS hello template per spec, so a
   new session does not rebuild them.
4. **Streaming responses and WebSockets** through the impersonated session.
5. **HTTP/3**, only where a browser would use it (after `Alt-Svc`); the largest of these jobs.

!!! note "A curl_cffi quirk the port copies"
    curl_cffi 0.17's `chrome152`, `chrome152_macos` and `chrome154` end every request with
    `Cache-Control: max-age=0`, which real Chrome only sends on a reload. The `curl/` recipes
    copy it, as they copy everything; `tls/` identifiers that borrow these headers leave it out.
    See [Profile families](../profiles/families.md#curl-ported-from-curl_cffi).

## Reproduce

```bash
python tools/engine_compare.py fingerprints        # handshake comparison, about 2 minutes
python tools/engine_compare.py bench --runs 3      # speed and memory, needs Go
```

Both need the `dev` extra (curl_cffi) and a built `libreqhello` (`python tools/build_hello.py`).
The benchmark builds `tools/bench_server` (Go) and runs it on `127.0.0.1`. Results change with
the machine, so compare engines within one run.

## See also

- [How curl_cffi impersonation works](curl-cffi-impersonate.md)
- [ClientHello comparison](clienthello-comparison.md): real browsers vs curl_cffi, tls-client, rnet and primp
- [The engine: libreqhello](../engine/index.md) and [Engine internals](../engine/internals.md)
- [Capturing and refreshing specs](../profiles/capturing.md)
