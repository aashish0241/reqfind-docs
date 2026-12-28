---
hide:
  - navigation
---

<div class="rf-hero" markdown>

<span class="rf-version">version 1.0.0 · private release</span>

# reqfind

Make a request. reqfind works out how to get through the site's bot protection (which HTTP
client, which browser fingerprint, which headers, whether to warm up or use a proxy) and
remembers the answer per host.

[Get started](getting-started/installation.md){ .md-button .md-button--primary }
[Quick start](getting-started/quickstart.md){ .md-button }
[How it works](guide/how-it-works.md){ .md-button }
[Results on 500 sites](research/sites-500-test.md){ .md-button }

</div>

## The 30-second example

```bash
gh release download v1.0.0 --repo OWNER/reqfind --pattern "*.whl"   # private repo
pip install ./reqfind-1.0.0-py3-none-manylinux_2_34_x86_64.whl
```

```python
import reqfind

r = reqfind.get("https://example.com/products?page=1")   # 1st call: finds a method, caches it
r = reqfind.get("https://example.com/products?page=2")   # 2nd call: uses the cached method

print(r.ok, r.status, r.recipe.key)
print(r.text[:200])
```

The first request to a host runs **discovery**: reqfind tries methods from cheapest to most
expensive and stops at the first one that returns real data. That method is called a
**recipe**. It is cached in `~/.cache/reqfind/recipes.json`, and the next request to the same
host uses it directly.

!!! note "`r.ok` is not HTTP success"
    `Response.ok` means "got past the bot wall". A `404` or `422` from the real site is
    `ok=True`, because the request reached the application. A `200` "Just a moment..." page is
    `ok=False`, and so is any empty body, whatever the status. Check `r.status` yourself when the
    HTTP status matters, and pass `expect=` to make sure the page holds your data. See
    [Response and errors](reference/response-and-errors.md).

## Key features

<div class="grid cards" markdown>

-   :material-radar:{ .lg .middle } **Automatic discovery**

    ---

    Plain clients first, then byte-exact browser handshakes, warm-ups and proxies. The first
    recipe that gets real data wins and is cached per host.

    [How it works](guide/how-it-works.md)

-   :material-fingerprint:{ .lg .middle } **Real browser fingerprints**

    ---

    Captured Chrome, Brave, Chromium and Firefox ClientHellos plus HTTP/2 settings, and 357
    ported curl_cffi, tls-client and wreq profiles, byte-identical to the originals, all on
    one native engine.

    [Impersonation profiles](profiles/index.md)

-   :material-pin:{ .lg .middle } **Dev: find, Prod: pin**

    ---

    Search once in development with `reqfind find`, paste one access string into production
    code. Production never searches.

    [Access strings](guide/access-strings.md)

-   :material-shield-search:{ .lg .middle } **Block detection**

    ---

    Recognises Cloudflare, Akamai, DataDome, PerimeterX, Imperva, Kasada, AWS WAF and
    SiteGround pages, and names the exact challenge kind.

    [Blocks and challenges](guide/challenges.md)

