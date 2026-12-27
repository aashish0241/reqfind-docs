# HelloSession and Browser

The `reqfind.native` package gives you two classes on top of the [engine](index.md).
`HelloSession` is one browser identity: a spec, a connection pool with TLS resumption and a
cookie jar. It sends exactly the headers you give it. `Browser` is one browser *tab*: it decides
the headers itself from the tab's state (current page, referrer policy, client hints) and can
load a page's subresources like the real browser. Both have async versions. This page documents
every parameter, the response object, redirects and cookies.

```python
from reqfind.native import (HelloSession, AsyncHelloSession, HelloResponse, HelloError,
                            Browser, AsyncBrowser, ConsistencyError, Pacer, available, version)
```

!!! info "Which one do you need?"
    | You want to... | Use |
    |---|---|
    | send a request with your own headers in an exact order | `HelloSession` |
    | browse like a person: typed URLs, link clicks, forms, `fetch()`, subresources | `Browser` |
    | find what works for a site and pin it | `reqfind.Client` and access strings ([guide](../guide/access-strings.md)) |

    Both classes need the native library. Construction raises `HelloError` when it is missing.

## HelloSession

```python
HelloSession(spec: str | dict, *, proxy: str | None = None, timeout: float = 25,
             verify: bool = True, ip_version: str | None = None,
             server_name: str | None = None, connect_to: dict | None = None,
             force_http1: bool = False, session_tickets: bool = True, ech: str | None = None,
             ech_configs: dict | None = None, ech_resolver: str | None = None)
```

The session is thread-safe: requests from several threads share the pool. It is a context
manager; `close()` closes the session's connections in the library.

!!! note "Keyword-only and validated"
    Every option after the first argument (`spec`) is keyword-only. Invalid values raise
    `ValueError` when the object is created: `timeout` must be > 0, `ip_version` must be `"v4"`,
    `"v6"` or `None` (`4`, `6`, `"ipv4"`, `"ipv6"` are accepted), `subresources` one of `False`,
    `True`, `"same-site"`, `"same-origin"`, `"all"`, and `think` / `max_subresources` >= 0.

### Constructor parameters

| Parameter | Type | Default | Meaning |
|---|---|---|---|
| `spec` | `str \| dict` | required | A spec name (`"chromium159"`), a ported wreq profile (`"wreq:Opera131"`, any case) or a path to a `.json` spec. A `dict` is copied. The spec is validated by the library at construction |
| `proxy` | `str \| None` | `None` | Proxy URL, e.g. `http://user:pass@host:port` or `socks5://...` |
| `timeout` | `float` | `25` | Seconds per request, up to the last body byte. Can be overridden per request |
| `verify` | `bool` | `True` | `False` accepts any TLS certificate (for tests) |
| `ip_version` | `str \| None` | `None` | `"v4"` or `"v6"` pins every connection to that IP family. `None` = any |
| `server_name` | `str \| None` | `None` | SNI override: the name sent in the ClientHello instead of the URL host |
| `connect_to` | `dict \| None` | `None` | Map `"host:port"` to `"ip:port"`, e.g. `{"example.com:443": "127.0.0.1:8443"}` (tests, pinning) |
| `force_http1` | `bool` | `False` | Send HTTP/1.1 even when the server offers HTTP/2 |
| `session_tickets` | `bool` | `True` | `False` disables TLS session tickets (no resumption) |
| `ech` | `str \| None` | `None` | `"grease"` or `"auto"`. `None` reads `REQFIND_ECH`, else `"grease"`. Any other value raises `ValueError` |
| `ech_configs` | `dict \| None` | `None` | `{host: base64 ECHConfigList}`, used instead of DNS. A non-empty dict turns on real ECH for those hosts |
| `ech_resolver` | `str \| None` | `None` | DNS for the ECH lookup: `None` reads `REQFIND_ECH_RESOLVER`, else `""` (system DNS). Or a DoH URL `https://.../dns-query` |

