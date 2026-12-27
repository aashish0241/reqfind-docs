# Command line

The `reqfind` command finds what works for a URL, pins it as an access string, re-tests pinned
strings, records and replays real browser traffic, and reports the state of the shipped specs.
It is installed with the package (`reqfind = "reqfind.cli:main"`); `python3 -m reqfind.cli` does
the same. This page lists every subcommand with all its options, its output and its exit codes.

| Command | Use |
|---|---|
| [`reqfind [options] [url]`](#reqfind-url) | Find the recipe that works for a URL (discovery, cache), test a matrix, or show fingerprints |
| [`reqfind find <url>`](#reqfind-find) | Development: search and verify, then print the access string to pin |
| [`reqfind check <access> <url>...`](#reqfind-check) | Re-test an access string the way production uses it |
| [`reqfind capture -o FILE`](#reqfind-capture) | Record a real browser handshake from tls.peet.ws |
| [`reqfind record <url>`](#reqfind-record) | Record the requests a real browser makes |
| [`reqfind replay <capture>`](#reqfind-replay) | Replay recorded requests, or print production code |
| [`reqfind specs`](#reqfind-specs) | Drift and consistency of every hello spec |
| [`reqfind specs list\|refresh\|check`](#reqfind-specs-list-refresh-check) | Development: capture and verify new specs |

!!! warning "`reqfind --help` does not list the subcommands"
    The first word is routed by hand, not with argparse subparsers: `record`, `replay`,
    `capture`, `find`, `check` and `specs` go to their own parser; anything else goes to the
    default URL mode. So `reqfind --help` shows only the URL mode. Ask a subcommand for its own
    help: `reqfind find --help`. A URL literally named `find` (or another subcommand name) cannot
    be passed positionally.

## Exit codes

| Command | 0 | 1 | 2 | 3 |
|---|---|---|---|---|
| `reqfind <url>` | a recipe works | all blocked | usage error, or no URL | - |
| `reqfind --matrix` / `--fingerprint` | always | - | usage error | - |
| `reqfind find` | access string found | nothing works | usage error | this IP is blocked |
| `reqfind check` | all good | a URL broke | usage error | - |
| `reqfind capture`, `reqfind record` | done | (an exception) | usage error | - |
| `reqfind replay` | every row OK, or `--emit` | no entries selected, or a row failed | usage error | - |
| `reqfind specs` | all current and consistent | a spec is outdated or inconsistent | usage error | - |
| `reqfind specs list\|refresh\|check` | OK | a capture or gate failed, or drift | `tools/` missing (not a repo checkout) | - |

## reqfind [url] {#reqfind-url}

```text
usage: reqfind [-h] [-X METHOD] [--matrix] [--repeat REPEAT] [--quick]
               [--no-proxy] [--no-cache] [--delay DELAY] [--json] [--no-tls]
               [--platform {linux,windows,macos,auto,profile}] [--ja3 JA3]
               [--akamai AKAMAI] [--hs-base HS_BASE] [--reference ECHO_JSON]
               [--handshake ECHO_JSON] [--ip {4,6}]
               [--fingerprint RECIPE [RECIPE ...]]
               [url]

Find the request recipe that works for a URL.
```

| Option | Default | Meaning |
|---|---|---|
| `url` | - | The URL. Required unless `--fingerprint` is used |
| `-X`, `--method METHOD` | `GET` | HTTP method |
| `--matrix` | off | Test every recipe N times in a row (`Client.probe`, always GET) |
| `--repeat REPEAT` | `5` | N for `--matrix` |
| `--quick` | off | Fewer recipes (`Client(quick=True)`) |
| `--no-proxy` | off | No proxy stages |
| `--no-cache` | off | Do not read or write `~/.cache/reqfind/recipes.json` |
| `--delay DELAY` | `0.3` | Seconds between discovery attempts |
| `--json` | off | JSON output for `--matrix` and `--fingerprint` (no effect in plain mode) |
| `--no-tls` | off | Skip `tls/` recipes |
| `--platform {linux,windows,macos,auto,profile}` | `linux` | OS claimed in desktop User-Agents; `profile` keeps each profile's own |
| `--ja3 JA3` | - | Custom handshake (named `cli`) from a JA3 string, tried first |
| `--akamai AKAMAI` | - | Akamai HTTP/2 fingerprint for the `--ja3` handshake (ignored without `--ja3`) |
| `--hs-base HS_BASE` | `chrome` | Profile whose headers the custom handshake sends |
| `--reference ECHO_JSON` | - | With `--fingerprint`: list every field that differs from this captured browser |
| `--handshake ECHO_JSON` | - | Register a custom handshake `cap` from a captured browser (recipes `curl/hs:cap`, `tls/hs:cap`) |
| `--ip {4,6}` | any | Use only IPv4 or IPv6 |
| `--fingerprint RECIPE [RECIPE ...]` | - | Send each recipe to `https://tls.peet.ws/api/all` and show JA4 and the Akamai hash (needs network) |

!!! note "Stale help text"
    The `--ip` help says it "skips tls-client recipes". On the native engine `tls/` recipes can pin
    the IP family; they are skipped only when the engine is unavailable.

Output:

- Plain mode prints `OK  <status>  <bytes> bytes  recipe=<key>` and exits 0. When everything is
  blocked it prints the attempts report and `ALL BLOCKED - ask the user what to do`, and exits 1.
- `--matrix` prints one row per recipe (`recipe passed status vendor title-or-error`) and marks the
  winners with `<== WINNER`.
- `--fingerprint` prints `recipe status http-version ja4=... akamai=... error`; with
  `--reference`, `IDENTICAL to reference` or `N field(s) differ:` with `ref=` and `got=` values.

```bash
reqfind https://example.com/api
reqfind https://example.com/api -X POST
reqfind https://example.com/ --matrix --repeat 3 --json
reqfind https://example.com/ --quick --no-proxy --no-cache --delay 2
reqfind https://example.com/ --ja3 "771,4865-...,0-23-...,29-23-24,0" \
    --akamai "1:65536;2:0;4:6291456;6:262144|15663105|0|m,a,s,p"
reqfind --fingerprint tls/chrome_146 curl/chrome
reqfind --fingerprint curl/hs:cap --handshake firefox.json --reference firefox.json
```

## reqfind find {#reqfind-find}

```text
usage: reqfind find [-h] [-X METHOD] [--expect EXPECT] [--confirm CONFIRM]
                    [--fallbacks FALLBACKS] [--conc CONC]
                    [--emit {string,scrapy}] [--no-proxy] [--delay DELAY]
                    [--retries RETRIES] [--retry-wait RETRY_WAIT] [--all]
                    [--json] [--ip {4,6}]
                    url

Find what works for a URL (dev) and print the access string to pin in
production code.
```

| Option | Default | Meaning |
|---|---|---|
| `url` | required | The URL |
| `-X`, `--method METHOD` | `GET` | HTTP method |
| `--expect EXPECT` | - | Text the real data contains (rejects empty app-shell pages). Always set it |
| `--confirm CONFIRM` | `1` | Requests in a row the winner must pass (1: stop at first success) |
| `--fallbacks FALLBACKS` | `0` | Other working recipes to keep; each must pass twice |
| `--conc CONC` | `3` | Concurrency to record for production |
| `--emit {string,scrapy}` | `string` | `string`: the ACCESS line for reqfind; `scrapy`: scrapy-impersonate settings, verified with the profiles' own headers |
| `--no-proxy` | off | No proxy stages |
| `--delay DELAY` | `1.0` | Seconds between requests while searching (bursts can get an IP blocked) |
| `--retries RETRIES` | `2` | Re-tries for a browser fingerprint that met a JS challenge (borderline) |
| `--retry-wait RETRY_WAIT` | `5.0` | Seconds between those re-tries |
| `--all` | off | Also try every remaining direct recipe once, to list all that can get it |
| `--json` | off | Also print the search report as JSON |
| `--ip {4,6}` | any | Use only IPv4 or IPv6 (recorded as `ipv=` in the string) |

It uses no cache or cookie files. `--confirm`, `--fallbacks` and `--all` apply to GET and HEAD
only; other methods are never repeated.

Output on success: a report table (PHASE, RESULT, CODE, CLIENT, PROFILE, HTTP, HEADERS, WARMUP,
ROUTE, NOTE), a PASS RATE and CAN GET IT section when useful, a SUMMARY box, the JSON report
with `--json`, and then either `Paste into production code:` with `ACCESS = "..."`, or the Scrapy
snippet. On failure: the attempts table and a RESULT box, `NOTHING WORKS` or `THIS IP IS
BLOCKED` with what to do. Colour is used only on a terminal and when `NO_COLOR` is unset.

```bash
reqfind find https://www.capterra.com/p/135003/Slack/reviews/ \
    --expect hybridReviewPage --confirm 3 --fallbacks 2
reqfind find https://example.com/api --expect '"items"' --emit scrapy
reqfind find https://example.com/ --ip 4 --no-proxy --json
```

See [Dev: find, Prod: pin](../guide/access-strings.md).

## reqfind check {#reqfind-check}

```text
usage: reqfind check [-h] [--repeat REPEAT] access urls [urls ...]

Re-test an access string the way production uses it.
```

| Option | Default | Meaning |
|---|---|---|
| `access` | required | The access string (quote it: it contains `\|`) |
| `urls` | required | One or more URLs |
| `--repeat REPEAT` | `3` | Requests per URL |

It uses `Client.from_access`. Each line is `OK    <status>  pinned|FALLBACK <recipe>  <url>`, or
`BROKE <url>` followed by the attempts report (that URL stops there). The last line is `all
good` or ``BROKEN: run `reqfind find` again and update the string``. A malformed string raises a
Python traceback.

```bash
reqfind check "curl/chrome146/auto/default/none/direct|expect=items|delay=0.3" \
    https://example.com/api --repeat 3
reqfind check tls/alamofire_ios_26_5 https://api.example.com/items
```

## reqfind capture {#reqfind-capture}

```text
usage: reqfind capture [-h] -o OUTPUT [--os {linux,windows,macos}]

Record a real browser (Camoufox / Firefox) handshake from tls.peet.ws, for
custom handshakes and --reference.
```

| Option | Default | Meaning |
|---|---|---|
| `-o`, `--output OUTPUT` | required | JSON file to write |
| `--os {linux,windows,macos}` | `linux` | OS of the Camoufox fingerprint |

Needs network and Camoufox (`pip install camoufox` and `camoufox fetch`). Prints
`saved <file>: ja4=...  akamai=...  ua=...`. Use the file with `--handshake` and `--reference`,
or `Handshake.from_echo`.

```bash
reqfind capture -o firefox.json --os windows
```

## reqfind record {#reqfind-record}

```text
usage: reqfind record [-h] [-o OUTPUT]
                      [--browser {chromium,firefox,webkit,camoufox}]
                      [--headed] [--wait WAIT] [--match MATCH] [--all-types]
                      [--any-site]
                      url

Open URL in a real browser and save every document/fetch/XHR request it makes,
to replay from our client.
```

| Option | Default | Meaning |
|---|---|---|
| `url` | required | Page to open |
| `-o`, `--output OUTPUT` | `capture.json` | File to write (it holds cookies: keep it private) |
| `--browser {chromium,firefox,webkit,camoufox}` | `chromium` | Browser to drive |
| `--headed` | off | Show the browser window (log in or click by hand) |
| `--wait WAIT` | `6.0` | Seconds to keep recording after load |
| `--match MATCH` | - | Keep only request URLs containing this text |
| `--all-types` | off | Also record scripts, images, CSS (default: document, fetch, XHR) |
| `--any-site` | off | Also record third-party hosts (ads, analytics) |

Needs Playwright. Prints `saved <file>: N requests, M cookies, profile=...`, the User-Agent, then
one line per entry (`index status type method url`).

```bash
reqfind record https://example.com/ --headed --match /api/ -o shop.json
```

## reqfind replay {#reqfind-replay}

```text
usage: reqfind replay [-h] [-i INDEX [INDEX ...]] [--match MATCH]
                      [--type {document,fetch,xhr} [{document,fetch,xhr} ...]]
                      [--profile PROFILE] [--no-cookies] [--proxy PROXY]
                      [--delay DELAY] [--emit {python}] [--keep-cookies]
                      [--json]
                      capture

Replay recorded browser requests with curl_cffi (matching TLS profile, exact
headers). --emit python prints prod code.
```

| Option | Default | Meaning |
|---|---|---|
| `capture` | required | File written by `reqfind record` |
| `-i`, `--index INDEX [INDEX ...]` | all | Entry numbers to replay |
| `--match MATCH` | - | Only entries whose URL contains this text |
| `--type {document,fetch,xhr} [...]` | all | Only these types |
| `--profile PROFILE` | matched to the browser UA | curl_cffi impersonate profile name |
| `--no-cookies` | off | Replay without the browser's cookies |
| `--proxy PROXY` | - | Proxy URL |
| `--delay DELAY` | `0.5` | Seconds between requests |
| `--emit {python}` | - | Print standalone curl_cffi code instead of sending |
| `--keep-cookies` | off | With `--emit`: hard-code Cookie and auth headers |
| `--json` | off | JSON output |

!!! note "Stale help text"
    The help says requests are replayed "with curl_cffi". They are sent on reqfind's own engine
    (curl_cffi only when the engine lacks the profile). The code printed by `--emit python` does
    use curl_cffi and needs only `pip install curl_cffi`.

The output table has the columns `#  browser replay match bytes  method url`, then
`replayed OK: g/n  profile=...`.

```bash
reqfind replay shop.json --type fetch xhr
reqfind replay shop.json -i 3 7 --emit python > scrape.py
```

## reqfind specs {#reqfind-specs}

```text
usage: reqfind specs [-h] [--online] [--platform {linux,windows,macos}]
                     [--json]

reqfind specs: every hello spec, its browser version against the current
release (drift) and the consistency of its identity
```

| Option | Default | Meaning |
|---|---|---|
| `--online` | off | Ask Chrome's versionhistory and Mozilla's product-details for current releases (network). Default: an offline estimate from the release cadence |
| `--platform {linux,windows,macos}` | - | OS the scraper will claim (checked for consistency) |
| `--json` | off | JSON rows `{spec, family, drift, client_hints, issues}` |

Each row is `spec family status browser <major> vs ~<current> (<source>)`, with `accept-ch` when
the spec has client hints, followed by issue lines `level code message`. The status is `ok` (at
most 2 majors behind), `stale` (up to 6) or `outdated` (more). Example output (offline,
2026-12-27, exit 1):

```text
brave159     chrome   ok        browser 159 vs ~159 (cadence)
chrome145    chrome   outdated  browser 145 vs ~159 (cadence)  accept-ch
    warn  drift          spec chrome145 is browser 145, current is about 159 (outdated): re-capture it
chrome156    chrome   stale     browser 156 vs ~159 (cadence)
    warn  drift          spec chrome156 is browser 156, current is about 159 (stale): re-capture it
chromium159  chrome   ok        browser 159 vs ~159 (cadence)
firefox146   firefox  outdated  browser 146 vs ~162 (cadence)
    warn  drift          spec firefox146 is browser 146, current is about 162 (outdated): re-capture it
firefox156   firefox  stale     browser 156 vs ~162 (cadence)
    warn  drift          spec firefox156 is browser 156, current is about 162 (stale): re-capture it
firefox158   firefox  stale     browser 158 vs ~162 (cadence)
    warn  drift          spec firefox158 is browser 158, current is about 162 (stale): re-capture it
okhttp5      app      -         browser unknown
```

## reqfind specs list | refresh | check {#reqfind-specs-list-refresh-check}

Development only: these run `tools/spec_refresh.py` from a repository checkout. Without `tools/`
they print ``reqfind specs list/refresh/check: dev only, run from a repo checkout (tools/
missing)`` and exit 2. They need Playwright, and geckodriver plus selenium for a stock Firefox.

```text
usage: python3 -m reqfind.cli [-h] [--only ONLY] [--keep] {list,refresh,check}
```

(The usage line shows the program name of the delegated parser.)

| Option | Default | Meaning |
|---|---|---|
| `list` | - | Installed browsers vs shipped specs, and the action for each |
| `refresh` | - | Capture every browser newer than its brand's newest spec |
| `check` | - | Re-capture installed browsers and diff them against their specs; exit 1 on any drift |
| `--only ONLY` | all | Brand or family: `brave`, `chrome`, `chromium`, `edge`, `firefox` |
| `--keep` | off | Keep the raw captures (temporary folder) |

A spec is written only after two gates pass: the ClientHello (0 fields differ) and tls.peet.ws
(JA3N, JA4, peetprint, Akamai HTTP/2 hash and header order equal; plain JA3 too for Firefox). A
failed gate removes the new file. See [Capturing and refreshing specs](../profiles/capturing.md).

```bash
reqfind specs list
reqfind specs refresh --only firefox
reqfind specs check
```
