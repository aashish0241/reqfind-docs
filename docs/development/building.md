# Building the native library

reqfind's own HTTP engine is Go code in `native-src/hello`, built into a C shared library called
`libreqhello`. The Python package loads it with `ctypes`; the Rust crate loads the same file; and
two "all-in-one" shared libraries (`libreqfind-go.so`, `libreqfind.so`) and a pure Go package are
built from the same source. This page explains each build, the patches the build applies, and what
to rebuild after a change. The built files are not in git, so every fresh checkout needs at least
the first build below.

!!! info "Requirements"
    Go 1.27.5 or newer (the engine's `go.mod` declares `go 1.27.5`; the `build_hello.py`
    docstring still says 1.24, which is out of date), cgo with a C compiler, and network access
    for Go module downloads on the first build. For the Rust library: cargo.

## Overview

| Command | Output | Used by |
|---|---|---|
| `python tools/build_hello.py` | `reqfind/native/lib/libreqhello.so` (`.dylib` on macOS, `reqhello.dll` on Windows) | Python package, Rust crate `bindings/rust` |
| `python tools/build_hello.py --profiles` | `bindings/go-so/dist/libreqfind-go.so` + `reqfind.h` | any language through the C ABI |
| `python tools/build_hello.py --test [args]` | runs `go test` of the engine | development |
| `python tools/build_go.py` | regenerates `bindings/go/internal/` | the pure Go package |
| `bindings/rust-so/build.sh` | `bindings/rust-so/dist/libreqfind.so` + `reqfind.h` | any language through the C ABI |

```mermaid
flowchart TD
    SRC["native-src/hello (Go)"] --> P["temporary patched copies<br/>tls-client + uTLS"]
    P -->|build_hello.py| L["reqfind/native/lib/libreqhello.so"]
    P -->|build_hello.py --profiles<br/>+ specs + engine_specs.json| GS["bindings/go-so/dist/libreqfind-go.so"]
    P -->|build_go.py<br/>no uTLS patch, no real ECH| GO["bindings/go/internal/"]
    L -->|embedded by build.sh| RS["bindings/rust-so/dist/libreqfind.so"]
    L --> PY["Python (ctypes)"]
    L --> RC["Rust crate bindings/rust"]
```

## libreqhello: `tools/build_hello.py`

```bash
python tools/build_hello.py
# prints the output path, e.g. .../reqfind/native/lib/libreqhello.so
```

What it does:

1. Finds Go: `$GO`, else `go` on `PATH`, else `~/.local/opt/go/bin/go`. Without one it stops with
   `Go toolchain not found: install Go or set GO=/path/to/go`.
2. Downloads `github.com/bogdanfinn/tls-client` and `github.com/bogdanfinn/utls` (the versions in
   `native-src/hello/go.mod`), copies them to a temporary folder and patches the copies.
3. Writes a temporary `go.mod` that replaces both modules with the patched copies.
4. Runs `go build -buildmode=c-shared -trimpath -tags=reqfind_utls -ldflags="-s -w"` with
   `CGO_ENABLED=1`. The output name follows the host OS.
5. Deletes the generated C header next to the library.

The engine module (`native-src/hello/go.mod`) depends on `bogdanfinn/fhttp v0.7.4`,
`bogdanfinn/tls-client v1.18.1`, `bogdanfinn/utls v1.8.3-barnius` and `golang.org/x/net v0.59.0`.

### The patches

tls-client has no option for some things reqfind needs, so the build edits a temporary copy. A
plain `go build` of `native-src/hello` works too, but without these features:

| Patch | Where | Without it |
|---|---|---|
| Raw response header capture (`CaptureRawResponseHeaders`) on the HTTP/1.1 and HTTP/2 transports | tls-client `roundtripper.go` (`PATCHES`) | response headers come in random order |
| `headers_http1` hook: other headers when the server picks HTTP/1.1 | tls-client `roundtripper.go` | `headers_http1` is ignored |
| `no_session_id`: ClientHello with an empty legacy session ID | tls-client `roundtripper.go` | 32 random bytes are sent |
| `ECHConfigFor` hook: hands the engine's ECHConfigList to the TLS config | tls-client `roundtripper.go` + `reqfind_hooks.go` (`HOOKS`) | GREASE ECH only |
| Inner ClientHello for real ECH built from the spec, like Chromium | uTLS `u_conn.go` + `tools/patches/utls_reqfind_ech.go` (`UTLS_PATCHES`) | uTLS would use Go's default hello as the inner hello |
| HelloRetryRequest during real ECH returns `ErrReqfindECHHelloRetry`; the engine retries without ECH | uTLS `handshake_client_tls13.go` | |

Real ECH is switched on in the engine only when it is built with the tag `reqfind_utls`
(`native-src/hello/ech_utls.go`), which this script always sets. See
[Encrypted Client Hello](../engine/ech.md).

!!! warning "When upstream changes"
    Each patch replaces an exact piece of upstream source. If an anchor is not found exactly once,
    the build stops with `<module> changed: ... found N times in <file>, update the patches`.
    After bumping tls-client or uTLS in `go.mod`, expect to update `PATCHES` / `UTLS_PATCHES` in
    `tools/build_hello.py`.

### Checking the result

```bash
python -c "from reqfind.native import hello; print(hello.library_path(), hello.version())"
# .../reqfind/native/lib/libreqhello.so reqhello/5
```

A library without the `rh_request_bytes` symbol is rejected as too old
(`... is too old: run python tools/build_hello.py`). `REQFIND_HELLO_LIB` loads a library from
another path.

## Engine tests: `--test`

