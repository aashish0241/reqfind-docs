# Response and errors

This page lists the two response types and every exception you can meet. `reqfind.Client` and
the module functions return a `Response`. The engine classes (`HelloSession`, `Browser`) return a
`HelloResponse`. Blocked requests do not raise on the first try: reqfind looks for another way
in, and raises `AllBlockedError` (discovery) or `RecipeBroken` (a pinned access string) only when
nothing works.

## Response

```python
from reqfind import Response   # a dataclass
```

| Field | Type | Default | Meaning |
|---|---|---|---|
| `ok` | `bool` | required | The request got past the bot wall. **Not** HTTP success: a 404, 405 or 422 from the app is `ok=True` (an **empty** body is always `ok=False`, whatever the status) |
| `status` | `int \| None` | required | HTTP status. `None` when no response arrived (network error) |
| `text` | `str` | `""` | Decoded body. The raw bytes are not exposed |
| `headers` | `dict` | `{}` | Response headers, keys lower-cased |
| `url` | `str` | `""` | Final URL after redirects |
| `recipe` | `Recipe \| None` | `None` | The recipe that produced this response |
| `vendor` | `str \| None` | `None` | Protection vendor, set only when blocked: `kasada`, `cloudflare`, `akamai`, `datadome`, `perimeterx`, `imperva`, `aws-waf`, `siteground` |
| `title` | `str \| None` | `None` | The page `<title>` (first 120 characters) |
| `error` | `str \| None` | `None` | Exception class name on a network error, or `"expect-missing"`, `"no proxy configured"` and similar |
| `elapsed` | `float` | `0.0` | Seconds, rounded to 0.01 |
| `retries` | `int` | `0` | Cookie retries used (a 403 that set cookies, retried on the same session). In pinned mode the pinned re-tries are added |
| `solved` | `str \| None` | `None` | Challenge solved on the way, e.g. `"pow-sha256"` or `"js:akamai-interstitial"` (joined with `+` when several) |
| `challenge` | `str \| None` | `None` | Kind of challenge seen when blocked (see [Blocks and challenges](../guide/challenges.md)) |
| `subresources` | `list` | `[]` | `hello/` recipes with `subresources` on: what the page loaded |

| Method | Returns | Meaning |
|---|---|---|
| `json()` | any | `json.loads(self.text)` |
| `raise_for_status()` | `self` | Raises plain **`RuntimeError(f"HTTP {status} for {url}")`** when `status` is `None` or 400 and above |
| `summary()` | `dict` | Keys `recipe` (key string), `ok`, `status`, `size` (length of text), `vendor`, `title`, `error`, `elapsed`, `retries`, `solved`, `challenge` |

```python
r = x.get("https://example.com/api")
if not r.ok:
    print(r.vendor, r.challenge, r.error)
r.raise_for_status()          # RuntimeError, not a custom class
data = r.json()
```

!!! note "Network errors do not raise"
    A connection error, timeout or TLS failure inside a recipe gives a `Response` with
    `ok=False`, `status=None` and `error="<ExceptionClassName>"`. Discovery then moves on.

## HelloResponse

Returned by `HelloSession.request` and every `Browser` request method.

| Field | Type | Meaning |
|---|---|---|
| `status_code` | `int` | HTTP status |
| `headers` | `Headers` | Lower-cased `dict` (last value wins); `.pairs` keeps every `(name, value)` in server order; `.get_all(name)` |
| `content` | `bytes` | Decoded body |
| `text` | `str` | Property: `content` decoded, invalid bytes replaced |
| `encoding` | `str` | Property: charset from `Content-Type`, default `"utf-8"` |
| `json()` | method | `json.loads(text)` |
| `url` | `str` | Final URL |
| `http_version` | `str` | `"HTTP/2.0"`, `"HTTP/1.1"` or `""` |
| `tls_resumed` | `bool \| None` | The TLS session was resumed |
| `history` | `list[HelloResponse]` | Redirect hops before this response |
| `sent_headers` | `list` | Exactly what went on the wire, in order |
| `ech_accepted` | `bool \| None` | Real ECH sent and accepted (`True`) or not (`False`); `None` for GREASE only |
| `alt_svc_h3` | `bool` | Property: the server advertises HTTP/3 |
| `subresources` | `list[dict]` | `Browser` navigations only |