See [Encrypted Client Hello](ech.md) for the three `ech*` parameters.

### Attributes

| Attribute | Meaning |
|---|---|
| `spec` | The loaded spec (`dict`) |
| `family` | `"chrome"`, `"firefox"`, `"safari"`, `"app"` or `"other"` |
| `apple` | `"urlsession"`, `"alamofire"`, `"cfnetwork"` or `None` (Apple profiles, see [Apple networking](../apple-networking.md)) |
| `id` | Random session id sent to the library |
| `cookies` | The session's `http.cookiejar.CookieJar` |
| `hints` | Accept-CH client hints stored per origin |
| `alt_svc` | `dict`: origin to the last `Alt-Svc` value it sent (recorded, not used; see [HTTP/3](http3.md)) |
| `ech`, `ech_configs`, `ech_resolver` | The resolved ECH settings |

### request()

```python
request(method: str, url: str, headers=None, params=None, data=None,
        timeout: float | None = None, allow_redirects: bool = True,
        max_redirects: int | None = None, on_redirect=None,
        fresh_connection: bool = False) -> HelloResponse
```

| Parameter | Type | Default | Meaning |
|---|---|---|---|
| `method` | `str` | required | HTTP method (upper-cased) |
| `url` | `str` | required | Absolute URL |
| `headers` | list of `(name, value)` or `dict` | `None` | Sent **exactly** in this order (a dict keeps insertion order). No default headers are added |
| `params` | mapping | `None` | Added to the query string (`urlencode(..., doseq=True)`, with `&` when the URL already has a query) |
| `data` | `str \| dict \| bytes` | `None` | A `str` is encoded, a `dict` is form-encoded, `bytes` are sent as is |
| `timeout` | `float \| None` | session's | Seconds for this request |
| `allow_redirects` | `bool` | `True` | `False` returns the 3xx response itself |
| `max_redirects` | `int \| None` | `None` | `None` = 10, or the Apple client's own limit (URLSession and Alamofire 20, CFNetwork 19). More raises `HelloError("more than N redirects")` |
| `on_redirect` | callable | `None` | `on_redirect(method, url, headers, response) -> headers` reshapes the next hop |
| `fresh_connection` | `bool` | `False` | Close idle connections first: a new TLS handshake (it may resume) |

There is no `json=` parameter: pass `data=json.dumps(obj)` and your own `content-type`.

```python
from reqfind.native import HelloSession

headers = [
    ("user-agent", "Mozilla/5.0 (X11; Linux x86_64) ... Chrome/159.0.0.0 Safari/537.36"),
    ("accept", "text/html,application/xhtml+xml,*/*;q=0.8"),
    ("accept-language", "en-US,en;q=0.9"),
]
with HelloSession("chromium159") as s:
    r = s.request("GET", "https://example.com/", headers=headers)
    print(r.status_code, r.http_version, r.tls_resumed)
    print(r.sent_headers)        # exactly what went on the wire, in order
```

!!! tip "Use the spec's own headers"
    A spec carries the browser's captured navigation headers in `spec["headers"]`. Start from
    them if you want a faithful page visit, or use `Browser`, which builds them for you.

### HelloResponse

| Field | Type | Meaning |
|---|---|---|
| `status_code` | `int` | HTTP status |
| `headers` | `Headers` | Lower-cased `dict` (the last value wins), in server order. `.pairs` holds every `(name, value)`; `.get_all(name)` every value of one header |
| `content` | `bytes` | Decoded body (gzip, deflate, br, zstd) |
| `text` | `str` (property) | `content` decoded with `encoding`, invalid bytes replaced |
| `encoding` | `str` (property) | Charset from `Content-Type`, default `"utf-8"` |
| `json()` | method | `json.loads(text)` |
| `url` | `str` | Final URL |
| `http_version` | `str` | `"HTTP/2.0"`, `"HTTP/1.1"` or `""` |
| `tls_resumed` | `bool \| None` | The connection resumed a TLS session |
| `history` | `list[HelloResponse]` | Earlier redirect hops |
| `sent_headers` | `list` | Exactly what went on the wire, in order (after cookie placement and HTTP/1.1 reshaping) |
| `ech_accepted` | `bool \| None` | `True`/`False` when a real ECH extension was sent and the server accepted or rejected it. `None` for GREASE ECH only |
| `alt_svc_h3` | `bool` (property) | The server advertises HTTP/3 in `Alt-Svc` |
| `subresources` | `list[dict]` | `Browser` navigations only: what the page loaded |