-   :material-puzzle-check:{ .lg .middle } **Simple challenges solved**

    ---

    Small proof-of-work pages are solved in Python. Simple scripted interstitials run in a
    locked-down Node sandbox. No browser needed.

    [Challenges](guide/challenges.md#what-reqfind-can-solve)

-   :material-cookie:{ .lg .middle } **Sessions that last**

    ---

    Pooled sessions per host and recipe, cookie retry on `403`, home-page warm-up, and a
    cookie store that restores jars for 6 hours.

    [Cookies and cache](guide/cookies-and-cache.md)

-   :material-lan:{ .lg .middle } **Proxies and IP family**

    ---

    Sticky proxy sessions from `RE_PROXY_URL` / `PROXY_URL` (or `.env`), proxy stages only
    when direct recipes fail, and IPv4/IPv6 pinning.

    [Proxies](guide/proxies.md)

-   :material-lightning-bolt:{ .lg .middle } **Async and batches**

    ---

    `map()` for many pages of one site, plus `aget`, `apost`, `arequest` and `amap` for
    asyncio code.

    [Async and concurrency](guide/async.md)

</div>

## Proven on real sites

In a test of **500 of our real scraping targets**, each client used with its defaults, reqfind
opened more sites than any single library, and every site another client opened:

| Client | Sites opened (of 500) |
|---|---|
| **reqfind** (discovery) | **392** (78%) |
| curl_cffi (`impersonate="chrome"`) | 371 (74%) |
| wreq (Chrome 154) | 365 (73%) |
| tls-client (default `chrome_120`) | 276 (55%) |
| httpx (plain) | 247 (49%) |

reqfind alone opened 13 sites, among them eBay (US, UK, AU), Zillow, Neiman Marcus, Saks Fifth
Avenue and Zoopla. Its engine sends **all 55 curl_cffi profiles and all 83 tls-client
identifiers byte-for-byte** like the originals. Details:
[500-site test](research/sites-500-test.md),
[curl_cffi vs reqfind](research/curl-cffi-vs-engine.md),
[tls-client vs reqfind](research/tls-client-vs-engine.md).

!!! note "Measured, not guaranteed"
    "Opened" means no block page was detected, measured once from one connection on
    2026-12-28. About a fifth of the sites need a real browser and stay closed for every request
    client. Known limits and their workarounds are listed in
    [Known issues](guide/troubleshooting.md#known-issues).

## How it works

```mermaid
flowchart TD
    A["request(method, url)"] --> B{Cached recipe<br/>for this host?}
    B -- yes --> C[Send with cached recipe]
    C --> D{Real data?}
    D -- yes --> R[Return Response]
    D -- no --> E[Reset session, send again]
    E --> F{Real data?}
    F -- yes --> R
    F -- no --> G[Drop cache entry]
    B -- no --> H
    G --> H["Discovery: try recipes<br/>cheapest first"]
    H --> I{First recipe with<br/>real data}
    I -- found --> J[Cache it] --> R
    I -- nothing works --> K[Raise AllBlockedError]
```

Discovery order, early stopping, confirmation and caching are explained in
[How it works](guide/how-it-works.md).

## Where to go next

| You want to... | Read |
|---|---|
| Install reqfind and check the native engine | [Installation](getting-started/installation.md) |
| Make your first request and read the result | [Quick start](getting-started/quickstart.md) |
| Understand discovery and recipes | [How it works](guide/how-it-works.md) |
| Run reqfind in production without searching | [Dev: find, Prod: pin](guide/access-strings.md) |
| Tune the client | [Configuration](guide/configuration.md) |
| Pick or build a browser fingerprint | [Impersonation profiles](profiles/index.md) |
| Use the native engine directly (`HelloSession`, `Browser`) | [Engine](engine/index.md) |
| Look up every function and parameter | [Python API reference](reference/python-api.md) |
| Fix a problem | [Troubleshooting](guide/troubleshooting.md) · [Known issues](guide/troubleshooting.md#known-issues) |
| See how reqfind compares with curl_cffi, tls-client, wreq and httpx on real sites | [Research](research/index.md): [500 sites](research/sites-500-test.md), [blocked sites](research/blocked-sites-test.md) |
| See what will be improved next | [Fixing the request client](research/client-fixes.md) |

## Two deeper sections

**[Impersonation profiles](profiles/index.md)** explains what a browser profile contains
(TLS ClientHello, HTTP/2 preface, header order), the profile families (`hello/`, `curl/`,
`tls/`, `wreq/`, Apple app profiles), how to choose one, and how to build
[custom handshakes](profiles/custom-handshakes.md).

**[Engine](engine/index.md)** covers `libreqhello`, the native library that sends every
browser-fingerprint request in production. You can also use it directly through
[`HelloSession` and `Browser`](engine/sessions.md), and read about
[Encrypted Client Hello](engine/ech.md) and [HTTP/3 status](engine/http3.md).

!!! info "License"
    reqfind is proprietary software, distributed only through private GitHub releases. See
    [License](license.md).
