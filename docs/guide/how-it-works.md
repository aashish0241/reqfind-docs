# How it works

This page explains discovery in depth: what a recipe is made of, the exact order in which
reqfind tries recipes, how quick mode and early stopping cut the number of requests, how a
found recipe is confirmed and cached, what happens when nothing works, and how reqfind
decides that a response is a block rather than real data.

## The request flow

Every call to `Client.request` (and so `get`, `post`, `reqfind.get` ...) follows this path
when the client is not pinned to an access string:

```mermaid
flowchart TD
    A["request(method, url)"] --> SR[Apply site rules]
    SR --> B{Cached recipe<br/>for host?}
    B -- yes --> C[Send with cached recipe]
    C --> D{ok?}
    D -- yes --> HIT[Count a cache hit] --> R[Return Response]
    D -- no --> E["Reset host: new session,<br/>cookies dropped, new proxy token"]
    E --> E2[Send again with same recipe]
    E2 --> F{ok?}
    F -- yes --> R
    F -- no --> G[Drop cache entry]
    B -- no --> DISC
    G --> DISC[Discovery]
    DISC --> W{A recipe got<br/>real data?}
    W -- yes --> CF{Confirmed?<br/>verify extra sends}
    CF -- yes --> PUT[Cache recipe for host] --> R
    CF -- no --> DISC
    W -- no, queue empty or<br/>max_attempts reached --> X[Raise AllBlockedError]
```

