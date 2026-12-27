# Configuration

This page lists every option of the `Client` constructor with its default value and what it
does, grouped by topic, followed by examples for common setups. The module-level helpers
(`reqfind.get` ...) use a `Client()` with all defaults; create your own client to change
anything.

```python
from reqfind import Client

x = Client(quick=True, delay=1.0, platform="windows")
```


!!! note "Keyword-only and validated"
    Every `Client` option after `cache` is keyword-only (`Client(proxy=...)`, not
    `Client(path, url)`). Values are checked when the client is created and a bad one raises
    `ValueError`: `delay`, `verify`, `cookie_retries`, `challenge_retries`, `challenge_wait` and
    `jitter` must be numbers >= 0, `max_attempts` and `parallel` >= 1, `subresources` one of
    `None`, `False`, `True`, `"same-site"`, `"same-origin"`, `"all"`; `platform` and `ip_version`
    are checked as before.

## All options

### Cache and cookies

| Option | Default | Meaning |
|---|---|---|
| `cache` | `~/.cache/reqfind/recipes.json` | where found recipes are stored. A path; `None` = in memory only (lost when the process ends); `False` = never reuse a recipe |
| `cookies` | `"auto"` | the persistent cookie store. `"auto"` = `~/.cache/reqfind/cookies.json`, but **only** when `cache` is the default path; otherwise off. A path = that file. `None` or `False` = off |
| `cookie_retries` | `2` | how many times a `403` that set cookies is re-sent on the same session, jar and IP. `0` turns it off |

Details: [Cookies, sessions and cache](cookies-and-cache.md).

### Discovery

| Option | Default | Meaning |
|---|---|---|
| `quick` | `False` | fewer candidates: drops the extra plain-client variants and the late stages (forced HTTP/1.1, `lang` headers, every other curl profile, tls HTTP/1.1 and `_PSK`) |
| `delay` | `0.3` | seconds between discovery attempts (no pause after an attempt that never reached the server; a `429` backs off at least 3 s). On a pinned client: the minimum gap between requests to one host |
| `parallel` | `3` | browser-fingerprint recipes (`hello`/`curl`/`tls`, direct only) sent at once during discovery of a `GET`/`HEAD`/`OPTIONS`. The first success in candidate order wins. Unsafe methods always go one at a time |
| `verify` | `0` | extra confirming requests a found recipe must pass (safe methods only). `0` takes the first recipe that passes |
| `max_attempts` | `120` | hard cap on discovery attempts |
| `early_stop` | `True` | skip the remaining direct recipes once 8 distinct browser fingerprints met the same browser-only JavaScript challenge (proxy stages still run) |
| `challenge_retries` | `0` | re-tries for a browser fingerprint that met a browser-only challenge, each on a fresh session. `0` = one try. `reqfind find` uses `2` |
| `challenge_wait` | `5.0` | seconds between those re-tries |
| `expect` | `None` | text the real data contains. A response without it counts as blocked (`error="expect-missing"`), in discovery and in production |

Details: [How it works](how-it-works.md).

### Which fingerprints to use