Errors from the library (connection, TLS, timeout, a body cut off half way, too many redirects)
raise `HelloError`.

### How cookies work

- One `http.cookiejar.CookieJar` per session (`s.cookies`). The library keeps none.
- Cookies from responses are stored, except for the CFNetwork (`cfnetwork_*`) profiles, which
  store none, like the real API.
- A `Cookie` header you pass is sent **together** with the jar's cookies and wins over a jar
  cookie of the same name.
- The `Cookie` header goes where the browser family puts it: Chrome before `priority`; Firefox
  after `referer`, else after `accept-encoding`; apps (OkHttp) before `user-agent`; others last.

### How redirects work

Redirects (301, 302, 303, 307, 308) are followed in Python:

- **Method:** 303, or 301/302 after a POST, becomes GET without a body. `Content-Type`,
  `Content-Length` and `Origin` are dropped. CFNetwork never changes the method.
- **Credentials:** `Authorization` and `Cookie` are dropped unless the next URL has the same
  origin, or the same host is upgraded from `http:80` to `https:443`.
- **Replaced cookies:** a cookie in your `Cookie` header that the server set again on the
  redirect is removed from your header (the jar has the new value).
- **Client hints:** when a navigation (`sec-fetch-mode: navigate`) gets `Critical-CH` with hints
  that were not sent, it is retried once with them, like Chrome.
- Each hop's cookies come from the jar.

### HTTP/1.1

