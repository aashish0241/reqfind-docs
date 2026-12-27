# reqfind

reqfind is a Python request client for scraping. You make a request, and reqfind works out
*how* to get through the site's bot protection: which HTTP client, which browser
impersonation profile, which HTTP version, which headers, whether to warm up the session
first, and whether to go through a proxy. It remembers the answer per host, so every later
request goes straight to the method that works. This page gives you the 30-second tour, the
main features, a one-diagram view of how it works, and where to go next. The current version
is **0.2.0**.

## The 30-second example

```bash
pip install reqfind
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
    `ok=False`. Check `r.status` yourself when the HTTP status matters. See
    [Response and errors](reference/response-and-errors.md).

## Key features

<div class="grid cards" markdown>

-   **Automatic discovery**

    ---

    Plain clients first, then byte-exact browser handshakes, warm-ups and proxies. The first
    recipe that gets real data wins and is cached per host.

    [How it works](guide/how-it-works.md)

-   **Real browser fingerprints**

    ---

    Captured Chrome, Brave, Chromium and Firefox ClientHellos plus HTTP/2 settings, and
    hundreds of ported curl_cffi, tls-client and wreq profiles, all on one native engine.

    [Impersonation profiles](profiles/index.md)

-   **Dev: find, Prod: pin**

    ---

    Search once in development with `reqfind find`, paste one access string into production
    code. Production never searches.

    [Access strings](guide/access-strings.md)

-   **Block detection**

    ---

    Recognises Cloudflare, Akamai, DataDome, PerimeterX, Imperva, Kasada, AWS WAF and
    SiteGround pages, and names the exact challenge kind.

    [Blocks and challenges](guide/challenges.md)

-   **Simple challenges solved**

    ---

    Small proof-of-work pages are solved in Python. Simple scripted interstitials run in a
    locked-down Node sandbox. No browser needed.

    [Challenges](guide/challenges.md#what-reqfind-can-solve)

-   **Sessions that last**

    ---

    Pooled sessions per host and recipe, cookie retry on `403`, home-page warm-up, and a
    cookie store that restores jars for 6 hours.

    [Cookies and cache](guide/cookies-and-cache.md)

-   **Proxies and IP family**

    ---

    Sticky proxy sessions from `RE_PROXY_URL` / `PROXY_URL` (or `.env`), proxy stages only
    when direct recipes fail, and IPv4/IPv6 pinning.

    [Proxies](guide/proxies.md)

-   **Async and batches**

    ---

    `map()` for many pages of one site, plus `aget`, `apost`, `arequest` and `amap` for
    asyncio code.

    [Async and concurrency](guide/async.md)

</div>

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
| Fix a problem | [Troubleshooting](guide/troubleshooting.md) |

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
    reqfind is proprietary software. Its presence on PyPI grants no licence. See
    [License](license.md).
