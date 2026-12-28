# Quick start

This page walks you through your first request, shows you how to read the `Response`, explains
the recipe reqfind found for you, and shows how to pin that recipe with an access string so
production code never searches. It ends with the `reqfind find` command, which does the
search for you from the terminal.

## 1. Make your first request

```python
import reqfind

r = reqfind.get("https://example.com/")
print(r.ok, r.status, r.recipe.key)
```

```text
True 200 requests/-/auto/default/none/direct
```

The module-level helpers `reqfind.get`, `reqfind.post` and `reqfind.request` share one default
`Client`. It caches recipes in `~/.cache/reqfind/recipes.json` and cookies in
`~/.cache/reqfind/cookies.json`.

=== "GET"

    ```python
    r = reqfind.get("https://example.com/search", params={"q": "shoes"})
    ```

=== "POST JSON"

    ```python
    r = reqfind.post("https://example.com/api/items", json={"page": 2})
    ```

=== "Any method"

    ```python
    r = reqfind.request("put", "https://example.com/api/items/7", json={"name": "a"})
    r = reqfind.request("https://example.com/")          # one argument = GET
    ```

For options (delay, proxies, quick mode and more), create your own client:

```python
x = reqfind.Client(quick=True, delay=1.0)
r = x.get("https://example.com/")
```

## 2. Read the Response

```python
r = reqfind.get("https://example.com/api/items")

r.ok            # True: got past the bot wall (not the same as HTTP 2xx)
r.status        # 200
r.text          # body as text
r.json()        # body parsed as JSON
r.headers       # response headers, keys lower-cased
r.url           # final URL after redirects
r.recipe        # the method that produced this response
r.elapsed       # seconds
```

!!! warning "`ok` means \"got past the bot wall\""
    | Response | `r.ok` |
    |---|---|
    | 2xx / 3xx with real content | `True` |
    | 404, 405, 422 and other 4xx from the real site, with a body | `True`: check `r.status` yourself |
    | 401, 403, 407, 429, 451, any 5xx | `False` |
    | empty body (except 204), **whatever the status** | `False`, even an empty 404 or 405 from an API |
    | 200 with a challenge or captcha page | `False` |

    `r.raise_for_status()` raises a `RuntimeError` for status 400 and above (or no status), so
    use it when you also want HTTP errors to fail.

When a request is blocked, these fields tell you why:

```python
r.vendor      # e.g. "cloudflare" (only set when blocked)
r.challenge   # e.g. "cloudflare-challenge"
r.title       # the page <title>
r.error       # e.g. "ConnectTimeout" or "expect-missing"
```

If **every** recipe is blocked, reqfind raises `AllBlockedError`:

```python
from reqfind import AllBlockedError

try:
    r = reqfind.get("https://hard-site.example/")
except AllBlockedError as e:
    print(e.report())     # one line per recipe tried: recipe, status, vendor, title or error
```

All fields are listed in [Response and errors](../reference/response-and-errors.md).

## 3. Understand the recipe

A **recipe** is one concrete access method. Its key has six parts:

```text
client / profile / http-version / header-mode / warm-up / route
curl   / safari2601 / auto      / default     / none    / direct
```

| Part | Examples | Meaning |
|---|---|---|
| client | `requests`, `niquests`, `httpx`, `httpx2`, `hello`, `curl`, `tls` | who sends the request |
| profile | `-`, `chromium159`, `safari2601`, `chrome_146`, `hs:mine` | browser fingerprint (plain clients have none) |
| http-version | `auto`, `v1`, `v2`, `v3` (niquests only) | `auto` = the client's default |
| header-mode | `default`, `lang`, `hints` | extra headers |
| warm-up | `none`, `home`, `home+referer` | visit the home page first on the same session |
| route | `direct`, `proxy` | whether a proxy is used |

```python
x = reqfind.Client()
x.get("https://example.com/")
print(x.recipe_for("https://example.com/"))   # the cached Recipe for this host, or None
x.forget("https://example.com/")              # drop it to force a fresh search
```

[How it works](../guide/how-it-works.md) explains how discovery picks a recipe.

## 4. Pin it with an access string

Searching sends many requests. In production you want one known method, steady pacing and no
search. reqfind calls this **Dev: find, Prod: pin**.

In development, run the search once:

```bash
reqfind find https://example.com/products --expect '"products"'
```

At the end it prints one line:

```text
Paste into production code:
ACCESS = "curl/safari2601/auto/default/none/direct|expect=%22products%22|delay=1|conc=3|ok=2026-12-11|n=1/1|ip=NP|os=linux"
```

In production, paste the line and use `Client.from_access`:

```python
import reqfind

ACCESS = "curl/safari2601/auto/default/none/direct|expect=%22products%22|delay=1|conc=3|ok=2026-12-11|n=1/1|ip=NP|os=linux"

x = reqfind.Client.from_access(ACCESS)
r = x.get("https://example.com/products?page=1")
rs = x.map("GET", [f"https://example.com/products?page={n}" for n in range(2, 11)])
```

A pinned client never searches and writes no cache or cookie files. When the pinned recipe
and every fallback fail, it raises `RecipeBroken`. Read
[Dev: find, Prod: pin](../guide/access-strings.md) for the full workflow.

!!! tip "Always pass `--expect`"
    A `200` is not proof of data: some sites return an empty app shell or a soft block page
    with status 200. `--expect TEXT` makes any response without that text count as blocked.

## 5. Try the command line

The default command finds and caches a recipe and prints the winner:

```bash
reqfind https://example.com/
```

```text
OK  200  1256 bytes  recipe=requests/-/auto/default/none/direct
```

Test every recipe five times in a row:

```bash
reqfind https://example.com/ --matrix
```

The dev search with a full report and an access string:

```bash
reqfind find https://example.com/ --expect "Example Domain" --confirm 3
```

All commands and flags: [Command line](../reference/cli.md).

## Next steps

- [How it works](../guide/how-it-works.md): discovery order, early stop, caching.
- [Making requests](../guide/making-requests.md): every request option.
- [Configuration](../guide/configuration.md): every `Client` option.
- [Blocks and challenges](../guide/challenges.md): what reqfind can and cannot get past.
