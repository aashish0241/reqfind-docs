# Tools

The `tools/` folder holds the developer scripts behind reqfind: capturing what real browsers send,
turning captures into specs, porting other libraries' profiles, building the engine, comparing
against lab captures, and a few site scripts that double as examples. None of them ship in the
wheel or the sdist. Run them from the repository root with the dev extras installed
([Setup](contributing.md)).

!!! warning "Some tools overwrite files or use the network"
    Most capture tools only talk to local sockets. A few rewrite shipped data or contact
    third-party servers. Check the [side effects table](#side-effects-at-a-glance) before running
    a tool you do not know, and review `git diff` afterwards.

## Capture

These tools record exactly what a client puts on the wire. They run a local server or socket;
nothing leaves the machine unless noted.

| Tool | Purpose | Usage |
|---|---|---|
| `hello_capture.py` | Capture and decode the raw TLS ClientHello of any client, byte for byte: record version, session ID, key-share sizes, GREASE values and positions, padding, GREASE ECH payload, ALPS, total size | `python tools/hello_capture.py {curl,native,hello,tls,primp,rnet,chromium,firefox,diff,h1,peet} [args] [-n N] [-o OUT] [--raw] [--executable BIN] [--headed] [--driver auto\|playwright\|selenium]` |
| `quic_capture.py` | Capture and decode the QUIC Initial packets (HTTP/3 first flight) of any client. Decrypts Initial packets with the keys derived from the connection ID (RFC 9001 section 5.2, QUIC v1 and v2), so nothing is answered | `python tools/quic_capture.py {chromium,firefox,curl,file,diff} [args] [-n N] [-o OUT] [--raw] [--executable BIN] [--headed]` |
| `ech_capture.py` | Capture a browser's real Encrypted Client Hello: the outer ClientHello and the decrypted inner one. Uses `tools/ech_lab` | `python tools/ech_capture.py {chromium,hello,diff,file} [args] [-n N] [-o OUT] [--raw] [--executable BIN] [--headed]` |
| `ech_lab/` (Go) | Records the real ECH of a client, inner hello included: a loopback DNS-over-HTTPS server that answers every name with `127.0.0.1` and an HTTPS record carrying this run's ECHConfigList, plus a TLS listener that decrypts the ECH payload (HPKE) | `cd tools/ech_lab && go run . -out /tmp/ech.json -n 5` (flags `-out`, `-n` default 3, `-for` default 120s) |
| `h2_echo.py` | Local HTTPS server (HTTP/2 and HTTP/1.1) that records every request's headers in wire order. Runs a scripted browser visit (navigation with Accept-CH, stylesheet, script, image, favicon, `fetch()`, click, redirect) | `python tools/h2_echo.py measure {chromium\|firefox\|hello:<spec>} -o OUT` and `python tools/h2_echo.py compare A.json B.json` |

Examples:

```bash
python tools/hello_capture.py chromium -n 5                 # Playwright Chromium
python tools/hello_capture.py firefox -n 12 --executable /usr/bin/firefox   # stock Firefox via geckodriver
python tools/hello_capture.py hello chromium159 -n 5        # reqfind's engine with a spec
python tools/hello_capture.py curl chrome146 -n 5           # curl_cffi profile
python tools/hello_capture.py diff real.json ours.json      # field-by-field comparison
python tools/hello_capture.py h1 chromium -o h1.json        # HTTP/1.1 navigation headers (local server)

python tools/quic_capture.py chromium -n 8 --raw -o q.json  # QUIC Initial of Chromium
python tools/ech_capture.py chromium -n 5 -o ech_chromium.json
python tools/ech_capture.py hello chromium159 -n 5          # reqfind's engine with ech="auto"
```

Notes:

- `-n N` captures N fresh connections. Fields that change per connection (extension order,
  GREASE ECH length) are reported as the set of values seen.
- `--raw` keeps every decoded hello or packet; [`hello_spec.py`](#specs-and-profiles) needs it.
- `hello_capture.py peet <browser>` loads `https://tls.peet.ws/api/all` in a real browser: this
  one **uses the network**.
- `ech_capture.py chromium` points Chromium at the lab's DoH server through Chromium's own
  settings, so it looks up the record and sends real ECH as it does on the web.
- `h2_echo.py` maps host names to `127.0.0.1`, so same-origin, same-site and cross-site are
  real. Its certificate is self-signed (made with `openssl` on first use).

## Specs and profiles

These tools create and maintain the data the engine runs on. See also
[Capturing and refreshing specs](../profiles/capturing.md) and [Spec format](../profiles/spec-format.md).

| Tool | Purpose | Usage |
|---|---|---|
| `hello_spec.py` | Generate a hello spec (`reqfind/native/specs/<name>.json`) from a real browser capture. `--h2` adds HTTP/2 from a tls.peet.ws reply, `--h1` the HTTP/1.1 template, `--hints` client-hint values from an `h2_echo.py` measurement, `--h3` the `http3` block from a `quic_capture.py --raw` capture | `python tools/hello_spec.py ff.json --name firefox146 --h2 peet_firefox.json -o reqfind/native/specs/firefox146.json`; flags `--name --family {chrome,firefox,safari,app,other} --h1 --h2 --h3 --hints --into -o` |
| `spec_refresh.py` | Keep hello specs current: find installed browsers, capture newer versions, verify, save. Also available as `reqfind specs list/refresh/check` from a checkout | `python tools/spec_refresh.py {list,refresh,check} [--only BRAND] [--keep]` |
| `port_profiles.py` | Port every curl_cffi, tls-client and wreq profile to the own engine. A profile is written only when the engine reproduces it with 0 ClientHello fields different and equal HTTP/2 frames | `python tools/port_profiles.py` (about a minute); `--only safari` (show, write nothing); `--ios-apps`; `-j 6` |
| `measure_profiles.py` | Re-measure every curl_cffi impersonation profile against tls.peet.ws and rewrite `reqfind/data/profiles.json` | `python tools/measure_profiles.py` (no options) |

Replacing only the HTTP/3 block of an existing spec:

```bash
python tools/quic_capture.py chromium -n 8 --raw --executable <chrome> -o q.json
python tools/hello_spec.py --h3 q.json --into reqfind/native/specs/chromium159.json
```

`spec_refresh.py` writes a new spec only after two gates pass: (1) `hello_capture.py diff` of the
real browser against the spec shows 0 differing fields over 16 connections, and (2) tls.peet.ws
reports equal JA3N, JA4, peetprint, Akamai HTTP/2 hash and header order. A failed gate removes the
new file and keeps the old specs. `check` exits 1 on any drift, so it can run as a weekly job.
Browsers are only run, never installed.

## Build and docs

| Tool | Purpose | Usage |
|---|---|---|
| `build_hello.py` | Build `libreqhello` (native-src/hello, Go + uTLS) into `reqfind/native/lib/`, using temporary patched copies of tls-client and uTLS | `python tools/build_hello.py`; `--profiles` builds `bindings/go-so/dist/libreqfind-go.so`; `--test [go test args]` runs the engine's Go tests |
| `build_go.py` | Generate the internal parts of the Go package `bindings/go` (engine sources, profile data, patched tls-client copy), then `go mod tidy` and `go vet` | `python tools/build_go.py` |
| `patches/` | `utls_reqfind_ech.go`: added to uTLS at build time; builds the ECH inner ClientHello from the spec the way Chromium does | used by `build_hello.py` and `build_go.py` |
| `gen_docs.py` | Generate the data-driven docs pages from what the package ships | `python tools/gen_docs.py` (writes `docs/profiles/catalog.md`); `--fingerprints` also measures every distinct handshake into `docs/assets/profiles.json` for [Profile search](../profiles/search.md) (needs `libreqhello`; `--remeasure` measures all again) |
| `engine_compare.py` | Compare curl_cffi or tls-client (`--library curl\|tls`) with reqfind's engine: ClientHello + HTTP/2 of every profile (`fingerprints`), and speed and memory against a local Go server (`bench`, uses `tools/bench_server/`) | `python tools/engine_compare.py fingerprints --library tls [-j 6]`; `python tools/engine_compare.py bench --library tls --runs 3 [--profile NAME]`. See [curl_cffi vs reqfind's engine](../research/curl-cffi-vs-engine.md) and [tls-client vs reqfind's engine](../research/tls-client-vs-engine.md) |
| `bench_server/` (Go) | Local HTTPS server (HTTP/2 and HTTP/1.1) for `engine_compare.py bench`: `/small` (11-byte JSON) and `/big` (50 MB) | built and started by `engine_compare.py bench`; by hand: `go run . <port> <cert.pem> <key.pem>` |
| `blocked_sites_test.py` | Test websites with reqfind, curl_cffi, tls-client, wreq and httpx (`--clients`), each with its defaults, judged by the same block detection; resumable | `python tools/blocked_sites_test.py -o /tmp/blocked` (200 sites from the blockage report); `--sites research-data/sites-500-list.json --limit 500` (internal list); `--clients reqfind,curl_cffi`; `-j 8`; `--summary DIR/results.json`. See [500 sites test](../research/sites-500-test.md) and [blocked sites test](../research/blocked-sites-test.md) |
| `publish_docs.py` | Copy `docs/` and `mkdocs.yml` to the docs repository, which publishes the public website (GitHub Pages); refuses when internal data is found in the docs (data files in `docs/research/`, issue-board or team-repository markers) | `python tools/publish_docs.py /path/to/reqfind-docs` (`--no-push` to commit only) |
| `build_release.py` | Build and check a release: rebuild `libreqhello`, build wheel and sdist, retag the wheel for Linux, check its contents, smoke-test it in a fresh venv, copy `libreqfind.so`, `libreqfind-go.so` and `reqfind.h` into `dist/`, write `SHA256SUMS` | `python tools/build_release.py` (`--skip-engine` keeps the current library, `--no-bindings` leaves the C libraries out). See [Releasing](publishing.md) |

Details: [Building the native library](building.md).

## Labs

Comparison harnesses against captures of native Apple clients. They need a research folder that
is not part of this repository (`~/ios-native-emulation`, with its captures and test server), so
they only work on the machine that has it.

| Tool | Purpose | Usage |
|---|---|---|
| `apple_lab.py` | Check reqfind's Apple profiles (URLSession, Alamofire, CFHTTPStream) against captures of the native clients. Starts the lab server on `127.0.0.1` with a new certificate and compares what it logged | `python tools/apple_lab.py check [profiles...] [-o DIR] [--lab PATH]`; `python tools/apple_lab.py fixture` |
| `so_lab.py` | Send the same lab test cases through a shared library with the `reqfind.h` ABI | `python tools/so_lab.py bindings/rust-so/dist/libreqfind.so`; `python tools/so_lab.py bindings/go-so/dist/libreqfind-go.so urlsession_ios_26_5` |

## Site scripts

Real-world scripts built on reqfind. They are examples of `Client.map()` and access strings, and
the source of the [research case studies](../research/index.md). They **contact real sites**.

| Tool | Purpose | Usage |
|---|---|---|
| `capterra_reviews.py` | Capterra reviews over plain HTTP: no browser, no proxy. Reads the Next.js flight payload (`hybridReviewPage`, 25 per page) | `python tools/capterra_reviews.py <urls...> [--limit 100] [--workers 3] [-o OUT.jsonl] [--access ACCESS]` |
| `g2_reviews.py` | G2 reviews from the open per-product RSS feed, widened with G2's own review filters (HTML pages answer a challenge to every client) | `python tools/g2_reviews.py <urls...> [--limit 100] [--workers 4] [-o OUT] [--access ACCESS] [--mode levels\|adaptive] [--max-feeds 3000]` |
| `ufcstore_bench.py` | Benchmark the ufcstore.com API on the hello client, per browser spec (Akamai Bot Manager) | `earn -o state.json` (real Brave), `run --state F [--spec ...] [-n 30] [-c 1]`, `direct [-n 30] [-c 1]`, `edge` |

```bash
python tools/capterra_reviews.py https://www.capterra.com/p/135003/Slack/reviews/ --limit 75 --access "$ACCESS"
python tools/g2_reviews.py https://www.g2.com/products/jira/reviews --limit 500
python tools/ufcstore_bench.py direct -n 50 -c 4
```

!!! tip "Pace site scripts"
    Pass a pinned access string with `--access` (from `reqfind find`) so the script does not run
    discovery on every start. Bursts get IPs blocked; see
    [Dev: find, Prod: pin](../guide/access-strings.md).

## Side effects at a glance

| Tool | Writes files | Network | Runs browsers |
|---|---|---|---|
| `hello_capture.py` | only with `-o` | `peet` mode (tls.peet.ws) | `chromium`, `firefox`, `h1`, `peet` |
| `quic_capture.py` | only with `-o` | no | `chromium`, `firefox` |
| `ech_capture.py`, `ech_lab/` | only with `-o` / `-out` | no (loopback DoH) | `chromium` |
| `h2_echo.py` | `-o` output; a temporary certificate | no | `measure chromium\|firefox` |
| `hello_spec.py` | the `-o` file, or **rewrites the spec** given to `--into` | no | no |
| `spec_refresh.py` | `refresh` **writes new spec files** and test data | yes: tls.peet.ws gate in `refresh` and `check` | yes (installed browsers) |
| `port_profiles.py` | **rewrites `reqfind/native/data/engine_specs.json`** (not with `--only`) | no (local TLS server) | no; needs curl_cffi and tls-client |
| `measure_profiles.py` | **always rewrites `reqfind/data/profiles.json`** | **yes**, every curl_cffi profile to tls.peet.ws | no |
| `build_hello.py` | `reqfind/native/lib/` or `bindings/go-so/dist/` | Go module downloads | no |
| `build_go.py` | **regenerates `bindings/go/internal/`** | Go module downloads (`go mod tidy`) | no |
| `gen_docs.py` | **rewrites `docs/profiles/catalog.md`**; with `--fingerprints` also `docs/assets/profiles.json` | no | no |
| `engine_compare.py`, `bench_server/` | no | no (local servers only) | no; needs curl_cffi or tls-client, and Go for `bench` |
| `blocked_sites_test.py` | `-o` directory (`results.jsonl`, `.json`, `.csv`) | **yes**, every tested site | no; needs the selected client packages |
| `publish_docs.py` | **replaces `docs/` in the target clone**, commits | **yes**, pushes to the docs repository | no |
| `build_release.py` | **replaces `dist/`**; rebuilds `reqfind/native/lib/` (unless `--skip-engine`) | Go module downloads, PyPI (build tools, `requests` in the smoke test) | no |
| `apple_lab.py` | `fixture` **rewrites `tests/data/apple_native.json`**; `-o` keeps logs | no (local lab server) | no |
| `so_lab.py` | no | no (local lab server) | no |
| `capterra_reviews.py`, `g2_reviews.py` | `-o` output | **yes** (the sites) | no |
| `ufcstore_bench.py` | `earn -o` state file (holds live cookies); `-o` results | **yes** (ufcstore.com) | `earn` runs the installed Brave |

!!! danger "State files hold live cookies"
    `ufcstore_bench.py earn` saves the cookies a real browser earned. Treat such files as secrets
    and do not commit them.
