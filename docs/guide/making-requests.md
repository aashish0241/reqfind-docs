# Making requests

This page shows you every way to send a request with reqfind: the module-level helpers, the
`Client` methods, the request options (`params`, `data`, `json`, `headers`, `cookies`,
`timeout`, `allow_redirects`, `kind`), how to fetch many pages of one site with `map()`, and
how to work with the `Response`. Exact signatures are in the
[Python API reference](../reference/python-api.md).

## Module-level helpers

The quickest way in. They share one default `Client` (created on first use, with the disk
cache and cookie store on).

```python
import reqfind

r = reqfind.get("https://example.com/page")
r = reqfind.post("https://example.com/api", json={"q": 1})

r = reqfind.request("https://example.com/page")                    # one argument: GET
r = reqfind.request("post", "https://example.com/api", json={"q": 1})
r = reqfind.request("https://example.com/api/7", method="PUT", json={"a": 1})

x = reqfind.default_client()     # the shared Client behind these helpers
```

The module only has `request`, `get`, `post` and `default_client`. For `put`, `delete`,
`head` or any option, use a `Client`.

## Client methods

```python
from reqfind import Client

x = Client()

x.request("GET", url)        # any method, case-insensitive
x.get(url)
x.post(url, json={...})
x.put(url, json={...})
x.delete(url)
x.head(url)
x.request("OPTIONS", url)
```

