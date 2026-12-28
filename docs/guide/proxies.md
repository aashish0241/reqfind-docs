# Proxies and IP family

This page explains how reqfind uses proxies: where it finds proxy URLs (the `proxy` option,
the `RE_PROXY_URL` and `PROXY_URL` environment variables, and `.env` files), how sticky proxy
sessions work, when discovery switches to proxy recipes, how to pin connections to IPv4 or
IPv6, and how GeoIP makes request headers match the exit IP's location.

## When a proxy is used

reqfind does **not** send every request through a proxy just because one is configured. A
proxy is used only by recipes whose route is `proxy`:

- the **proxy stages** at the end of discovery, which run only when `use_proxy=True` (the
  default) **and** a proxy URL exists, after every direct recipe has been tried;
- a pinned recipe or fallback that ends in `/proxy` (for example
  `curl/chrome146/auto/default/home/proxy`).

A proxy recipe without any proxy URL gives `Response(ok=False, error="no proxy configured")`.

```python
from reqfind import Client

Client()                    # proxy stages run if a proxy is found
Client(use_proxy=False)     # direct recipes only
```

On the command line, `--no-proxy` does the same for `reqfind <url>` and `reqfind find`.

## Where proxy URLs come from

Sources, in order. Only the **first** URL in the resulting list is used for a request, so an
explicit `proxy=` wins over the environment.

| Order | Source | Format |
|---|---|---|
| 1 | `Client(proxy=...)` | a URL or a list of URLs, e.g. `http://user:pass@host:8000` |
| 2 | `RE_PROXY_URL` | `http://user:pass@host:port`, Apify-style sticky sessions |
| 3 | `PROXY_URL` | `host:port:user:pass` (exactly three colons) |

```python
x = Client(proxy="http://user:pass@gw.example:8000")
x = Client(proxy=["http://user:pass@gw1.example:8000", "http://user:pass@gw2.example:8000"])
```

### Environment and `.env`

`RE_PROXY_URL` and `PROXY_URL` are read from the environment first. If a variable is not set,
reqfind looks for a `.env` file in the current directory, then in each parent directory, and
reads the **first** `.env` file it finds (it stops there even if the key is missing):

```bash title=".env"
RE_PROXY_URL=http://user:pass@proxy.example:8000
```

Lines must start with `KEY=`. Quotes around the value are stripped. Proxy values are never
printed or logged.

### Sticky sessions

Cookies earned through a proxy are only valid for that exit IP. reqfind therefore keeps a
**sticky session token** per host (a random number from 100000 to 999999) and builds the proxy
URL from it:

- **`RE_PROXY_URL`**: if the username already contains `session-<id>`, the id is replaced with
  the token; otherwise `,session-<token>` is appended to the username. For example
  `http://user:pass@host:8000` becomes `http://user,session-482913:pass@host:8000`.
- **`PROXY_URL`**: `host:port:user:pass` becomes `http://user:pass@host:<port>`, where the port
  is moved within its block of 100 ports according to the token. For example port `10000` with
  token `482913` gives port `10014`.

The token is kept for the host across requests (and across runs, when the cookie store is on).
It is renewed only after a block, when reqfind resets the host, so a blocked exit IP is
replaced by a new one.

!!! note "Explicit proxy URLs are not rewritten"
    Sticky-session rewriting applies to `RE_PROXY_URL` and `PROXY_URL`. A URL you pass with
    `proxy=` is used as is.

## Proxy stages in discovery

When direct recipes are all blocked, discovery tries the strongest candidates again through the
proxy:

1. your custom handshakes, with home warm-up;
2. the top 2 hello specs, with home warm-up;
3. the top 4 curl profiles, with `home` and with `home+referer`;
4. the top 2 tls profiles, with home warm-up;
5. plain `requests`.

Proxy stages run even after an early stop or an IP block on direct recipes. A recipe that wins
through the proxy is cached as usual, but it is not recorded as a vendor win.

!!! tip "Datacenter vs residential"
    A datacenter proxy failing is not proof that a site cannot be reached. Strong protections
    often score datacenter ranges as bots. Try a residential proxy in the site's country.

## Pinning the IP family

Some protections ban one family of your addresses but not the other. For example DataDome can
ban an IPv6 `/64` while IPv4 from the same machine passes. Pin every connection to one family:

```python
x = Client(ip_version="v4")     # or "v6"
```

`ip_version` accepts `"v4"`, `"v6"`, `4`, `6`, `"ipv4"`, `"ipv6"`, and `None`, `""` or
`"any"` for no pinning. Any other value raises `ValueError`. It applies to host names, not to
literal IP addresses.

On the command line:

```bash
reqfind find https://example.com/ --ip 4        # recorded as ipv=v4 in the access string
reqfind https://example.com/ --ip 6
```

A pinned client created with `Client.from_access` uses the family recorded in `ipv=`.

!!! warning "tls recipes need the native engine for IP pinning"
    The native engine can pin the family for every recipe. The `tls-client` package cannot,
    so when the native library is missing, tls recipes are left out of discovery while
    `ip_version` is set.

When discovery meets an IP block, the attempt note suggests trying the other family. See
[Blocks and challenges](challenges.md#ip-blocks).

## GeoIP: match the exit IP's location

`Client(geoip=True)` makes the signals an HTTP client exposes follow the exit IP's country,
the way Camoufox's `geoip=True` does for a browser:

| Signal | Without geoip | With geoip (Australian exit IP) |
|---|---|---|
| `Accept-Language` (Chrome/Safari) | `en-US,en;q=0.9` | `en-AU,en;q=0.9` |
| `Accept-Language` (Firefox 147+) | `en-US,en;q=0.9` | `en-AU,en;q=0.9` |
| `Accept-Language` (older Firefox, Tor) | `en-US,en;q=0.5` | `en-AU,en;q=0.5` |
| JS sandbox `navigator.language` | `en-US` | `en-AU` |
| JS sandbox timezone | UTC | `Australia/...` |

```bash
pip install "<wheel>[geoip]"
```

`<wheel>` is the release wheel file; see [Installation](../getting-started/installation.md#install-the-package).

```python
x = Client(geoip=True)                                          # this machine's exit IP
x = Client(geoip=True, proxy="http://user:pass@au-proxy:8000")  # each proxy route looked up separately
```

How it works:

- The exit IP is read once per route (direct, or each proxy session) from an IP echo service
  through that same route: `api64.ipify.org` by default, `api.ipify.org` or `api6.ipify.org`
  with `ip_version="v4"` / `"v6"`. Results are cached for 30 minutes.
- The IP is then looked up **offline** in the GeoLite2-City database installed by
  `camoufox[geoip]`.
- Without that database, `geoip=True` is silently a no-op.
- A header you pass yourself always wins.

!!! note
    A non-English locale can change the language of the pages a site returns.

## Proxies with the native engine directly

`HelloSession` and `Browser` take a `proxy=` argument of their own; see
[HelloSession and Browser](../engine/sessions.md). Real ECH lookups are never made through a
proxy; see [Encrypted Client Hello](../engine/ech.md).