The session sends the HTTP/1.1 layout (from the spec's `http1` template) when the URL is plain
`http://`, when `force_http1=True`, for CFNetwork profiles, or when the origin answered over
HTTP/1.x before. It always passes the HTTP/1.1 layout to the library too, so the right headers
go out even when ALPN picks HTTP/1.1 on the very first request.

### AsyncHelloSession

```python
AsyncHelloSession(*args, **kwargs)     # the same arguments as HelloSession
await s.request(*args, **kwargs)       # -> HelloResponse
await s.close()
```

It wraps a `HelloSession` (`.session`) and runs calls in `asyncio.to_thread`. ctypes releases the
GIL, so many requests can be in flight on one HTTP/2 connection. `s.cookies` is the wrapped
session's jar. Use it as `async with`.

```python
import asyncio
from reqfind.native import AsyncHelloSession

async def main():
    async with AsyncHelloSession("firefox156") as s:
        rs = await asyncio.gather(*(s.request("GET", f"https://example.com/{i}") for i in range(10)))
        print([r.status_code for r in rs])

asyncio.run(main())
```

## Browser

```python
Browser(spec: str = "chrome145", *, proxy: str | None = None, platform: str | None = None,
        lang: str | None = None, timeout: float = 25, verify: bool = True,
        ip_version: str | None = None, connect_to: dict | None = None,
        force_http1: bool = False, think: float = 0.0, subresources: bool | str = False,
        max_subresources: int = 16, strict: bool = False, seed: int | None = None,
        ech: str | None = None, ech_configs: dict | None = None, ech_resolver: str | None = None,
        server_name: str | None = None, session_tickets: bool = True)
```

A `Browser` simulates one tab with the state a real browser keeps:

- **Navigation state:** the current page. Links, forms and `fetch()` are made *from* it
  (`sec-fetch-site`, `sec-fetch-user`, `Origin`). Typed URLs (`goto`) are not.
- **Referrer policy:** the page's `Referrer-Policy` header or `<meta name=referrer>`, default
  `strict-origin-when-cross-origin`, re-applied on every redirect hop.
- **Subresources** (opt-in): stylesheets, classic scripts, images, and Firefox's favicon once per
  origin, each with its own `Accept`, `sec-fetch-dest` and priority, fetched in parallel over the
  same connection. A URL is loaded once per tab.
- **Client hints:** `Accept-CH` and `Critical-CH` per origin (Chrome specs with measured values).
- **Cookies, TLS resumption, HTTP/2 connection reuse** from its `HelloSession`.
- **Pacing:** think time between navigations.
- **Consistency:** spec, User-Agent, client hints and claimed OS are checked when the tab opens.

### Constructor parameters

| Parameter | Type | Default | Meaning |
|---|---|---|---|
| `spec` | `str` | `"chrome145"` | Spec name, `"wreq:<Profile>"` or a `.json` path. An unknown name raises `FileNotFoundError` listing the known ones |
| `proxy` | `str \| None` | `None` | Proxy URL |
| `platform` | `str \| None` | `None` | OS claimed in the User-Agent: `"linux"`, `"windows"`, `"macos"`, `"auto"` (this machine) or `None` (the spec's own). Other values raise `ValueError` |
| `lang` | `str \| None` | `None` | `Accept-Language` override |
| `timeout` | `float` | `25` | Seconds per request |
| `verify` | `bool` | `True` | `False` accepts any certificate |
| `ip_version` | `str \| None` | `None` | `"v4"` or `"v6"` |
| `connect_to` | `dict \| None` | `None` | `{"host:port": "ip:port"}` |
| `force_http1` | `bool` | `False` | HTTP/1.1 only (a consistency warning for Chrome and Firefox specs) |
| `think` | `float` | `0.0` | Median seconds between navigations (log-normal, sigma 0.5, never below 30% of `think`). `0` = no pacing. The first navigation is not paced |
| `subresources` | `bool \| str` | `False` | `False`/`None`: not loaded. `True`: `"same-site"`. Or a scope: `"same-origin"`, `"same-site"`, `"all"` |
| `max_subresources` | `int` | `16` | Limit per page |
| `strict` | `bool` | `False` | Consistency errors raise `ConsistencyError` instead of a warning |
| `seed` | `int \| None` | `None` | Seed for the pacer and for Brave's per-site `Accept-Language` farbling |
| `ech` | `str \| None` | `None` | As in `HelloSession` |
| `ech_configs` | `dict \| None` | `None` | As in `HelloSession` |
| `ech_resolver` | `str \| None` | `None` | As in `HelloSession` |
| `server_name` | `str \| None` | `None` | As in `HelloSession` (SNI override) |
| `session_tickets` | `bool` | `True` | As in `HelloSession` |

!!! note "Not passed through"
    `Browser` does not expose `server_name`, `session_tickets` or `ech_configs`. Reach the
    underlying session with `b.session` if you need it.

!!! warning "Subresources are off by default"
    The module docstring says `subresources="same-site" by default`. The constructor default is
    `False`. `"same-site"` is the scope used when you pass `True`.

State attributes: `page_url`, `policy`, `history` (URLs), `spec`, `family`, `session`,
`platform`, `lang`, `pacer`, `issues` (consistency findings), `subresources`,
`max_subresources`.

### Methods

All request methods return a `HelloResponse`. A relative URL resolves against the current page.
A relative URL before any page has loaded raises `ValueError`.

| Method | What it simulates |
|---|---|
| `goto(url, subresources=None, headers=None, timeout=None)` | A typed URL or bookmark: no `Referer`, `sec-fetch-site: none` |
| `click(url, subresources=None, headers=None, timeout=None)` | Following a link from the current page |
| `submit(url, data, method="POST", subresources=None, headers=None, timeout=None)` | An urlencoded form. GET appends a query string; POST adds `Content-Type: application/x-www-form-urlencoded` and `Origin` |
| `fetch(url, method="GET", headers=None, json=None, data=None, timeout=None)` | `fetch()` or XHR from the page's script (`sec-fetch-mode: cors`) |
| `load(url, kind="image", timeout=None)` | One subresource: `"script"`, `"style"`, `"image"` or `"favicon"` |
| `map(urls, conc=4, via="click", subresources=None) -> list` | Many pages in parallel, like links opened in new tabs. Starts are spread by the pacer. Results are in input order; a failed one is returned as the exception. The current page does not change |
| `headers(method, url, kind, initiator, extra=None, has_json=False, has_data=False)` | The ordered headers the tab would send. `kind` is `navigate`, `xhr`, `script`, `style`, `image` or `favicon`; `initiator=None` means typed by the user |
| `close()` | Close the session |

`headers=` on these methods is a `dict` of overrides. `subresources=` on a navigation overrides
the tab's setting for that page. `r.subresources` lists each loaded item as
`{"url", "kind", "status", "bytes"}`, or `{"url", "kind", "status": None, "error"}`.

Redirects inside a `Browser` recompute `sec-fetch-site` over the whole redirect chain and
`Referer` with each hop's `Referrer-Policy`.

### Handoff and state

| Method | Meaning |
|---|---|
| `export_cookies() -> list[dict]` | Cookies in Playwright's format |
| `import_cookies(cookies) -> int` | Import Playwright-format cookies (expired ones skipped); returns the count |
| `export_state() -> dict` | Keys `spec, page_url, policy, history, cookies, client_hints, platform, lang, user_agent` |
| `Browser.from_state(state, **kw)` | Continue a tab from `export_state()` (classmethod) |
| `Browser.from_playwright(context, spec, user_agent=None, page_url=None, **kw)` | Take over a Playwright `BrowserContext`'s cookies (classmethod) |
| `to_playwright(context) -> int` | Hand the cookies to a Playwright context |

!!! danger "State holds live cookies"
    `export_state()` contains session cookies. Keep it private. TLS session tickets are not
    included, so a continued tab starts with a full handshake, like a browser restart.

A handed-off User-Agent of another browser family or major version than the spec raises
`ConsistencyError` when `strict=True`, else a warning: the cookies were earned with that browser.

### Example

```python
from reqfind.native import Browser

with Browser("chromium159", platform="windows", subresources=True, think=2.0, seed=7) as b:
    r = b.goto("https://example.com/")
    print(r.status_code, len(r.subresources))
    r = b.click("/products")                     # Referer and sec-fetch-site from the page
    data = b.fetch("/api/items?page=2").json()   # fetch() from the page's script
    r = b.submit("/search", {"q": "shoes"}, method="GET")
    pages = b.map(["/p/1", "/p/2", "/p/3"], conc=3)
    state = b.export_state()                     # keep it private

b2 = Browser.from_state(state)                   # continue elsewhere
```

### AsyncBrowser

```python
AsyncBrowser(*args, **kwargs)    # the same arguments as Browser
```

`goto`, `click`, `submit`, `fetch`, `load` and `map` become awaitables (`asyncio.to_thread`).
Every other attribute passes through to the wrapped `Browser` (`.browser`). Use `await
b.close()` or `async with`.

```python
import asyncio
from reqfind.native import AsyncBrowser

async def main():
    async with AsyncBrowser("firefox156") as b:
        await b.goto("https://example.com/")
        r1, r2 = await asyncio.gather(b.fetch("/a"), b.fetch("/b"))

asyncio.run(main())
```

### Pacer

`Pacer(think: float = 0.0, sigma: float = 0.5, seed: int | None = None)` is the think-time model
`Browser` uses. `gap()` draws one pause; `wait()` sleeps until the next action may start
(thread-safe, so parallel callers are spread out).

## See also

- [Engine internals](../hello-engine.md): the measured header rules (Accept-CH, priorities,
  favicons, cross-site subresources).
- [Encrypted Client Hello](ech.md)
- [Response and errors](../reference/response-and-errors.md)
