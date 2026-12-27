# User guide

The user guide explains how to use reqfind day to day: how discovery works, how to make
requests, how to configure the client, how to move from searching in development to a pinned
method in production, and how cookies, caching, proxies, challenges, async code and Scrapy fit
in. Each page is task-oriented; exact signatures live in the [reference](../reference/index.md).

## Pages in this guide

| Page | What you learn |
|---|---|
| [How it works](how-it-works.md) | What a recipe is, the order discovery tries recipes in, quick mode, early stop, confirmation, caching, and what counts as blocked |
| [Making requests](making-requests.md) | `reqfind.request/get/post`, `Client` methods, request options, timeouts, redirects, `map()`, request kinds |
| [Configuration](configuration.md) | Every `Client(...)` option with its default |
| [Dev: find, Prod: pin](access-strings.md) | `reqfind find`, access strings field by field, `Client.from_access`, `reqfind check` |
| [Cookies, sessions and cache](cookies-and-cache.md) | The recipe cache, the cookie store, pooled sessions, cookie retry on 403, `forget()` |
| [Proxies and IP family](proxies.md) | `proxy=`, `RE_PROXY_URL`, `PROXY_URL`, `.env`, proxy stages, `ip_version`, GeoIP |
| [Blocks and challenges](challenges.md) | How blocks are detected and named, what reqfind can solve and what it cannot |
| [Async and concurrency](async.md) | `aget`, `apost`, `arequest`, `amap`, threads, what can be shared |
| [Scrapy](scrapy.md) | Exporting a verified method to a scrapy-impersonate spider |
| [Troubleshooting](troubleshooting.md) | Common problems and how to diagnose them |

## The mental model

```mermaid
flowchart LR
    subgraph Dev["Development"]
        F["reqfind find URL"] --> S["ACCESS = '...'"]
    end
    subgraph Prod["Production"]
        S --> P["Client.from_access(ACCESS)"]
        P --> D[Data, or RecipeBroken]
    end
    subgraph Ad["Ad hoc scripts"]
        C["reqfind.get(url) / Client()"] --> Q["discovery + cache"]
    end
```

- For quick scripts and exploration, `reqfind.get(url)` or `Client()` discovers and caches
  recipes for you.
- For anything that runs unattended, find once with `reqfind find` and pin the result with
  `Client.from_access`. See [Dev: find, Prod: pin](access-strings.md).