| Option | Default | Meaning |
|---|---|---|
| `hello` | `None` | hello specs (byte-exact browser captures) in discovery. `None` = all current specs when `libreqhello` is available; `False` = never; a list of spec names = exactly those (also outdated ones) |
| `tls` | `None` | tls profiles in discovery. `None` = when available (the native engine or the `tls-client` package); `False` = never; `True` = force the full tls profile list |
| `handshakes` | `None` | custom TLS/HTTP2 fingerprints, as `Handshake` objects or dicts. They are registered globally and tried first. See [Custom handshakes](../profiles/custom-handshakes.md) |
| `platform` | `"linux"` | OS claimed in desktop Chrome/Edge/Firefox User-Agents and `sec-ch-ua-platform`: `"linux"`, `"windows"`, `"macos"`, `"auto"` (this machine) or `None` (each profile's own). Aliases: `mac`/`darwin` = `macos`, `win` = `windows`. The TLS fingerprint is unchanged; Safari, iOS and Android profiles are never rewritten. Invalid values raise `ValueError` |
| `subresources` | `None` | hello recipes only: after a page navigation, load its stylesheets, classic scripts and images like the browser does. `True` = `"same-site"`; or `"same-origin"`, `"same-site"`, `"all"`. Results in `Response.subresources` |

### Network

| Option | Default | Meaning |
|---|---|---|
| `proxy` | `None` | proxy URL or list of URLs. `RE_PROXY_URL` and `PROXY_URL` are also picked up |
| `use_proxy` | `True` | allow the proxy stages once direct recipes are all blocked |
| `ip_version` | `None` | `"v4"` or `"v6"`: every connection uses only that IP family. Also accepts `4`, `6`, `"ipv4"`, `"ipv6"`, and `"any"` / `""` for no pinning. Invalid values raise `ValueError` |
| `geoip` | `False` | make `Accept-Language` (per browser family) and the JS sandbox's language and timezone follow the exit IP's location. Needs `reqfind[geoip]`; silently off without it |

Details: [Proxies and IP family](proxies.md).

### Challenges and site behaviour

| Option | Default | Meaning |
|---|---|---|
| `solve_challenges` | `True` | solve known proof-of-work pages in Python and simple scripted interstitials in the Node sandbox. See [Blocks and challenges](challenges.md) |
| `site_rules` | `True` | apply the bundled per-site rules (constant API headers, cookieless hosts) |

### Production

| Option | Default | Meaning |
|---|---|---|
| `access` | `None` | an access string or `Access` object: pins the client (no discovery). Usually set through `Client.from_access`. If the access string has `expect=` and you did not pass `expect`, it is used |
| `jitter` | `0.0` | random spread of the production pacing gap: log-normal around `delay` with this sigma, never under 30 % of `delay` |

!!! tip "Prefer `Client.from_access` for production"
    `Client(access=ACCESS)` keeps the default cache and cookie files and the default
    `parallel`. `Client.from_access(ACCESS)` turns the files off and takes `delay`, `conc`,
    `os`, `ipv`, `sub` and `jitter` from the string. See
    [Dev: find, Prod: pin](access-strings.md#production-clientfrom_access).

## Useful attributes

| Attribute | Meaning |
|---|---|
| `x.cache` | the `RecipeCache` |
| `x.store` | the cookie store, or `None` |
| `x.proxies` | explicit proxy URLs |
| `x.access` | the pinned `Access`, or `None` |
| `x.last_attempts` | summary dicts of the last discovery or pinned run |
| `x.handshakes` | the custom handshakes passed in |

## Examples

=== "Fast and gentle"

    ```python
    # fewer candidates, slower pace, no proxy stages
    x = Client(quick=True, delay=1.5, use_proxy=False)
    ```

=== "No files on disk"

    ```python
    # memory-only cache, no cookie file
    x = Client(cache=None)               # cookies="auto" is off when cache is not the default
    ```

=== "Never reuse"

    ```python
    # every request runs discovery (useful for testing)
    x = Client(cache=False)
    ```

=== "Strict data check"

    ```python
    # a 200 without the text counts as blocked
    x = Client(expect='"reviews":', verify=2)
    ```

=== "Windows UA, IPv4 only"

    ```python
    x = Client(platform="windows", ip_version="v4")
    ```

=== "Through a proxy"

    ```python
    x = Client(proxy="http://user:pass@gw.example:8000", geoip=True)
    ```

=== "Only some fingerprints"

    ```python
    # only two hello specs, no tls profiles
    x = Client(hello=["chromium159", "firefox158"], tls=False)
    ```

=== "Borderline sites"

    ```python
    # retry a fingerprint that met a JS challenge, like `reqfind find` does
    x = Client(challenge_retries=2, challenge_wait=5.0)
    ```

## Thread safety

Discovery on one `Client` is not thread-safe: use one discovering `Client` per thread, or
discover first and then share. Pinned clients (`from_access`) can be shared between threads.
See [Async and concurrency](async.md).