A pinned client (`Client.from_access`) never runs discovery. See
[Dev: find, Prod: pin](access-strings.md#what-production-does-on-every-request).

## What a recipe is

A recipe is one complete, concrete way to send a request. It has six settings:

| Setting | Values | Meaning |
|---|---|---|
| `client` | `requests`, `niquests`, `httpx`, `httpx2` (plain clients); `hello`, `curl`, `tls` (browser-fingerprint clients) | who sends the request |
| `profile` | e.g. `chromium159` (hello spec), `safari2601` (curl), `chrome_146` (tls), `hs:mine` (custom handshake), none for plain clients | the browser fingerprint: TLS ClientHello, HTTP/2 preface, headers |
| `http_version` | `None` (auto), `"v1"`, `"v2"`, `"v3"` (niquests only) | forced HTTP version |
| `header_mode` | `"default"`, `"lang"`, `"hints"` | `lang` adds `Accept-Language: en-US,en;q=0.9`; `hints` adds navigation hints (plain clients only) |
| `warmup` | `"none"`, `"home"`, `"home+referer"` | visit the site's home page first on the same session, fingerprint and IP; `home+referer` also sends `Referer` on the real request |
| `proxy` | `False`, `True` | send through the configured proxy |

Its key joins them with `/`, for example:

```text
curl/safari2601/auto/default/none/direct
hello/chromium159/auto/default/home/direct
requests/-/auto/default/none/proxy
```

```python
from reqfind import Recipe

r = Recipe.from_key("curl/safari2601")      # trailing parts may be left out
print(r.key)                                  # curl/safari2601/auto/default/none/direct
```

The profile names come from the [profile catalog](../profiles/catalog.md). Plain clients send
their own TLS stack with a small set of baseline headers (a Linux Chrome User-Agent, `Accept`,
`Accept-Language`). Browser-fingerprint clients send the browser's own headers in the
browser's order, rebuilt per request kind. Headers you pass always win.

## Discovery order

Discovery tries recipes **cheapest first** and stops at the **first** recipe that returns real
data. Recipes that would put exactly the same bytes on the wire are tried only once.

| Stage | What is tried |
|---|---|
| Plain clients | `requests`, `requests` with home warm-up, `niquests`. Unless `quick`: also `niquests` HTTP/3, `httpx` HTTP/1.1 and HTTP/2, `httpx2` HTTP/1.1 and HTTP/2, `niquests` HTTP/1.1, `httpx` HTTP/1.1 with warm-up, `niquests` with warm-up |
| Custom handshakes | every [registered handshake](../profiles/custom-handshakes.md), as `tls/hs:<name>` (when tls profiles are on) and `curl/hs:<name>`, then the same with home warm-up. Your own choice, so before any built-in profile |
| Stage A0: hello specs | `hello/<spec>` for each bundled browser spec, Chrome family first, newest first. Specs more than 6 major versions behind the current browser are left out unless you name them with `Client(hello=[...])` |
| Stage A: curl | `curl/<profile>` for the top pick of each family: the aliases `chrome`, `safari`, `firefox`, `safari_ios` (with curl_cffi 0.17.1 data: `chrome154`, `safari270`, `firefox160`, `safari270_ios`), then `safari18_0_ios` and `chrome131` (`chrome_android` shares `chrome131`'s handshake, so it is tried once) |
| Stage A2: tls | `tls/<identifier>`, the newest of the Chrome, Firefox, Safari iOS, Safari and okhttp4 Android families |
| App specs | hello app specs such as `hello/okhttp5` (these replace tls-client's okhttp entries) |
| Stage B: warm-ups | hello and curl top picks with `home` and `home+referer`; tls top picks with `home` (and `home+referer`, except app profiles) |
| Stage C (not `quick`) | hello forced HTTP/1.1; curl forced HTTP/1.1, curl `lang` header mode, curl HTTP/1.1 with warm-up |
| Stage D (not `quick`) | every other curl profile, one per cluster, newest first, plain and with warm-up |
| Stage E (not `quick`) | tls forced HTTP/1.1 and the `_PSK` (session resumption) variants |
| Proxy stages | only when `use_proxy=True` and a proxy URL exists: custom handshakes with warm-up, the top 2 hello specs with warm-up, the top 4 curl profiles with `home` and `home+referer`, the top 2 tls profiles with warm-up, then plain `requests` |

Not in discovery: Apple app profiles (`tls/urlsession_*`, `tls/alamofire_*`,
`tls/cfnetwork_*`) and ported wreq profiles (`wreq/<Profile>`). You use those by pinning
them; see [Choosing a profile](../profiles/choosing.md).

Clients whose package or library is missing are skipped, not treated as errors. See
[Installation](../getting-started/installation.md#when-the-library-is-missing).

### Quick mode

`Client(quick=True)` (or `reqfind <url> --quick`) drops the extra plain-client variants and
stages C, D and E. You still get the plain basics, custom handshakes, every hello spec, the
top curl and tls picks, their warm-ups, and the proxy stages. It sends far fewer requests and
is usually enough.

## Speed-ups that never skip a working recipe

Discovery has several shortcuts. None of them can skip a recipe that could still work.

**Plain clients give up together.** When a plain client meets a browser-only JavaScript
challenge, the other plain clients are skipped: without a browser TLS fingerprint none of them
can pass it.

**What beat this vendor before goes next.** When a response is blocked by a recognised vendor
(say Cloudflare), the recipes that beat the same vendor on other hosts are moved to the front
of the queue, once each. These wins are stored in the cache under `"_vendors"`. Only direct
recipes count; proxy wins are not recorded.

**Browser fingerprints race.** For `GET`, `HEAD` and `OPTIONS`, browser-fingerprint recipes
(`hello`, `curl`, `tls`, direct only) are sent `parallel` at a time (default 3). The first
success **in candidate order** wins; the other raced responses are logged with `raced=True`.
Unsafe methods (`POST`, `PUT`, `DELETE` ...) always go one at a time.

**Early stop at a browser-only wall.** Once **8** distinct browser fingerprints have met the
same browser-only JavaScript challenge (Cloudflare managed challenge, DataDome, PerimeterX,
Kasada, Akamai sensor ...), no other fingerprint will pass it. The remaining direct recipes are
skipped and only the proxy stages run. This needs `curl` or `hello` among those fingerprints,
and `tls` too when tls recipes are on. Turn it off with `early_stop=False`.

!!! note "Not every dead end stops early (yet)"
    Early stops only fire on a **recognised** wall. A site that answers every recipe with a
    bare `403` (no known block page), an API error, or a network error (refused connection,
    certificate failure, connect timeout) runs through all `max_attempts` (120) recipes; each
    network failure can cost the full 25 s timeout. In the [500-site test](../research/sites-500-test.md)
    that was 73% of reqfind's search time. For such sites lower `max_attempts`
    (for example `Client(max_attempts=25)`; the `reqfind find` command has no option for it
    yet), or check the URL first. Proposed stop rules: [Fixing the request client](../research/client-fixes.md#1-discovery-stops-too-late).

**IP blocks stop direct recipes at once.** When a direct recipe gets an IP-block page
(`cloudflare-ip-block`, `datadome-ban`, `akamai-deny`), every other direct recipe is skipped,
because no fingerprint can change the IP. The attempt gets the note:

```text
IP blocked (...): direct recipes skipped; wait several minutes, use a proxy, or try the other
IP family (ip_version='v4' / 'v6')
```

`akamai-deny` is treated more carefully, because Akamai's edge deny also refuses weak
fingerprints from an IP it lets browsers through from: on a plain client it only skips the
other plain clients, and on browser fingerprints it counts as an IP block only after 4
distinct ones were denied.

**Pacing.** After each batch, discovery sleeps `delay` seconds (default 0.3) if anything
reached the server. A `429` backs off for at least 3 seconds.

**Borderline re-tries.** With `challenge_retries=N`, a browser fingerprint that met a
browser-only challenge is re-tried N times, `challenge_wait` seconds apart, on a fresh session.
Some scoring walls pass a fingerprint near the threshold on some requests. `reqfind find` uses
2 re-tries, 5 seconds apart.

The whole search is capped at `max_attempts` (default 120) attempts.

## Confirmation

By default (`verify=0`) the first recipe that passes wins at once. With `verify=N`, a found
recipe must pass N more requests (sent `delay` apart) before it is accepted; if one fails,
discovery moves on.

!!! warning "POST and other unsafe methods during discovery"
    Confirmation never repeats an unsafe method, because that would redo the action. But be
    aware of what *does* happen with a `POST`:

    - discovery sends the `POST` once per candidate recipe until one passes (one at a time,
      never raced);
    - with a cached recipe that fails, the `POST` is sent again once after a session reset;
    - a `403` that sets cookies is re-sent up to `cookie_retries` times.

    If a repeated `POST` would cause harm (an order, a message), find the recipe with a safe
    `GET` on the same host first, or pin a known recipe with
    [`Client.from_access`](access-strings.md).

## Caching

On success the recipe is stored for the host (the URL's `netloc`, including the port) in
`~/.cache/reqfind/recipes.json`. The cache stores recipe settings only, never cookies, URLs,
headers or proxy values. There is **no TTL**: a cached recipe is replaced only when it fails
twice in a row (once, then again after a session reset), when you call `forget()`, or when you
delete the file. See [Cookies, sessions and cache](cookies-and-cache.md).

## When nothing works

If the queue runs out or `max_attempts` is reached, discovery raises `AllBlockedError`. It
carries one summary dict per attempt:

```python
from reqfind import Client, AllBlockedError

x = Client()
try:
    x.get("https://hard-site.example/")
except AllBlockedError as e:
    print(e.report())                 # one line per attempt
    for a in e.attempts:              # also in x.last_attempts
        print(a["recipe"], a["status"], a["vendor"], a["challenge"], a.get("note"))
```

`x.last_attempts` also holds the attempts of a successful discovery; the winner is the last
non-raced row. What to do next is covered in [Blocks and challenges](challenges.md) and
[Troubleshooting](troubleshooting.md).

## What counts as blocked

reqfind decides whether a response is real data with a small set of rules (`reqfind/detect.py`).
A response is **blocked** (`ok=False`) when:

| Rule | Examples |
|---|---|
| no response at all | connection error, timeout (`status=None`, `error` holds the exception name) |
| a gate status | `401`, `403`, `407`, `429`, `451` |
| a server error | any `5xx` |
| SiteGround's PoW page | `202` with `sgcaptcha` |
| an empty body | except `204` |
| a strong vendor marker anywhere in the first 20 KB | `captcha-delivery`, `_cf_chl_opt`, `sgcaptcha`, `Incapsula incident ID`, `bm-verify`, `sec-if-cpt`, `/_sec/cp_challenge`, `px-captcha`, "press & hold" |
| generic challenge wording in the `<title>`, or anywhere in a page under 15,000 characters | "Just a moment", "Checking your browser", "Access denied", "Attention required", "Verify you are human" ... |
| the `expect` text is missing | only when you set `expect=`; `error="expect-missing"` |

Any other `4xx` (`404`, `405`, `422` ...) **with a body** is `ok=True`: the request reached the
application, and the application said no.

!!! warning "Known issue: empty API errors count as blocked"
    The empty-body rule runs before the status check, so an API that answers `404` or `405`
    with an **empty** body is treated as blocked, and discovery tries every recipe (up to
    `max_attempts`) before giving up. Seen on `api.judge.me` and a tcgplayer search API. Until
    this is fixed, pin a plain recipe for such APIs (`Client.from_access("requests")`) or lower
    `max_attempts`. See [Fixing the request client](../research/client-fixes.md#2-empty-4xx-api-responses).

When a response is blocked, reqfind also names the **vendor** (`kasada`, `cloudflare`,
`akamai`, `datadome`, `perimeterx`, `imperva`, `aws-waf`, `siteground`) and the exact
**challenge kind**. The kinds and what can be done about each are listed in
[Blocks and challenges](challenges.md).
