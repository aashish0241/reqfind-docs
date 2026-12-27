# Access strings

An access string is one line of text that pins what works for a site: a recipe, optional
fallbacks and the conditions it was verified under. `reqfind find` prints it in development and
`Client.from_access` uses it in production. This page gives the exact grammar, every field, how
values are encoded and every parse error. For the workflow, see
[Dev: find, Prod: pin](../guide/access-strings.md).

```text
curl/safari2601/auto/default/none/direct|fb=curl/safari2601/auto/default/home/direct|expect=hybridReviewPage|delay=0.3|conc=3|ok=2026-12-11
```

!!! info "No secrets"
    No cookies, tokens, proxy URLs or credentials are ever part of the string. It is safe to
    commit.

## Grammar

```text
access   = recipe-key *( "|" field )
field    = key "=" value
key      = "fb" | "expect" | "delay" | "conc" | "ok" | "n" | "ip"
         | "retry" | "os" | "ipv" | "sub" | "jitter" | other-key
value    = percent-encoded text
```

Parsing rules (`Access.parse`):

1. The whole string is stripped and split on `|`. Each field is stripped; empty fields are
   ignored.
2. The first field is the recipe key. It must not contain `=`.
3. Every other field is split at its **first** `=`. The key is stripped; the value is
   percent-decoded (`urllib.parse.unquote`).
4. `fb` may repeat; fallbacks keep their order. For other keys, a later field wins.
5. Unknown keys are kept in `Access.extra` and written back when the string is serialized.

## Recipe key {#recipe-key}

```text
client/profile/http-version/header-mode/warm-up/route
```

| Part | Values | Default when omitted or `-` |
|---|---|---|
| client | `requests`, `httpx`, `httpx2`, `niquests`, `curl`, `tls`, `hello`, `wreq` (and the old names `grequests`, `httpx_curl`, `curlimp`) | required |
| profile | `curl/`: a curl_cffi profile or alias; `tls/`: a tls-client identifier or Apple profile; `hello/`: a spec name; `wreq/`: a wreq profile (any case); `hs:<name>`: a registered custom handshake; `-` for plain clients | none |
| http-version | `auto`, `v1`, `v2`, `v3` (niquests only) | `auto` |
| header-mode | `default`, `lang`, `hints` (plain clients only) | `default` |
| warm-up | `none`, `home`, `home+referer` | `none` |
| route | `direct`, `proxy` | `direct` |

Trailing parts may be left out: `curl/chrome146` is the same as
`curl/chrome146/auto/default/none/direct`. A `wreq/Opera131` key becomes
`hello/wreq:Opera131/...`. Old client names map to `requests` (`grequests`) and `curl`
(`httpx_curl`, `curlimp`).

Examples:

| Key | Meaning |
|---|---|
| `curl/chrome146` | curl_cffi's Chrome 146 profile on the native engine |
| `tls/safari_ios_26_0/auto/default/home/direct` | tls-client Safari iOS 26, with a warm-up visit to the home page |
| `tls/urlsession_ios_26_5` | An iOS app using URLSession |
| `hello/firefox156/v1` | The captured Firefox 156 spec over HTTP/1.1 |
| `wreq/Opera131` | A ported wreq profile |
| `requests/-/auto/default/home/direct` | Plain `requests` with a warm-up |
| `niquests/-/v3` | niquests over HTTP/3 |
| `curl/hs:mine` | A custom handshake registered in this process |

## Fields

| Field | Format | Default | Meaning |
|---|---|---|---|
| `fb` | recipe key | none | A fallback recipe. May repeat; tried in order, once each |
| `expect` | text | none | Text the real data contains. A response without it is a failure |
| `delay` | float, seconds | `0` | Minimum gap between requests to the host |
| `conc` | int | `1` | Requests in flight the site tolerated; the default `workers` of `Client.map`. Values below 1 become 1 |
| `ok` | `YYYY-MM-DD` | none | Date it was verified |
| `n` | `passed/sent` | none | Verification count |
| `ip` | country code | none | Country of the IP it was verified from |
| `retry` | `s,s,...` floats | `5,15` | Pauses before re-trying the pinned recipe on a fresh session |
| `os` | `linux`, `windows`, `macos`, `profile` | none | OS claimed in desktop User-Agents when verified. `profile` = each profile's own headers (what scrapy-impersonate sends) |
| `ipv` | `v4` or `v6` | none | IP family it was verified on; production pins the same family |
| `sub` | `same-origin`, `same-site`, `all` | none | `hello/` recipes: load each page's subresources like the browser |
| `jitter` | float | `0` | Log-normal spread of the delay (median `delay`), e.g. `0.5`. Negative values become 0 |

How `Client.from_access` uses them: `delay`, `sub` and `jitter` become the client's `delay`,
`subresources` and `jitter`; `os` sets `platform` (`profile` = `None`); `ipv` sets `ip_version`;
`expect` becomes the client's `expect`; `retry` sets the pause schedule; `conc` is the default for
`map`; a `proxy` route on any recipe turns `use_proxy` on. `ok`, `n` and `ip` are informational.

## Encoding

Values are percent-encoded where needed, so `expect` can hold any text. When serializing, these
characters stay readable: letters, digits and `` /:;,.-_~+*@!$()' `` plus space. Everything else,
including `|`, `=`, `%` and newlines, is percent-encoded.

```python
from reqfind import Access

a = Access.parse('curl/chrome146|expect="price": 1|delay=1')
str(a.with_(expect="a|b=c"))
# 'curl/chrome146/auto/default/none/direct|expect=a%7Cb%3Dc|delay=1'
```

Serialization order: the recipe key, `fb=` fields, `expect`, `delay`, `conc`, `jitter`, `retry`,
`ok`, `n`, `ip`, `os`, `ipv`, `sub`, then unknown keys. `delay`, `conc` and `jitter` are left out
when they have their default value.

## Parse errors

All errors are `ValueError`.

| Input | Message |
|---|---|
| empty string, or a first field containing `=` | `access string must start with a recipe key, e.g. 'curl/chrome146/auto/default/none/direct\|expect=...'` |
| a field without `=` | `access field '<field>' is not key=value` |
| `sub` not one of the three scopes | `sub must be same-origin, same-site or all, not '<value>'` |
| an unknown client in the recipe key or an `fb=` key | `unknown client '<client>' in recipe '<key>'` |
| a non-number in `delay`, `conc`, `jitter` or `retry` | Python's `float()` / `int()` error |

`ok`, `n`, `ip`, `os` and `ipv` are not validated when parsing. A `hs:<name>` recipe parses, but
using it raises `LookupError` unless the handshake is registered in the process.

## Python

```python
from reqfind import Access, Client

a = Access.parse(ACCESS)
a.recipe, a.fallbacks, a.expect, a.delay, a.conc
a.recipes            # primary, then fallbacks, without duplicates
a.platform           # None for os=profile
str(a)               # back to a string

x = Client.from_access(ACCESS)           # or Client.from_access(a)
```

See [Python API: Access](python-api.md#access).
