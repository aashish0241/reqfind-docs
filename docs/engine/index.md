# The engine: libreqhello

reqfind sends browser-fingerprint requests through its own native engine, **libreqhello**. It is
a small C shared library written in Go. Inside it are uTLS (for the TLS ClientHello) and patched
copies of tls-client and fhttp (for HTTP/2 and HTTP/1.1). Python loads it with `ctypes` and talks
to it in JSON. This page explains what the engine is, why it exists, how a request flows through
it, what it reproduces and which builds exist. For the byte-level details, see
[Engine internals](internals.md).

!!! tip "You rarely call the engine directly"
    `reqfind.Client`, access strings and `reqfind find` all use the engine for `hello/`, `curl/`,
    `tls/` and `wreq/` recipes. Use the lower-level [HelloSession and Browser](sessions.md) only
    when you want to control every header yourself, or simulate a browser tab.

## Why reqfind has its own engine

- **No extra packages in production.** The core install depends only on `requests`. You do not
  need `curl_cffi` or the `tls_client` package: the 55 curl_cffi profiles and 83 tls-client
  identifiers were ported to the engine and give the same bytes on the wire. Speed, memory and
  capabilities against each package are measured in
  [curl_cffi vs reqfind's engine](../research/curl-cffi-vs-engine.md) and
  [tls-client vs reqfind's engine](../research/tls-client-vs-engine.md).
- **Byte-exact specs.** A *hello spec* is a JSON file that describes the whole ClientHello and the
  HTTP/2 preface. Nothing is inherited from a built-in profile. The shipped specs were captured
  from real browsers and checked field by field (see [Spec format](../profiles/spec-format.md)
  and [Capturing](../profiles/capturing.md)).
- **Things other clients get wrong.** For example Firefox's GREASE ECH payload and its constant
  ClientHello size, Firefox dropping `session_ticket` when it resumes, or response headers in
  server order.

## How a request flows

```mermaid
flowchart LR
    A["reqfind.Client / HelloSession / Browser<br/>(Python)"] -->|"JSON + raw body"| B["ctypes"]
    B --> C["rh_request_bytes()<br/>C ABI"]
    C --> D["Go engine<br/>(native-src/hello)"]
    D --> E["uTLS<br/>ClientHello from the spec"]
    D --> F["fhttp / tls-client (patched)<br/>HTTP/2 frames, HTTP/1.1"]
    E --> G(("network"))
    F --> G
```

1. Python builds the request: the spec, the headers in wire order (and an HTTP/1.1 version of
   them), cookies, proxy and options.
2. `ctypes` calls `rh_request_bytes` with the JSON and the raw body. ctypes releases the GIL, so
   many requests can run at once.
3. The Go engine finds or creates the session's client, builds the ClientHello from the spec with
   uTLS and sends the request over HTTP/2 or HTTP/1.1.
4. The engine returns JSON (status, protocol, headers in server order, TLS resumption, ECH result)
   and the decoded body as raw bytes.
5. Python stores cookies, follows redirects and hands you a response.

!!! note "Who owns what"
    The library never follows redirects and keeps no cookies. Python owns both, so every redirect
    hop gets browser-correct headers and all cookies live in one `http.cookiejar` jar.

## What the engine reproduces

| Layer | What you get |
|---|---|
| TLS | Every cipher (GREASE included), compression methods, every extension with explicit values, extension order fixed or shuffled like Chrome, key shares, GREASE ECH lengths and cipher suites, BoringSSL-style padding, ALPS (old and new codepoint), trust anchors, raw bytes for unknown extensions |
| TLS resumption | The second connection of a session resumes TLS 1.3 with `pre_shared_key`, like a browser. Firefox specs leave out `session_ticket` when resuming |
| HTTP/2 | SETTINGS in order, WINDOW_UPDATE, pseudo-header order, HEADERS priority, PRIORITY frames |
| Headers | Sent exactly as given, in that order. Response headers come back in the order the server sent them |
| HTTP/1.1 | When the server picks HTTP/1.1, the headers are reshaped from the spec's captured `http1` template: Host first, `Connection: keep-alive` in its place, the browser's name case, HTTP/2-only headers dropped |
| Cookies | One jar per session; the `Cookie` header is placed where the browser family puts it |
| Redirects | Followed in Python; each hop gets its cookies, method changes (POST to GET) and credential rules |
| Bodies | gzip, deflate, br and zstd decoded in the library. A body that is cut off raises an error; it is never returned as complete |
| Subresources | `Browser` loads stylesheets, scripts and images of a page like the browser (opt-in) |
| ECH | GREASE ECH by default; real ECH from DNS with `ech="auto"` (see [Encrypted Client Hello](ech.md)) |
| HTTP/3 | Not sent yet (see [HTTP/3 and QUIC](http3.md)) |

## Profiles the engine can send

| Recipe client | Profiles | Source |
|---|---|---|
| `hello/<spec>` | 8 captured specs: `brave159`, `chrome145`, `chrome156`, `chromium159`, `firefox146`, `firefox156`, `firefox158`, `okhttp5` | `reqfind/native/specs/*.json` |
| `curl/<profile>` | 55 curl_cffi 0.17.1 profiles plus 9 aliases | `reqfind/native/data/engine_specs.json` |
| `tls/<identifier>` | 83 tls-client 2.0.0 identifiers plus 72 Apple app profiles | `engine_specs.json` |
| `wreq/<Profile>` | 139 wreq 0.13.1 profiles (sent as `hello/wreq:<Profile>`) | `engine_specs.json` |

See the [Profile catalog](../profiles/catalog.md) for every name. In Python:

```python
from reqfind import engine
from reqfind.native import hellospec

hellospec.names()      # ['brave159', 'chrome145', ..., 'okhttp5']
engine.names("curl")   # 55 names (aliases such as "chrome" are not listed)
engine.names("tls")    # 83 names
engine.names("wreq")   # 139 names
```

A `curl/` or `tls/` recipe falls back to the `curl_cffi` or `tls-client` package only when the
library is missing, the profile is newer than the bundled specs, or you set
`REQFIND_ENGINE=packages` (see [Environment variables](../reference/environment.md)).

## The library file

| | |
|---|---|
| Location | `reqfind/native/lib/` inside the installed package |
| File names tried (in order) | `libreqhello.so`, `libreqhello.dylib`, `reqhello.dll` |
| Override | `REQFIND_HELLO_LIB=/path/to/libreqhello.so` (used as is) |
| Current version | `reqhello/5` |
| Built from | `native-src/hello/` with `python tools/build_hello.py` |

Check it from Python:

```python
from reqfind.native import hello

hello.available()      # True when the library loads
hello.version()        # 'reqhello/5'
hello.library_path()   # .../reqfind/native/lib/libreqhello.so
```

When the library cannot be found, `HelloSession(...)` and `Browser(...)` raise:

```text
HelloError: libreqhello not found: run `python tools/build_hello.py` or set REQFIND_HELLO_LIB
```

An old build without `rh_request_bytes` raises `HelloError: <path> is too old: run
`python tools/build_hello.py``.

??? info "What happens without the library"
    - `hello.available()` and `engine.available()` return False; `engine.names(...)` returns `[]`.
    - `curl/` and `tls/` recipes use the `curl_cffi` or `tls-client` packages if installed.
    - `hello/` recipes are skipped in discovery.
    - `tls/` recipes cannot pin `ip_version` (tls-client cannot pin the IP family).
    - Apple profiles: tls-client sends plain Safari for the `urlsession_ios_*` and
      `alamofire_ios_*` versions it can map; `_local`, `macos` and `cfnetwork` profiles fail.

## Platforms

The library is built per operating system and CPU architecture (cgo). The build script picks the
file name for the host: `.so` on Linux, `.dylib` on macOS, `.dll` on Windows.

!!! warning "Only Linux x86-64 is built in this repository"
    The loader and the build script support macOS and Windows names, but no such binaries exist
    here. The library is not tracked in git (`/reqfind/native/lib/*` is in `.gitignore`), so a
    fresh checkout must run `python tools/build_hello.py` before building a wheel. A wheel carries
    the one library it was built with. See [Building the native library](../development/building.md).

## The patched builds

tls-client has no option for some things reqfind needs, and stock uTLS cannot build a
browser-shaped inner hello for real ECH. `tools/build_hello.py` therefore builds against
**temporary, patched copies** of both modules. Nothing is patched in your Go module cache.

| Module (version in `go.mod`) | Patch | Without it |
|---|---|---|
| `bogdanfinn/tls-client` v1.18.1 | Capture raw response headers (HTTP/1.1 and HTTP/2 transports) | Response headers in random order |
| | `headers_http1` hook: other headers when ALPN picks HTTP/1.1 | The HTTP/2 header layout is sent over HTTP/1.1 |
| | `ECHConfigFor` hook where the TLS connection is made | Real ECH never sent |
| | `no_session_id`: empty legacy session ID | 32 random bytes |
| `bogdanfinn/utls` v1.8.3-barnius | `u_conn.go`, `handshake_client_tls13.go` and `tools/patches/utls_reqfind_ech.go`: the ECH inner hello built from the spec like Chromium's | Stock uTLS encrypts Go's default hello (3 ciphers, no ALPN) |

The build also sets the Go build tag **`reqfind_utls`**. The file `native-src/hello/ech_utls.go`
is compiled only with this tag and turns real ECH on. A plain `go build` without the tag or the
patches works, but sends GREASE ECH only.

Other modules: `bogdanfinn/fhttp` v0.7.4, `golang.org/x/net` v0.59.0. Go 1.27.5 is required by
`go.mod`.

```bash
python tools/build_hello.py              # reqfind/native/lib/libreqhello.so (tag reqfind_utls)
python tools/build_hello.py --profiles   # bindings/go-so/dist/libreqfind-go.so (tags profiles,reqfind_utls)
python tools/build_hello.py --test       # go test of the engine with the patches and tags
```

The script looks for Go in `GO`, then `go` on `PATH`, then `~/.local/opt/go/bin/go`.

## Where to go next

- [HelloSession and Browser](sessions.md): the Python classes on top of the engine.
- [Encrypted Client Hello](ech.md): GREASE and real ECH.
- [HTTP/3 and QUIC](http3.md): status and roadmap.
- [Engine internals](internals.md): verification results, header rules, limits.
- [Bindings](../bindings/index.md): the same engine from Go, Rust and C.
- [curl_cffi vs reqfind's engine](../research/curl-cffi-vs-engine.md) and
  [tls-client vs reqfind's engine](../research/tls-client-vs-engine.md): wire equality, speed,
  memory and features compared.
