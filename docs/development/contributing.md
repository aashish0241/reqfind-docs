# Setup and tests

This page gets a development checkout running: a virtual environment with the right extras, the
Go toolchain for the native engine, browsers for the capture tools, and the test suite. It ends
with the conventions the code follows and how to build this documentation site locally.

## What you need

| Tool | Needed for | Required? |
|---|---|---|
| Python 3.10+ | everything (`requires-python = ">=3.10"`; the suite was last run on 3.14) | yes |
| Go 1.27.5 | building `libreqhello` and the Go bindings (`native-src/hello/go.mod` says `go 1.27.5`) | yes, for the engine |
| A C toolchain (cgo) | `go build -buildmode=c-shared` | yes, for the engine |
| Node.js on `PATH` | the JavaScript challenge sandbox and its tests | optional |
| Playwright browsers | capture tools, `tools/h2_echo.py`, `reqfind record`, spec refresh | optional (dev tools) |
| geckodriver + selenium | capturing a stock (non-Playwright) Firefox | optional |
| Rust / cargo | `bindings/rust` and `bindings/rust-so` | optional |

!!! note "Go version"
    The engine's `go.mod` declares `go 1.27.5` (`tools/ech_lab` and `tools/bench_server` declare
    `go 1.27`). Use Go 1.27.5 or newer.

## Set up a checkout

```bash
git clone <repository-url> reqfind
cd reqfind                         # the folder with pyproject.toml
python3 -m venv .venv
. .venv/bin/activate
URLLIB3_NO_OVERRIDE=true pip install -e ".[dev,all]"
```

The extras come from `pyproject.toml`:

| Extra | Installs | Why |
|---|---|---|
| *(core)* | `requests>=2.31` | production runs on the own engine; nothing else is required |
| `curl` | `curl_cffi>=0.7` | curl recipes when the engine is missing; profile porting |
| `httpx` | `httpx[http2]>=0.27` | the `httpx` client |
| `tls` | `tls-client>=2.0` | tls recipes when the engine is missing; profile porting |
| `geoip` | `camoufox[geoip]` | GeoLite2 database for `Client(geoip=True)` |
| `niquests` | `niquests>=3.15` | the `niquests` client (HTTP/1.1, 2 and 3) |
| `httpx2` | `httpx2>=2.16` | the `httpx2` client |
| `all` | all of the above | |
| `dev` | `pytest>=8`, `curl_cffi>=0.7`, `playwright`, `h2>=4`, `cryptography>=42` | tests and dev tools (`h2` is for `tools/h2_echo.py`, `cryptography` for `tools/quic_capture.py`) |

!!! warning "niquests and urllib3"
    `niquests` (part of `all`) pulls in `urllib3-future`, which replaces the `urllib3` module
    unless it is installed with `URLLIB3_NO_OVERRIDE=true`. Without that variable, plain
    `requests` silently changes what it sends. With `uv`, also pass
    `--no-binary-package urllib3-future`.

Then build the native library and install the browsers the tools use:

```bash
python tools/build_hello.py              # -> reqfind/native/lib/libreqhello.so (needs Go)
python -m playwright install chromium firefox
```

`build_hello.py` finds Go in this order: the `GO` environment variable, `go` on `PATH`,
then `~/.local/opt/go/bin/go`. If none exists it stops with
`Go toolchain not found: install Go or set GO=/path/to/go`. See
[Building the native library](building.md) for what the build does.

!!! tip "Check the engine loads"
    ```bash
    python -c "from reqfind.native import hello; print(hello.available(), hello.version())"
    # True reqhello/5
    ```
    If it prints `False`, the library is missing or too old. `REQFIND_HELLO_LIB=/path/to/lib`
    points the loader at a library elsewhere.

After changing package metadata (extras, package data), run `pip install -e .` again so the
local `reqfind.egg-info/` is refreshed. A stale one can still list removed extras and files.

## Running the tests

`pyproject.toml` sets `testpaths = ["tests"]`. There is no `conftest.py`, no custom markers and
no pytest plugins. From the repository root:

```bash
python3 -m pytest -q
```

The tests use local servers and local sockets; they do not need the internet. Tests whose
requirements are missing are **skipped**, not failed, so read the skip lines.

!!! info "Last full run"
    2026-12-28, with all libraries built, Go 1.27.5, Rust 1.101, Node, curl_cffi 0.17.1,
    tls-client 2.0.0, h2, httpx, httpx2, niquests and cryptography installed:
    **364 passed, 9 skipped** in about 4 minutes. The skips were six tests that need the
    `camoufox[geoip]` database and the three live tests. Binding tests: `cargo test` in
    `bindings/rust` (13 passed) and `bindings/rust-so` (2 passed), `go test ./...` in
    `bindings/go` (passed).

### What each test file needs

