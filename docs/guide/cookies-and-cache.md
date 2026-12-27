# Cookies, sessions and cache

This page explains the state reqfind keeps between requests and between runs: the recipe
cache (which method works for which host), pooled sessions, the persistent cookie store, the
home-page warm-up, the automatic retry of a `403` that sets cookies, and how to clear all of it
with `forget()`.

## Overview

| State | Where | Lifetime | Holds |
|---|---|---|---|
| Recipe cache | `~/.cache/reqfind/recipes.json` | until it fails twice or you clear it (no TTL) | recipe settings per host, vendor wins |
| Pooled sessions | memory | the `Client` object | connections, cookie jar, warm-up state |
| Cookie store | `~/.cache/reqfind/cookies.json` | jars saved within the last 6 hours are restored | cookie jars per host, recipe and proxy |

A pinned client (`Client.from_access`) uses neither file: it has an in-memory cache and no
cookie store.

## The recipe cache

The default file is `~/.cache/reqfind/recipes.json`. There is no environment variable for it;
choose another location with the `cache` option:

```python
from reqfind import Client

Client()                                   # default file
Client(cache="/data/reqfind/recipes.json") # another file
Client(cache=None)                         # in memory only
Client(cache=False)                        # never reuse a recipe: every request runs discovery
```

The file is JSON, one entry per host (the URL's `netloc`, so the port counts):

```json
{
  "example.com": {
    "recipe": {"client": "curl", "profile": "safari2601", "http_version": null,
               "header_mode": "default", "warmup": "home", "proxy": false},
    "updated": "2026-12-08T10:00:00Z",
    "hits": 3
  },
  "_vendors": {
    "cloudflare": {"curl/safari2601/auto/default/none/direct": 4}
  }
}
```

- Only recipe settings are stored: no cookies, URLs, headers or proxy values.
- Writes are atomic (a temporary file, then a rename). Hit counts are saved at most every 30
  seconds.
- `_vendors` remembers which direct recipes beat which protection vendor. Discovery tries
  those first when it meets the same vendor on a new host.
- An unreadable or corrupt file is treated as empty.

### When a cached recipe is replaced

There is **no TTL**. A cached recipe stays until one of these happens:

1. It fails, and fails again right after a host reset (new session, cookies dropped, new proxy
   session). Then the entry is dropped and discovery runs.
2. You call `x.forget(url)` or `x.forget()`.
3. You delete the file, or the host's entry in it.

You can read the cache from Python:

```python
x = Client()
x.recipe_for("https://example.com/page")   # Recipe or None
x.cache.hosts()                            # every cached host
```

## Pooled sessions

Every request goes through a pooled session keyed by **host, recipe identity (plus the claimed
platform and IP family) and proxy**. Cookies persist on that session across calls, and the
warm-up runs only once per session. Keep one `Client` alive for a whole job instead of
creating a new one per request.

## The cookie store

Anti-bot cookies (`cf_clearance`, `_abck`, `datadome`, `_px*`, `incap_ses_*`) are only valid
for the IP, User-Agent and TLS fingerprint that earned them. The cookie store saves a
session's jar after a successful response and restores it into a new session with **exactly
the same identity** on a later run.

| Property | Value |
|---|---|
| File | `~/.cache/reqfind/cookies.json`, written with mode `0600` |
| When it is on | `cookies="auto"` (the default) **and** `cache` is the default path; or `cookies="/some/path"` |
| Key | host, recipe identity, and a proxy identity: the first 12 hex characters of the SHA-256 of the proxy URL (or `direct`). Credentials never touch disk |
| Restore window | a stored jar older than **6 hours** is not restored; expired cookies are skipped |
| Also stores | the sticky proxy session id per host |

```python
Client(cookies="/data/reqfind/cookies.json")   # a custom store
Client(cookies=None)                            # no cookie file
```

When cookies are restored, the warm-up is skipped for that session, and `warmup_info(url)`
returns `{"restored": True, "cookies": [...names...]}`.

!!! warning "The cookie file holds live session tokens"
    Treat `cookies.json` like a password file. It is written with mode `0600`; do not commit
    it or copy it between machines with different IPs.

## Home-page warm-up

Recipes with `warmup="home"` first `GET` the site's origin (`scheme://host/`) on the **same
session, fingerprint and IP** as the real request, so any cookies the site hands out are
carried along. `home+referer` also sends `Referer: <origin>/` on the real request.

- A warm-up `403` that sets cookies is retried with them; proof-of-work and simple scripted
  pages are solved.
- A warm-up never fails the request. It records what it got, then pauses 0.25 seconds.
- It is skipped when cookies were restored from the store, and on cookieless hosts.

```python
x.warmup_info("https://example.com/page")
# {'status': 200, 'ok': True, 'title': 'Example', 'vendor': None, 'challenge': None, 'cookies': ['__cf_bm']}
```

`cookies` holds cookie **names** only, never values.

## Cookie retry on 403

Many protections answer the first hit with a `403` **and** set cookies; the same request then
succeeds once it carries them. When a response is a `403` and it set cookies (a `Set-Cookie`
header, or the jar changed), reqfind re-sends the same request on the same session, jar and IP,
after a random pause of 0.2-0.5 seconds, up to `cookie_retries` times (default 2).

- A `403` that sets no cookies is not retried.
- A browser-only challenge (Cloudflare managed challenge, DataDome ...) is not retried this
  way: re-sending with its cookies does not pass it.
- It also applies to `POST`, `PUT` and `DELETE`, on the reasoning that a `403` means the
  request never reached the application.
- `Response.retries` tells you how many retries it took.
- When an Akamai `403` still fails after the retries and the jar holds an `_abck` cookie, the
  challenge is relabelled `akamai-sensor` (needs a real browser).

```python
Client(cookie_retries=0)     # turn it off
```

## Passing your own cookies

Pass cookies for one request with `cookies=`:

```python
r = x.get("https://example.com/account", cookies={"session": "abc123"})
```

A cookie earned in a real browser only works if the request uses the same IP and a fingerprint
of the same browser family and version. For a full handoff from Playwright, see
[`Browser.from_playwright`](../engine/sessions.md).

## Cookieless hosts

A site rule can mark a host as cookieless (`"cookies": false` in `reqfind/data/sites.json`).
For such hosts the jar is emptied before and after each request, nothing is stored, there is
no warm-up and no cookie retry. Turn site rules off with `Client(site_rules=False)`.

## `forget()`

```python
x.forget("https://example.com/page")   # one host
x.forget()                             # every host
```

`forget` drops, for the host (or all hosts):

- the cached recipe,
- the pooled sessions and their cookies,
- the stored cookies in the cookie store,
- the sticky proxy session.

The next request runs discovery again.

!!! tip "Do not call `forget()` between requests"
    If a recipe passes once and then fails, the protection probably ties cookies to the
    session. Keep the same `Client` and let it reuse the session.
