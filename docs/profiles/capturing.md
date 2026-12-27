# Capturing and refreshing specs

reqfind's `hello/` specs are not written by hand. They are generated from captures of a real browser
and shipped only after reqfind's engine reproduces that browser with zero differences. Browsers ship
a new major version every three to four weeks and protection vendors refuse old ones, so specs have
to be refreshed regularly. This page describes the capture tools, the automated refresh command
with its two verification gates, the drift and consistency checks, the tests that guard every
shipped spec, and a step-by-step walkthrough for adding a new browser version.

!!! info "Dev only"
    Everything here runs from a repository checkout and needs the browsers, Playwright (and
    geckodriver plus selenium for a stock Firefox) and a built engine (`python tools/build_hello.py`,
    which needs Go). None of it ships in the wheel. Production needs no browser: the spec JSON is
    what ships. Browsers are only **run**, never installed by these tools.

## The tools

| Tool | Captures | Output feeds |
|---|---|---|
| `tools/hello_capture.py` | Raw TLS ClientHellos of any client on a local socket; HTTP/1.1 headers; the tls.peet.ws reply | `hello_spec.py`, `diff` |
| `tools/hello_spec.py` | Turns captures into a spec | `reqfind/native/specs/<name>.json` |
| `tools/h2_echo.py` | Every request of a browsing scenario (headers in wire order, client hints) on a local HTTPS server | `hello_spec.py --hints`, `Browser` checks |
| `tools/quic_capture.py` | QUIC Initial packets (HTTP/3 first flight), decrypted | `hello_spec.py --h3` |
| `tools/ech_capture.py` + `tools/ech_lab` | A browser's real ECH: outer and decrypted inner ClientHello | `tests/data/ech_real_*.json` |
| `tools/spec_refresh.py` (`reqfind specs list|refresh|check`) | All of the above for installed browsers, with gates | new specs and test data |
| `tools/port_profiles.py` | Every curl_cffi, tls-client and wreq profile | `reqfind/native/data/engine_specs.json` (see [Profile families](families.md#how-ported-profiles-were-verified)) |

```mermaid
flowchart LR
    B["real browser"] -->|"hello_capture chromium or firefox -n 12 --raw"| HC["ClientHellos<br/>hello.json"]
    B -->|"hello_capture h1"| H1["HTTP/1.1 template<br/>h1.json"]
    B -->|"hello_capture peet"| PE["tls.peet.ws reply<br/>peet.json (HTTP/2, headers)"]
    B -.->|"h2_echo measure"| HI["client hints<br/>echo.json"]
    B -.->|"quic_capture --raw"| Q["QUIC Initials<br/>q.json"]
    HC & H1 & PE & HI & Q --> HS["hello_spec.py"] --> S["specs/NAME.json"]
    S -->|"hello_capture hello NAME -n 16"| O["ours.json"]
    HC --> D{{"hello_capture diff<br/>0 field(s) differ?"}}
    O --> D
    D -->|yes| G2{{"tls.peet.ws: JA3N, JA4,<br/>peetprint, Akamai, header order equal?"}}
    G2 -->|yes| SHIP["ship spec +<br/>tests/data fixtures"]
    D -->|no| X["discard"]
    G2 -->|no| X
```

## `hello_capture.py`: the ClientHello, byte for byte

Echo services show a summary. `hello_capture.py` records the exact bytes a client sends to a local
socket (SNI `hello.reqfind.test`, resolved to 127.0.0.1) and decodes every field, including the ones
echo services hide: record-layer version, legacy session ID, compression methods, extension
lengths, key-share sizes, GREASE values and positions, padding, the GREASE ECH payload, ALPS and the
total size. The handshake is cut after the ClientHello, and nothing leaves the machine.

```bash
python tools/hello_capture.py chromium -n 12 --raw -o real.json          # Playwright Chromium
python tools/hello_capture.py chromium -n 12 --raw \
    --executable /snap/chromium/current/usr/lib/chromium-browser/chrome -o real.json
python tools/hello_capture.py firefox -n 12 --raw -o ff.json             # Playwright Firefox build
python tools/hello_capture.py firefox -n 12 --raw --executable /usr/bin/firefox -o ff.json   # stock, via geckodriver
python tools/hello_capture.py hello chromium159 -n 16 -o ours.json       # reqfind's engine + a spec (name or path)
python tools/hello_capture.py curl chrome146 -n 12 -o curl.json          # curl_cffi
python tools/hello_capture.py tls chrome_146 -n 12 -o tls.json           # tls-client shared library
python tools/hello_capture.py diff real.json ours.json                   # field by field; exit 1 on any difference
```

| Mode | What it records |
|---|---|
| `chromium`, `firefox` | A real browser loading the local page, `-n` fresh launches. `--executable` picks an installed build; `--driver` chooses Playwright or selenium/geckodriver (auto: geckodriver for a stock Firefox); `--headed` shows the window |
| `hello <spec>` | reqfind's engine with a spec name or a path to a `.json` spec |
| `curl <profile>`, `tls <identifier>`, `primp <profile>`, `rnet <Profile>` | Other libraries, for comparison (they must be installed; `tls` loads tls-client's Go library, overridable with `REQFIND_TLS_CLIENT_LIB`) |
| `h1 chromium|firefox` | HTTP/1.1 navigation headers with case and order, from a local plain-HTTP server: page one sets a cookie, a link click loads page two, so the template also has Referer and Cookie positions |
| `peet chromium|firefox` | The browser's reply from `https://tls.peet.ws/api/all` (**goes to the network**): HTTP/2 frames, headers, JA3/JA4/peetprint |
| `diff A B` | Compares the `summary` of two captures and prints every field that differs |

`-n N` makes N fresh connections. Fields that change per connection (Chrome's extension order, the
GREASE ECH length, the record size) are stored as `{"varies": [...]}`, the set of values seen. With
`--raw` the output also keeps every decoded ClientHello, which `hello_spec.py` needs. Only the first
ClientHello of each visit is kept: Firefox retries a cut handshake with a reduced hello, which is
counted in `retry_hellos_ignored`.

## `hello_spec.py`: captures to a spec

```bash
python tools/hello_spec.py real.json --name chromium160 --family chrome \
    --h2 peet.json --h1 h1.json -o reqfind/native/specs/chromium160.json
```

| Option | Adds |
|---|---|
| `capture` (positional) | `hello_capture.py --raw` output: ciphers, extensions with their values, TLS range, shuffle |
| `--name` | the spec name (required) |
| `--family` | `chrome`, `firefox`, `safari`, `app`, `other`. Guessed when omitted: ALPS means chrome, record_size_limit or delegated_credentials firefox, GREASE safari, else other |
| `--h2 peet.json` | the `http2` block and the `headers` list, from a tls.peet.ws reply of the same browser |
| `--h1 h1.json` | the `http1` template, from `hello_capture.py h1` |
| `--hints echo.json` | `client_hints` values, from a `tools/h2_echo.py` measurement after the page sent `Accept-CH` |
| `--h3 q.json` | the `http3` block, from `tools/quic_capture.py --raw` |
| `--h3 q.json --into spec.json` | replace only the `http3` block of an existing spec |
| `-o` | output file (also printed) |

What the generator does for you:

- Sets `shuffle: "chrome"` when the connections showed more than one extension order, else `none`.
- Collects every GREASE ECH cipher suite and payload length seen across the connections and stores
  the plaintext lengths (payload minus the 16-byte tag).
- Appends `pre_shared_key` if the capture had none (a first visit never resumes; the engine sends it
  only when resuming).
- Writes unknown extensions as `raw` with their bytes.
- Turns headless Chromium back into Chrome: the `HeadlessChrome` brand and UA token become Chrome's,
  the UA version becomes `MAJOR.0.0.0`, and the `Accept-Language` headless leaves out is put back
  after `accept-encoding`. Headless and headed Chromium use the same network stack, so the TLS and
  HTTP/2 layers are unaffected.

## `h2_echo.py`: headers per request and client hints

`tools/h2_echo.py` runs a local HTTPS server (HTTP/2 and HTTP/1.1) that records every request's
headers in wire order, and a fixed browsing scenario against it: a typed navigation to a page that
sends `Accept-CH`, its stylesheet, scripts, images, a `fetch()`, a link click, redirects and a
cross-site link. It verifies `Browser` against the real browser and supplies client-hint values:

```bash
python tools/h2_echo.py measure chromium -o real.json         # Playwright, headless
python tools/h2_echo.py measure hello:chrome145 -o ours.json  # reqfind Browser on a spec
python tools/h2_echo.py compare real.json ours.json           # 0 request(s) differ
python tools/hello_spec.py ... --hints real.json              # client_hints block
```

## `quic_capture.py`: the HTTP/3 fingerprint

The QUIC counterpart of `hello_capture.py`. A local UDP socket records the client's first datagrams;
their Initial packets are decrypted with the keys anyone can derive from the destination connection
ID (RFC 9001, QUIC v1 and v2), so nothing has to be answered. It decodes the packet layer (version,
connection-ID lengths, packet numbers, datagram sizes, coalescing, the CRYPTO/PING/PADDING frame
layout), the ClientHello reassembled from CRYPTO frames, and every QUIC transport parameter.

```bash
python tools/quic_capture.py chromium -n 8 --raw --executable <chrome> -o q.json
python tools/quic_capture.py firefox -n 8 --raw --executable /usr/bin/firefox -o qf.json
python tools/quic_capture.py curl chrome146 -n 3              # curl_cffi with HTTP/3
python tools/quic_capture.py diff A.json B.json
python tools/hello_spec.py --h3 q.json --into reqfind/native/specs/chromium159.json
```

The resulting `http3` block is recorded only; the engine does not send HTTP/3 yet (see
[HTTP/3 and QUIC](../engine/http3.md)).

## `ech_capture.py`: a real Encrypted Client Hello

To build a real ECH inner hello the way Chromium does, the project measured what Chromium sends.
`tools/ech_lab` (Go) runs a DNS-over-HTTPS server that gives every name an HTTPS record with this
run's ECHConfigList, and a TLS listener that decrypts the ECH payload. Chromium is pointed at the DoH
server through its own settings (secure DoH mode), so it looks the record up and sends real ECH as
it does on the web. Nothing leaves the machine.

```bash
python tools/ech_capture.py chromium -n 5 -o ech_chromium.json
python tools/ech_capture.py chromium -n 5 --executable /snap/chromium/current/usr/lib/chromium-browser/chrome
python tools/ech_capture.py hello chromium159 -n 5        # reqfind's engine with ech="auto"
python tools/ech_capture.py diff A.json B.json
```

Each connection is decoded three ways: the outer ClientHello, the EncodedClientHelloInner as sent
(which extensions it compresses into `ech_outer_extensions`, its padding), and the inner hello after
expansion, the one the server sees. The reference capture is
`tests/data/ech_real_chromium159.json`. See [Encrypted Client Hello](../engine/ech.md).

## `reqfind specs`: refresh and check automatically

`tools/spec_refresh.py` wraps the steps above for the browsers installed on the dev machine. It is
also reachable as `reqfind specs list | refresh | check` from a repository checkout (outside one it
prints `dev only, run from a repo checkout (tools/ missing)` and exits 2).

```bash
reqfind specs list                    # installed browsers vs shipped specs, and the action for each
reqfind specs refresh                 # capture every browser newer than its brand's newest spec
reqfind specs refresh --only firefox  # one brand or family: brave, chrome, chromium, edge, firefox
reqfind specs refresh --keep          # keep the raw captures in the temp folder
reqfind specs check                   # re-capture installed browsers, diff against their specs; exit 1 on drift
```

It finds Brave, Google Chrome, Edge, Chromium (snap or deb), Firefox (system, snap or a Playwright
build) and Chrome for Testing, and names specs `<brand><major>` (`brave159`, `chromium159`,
`firefox158`, `chrome156`). For each browser, `list` shows one action:

| Action | When |
|---|---|
| `verify` | A spec with that exact name exists |
| `capture` | The browser is newer than every spec of its brand |
| `skip (older than shipped spec)` | A newer spec of the brand is already shipped |

`refresh` captures each browser (12 ClientHellos with `--raw`, the HTTP/1.1 template, the tls.peet.ws
reply), builds the spec, and then applies **two gates**:

1. **ClientHello**: 16 fresh connections of the new spec against the 12 real ones, compared with
   `hello_capture.py diff`: **0 fields differ**. Fields that vary per connection are compared as
   samples: one side seeing a subset of the other's values is accepted (12 connections can miss
   one of Chrome's four GREASE ECH lengths), values that only one side produced are not.
2. **tls.peet.ws**: the spec, driven by `Browser`, must give the same JA3N, JA4, peetprint, Akamai
   HTTP/2 hash and header order as the real browser. Plain JA3 too for Firefox, which does not
   shuffle.

A failed gate deletes the new spec file; shipped specs never change silently. A passed one also
saves `tests/data/hello_real_<spec>.json`, `h1_real_<spec>.json` and `peet_real_<spec>.json`, which
the test suite picks up automatically.

`check` runs only the `verify` rows: it re-captures each installed browser that has a spec and
reports `DRIFT: <spec> no longer matches <browser>` with the differing field. Run it weekly.

!!! note "What `refresh` does not capture"
    It does not add `client_hints` (needs `h2_echo.py`) or an `http3` block (needs
    `quic_capture.py`). Add those by hand with `hello_spec.py --hints` / `--h3 --into`.

## Drift and consistency checks

Two checks tell you when a spec needs attention. Both run in `reqfind specs` (no subcommand):

- **Drift** (`reqfind.native.drift`) compares the spec's browser major version (from its
  User-Agent) with the current release. Offline it estimates from a release cadence (Chrome 159 on
  2026-12-08, one major every 21 days; Firefox 162 on the same date, every 24 days); `--online` asks
  Chrome's version history API and Mozilla's product details. Lag 0-2 is `ok`, 3-6 `stale`, more
  than 6 `outdated`. Outdated specs are left out of discovery's default order.
- **Consistency** (`reqfind.native.consistency`) looks for contradictions between the spec and the
  headers: User-Agent family or version vs the ClientHello, `sec-ch-ua*` vs the User-Agent, hints
  on Firefox, the claimed OS vs this machine's TCP/IP stack. See
  [Choosing a profile](choosing.md#keep-the-identity-consistent).

## Verify byte-exactness

Any spec, shipped or your own, can be checked against a real capture:

```bash
python tools/hello_capture.py hello chromium159 -n 16 -o ours.json
python tools/hello_capture.py diff tests/data/hello_real_chromium159.json ours.json
# 0 field(s) differ
```

A difference prints the field and both values:

```text
DIFF cipher_count
   real.json: 15
   ours.json: 17
1 field(s) differ
```

Then check the higher layers through tls.peet.ws (`reqfind --fingerprint hello/chromium159`, see
[Custom handshakes](custom-handshakes.md#check-what-is-sent)).

## Tests that guard the specs

| Test | Checks |
|---|---|
| `tests/test_hello.py` | Every shipped spec with a reference capture validates; its ClientHello is byte-exact with the real browser over 16 connections (including record lengths and GREASE positions); the spec regenerates identically from the stored capture; resumption hellos match (Firefox drops `session_ticket`); HTTP/1.1 headers match the real browser's; outdated specs stay out of discovery; okhttp5 matches its wreq reference |
| `tests/test_quic.py` | The QUIC decoder against RFC test vectors; each stored QUIC capture decodes; the `http3` block of `chromium159` and `firefox156` matches what `http3_from_capture` builds from the fixture |
| `tests/test_ech.py` | Chromium's real-ECH rules in the fixture; the engine's inner hello equals Chromium's; the engine's Go ECH tests |
| `tests/test_engine.py` | Every ported profile is present and valid; ported profiles run without the packages; custom-handshake specs; HTTP/1.1 shapes of ported profiles; wreq and Apple profiles |

Run them with `python -m pytest tests/test_hello.py tests/test_quic.py tests/test_ech.py`. They are
skipped when the engine is not built. They use only local sockets and stored captures.

## Walkthrough: add a new browser version

Say Chromium 160 has been installed on the dev machine.

1. **Build the engine** if it is not built or the Go code changed:

    ```bash
    python tools/build_hello.py            # needs Go; GO=/path/to/go to pick one
    ```

2. **See what the refresh tool plans**:

    ```bash
    reqfind specs list
    # chromium 160.0.x (snap)    spec chromium160   capture
    ```

3. **Capture and gate it**:

    ```bash
    reqfind specs refresh --only chromium
    # == chromium160: capture (...)
    #    spec written: reqfind/native/specs/chromium160.json
    #    gate 1 ClientHello: 0 fields differ; gate 2 JA3N/JA4/peetprint/Akamai/header order: equal
    #    test data: hello_real_chromium160.json, h1_real_chromium160.json, peet_real_chromium160.json
    ```

    If a gate fails, the new file is removed and the differing fields are printed. Do not edit the
    spec to make it pass: find out why the engine differs.

4. **Optional layers**, by hand:

    ```bash
    # client hints (only if you need high-entropy hints)
    python tools/h2_echo.py measure chromium -o echo.json        # with the matching executable
    # then regenerate with --hints, or merge the client_hints block

    # HTTP/3 fingerprint
    python tools/quic_capture.py chromium -n 8 --raw \
        --executable /snap/chromium/current/usr/lib/chromium-browser/chrome -o q.json
    python tools/hello_spec.py --h3 q.json --into reqfind/native/specs/chromium160.json
    ```

5. **Run the tests**:

    ```bash
    python -m pytest tests/test_hello.py tests/test_quic.py
    reqfind specs                          # the new spec should be "ok"
    ```

6. **Regenerate the catalog** and ship: `python tools/gen_docs.py` rewrites
   [Profile catalog](catalog.md). New specs reach production with a new package version;
   production code does not change, but re-run `reqfind find` to get an access string that names
   the new spec.

??? example "The same steps by hand (any browser `spec_refresh.py` does not know)"
    ```bash
    python tools/hello_capture.py chromium -n 12 --raw --executable /path/to/browser -o ch.json
    python tools/hello_capture.py h1 chromium --executable /path/to/browser -o h1.json
    python tools/hello_capture.py peet chromium --executable /path/to/browser -o peet.json
    python tools/hello_spec.py ch.json --name mybrowser160 --family chrome \
        --h2 peet.json --h1 h1.json -o reqfind/native/specs/mybrowser160.json
    python tools/hello_capture.py hello mybrowser160 -n 16 -o ours.json
    python tools/hello_capture.py diff ch.json ours.json        # must print 0 field(s) differ
    ```

    `hello_capture.py` and `hello_spec.py` work on any captured ClientHello, so a Safari spec only
    needs captures taken on a real Mac or iPhone.

## Rules

- A spec is shipped only at **zero differences** against the real browser it came from.
- The real browser is the reference, never another library's profile.
- Never edit a spec by hand to "update" a version. A version bump without a new capture is a
  contradiction (User-Agent says 160, TLS says 159) that vendors detect.
- Production code does not change for a new spec: it names a spec in its access string, and new
  specs arrive with a new package version.
