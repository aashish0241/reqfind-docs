# Async and concurrency

This page shows you how to use reqfind from asyncio code with `arequest`, `aget`, `apost` and
`amap`, explains that these run the synchronous engine in worker threads, and tells you which
objects you can share between threads or tasks and which you cannot. It ends with pointers to
the native async classes, `AsyncHelloSession` and `AsyncBrowser`.

## The async methods

`Client` has four async methods:

| Method | Equivalent to |
|---|---|
| `await x.arequest(method, url, **kw)` | `x.request(method, url, **kw)` |
| `await x.aget(url, **kw)` | `x.get(url, **kw)` |
| `await x.apost(url, **kw)` | `x.post(url, **kw)` |
| `await x.amap(method, urls, workers=None, **kw)` | `x.map(method, urls, workers, **kw)` |

There is no `aput`, `adelete` or `ahead`; use `await x.arequest("PUT", url, ...)`. There are no
module-level async helpers.

```python
import asyncio
import reqfind

async def main():
    x = reqfind.Client()

    r = await x.aget("https://example.com/")
    print(r.ok, r.status, r.recipe.key)

    r = await x.apost("https://example.com/api", json={"q": 1})

    pages = await x.amap("GET", [f"https://example.com/list?page={n}" for n in range(1, 11)],
                         workers=4)
    print(sum(p.ok for p in pages), "of", len(pages))

asyncio.run(main())
```

## How they work

Each async method runs its synchronous counterpart in a worker thread with
`asyncio.to_thread`. The event loop stays free while the request is in flight; the native
library and the network clients release the GIL during I/O. `amap` runs `map()` in one worker
thread, and `map()` itself uses a thread pool of `workers` threads.

```mermaid
flowchart LR
    L[Event loop] -- "await x.aget()" --> T1[Worker thread: x.get]
    L -- "await x.amap()" --> T2[Worker thread: x.map]
    T2 --> P1[pool thread]
    T2 --> P2[pool thread]
    T2 --> P3[pool thread]
```

## What you can share

!!! warning "Discovery is not thread-safe"
    A `Client` that may run **discovery** (a plain `Client()`, or the module helpers) must not
    be used for the same host from several threads or tasks at once. Two concurrent
    discoveries on one client can step on each other.

| Object | Share between threads / tasks? |
|---|---|
| `Client()` that may discover | **no**: one per thread, or discover first (one request), then share |
| `Client.from_access(...)` (pinned) | yes |
| `Client.map()` / `amap()` | yes: it sends the first URL alone, then the rest on the found recipe |
| `reqfind.native.HelloSession` | yes: requests from several threads share its connection pool |
| `reqfind.native.Browser` | yes |

The safe patterns:

=== "Pinned client"

    ```python
    import asyncio, reqfind

    ACCESS = "curl/safari2601/auto/default/none/direct|delay=1|conc=3"
    x = reqfind.Client.from_access(ACCESS)          # safe to share

    async def fetch(url):
        return await x.aget(url)

    async def main(urls):
        return await asyncio.gather(*(fetch(u) for u in urls))
    ```

=== "Discover first, then share"

    ```python
    import asyncio, reqfind

    async def main(urls):
        x = reqfind.Client()
        first = await x.aget(urls[0])        # discovery runs once, recipe cached
        rest = await asyncio.gather(*(x.aget(u) for u in urls[1:]))
        return [first, *rest]
    ```

=== "Let map() do it"

    ```python
    import asyncio, reqfind

    async def main(urls):
        x = reqfind.Client()
        return await x.amap("GET", urls, workers=4)   # first URL alone, then 4 at a time
    ```

!!! tip "Concurrency is a politeness setting"
    A pinned client spaces requests to one host by the access string's `delay`, from all
    threads together, and `map()` defaults to its `conc`. With a discovering client, keep
    `workers` to what the site tolerates. Bursts are a common cause of `429` and IP blocks.

## Native async classes

If you use the engine directly, `reqfind.native` has async wrappers of its own:

- `AsyncHelloSession`: one browser identity (spec, connection pool with TLS resumption, cookie
  jar). Many requests can be in flight on one HTTP/2 connection.
- `AsyncBrowser`: a stateful browser tab with `goto`, `click`, `submit`, `fetch`, `load` and
  `map` as awaitables.

```python
from reqfind.native import AsyncBrowser

async with AsyncBrowser("chromium159") as b:
    await b.goto("https://example.com/")
    r = await b.fetch("/api/items", headers={"accept": "application/json"})
```

Both also run in worker threads. See [HelloSession and Browser](../engine/sessions.md).
