# Troubleshooting

This page lists common problems with their likely causes and fixes, then shows you how to
diagnose a blocked site step by step: reading `reqfind find --json`, testing every recipe with
`--matrix`, checking the bundled specs with `reqfind specs`, telling a rate limit from a
fingerprint block, recognising IP bans, and fixing a missing native library.

## Common problems

| Symptom | Likely cause | What to do |
|---|---|---|
| `AllBlockedError` on every site | no network, a wrong URL, or a proxy that does not work | run `reqfind <url> --matrix` and read the status column; `status=None` with an `error` means the request never got an answer |
| every recipe `403` with a vendor and a browser-only challenge | a wall that needs a real browser (Cloudflare managed challenge, DataDome, PerimeterX, Kasada, Akamai sensor) | look for the site's API, RSS feed or app API; try a residential proxy in the site's country; see [Challenges](challenges.md#what-reqfind-cannot-do) |
| `cloudflare-ip-block`, `datadome-ban` or `akamai-deny`; `reqfind find` exits `3` | your IP is refused, not your fingerprint | wait 5-10 minutes, try `ip_version="v4"`/`"v6"` (`--ip 4`/`--ip 6`), or use a proxy |
| works once, then `429` | rate limit, not fingerprint | raise `delay`, lower `workers` / `conc`, send one request at a time |
| a recipe passes once, then fails | the protection ties cookies to the session | keep one `Client` for the whole job; do not call `forget()` between requests |
| the wrong recipe stays cached | the cache has no TTL | `x.forget(url)`, or delete the host from `~/.cache/reqfind/recipes.json` |
| `ok=True` but `status` is `404` or `422` | the request got through; the site said no | check the URL and payload; use `r.raise_for_status()` if you want HTTP errors to raise |
| discovery takes minutes, then `AllBlockedError` with the same bare `403` (or `status=None`) on every row | no recognised block page, so no early stop: all `max_attempts` recipes run (a plain server/geo 403, an API error, or an unreachable host) | check the URL in a browser; lower `max_attempts` (`Client(max_attempts=25)`); see [How it works](how-it-works.md#discovery-order) |
| an API returns an empty `404`/`405` and reqfind reports it blocked | known issue: an empty body counts as blocked before the status is checked | pin a plain recipe: `Client.from_access("requests")`; see [How it works](how-it-works.md#what-counts-as-blocked) |
| `ok=True` but the page has no data (login page, "Loading…", tiny page) | block detection only finds challenge pages; it does not check your data | always pass `expect=` / `--expect "<text only the data has>"` |
| a large download uses 3–5× its size in memory | the body is held in Go, C and Python at once (known issue) | avoid very large bodies in many threads; see [Fixing the request client](../research/client-fixes.md#5-large-response-bodies) |
| `ok=False` with `error="expect-missing"` | a `200` without your `expect` text (app shell, soft block, changed layout) | check the page; update `expect` |
| `ok=False` with `error="no proxy configured"` | a proxy recipe ran with no proxy URL | set `RE_PROXY_URL` / `PROXY_URL` or pass `proxy=`; see [Proxies](proxies.md) |
| no `hello/...` rows in reports | the native library is missing | see [HelloError: library missing](#helloerror-library-missing) |
| no `curl/...` or `tls/...` rows | the native library is missing **and** `curl_cffi` / `tls-client` are not installed | install the library, or `pip install "<wheel>[curl,tls]"` |
| `httpx` / `httpx2` / `niquests` rows never appear | the package is not installed (discovery skips it silently) | `pip install "<wheel>[httpx]"` (or `httpx2`, `niquests`) |
| plain `requests` suddenly speaks HTTP/2 or has a new fingerprint | `niquests` was installed without `URLLIB3_NO_OVERRIDE=true` and replaced `urllib3` | reinstall with `URLLIB3_NO_OVERRIDE=true pip install "<wheel>[niquests]"` |
| `tls/hs:<name>` or `curl/hs:<name>` fails with `LookupError` | the custom handshake is not registered in this process | pass it to `Client(handshakes=[...])` or call `reqfind.register_handshake(hs)` before use |
| `RecipeBroken` in production | rate limit, a blocked server IP, or the site changed | see [When production raises RecipeBroken](access-strings.md#when-production-raises-recipebroken) |
| `ValueError` from `Client(...)` | an invalid `platform` or `ip_version` value | see [Configuration](configuration.md) |
| `ValueError` from `Client.from_access` | a malformed access string | the first field must be a recipe key; every other field needs `=`; see [Access strings](access-strings.md#the-access-string-field-by-field) |

## Diagnose a blocked site

### 1. Run the dev search with JSON

```bash
reqfind find https://example.com/page --expect "real-data-marker" --json
```

The report table shows every attempt with its status, client, profile and a `NOTE` with the
vendor and challenge kind. `--json` also prints the full report as JSON: `url`, `winner`,
`confirmed`, `discovery_attempts`, `fallback_probes`, `works`, `rates`, `tested` and
`seconds`. Read the notes:

- the same browser-only challenge on every fingerprint: no recipe will pass;
- `IP blocked (...)`: change the IP, not the fingerprint;
- `expect-missing`: the request got through but the data was not there;
- `[retry]`: a borderline fingerprint was re-tried.

### 2. Test every recipe properly

```bash
reqfind https://example.com/page --matrix --repeat 5
```

Each recipe is sent 5 times in a row and stops at its first failure. Rows that pass `5/5` are
marked `<== WINNER`. Use `--json` for machine-readable output. Note that `--matrix` always
uses `GET` and sends many requests: run it on a rested IP.

From Python:

```python
for row in x.probe("https://example.com/page", repeat=5):
    print(row["recipe"], row["passed"], row["status"], row["vendor"], row["challenge"])
```

### 3. Inspect the attempts

```python
from reqfind import Client, AllBlockedError

x = Client()
try:
    x.get(url)
except AllBlockedError as e:
    print(e.report())
for a in x.last_attempts:
    print(a["recipe"], a["status"], a["vendor"], a["challenge"], a["error"], a.get("note"))
```

### 4. Check the bundled specs

```bash
reqfind specs                  # offline estimate
reqfind specs --online         # ask Chrome's and Mozilla's release APIs
reqfind specs --platform windows
```

Each hello spec is listed with its browser version against the current release (`ok`,
`stale`, `outdated`) and any consistency issue (User-Agent, client hints, claimed OS). Specs
more than 6 major versions behind are left out of discovery automatically, so an outdated
spec does not cause blocks by itself; it just means fewer current fingerprints. The command
exits `1` when a spec is outdated or inconsistent.

### 5. Check what a recipe really sends

```bash
reqfind --fingerprint hello/chromium159 curl/safari2601 tls/chrome_146
```

This sends each recipe to `https://tls.peet.ws/api/all` and prints its HTTP version, JA4 and
Akamai HTTP/2 hash. Add `--reference captured.json` to list every field that differs from a
real browser capture. See [Custom handshakes](../profiles/custom-handshakes.md).

## Rate limit or fingerprint?

| Signal | Rate limit | Fingerprint block |
|---|---|---|
| Status | `429` (sometimes `403` after a burst) | `403` / challenge page from the first request |
| Pattern | first requests work, later ones fail | the same recipe fails every time |
| Challenge kind | often none | a browser-only kind (`cloudflare-challenge`, `datadome` ...) |
| After waiting | works again | still fails |
| Other recipes | fail too, right after | another fingerprint may pass |

For a rate limit: raise `delay` (discovery backs off at least 3 seconds on `429` already),
lower concurrency, add `jitter` in production, and wait before testing again. Repeated
`find` or `--matrix` runs against one site are a common cause.

## IP bans

Some protections ban an address outright. reqfind recognises three:

| Challenge | Seen as |
|---|---|
| `cloudflare-ip-block` | Cloudflare "Attention Required" / error 1020 |
| `datadome-ban` | DataDome "blocked visitor" page, marked `dd={'t':'bv'}` (`bv` = blocked visitor) |
| `akamai-deny` | Akamai edge "Access Denied" with a Reference number (counted as an IP block after 4 distinct browser fingerprints are denied) |

When one appears, discovery skips all other direct recipes and only the proxy stages run.
`reqfind find` prints "THIS IP IS BLOCKED" with what to do and exits `3`:

1. wait 5-10 minutes without requests to this site;
2. then run `find` once (no `--all`, no repeats);
3. or try the other IP family: `--ip 4` / `--ip 6` (DataDome bans often cover one IPv6 `/64`
   while IPv4 passes);
4. or use a proxy.

## HelloError: library missing

```text
reqfind.native.hello.HelloError: libreqhello not found: run `python tools/build_hello.py` or set REQFIND_HELLO_LIB
```

The native engine is not available on this machine. Check it:

```bash
python -c "import reqfind.native as n; print(n.available())"
```

| Cause | Fix |
|---|---|
| your platform has no bundled build (the current build is Linux x86-64) | install the packages instead: `pip install "<wheel>[curl,tls]"` (no `hello/` recipes); or build the library from a source checkout, see [Building](../development/building.md) |
| you have a library file elsewhere | `export REQFIND_HELLO_LIB=/path/to/libreqhello.so` |
| a source checkout without a build | run `python tools/build_hello.py` (needs Go) |
| `REQFIND_ENGINE=packages` is set | this only affects `curl/` and `tls/` recipes; unset it to use the engine |

A different message, `<path> is too old: run python tools/build_hello.py`, means the library
was found but predates the current interface; rebuild it.

Without the library, `HelloSession` and `Browser` raise `HelloError`, `hello/` recipes are
skipped, and `curl/` / `tls/` recipes fall back to the packages when installed. See
[Installation](../getting-started/installation.md#the-native-library-libreqhello).

## Known issues

These were found by the [engine comparisons](../research/curl-cffi-vs-engine.md) and the
[500-site test](../research/sites-500-test.md). Fixes are researched and measured in
[Fixing the request client](../research/client-fixes.md); none is released yet.

| Issue | Effect today | Workaround |
|---|---|---|
| No early stop on bare 403s, API errors or network errors | discovery runs all 120 recipes on such sites (minutes) | lower `max_attempts`; check the URL first |
| Empty `404`/`405` counts as blocked | APIs with empty error bodies look blocked | pin `requests` with `Client.from_access("requests")` |
| Some challenge pages pass as `ok` (AWS WAF `202`/`405`, Fastly "Client Challenge", Wildberries `498`, PerimeterX captcha redirect, tiny Akamai "Reference #" pages) | about 2% of opened sites in the 500-site test | always use `expect=` |
| Block detection costs 3–5 ms per HTML page | slower requests and lower thread throughput | none needed for most jobs |
| Large bodies are copied three times | 50 MB download: about 280 MB peak memory | keep very large downloads few and sequential |
| Linux x86-64 only | no wheel for macOS, Windows or ARM | install from the source archive with `curl_cffi` / `tls-client` (no `hello/` recipes) |
| No WebSockets, no streaming, no HTTP/3 | — | use curl_cffi or wreq for those cases |

## Still stuck

- Read [Blocks and challenges](challenges.md) for what reqfind can and cannot get past.
- Check the [Command line reference](../reference/cli.md) for exit codes.
- Look at [Choosing a profile](../profiles/choosing.md) to pin a specific fingerprint by hand.