| Test file | Covers | Needs (skipped otherwise) |
|---|---|---|
| `test_access.py` | access strings, production mode, `find`, Scrapy export, CLI | nothing extra |
| `test_apple.py` | Apple profiles against recorded native-client captures | libreqhello; the lab test also needs the Apple lab (`REQFIND_APPLE_LAB`, default `~/ios-native-emulation/lab`) |
| `test_browser.py` | `Browser`: hints, subresources, referrer policy, handoff, pacing, async, drift | libreqhello |
| `test_challenges.py` | JS challenges without a browser (PoW + Node sandbox) | Node for the sandbox tests |
| `test_client.py` | discovery, cache, cookie retry, `ip_version` against a fake server | httpx for some tests, tls-client for one |
| `test_clients.py` | niquests, httpx2, and mapping of removed client names | each client's package |
| `test_ech.py` | real ECH of the engine against a Chromium capture | Go **and** libreqhello (runs `build_hello.py --test`) |
| `test_engine.py` | curl/tls/custom recipes on the own engine | libreqhello, `hpack` |
| `test_fingerprint.py` | profile data, header shaping, candidate order, cookie store, block detection | curl_cffi for one test |
| `test_first_http1.py` | first request to an HTTP/1.1-only server | libreqhello |
| `test_g2_parse.py` | G2 RSS parsing (`tools/g2_reviews.py`) | the `tools/` folder |
| `test_handshakes.py` | tls-client recipes and custom handshakes | tls-client, curl_cffi, camoufox GeoIP data, libreqhello, Node (per test) |
| `test_hello.py` | libreqhello and hello specs against recorded real browsers | libreqhello, `hpack` |
| `test_live_capterra.py` | live capterra.com | **network** and `REQFIND_LIVE=1` |
| `test_live_g2.py` | live g2.com | **network** and `REQFIND_LIVE=1` |
| `test_options.py` | constructor options of `Client`, `HelloSession` and `Browser`: keyword-only, invalid values rejected | libreqhello for the engine-class tests |
| `test_quic.py` | QUIC Initial decoding and the `http3` spec block | the `tools/` folder |
| `test_shared_libraries.py` | `libreqfind.so` (Rust) and `libreqfind-go.so` (Go): same ABI and bytes | the built shared libraries in `bindings/*/dist/` |
| `test_sites.py` | site rules, cookieless hosts | nothing extra |
| `test_transport.py` | bodies, cookies, timeouts, headers compared with curl_cffi, tls-client, wreq behaviour | libreqhello, `h2` |

Useful variations:

```bash
# what the release checklist runs (no live tests)
python3 -m pytest -q --ignore=tests/test_live_g2.py --ignore=tests/test_live_capterra.py

# one file, verbose skip reasons
python3 -m pytest tests/test_hello.py -rs

# live checks against the real sites (network, use sparingly)
REQFIND_LIVE=1 python3 -m pytest tests/test_live_capterra.py tests/test_live_g2.py

# Go tests of the engine, with the build patches (ECH against a local server)
python tools/build_hello.py --test -run ECH
```

!!! warning "Live tests hit real sites"
    The live tests send real requests to capterra.com and g2.com. Bursts can get your IP
    blocked for a while. Run them rarely and never in a loop.

!!! note "Tests import tools"
    Several tests (`test_quic.py`, `test_ech.py`, `test_browser.py`, `test_hello.py`, and others)
    import modules from `tools/`. The sdist prunes `tools/`, so running the suite from an
    unpacked sdist fails at collection. Only `test_g2_parse.py` guards its import. Run the
    tests from a git checkout.

## Code conventions

`pyproject.toml` configures ruff (`[tool.ruff]`: line length 120, Python 3.10 target, rules
`E F W B UP SIM ARG RET PLW`; `bindings/`, `native-src/` and `docs/` are excluded). Check before
you commit:

```bash
uvx ruff check reqfind tests tools
```

There is no formatter configuration; the code follows a consistent style. Keep to it:

- `from __future__ import annotations` at the top of modules; type hints on public functions.
- Lines up to 120 characters; `# noqa: E402` marks the deliberate late imports in `tools/`.
- Module docstrings explain *why* and show the command lines (see any file in `tools/`).
- Plain English in messages and docs: short sentences, measured facts with their date.
- Shipped data (specs, ported profiles, site rules) is JSON in the package; it is regenerated
  by a tool, not edited by hand, unless the tool says otherwise.

## Adding a feature safely

1. **Measure first.** Wire-level behaviour (ClientHello, HTTP/2 frames, header order) must
   come from a real browser or client, captured with the [tools](tools.md), not from memory.
2. **Record a reference.** Put the capture in `tests/data/` and write a test that compares
   against it. Existing tests do this for every spec (`hello_real_*`, `h1_real_*`,
   `peet_real_*`, `quic_real_*`, `ech_real_*`).
3. **Keep the engine and the bindings in step.** After changing `native-src/hello`, specs or
   `engine_specs.json`, rebuild `libreqhello`, regenerate the Go package with
   `python tools/build_go.py`, and rebuild the shared libraries if you ship them
   ([Building](building.md#after-changing-specs-or-the-engine)).
4. **Run the whole suite** with the library built, and read the skip list.
5. **Update the docs**: the relevant page here, the [changelog](changelog.md) under
   *Unreleased*, and `README.md` only if the overview, install or quick start changed (it is a
   short overview that links to these docs). If specs changed, regenerate the catalog
   (below).
6. **Do not touch real sites from tests.** Use the local fake servers; live checks stay behind
   `REQFIND_LIVE=1`.

## Building these docs

The site is MkDocs Material, configured in `mkdocs.yml` at the repository root.

```bash
pip install mkdocs-material
mkdocs serve          # live preview at http://127.0.0.1:8000
mkdocs build          # static site in site/
```

The profile catalog is generated from the shipped data, so it cannot drift from the code:

```bash
python tools/gen_docs.py        # rewrites docs/profiles/catalog.md
```

Run it after changing `reqfind/native/specs/` or `reqfind/native/data/engine_specs.json`. The
site build does not run it for you.
