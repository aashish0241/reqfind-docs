# Bindings

reqfind's engine is not tied to Python. The same Go engine (libreqhello) and the same profiles are
available as a pure Go package, a Rust crate and two drop-in shared libraries with a C ABI, so
you can send the same bytes on the wire from Go, Rust, C, Node, PHP or anything that can load a
shared library. This page compares them so you can pick one. Discovery, challenge solving and
access-string search stay in Python: use reqfind in development to find a profile, then send with
it from any language.

## Overview

| Binding | Language | What it is | Needs at runtime | Built with |
|---|---|---|---|---|
| **Python package** `reqfind` | Python | The main library: discovery, access strings, `Client`, `HelloSession`, `Browser` | `reqfind/native/lib/libreqhello.so` (inside the package) | `python tools/build_hello.py` |
| [**Go package**](go.md) `bindings/go` | Go | Pure Go on the engine, API like curl_cffi's | nothing: no shared library, no cgo, no Python | `python tools/build_go.py` (generates `internal/`) |
| [**Rust crate**](rust.md) `reqhello` (`bindings/rust`) | Rust | Rust bindings that load libreqhello and the spec files | the `reqfind` package directory (library + specs) | `cargo build` |
| [**libreqfind.so**](shared-library.md) (`bindings/rust-so`) | any (C ABI) | One file built from Rust: engine and every profile embedded | nothing else | `bindings/rust-so/build.sh` |
| [**libreqfind-go.so**](shared-library.md) (`bindings/go-so`) | any (C ABI) | The same C ABI built from Go; same functions, profiles and bytes | nothing else | `python tools/build_hello.py --profiles` |

The two shared libraries export the same functions declared in `reqfind.h`.
`tests/test_shared_libraries.py` checks that they send the same bytes.

## What each one includes

| Feature | Python | Go package | Rust crate | Shared libraries |
|---|---|---|---|---|
| All profiles (`hello/`, `curl/`, `tls/`, `wreq/`, Apple) | yes | yes | yes | yes |
| Default browser headers, page visit vs `fetch()` | yes | yes | yes | yes |
| Cookies, redirects, proxy, timeout, HTTP/1.1 | yes | yes | yes | yes |
| Apple per-request header order and redirect rules | yes | yes | yes | yes |
| TLS resumption | yes | yes | yes | yes |
| GREASE ECH | yes | yes | yes | yes |
| Real ECH (`ech="auto"`) | **yes** | no | no | no (`reqfind_*` functions); `libreqfind-go.so` also exports `rh_request`, which accepts `"ech"` |
| `Browser` tab: subresources, client hints, referrer policy | yes | no | no | no |
| Discovery, challenge solving, warm-up, access strings | yes | no | no | no |
| Custom handshakes (JA3 + Akamai) | yes | no | no | no |
| HTTP/3 | no | no | no | no |
| WebSocket, streaming | no | no | no | no |

!!! warning "Apple rules are duplicated"
    The Apple header orders, redirect limits and cookie rules exist three times: in Python
    (`reqfind/native/apple.py`), in Rust (`bindings/rust/src/apple.rs`) and in Go
    (`native-src/hello/client.go`, used by the Go package and `libreqfind-go.so`). A change must
    be made in all three. See [Apple networking](../profiles/apple-apps.md).

!!! warning "Real ECH only in the Python build"
    Real ECH needs the patched uTLS and the build tag `reqfind_utls`. Only
    `python tools/build_hello.py` (and `--profiles`) builds with them. The Go package has neither,
    and the Rust code never sends the `"ech"` field. See [Encrypted Client Hello](../engine/ech.md).

## Platforms

Every binding is built per OS and CPU. Only **Linux x86-64** is built in this repository.
`libreqfind.so` refuses to compile on anything but Linux. The Go package builds wherever Go and
its dependencies build, but only Linux x86-64 was tested here.

!!! danger "One Go runtime per process"
    `libreqfind.so` embeds the Go engine and `libreqfind-go.so` *is* Go. Two Go runtimes in one
    process are not supported, so a Go program must not load either file. Go programs use the
    [Go package](go.md).

## Pick one

```mermaid
flowchart TD
    A{Your language?} -->|Python| P[reqfind package]
    A -->|Go| G[Go package bindings/go]
    A -->|Rust| R{Can you ship the reqfind package directory?}
    R -->|yes| RC[Rust crate reqhello]
    R -->|no, one file| SO[libreqfind.so]
    A -->|C, Node, PHP, other| SO2[libreqfind.so or libreqfind-go.so]
```

## Profile names

All bindings use reqfind's profile names: `hello/<spec>`, `curl/<profile>`, `tls/<identifier>`
and `wreq/<Profile>`. Find one with `reqfind find` (see
[Dev: find, Prod: pin](../guide/access-strings.md)), then use the profile part of the recipe key.
The [Profile catalog](../profiles/catalog.md) lists every name.