Each returns a [`Response`](#working-with-the-response). Discovery may raise
`AllBlockedError`; a pinned client may raise `RecipeBroken`. A network error does **not**
raise: it gives a `Response` with `ok=False`, `status=None` and the exception class name in
`error`.

## Request options

All request methods accept the same keyword arguments:

| Option | Type | Default | Meaning |
|---|---|---|---|
| `params` | dict | none | query string parameters |
| `data` | dict / str / bytes | none | form or raw body |
| `json` | any JSON value | none | JSON body, serialized compactly like a browser does |
| `headers` | dict | none | extra headers; yours win over the profile's |
| `cookies` | dict | none | cookies to send with this request |
| `timeout` | float (seconds) | `25` | request timeout |
| `allow_redirects` | bool | `True` | follow redirects; `False` returns the 3xx response |
| `kind` | `"navigate"` / `"xhr"` | auto | the request kind browser profiles shape headers for |

```python
r = x.get("https://example.com/search", params={"q": "shoes", "page": 2})
r = x.post("https://example.com/login", data={"user": "a", "pass": "b"})
r = x.post("https://example.com/api/items", json={"name": "a"},
           headers={"X-Requested-With": "XMLHttpRequest"}, timeout=10)
r = x.get("https://example.com/old", allow_redirects=False)
r = x.get("https://example.com/account", cookies={"session": "..."})
```

### Headers

- **Plain clients** (`requests`, `niquests`, `httpx`, `httpx2`) send a small baseline (a Linux
  Chrome User-Agent, `Accept`, `Accept-Language: en-US`), plus the recipe's header-mode
  extras, plus yours.
- **Browser-fingerprint clients** (`hello`, `curl`, `tls`) send the browser's own headers in
  the browser's order, rebuilt for each request kind. Your headers are merged in and win.
- No Requests-style or Scrapy-style default headers are added on top of a browser profile.
  Those are a known cause of `429` responses.
- If the session holds an `XSRF-TOKEN` cookie and you did not set `X-XSRF-TOKEN`, reqfind
  copies the cookie into that header.
- The desktop OS in Chrome, Edge and Firefox User-Agents is set by `Client(platform=...)`
  (default `"linux"`). See [Configuration](configuration.md).

!!! tip "App APIs"
    For Android or iPhone app profiles (`hello/okhttp5`, `tls/urlsession_ios_*` ...), pass the
    target app's own `User-Agent` in `headers`. The defaults are placeholders. See
    [Apple app profiles](../profiles/apple-apps.md).

### Request kinds

Browsers send different headers for a page load and for a `fetch()` call (`Accept`,
`sec-fetch-mode`, `sec-fetch-dest` ...). Browser-fingerprint recipes pick one of two kinds:

| Kind | Chosen automatically when | Looks like |
|---|---|---|
| `"navigate"` | `GET` / `HEAD` without a body and without a JSON `Accept` | typing a URL or clicking a link |
| `"xhr"` | any other method, a `json=` or `data=` body, or an `Accept` header containing `json` | a script's `fetch()` / XHR call |

Override it when the guess is wrong:

```python
r = x.get("https://example.com/api/feed", kind="xhr")
```

### Timeouts and redirects

The default timeout is 25 seconds per request. Redirects are followed by default; the native
engine follows up to 10 hops (Apple app profiles use the limit of the real client). The final
URL is in `r.url`.

### Site rules

reqfind ships a small table of per-site rules (`reqfind/data/sites.json`): constant headers a
site's own front-end adds to its API calls, and hosts whose cookies are never sent or kept. For
example, ufcstore.com's rule adds `x-frg-st: 515637` on `/api/` and marks the host cookieless.
Headers you pass win over a rule's. Turn rules off with `Client(site_rules=False)`.

## Many pages of one site: `map()`

```python
x = Client()
urls = [f"https://example.com/list?page={n}" for n in range(1, 21)]
rs = x.map("GET", urls, workers=4)

for r in rs:
    print(r.url, r.ok, r.status)
```

How it works:

1. The **first URL** is sent alone. It finds a recipe, or uses the cached one.
2. The rest go out `workers` at a time on that recipe's pooled session (threads).
3. Responses come back **in input order**.
4. A URL that stays blocked does not raise. It comes back as a `Response` with `ok=False`
   and an `error` such as `"all 37 recipes blocked"`.

`workers` defaults to 4, or to the access string's `conc` on a pinned client. Keep it to what
the site tolerates; `workers=1` sends one after another. Any request option (`headers`,
`params` ...) is passed to every request.

## Working with the Response

```python
r = x.get("https://example.com/api/items")

if not r.ok:
    print("blocked:", r.status, r.vendor, r.challenge, r.title, r.error)
else:
    r.raise_for_status()    # also fail on HTTP errors (status >= 400)
    data = r.json()
```

| Field | Meaning |
|---|---|
| `ok` | got past the bot wall (not the same as 2xx) |
| `status` | HTTP status, or `None` when no response arrived |
| `text`, `json()` | body as text, parsed JSON |
| `headers` | response headers, keys lower-cased |
| `url` | final URL after redirects |
| `recipe` | the `Recipe` that produced this response |
| `vendor`, `challenge` | the protection and challenge kind, when blocked |
| `title` | the page `<title>` (first 120 characters) |
| `error` | exception class name, `"expect-missing"`, `"no proxy configured"` ... |
| `elapsed` | seconds |
| `retries` | cookie retries used (plus pinned re-tries on a pinned client) |
| `solved` | challenge solved on the way, e.g. `"pow-sha256"` or `"js:akamai-interstitial"` |
| `subresources` | hello recipes with `subresources=` on: what the page loaded |
| `summary()` | a dict of the main fields, as used in attempt logs |

The body is only exposed as text (`r.text`). The full list, including errors, is in
[Response and errors](../reference/response-and-errors.md).

!!! warning "`ok=True` with a 404"
    A `404` or `422` from the real site is `ok=True`. The request got through; the site said
    no. Check `r.status`, or call `r.raise_for_status()`, which raises `RuntimeError` for
    status 400 and above.

## Inspecting what happened

```python
x.recipe_for(url)         # the cached (or pinned) Recipe for this host, or None
x.last_attempts           # summary dicts of the last discovery or pinned run
x.warmup_info(url)        # what the last home-page warm-up got: status, ok, title, vendor, cookie NAMES
x.forget(url)             # drop the cached recipe, cookies and proxy session for this host
x.forget()                # ... for every host
```

To test every recipe properly instead of stopping at the first success:

```python
for row in x.probe("https://example.com/page", repeat=5):
    print(row["recipe"], row["passed"], row["status"], "WINNER" if row["winner"] else "")
```

`probe()` sends `repeat` `GET` requests in a row with each recipe and stops a recipe at its
first failure. The CLI equivalent is `reqfind <url> --matrix`.

To see what a recipe really sends on the wire (needs network access to the echo service
`https://tls.peet.ws/api/all`):

```python
x.fingerprint("tls/chrome_146")
# {'recipe': ..., 'status': 200, 'ja3': ..., 'ja4': ..., 'akamai': ..., 'user_agent': ..., 'header_order': [...], ...}
```

## Next

- [Configuration](configuration.md): every `Client` option.
- [Async and concurrency](async.md): `aget`, `apost`, `arequest`, `amap`.