```bash
python tools/build_hello.py --test            # all Go tests of the engine
python tools/build_hello.py --test -run ECH   # only the ECH tests
```

Runs `go test -count=1 -tags=reqfind_utls` in `native-src/hello` with the same patched modules.
Extra arguments go to `go test`. `REQFIND_SPECS` is set to `reqfind/native/specs`, because the
ECH tests build real specs. The ECH tests run against Go's own `crypto/tls` ECH server on loopback
(given configs, configs from DNS, retry configs, a server without ECH, ECH off by default).
`tests/test_ech.py` calls this too, and also compares the engine's inner hello with a recorded
Chromium 159 capture.

## Go shared library: `--profiles`

```bash
python tools/build_hello.py --profiles
# bindings/go-so/dist/libreqfind-go.so (+ reqfind.h copied from bindings/rust-so)
```

Builds the same source with the extra tag `profiles`: `client.go` and `profiles_abi.go` add the
`reqfind_*` C functions, and the specs and `engine_specs.json` are copied into the build tree so
`go:embed` can include them. The result is one file with the engine and every profile. It exposes
the same ABI as the Rust library (see [Shared library](../bindings/shared-library.md)) and also the
`rh_*` functions of libreqhello.

## Pure Go package: `tools/build_go.py`

```bash
python tools/build_go.py
```

Regenerates the generated parts of `bindings/go`:

- `internal/hello`: `engine.go`, `spec.go`, `client.go`, `ech.go`, `ech_test.go` from
  `native-src/hello` (package renamed, marked "Code generated ... DO NOT EDIT") and the profile
  data (`data/specs`, `data/engine_specs.json`).
- `internal/tlsclient`: a copy of tls-client **with** the `build_hello.py` patches. It lives inside
  the package because a `replace` in its `go.mod` would not apply in programs that import it.

Then it runs `go mod tidy` and `go vet`.

!!! note "No real ECH in the Go package"
    The pure Go package does not get the patched uTLS or the `reqfind_utls` tag, so it sends
    GREASE ECH only, as the engine does without `ech="auto"`. See [Go package](../bindings/go.md).

## Rust shared library: `bindings/rust-so/build.sh`

```bash
python tools/build_hello.py       # first, if the Go engine changed
bindings/rust-so/build.sh         # cargo build --release, copies libreqfind.so and reqfind.h to dist/
```

`libreqfind.so` embeds `reqfind/native/lib/libreqhello.so` (loaded from memory at run time),
the specs and `engine_specs.json`. It is Linux x86-64 only (the crate refuses to compile on other
systems). Because it embeds libreqhello, **rebuild it after every libreqhello build** you want it
to carry; otherwise it keeps the older engine. `CARGO_TARGET_DIR` is honoured.

The Rust crate `bindings/rust` needs no build step of its own beyond `cargo build`; it loads
`libreqhello` from the Python package directory at run time.

Both `dist/` folders are git-ignored.

## After changing specs or the engine

| You changed | Then run |
|---|---|
| `native-src/hello/*.go` | `python tools/build_hello.py`, `python tools/build_hello.py --test`, `python tools/build_go.py`; rebuild `--profiles` and `build.sh` if you ship them |
| a spec in `reqfind/native/specs/` | `python tools/build_go.py` (the Go package embeds the specs), `python tools/gen_docs.py`; rebuild `--profiles` / `build.sh` if you ship them |
| `reqfind/native/data/engine_specs.json` (e.g. after `port_profiles.py`) | same as for a spec |
| tls-client or uTLS version in `go.mod` | all of the above; update the patch anchors if the build stops |

Then run the full test suite ([Setup and tests](contributing.md#running-the-tests)).
`tests/test_shared_libraries.py` checks that the Go and Rust libraries send the same bytes.

## Wheels and platforms

The library is built with cgo, so each file is for one OS and CPU. Today **only Linux x86-64 is
built** in this repository. The loader and the build script already know the macOS
(`libreqhello.dylib`) and Windows (`reqhello.dll`) names, but no such binaries have been made.

`pyproject.toml` lists `libreqhello.so`, `libreqhello.dylib` and `reqhello.dll` as package data
of `reqfind.native.lib`, so whichever file exists when the wheel is built goes into it. Because
the library is git-ignored, a wheel built from a fresh clone without running
`tools/build_hello.py` silently has **no engine**: curl and tls recipes then need curl_cffi or
tls-client, and hello recipes are unavailable.

!!! danger "Wheel tag concern"
    The wheel is currently tagged `py3-none-any` and the package claims
    `Operating System :: OS Independent`. With a Linux x86-64 `.so` inside, such a wheel installs
    on macOS, Windows and ARM machines where the bundled engine cannot load. Nothing in the
    repository (no `setup.py` override, no cibuildwheel, no manylinux build) makes the wheel
    platform-specific yet.

Recommended direction (not implemented):

- Build **platform wheels**, one per OS and architecture (for example
  `manylinux_x86_64`, `manylinux_aarch64`, `macosx_arm64`, `macosx_x86_64`, `win_amd64`),
  each with the matching library, for instance with
  [cibuildwheel](https://cibuildwheel.pypa.io/) and a Go toolchain in the build image.
- Mark the wheel as non-pure so the tag reflects the platform, and drop the
  "OS Independent" classifier.
- Add a "build libreqhello" step and a check that the library is inside the wheel
  (`unzip -l dist/*.whl | grep libreqhello`) to the [release checklist](../publishing.md).
- Optionally keep a pure `py3-none-any` fallback wheel without the engine, for platforms
  without a build.
