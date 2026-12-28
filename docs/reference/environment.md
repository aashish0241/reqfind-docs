# Environment variables

This page lists every environment variable reqfind reads, at runtime and in its developer tools
and tests. Runtime variables are few: proxies, the engine choice, the library path and ECH. There
is **no** variable for the recipe cache or cookie file paths: pass `Client(cache=...)` and
`Client(cookies=...)` instead.

## Runtime

| Variable | Default | Effect |
|---|---|---|
| `RE_PROXY_URL` | unset | Proxy URL such as `http://user:pass@host:port`. reqfind adds a sticky session id: an existing `session-<id>` in the username is replaced with `session-<token>`, otherwise `,session-<token>` is appended to the username. Read from the environment or the nearest `.env` file |
| `PROXY_URL` | unset | Proxy gateway as `host:port:user:pass` (exactly three colons). Becomes `http://user:pass@host:<port>`, where the port is picked from a sticky range of 100 ports by the session token. Read from the environment or the nearest `.env` file |
| `REQFIND_ENGINE` | unset | Only the value `packages` is checked: `curl/` and `tls/` recipes then use the `curl_cffi` and `tls-client` packages instead of the native engine, and `engine.available()` returns False. Any other value, or unset, uses the engine when the library loads |
| `REQFIND_HELLO_LIB` | unset | Path to the engine library. Used as is, even if the file does not exist. Unset: the first of `libreqhello.so`, `libreqhello.dylib`, `reqhello.dll` found in `reqfind/native/lib/` |
| `REQFIND_ECH` | `grease` | Default for the `ech` option of `HelloSession` and `Browser` (and so of `Client`'s engine sessions): `grease` or `auto`. Any other value raises `ValueError` when a session is created. See [ECH](../engine/ech.md) |
| `REQFIND_ECH_RESOLVER` | empty (system DNS) | Default for `ech_resolver`: a DoH URL such as `https://cloudflare-dns.com/dns-query`. Empty = the nameservers in `/etc/resolv.conf` |
| `NO_COLOR` | unset | Any non-empty value turns off colour in `reqfind find` output. Colour is also off when stdout is not a terminal |

An explicit keyword argument always wins over the variable (`HelloSession(ech="grease")` ignores
`REQFIND_ECH`; `Client(proxy=...)` is tried before `RE_PROXY_URL` and `PROXY_URL`).

### The .env fallback

`RE_PROXY_URL` and `PROXY_URL` are read from the environment first. If unset, reqfind walks up
from the current directory and reads the **first** `.env` file it finds (it stops there, even if
the key is missing). Lines must look like `RE_PROXY_URL=...`; quotes around the value are removed.
No other variable is read from `.env`.

```bash
# .env
RE_PROXY_URL=http://user:pass@gw.example.net:8000
```

!!! note "Proxy recipes only"
    The proxy is used only by recipes with the `proxy` route: the proxy stages at the end of
    discovery (when `use_proxy=True`), or a pinned proxy recipe. A proxy recipe with no proxy
    configured gives a `Response` with `error="no proxy configured"`.

## Install time

| Variable | Effect |
|---|---|
| `URLLIB3_NO_OVERRIDE=true` | Set it when installing the `niquests` extra, so urllib3-future does not replace your `urllib3`: `URLLIB3_NO_OVERRIDE=true pip install "<wheel>[niquests]"` |

## Development and tests

These are read by the tools in `tools/`, the test suite and the bindings, not by the installed
package.

| Variable | Read by | Default | Effect |
|---|---|---|---|
| `GO` | `tools/build_hello.py`, `tools/build_go.py`, `tools/ech_capture.py`, `tools/engine_compare.py` | `go` on `PATH`, then `~/.local/opt/go/bin/go` | Path to the Go toolchain |
| `REQFIND_SPECS` | engine Go tests (`native-src/hello/ech_test.go`, `bindings/go/internal/hello/ech_test.go`) | set by `build_hello.py --test` | Directory of the hello specs |
| `REQFIND_LIVE` | `tests/test_live_*.py`; `bindings/go/reqfind_test.go` | unset | `1` runs the live Python tests against real sites. The Go live tests run when it is set to any value |
| `REQFIND_APPLE_LAB` | `tests/test_apple.py` | `~/ios-native-emulation/lab` | The Apple lab server; its test is skipped when absent |
| `REQFIND_TLS_CLIENT_LIB` | `tools/hello_capture.py` | the library inside the installed `tls_client` package | Path to tls-client's shared library for `hello_capture.py tls` |
| `REQFIND_DIR` | `bindings/rust/examples/get.rs` | `../../reqfind` from the crate | The Python package directory the Rust example opens |
| `CARGO_TARGET_DIR` | `bindings/rust-so/build.sh` | `target` | Where Cargo builds; `build.sh` copies `libreqfind.so` from it |

`build_hello.py` also sets `CGO_ENABLED=1` for the Go build.

## Not variables

- The recipe cache (`~/.cache/reqfind/recipes.json`) and cookie store
  (`~/.cache/reqfind/cookies.json`) have no environment override. Change them with
  `Client(cache=...)` and `Client(cookies=...)`.
- The JavaScript challenge sandbox runs Node with an empty environment, except `TZ`.

## See also

- [Proxies and IP family](../guide/proxies.md)
- [Configuration](../guide/configuration.md)
- [Encrypted Client Hello](../engine/ech.md)