`HelloResponse` has no `ok` and no `raise_for_status()`. Check `status_code` yourself. See
[HelloSession and Browser](../engine/sessions.md#helloresponse).

## Exceptions

| Exception | Module | Base | Raised when |
|---|---|---|---|
| `AllBlockedError` | `reqfind` | `Exception` | Discovery tried every recipe and all were blocked |
| `RecipeBroken` | `reqfind` | `Exception` | A pinned access string: the recipe and every fallback failed |
| `HelloError` | `reqfind.native` | `Exception` | The engine library is missing or too old, a spec is invalid, or a request failed in the library (network, TLS, timeout, a body cut off, too many redirects) |
| `ConsistencyError` | `reqfind.native` | `ValueError` | `Browser(strict=True)`: the spec, User-Agent, client hints or claimed OS contradict each other, or a handoff User-Agent does not match the spec |
| `RuntimeError` | builtin | | `Response.raise_for_status()` on a status of 400 and above, or `None` |
| `ValueError` | builtin | | Invalid input: a malformed access string, an unknown recipe client, a bad `platform`, `ip_version`, `ech` or `sub` value, an invalid custom handshake |
| `LookupError` | builtin | | A `hs:<name>` recipe whose handshake is not registered in this process, or a profile that needs the native engine when it is missing |
| `FileNotFoundError` | builtin | | `hellospec.load()` or `Browser(...)` with an unknown spec name (the message lists the known names) |

### AllBlockedError

```python
AllBlockedError(url: str, attempts: list[dict])
```

| Member | Meaning |
|---|---|
| `url` | The URL |
| `attempts` | One dict per try: `Response.summary()` plus optional `raced=True`, `retry=True`, `note="..."` |
| `report() -> str` | One line per attempt: recipe, status, vendor, title or error, and `-> note` lines |
| message | `all N recipes blocked for <url>; see .attempts / .report()` |

```python
import reqfind

try:
    r = reqfind.get("https://example.com/")
except reqfind.AllBlockedError as e:
    print(e)
    print(e.report())
```

`Client.last_attempts` also holds the attempts of the last run.

### RecipeBroken

```python
RecipeBroken(url: str, access: Access, attempts: list[dict])
```

| Member | Meaning |
|---|---|
| `url`, `access`, `attempts` | The URL, the parsed access string and one summary dict per try |
| `report() -> str` | One line per attempt: recipe, status, vendor, error or title |
| message | Says how many tries failed and the last status, then the two likely causes: the IP is rate-limited for a while (wait a few minutes, then `reqfind check`), or the site changed (run `reqfind find <url>` and update the string) |

```python
from reqfind import Client, RecipeBroken

x = Client.from_access(ACCESS)
try:
    r = x.get(url)
except RecipeBroken as e:
    print(e.report())
```

`Client.map` does not raise either exception: a URL that stays blocked gives a `Response` with
`ok=False` and the error text in `error`.

### HelloError messages

| Message | Cause |
|---|---|
| ``libreqhello not found: run `python tools/build_hello.py` or set REQFIND_HELLO_LIB`` | No library in `reqfind/native/lib/` and no `REQFIND_HELLO_LIB` |
| ``<path> is too old: run `python tools/build_hello.py` `` | The library has no `rh_request_bytes` |
| `invalid hello spec: ...` | `hello.validate()` or a session's spec failed to build |
| `more than N redirects` | `HelloSession.request` hit `max_redirects` |
| `body: ...` | The body was cut off or did not decode; it is never returned as complete |
| any other text | The library's error for that request (connection, TLS, timeout, proxy) |

## See also

- [Blocks and challenges](../guide/challenges.md): vendors and challenge kinds.
- [Troubleshooting](../guide/troubleshooting.md)
