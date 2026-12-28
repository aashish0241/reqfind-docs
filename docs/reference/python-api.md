# Python API

This page lists the complete public Python API of reqfind 1.0.0 with exact signatures. Start
with the module functions and `Client` for everyday use. The lower layers (`Recipe`, `Access`,
`Handshake`, the finder, `engine`, `hellospec` and the native classes) follow. For responses and
exceptions, see [Response and errors](response-and-errors.md).

## Module functions

```python
import reqfind

r = reqfind.get("https://example.com/api")
r = reqfind.request("https://example.com/api")              # GET
r = reqfind.request("post", "https://example.com/api", json={"a": 1})
```

| Function | Signature | Meaning |
|---|---|---|
| `request` | `request(method_or_url: str, url: str \| None = None, **kw) -> Response` | With one argument it is the URL and the method is `kw.pop("method", "GET")`. With two, the first is the method |
| `get` | `get(url: str, **kw) -> Response` | `default_client().get(url, **kw)` |
| `post` | `post(url: str, **kw) -> Response` | `default_client().post(url, **kw)` |
| `default_client` | `default_client() -> Client` | One shared `Client()` with all defaults, created on first use. It uses the disk cache `~/.cache/reqfind/recipes.json` and cookie store `~/.cache/reqfind/cookies.json` |

`**kw` are the request keywords of [`Client.request`](#request).

!!! note "Not provided"
    There is no module-level `put`, `delete`, `head` or async function. Use a `Client`.

## Client

```python
from reqfind import Client

x = Client()                                      # dev: discovery + cache
x = Client.from_access("curl/chrome146|delay=0.3") # prod: pinned access string
```

### Constructor

```python
Client(cache=DEFAULT_PATH, *, proxy: str | list[str] | None = None,
       use_proxy: bool = True, quick: bool = False, delay: float = 0.3,
       verify: int = 0, max_attempts: int = 120, cookie_retries: int = 2,
       cookies="auto", solve_challenges: bool = True, tls: bool | None = None,
       handshakes: list | None = None, platform: str | None = "linux",
       early_stop: bool = True, parallel: int = 3, geoip: bool = False,
       expect: str | None = None, access: Access | str | None = None,
       challenge_retries: int = 0, challenge_wait: float = 5.0,
       ip_version: str | None = None, hello: bool | list[str] | None = None,
       subresources: str | bool | None = None, jitter: float = 0.0,
       site_rules: bool = True)
```

| Parameter | Type | Default | Meaning |
|---|---|---|---|
| `cache` | path, `None` or `False` | `~/.cache/reqfind/recipes.json` | Recipe cache file. `None` = in memory only. `False` = never reuse a recipe |
| `proxy` | `str \| list[str] \| None` | `None` | Explicit proxy URL(s). `RE_PROXY_URL` and `PROXY_URL` are also read. An explicit proxy wins |
| `use_proxy` | `bool` | `True` | Allow proxy stages once every direct recipe is blocked |
| `quick` | `bool` | `False` | Discovery tries fewer recipes (top profile per family, no extra plain-client variants, no stages C to E) |
| `delay` | `float` | `0.3` | Seconds between discovery attempts. In production, the minimum gap between requests to a host |
| `verify` | `int` | `0` | Extra confirming requests for a found recipe (safe methods only). `0` = take the first that passes |
| `max_attempts` | `int` | `120` | Hard cap on discovery attempts |
| `cookie_retries` | `int` | `2` | A 403 that sets cookies is retried this many times on the same session. `0` disables |
| `cookies` | path, `"auto"`, `None`, `False` | `"auto"` | Persistent cookie store. `"auto"` = `~/.cache/reqfind/cookies.json` only when `cache` is the default path. `None`/`False` = off |
| `solve_challenges` | `bool` | `True` | Solve JS challenge pages (proof of work in Python, others in a Node sandbox) |
| `tls` | `bool \| None` | `None` | Use `tls/` recipes in discovery. `None` = when available (engine or the `tls-client` package). `False` = never. `True` = force |
| `handshakes` | `list \| None` | `None` | Custom handshakes (`Handshake` objects or dicts) tried first; registered globally |
| `platform` | `str \| None` | `"linux"` | OS claimed by desktop Chrome/Edge/Firefox User-Agents and `sec-ch-ua-platform`: `"linux"`, `"windows"`, `"macos"`, `"auto"`, or `None` (each profile's own). Also accepts `mac`, `darwin`, `win`. Invalid values raise `ValueError` |
| `early_stop` | `bool` | `True` | Skip the remaining direct recipes once 8 distinct browser fingerprints met the same browser-only JS challenge |
| `parallel` | `int` | `3` | Browser-fingerprint recipes sent at once in discovery of a GET/HEAD/OPTIONS. Other methods always run one at a time |
| `geoip` | `bool` | `False` | `Accept-Language` and sandbox language/timezone follow the exit IP (needs the `geoip` extra; silently off without it) |
| `expect` | `str \| None` | `None` | Text the real data contains. A response without it counts as blocked (`error="expect-missing"`) |
| `access` | `Access \| str \| None` | `None` | Production mode with a pinned access string. Usually set by `from_access` |
| `challenge_retries` | `int` | `0` | Re-tries of a browser fingerprint that met a browser-only JS challenge, on a fresh session |
| `challenge_wait` | `float` | `5.0` | Seconds between those re-tries |
| `ip_version` | `str \| None` | `None` | `"v4"` or `"v6"` pins every connection. Also accepts `4`, `6`, `"ipv4"`, `"ipv6"`, `"any"`, `""`. Invalid values raise `ValueError` |
| `hello` | `bool \| list[str] \| None` | `None` | Use hello specs in discovery. `None` = when the library is built. `False` = never. A list = these spec names |
| `subresources` | `str \| bool \| None` | `None` | `hello/` recipes load each page's subresources: `True` = `"same-site"`, or `"same-origin"`, `"same-site"`, `"all"`. Results in `Response.subresources` |
| `jitter` | `float` | `0.0` | Log-normal spread (sigma) of the production pacing delay |
| `site_rules` | `bool` | `True` | Apply the bundled per-site rules (constant API headers, cookieless hosts) |

Public attributes include `cache` (`RecipeCache`), `store` (cookie store or `None`), `proxies`,
`access`, `handshakes`, `last_attempts` (summary dicts of the last discovery or pinned run) and
the constructor values. `Client.PROD_RETRY_WAITS` is `(5.0, 15.0)`.

### from_access

```python
@classmethod
Client.from_access(access: Access | str, retry_waits: tuple[float, ...] | None = None,
                   **kw) -> Client
```

The production client for an access string found in development. No discovery, no racing and
no cache or cookie files. A blocked request is retried on a fresh session after each pause in
`retry_waits` (else the string's `retry=`, else 5 s then 15 s), then each fallback once, then
`RecipeBroken` is raised.

It sets these defaults, which any keyword you pass overrides:

| Keyword | Value |
|---|---|
| `cache`, `cookies` | `None` |
| `parallel` | `1` |
| `delay` | the string's `delay` |
| `use_proxy` | `True` if any of its recipes uses a proxy |
| `platform` | the string's `os` (`os=profile` = `None`), if present |
| `ip_version` | the string's `ipv`, if present |
| `subresources` | the string's `sub` |
| `jitter` | the string's `jitter` |

### Request methods {#request}

```python
request(self, method: str, url: str, **kw) -> Response
get(self, url, **kw)       post(self, url, **kw)     put(self, url, **kw)
delete(self, url, **kw)    head(self, url, **kw)
```

Request keywords:

| Keyword | Meaning |
|---|---|
| `headers` | Extra headers. They win over the profile's |
| `params` | Query parameters |
| `data` | Form or raw body |
| `json` | JSON body (compact, like a browser) |
| `cookies` | Cookies for this request |
| `timeout` | Seconds, default 25 |
| `allow_redirects` | Default `True` |
| `kind` | `"navigate"` or `"xhr"`; detected when omitted |

Without a pinned access string, `request` uses the cached recipe for the host. If it fails, the
host is reset (new session, cookies dropped, new proxy token) and the request is sent again. If
it still fails, the cached recipe is dropped and discovery runs. Discovery raises
`AllBlockedError`; pinned mode raises `RecipeBroken`. A network error does not raise: it gives a
`Response` with `ok=False`, `status=None` and `error` set to the exception class name.

### Many requests

```python
map(self, method: str, urls: list[str], workers: int | None = None, **kw) -> list[Response]
```

The first URL alone finds (or uses) the recipe, then the rest run `workers` at a time on that
recipe's pooled session. Responses come in input order. A URL that stays blocked gives a
`Response` with `ok=False` instead of raising. `workers` defaults to the access string's `conc`,
else 4.

### Async methods

```python
async arequest(self, method: str, url: str, **kw) -> Response
async aget(self, url, **kw)
async apost(self, url, **kw)
async amap(self, method: str, urls: list[str], workers: int | None = None, **kw) -> list[Response]
```

They run the sync methods in `asyncio.to_thread`. There is no `aput`, `adelete` or `ahead`.

### Inspection and control

| Method | Signature | Meaning |
|---|---|---|
| `recipe_for` | `recipe_for(self, url: str) -> Recipe \| None` | The pinned recipe, or the cached one for the host |
| `warmup_info` | `warmup_info(self, url: str) -> dict \| None` | The last warm-up or cookie restore for the host (status, ok, title, vendor, challenge, cookie names) |
| `forget` | `forget(self, url: str \| None = None)` | Drop the cached recipe, cookies and proxy session of a host, or of all hosts |
| `fingerprint` | `fingerprint(self, recipe: Recipe \| str, echo: str = "https://tls.peet.ws/api/all", reference: dict \| None = None) -> dict` | Send a recipe to the echo service. Returns `recipe, status, error` and, on 200, `http_version, ja3, ja3_hash, ja4, peetprint_hash, akamai, akamai_hash, user_agent, header_order`. With `reference`, a `diff` list (empty = identical). Needs network |
| `probe` | `probe(self, url: str, repeat: int = 5, **kw) -> list[dict]` | Every candidate recipe, `repeat` GETs in a row each; stops a recipe at its first failure. Rows are `Response.summary()` plus `recipe`, `passed` (`"k/repeat"`) and `winner` |

## Recipe

```python
@dataclass(frozen=True)
Recipe(client: str, profile: str | None = None, http_version: str | None = None,
       header_mode: str = "default", warmup: str = "none", proxy: bool = False)
```

One concrete way of making a request; what gets cached per host.

| Field | Values |
|---|---|
| `client` | `requests`, `httpx`, `httpx2`, `niquests`, `curl`, `tls`, `hello` (`wreq` becomes `hello` with profile `wreq:<Profile>`; old names `grequests`, `httpx_curl`, `curlimp` are mapped to `requests`, `curl`, `curl`) |
| `profile` | A curl_cffi profile, tls-client identifier, hello spec, `wreq:<Profile>` or `hs:<name>` custom handshake |
| `http_version` | `None` (client default), `"v1"`, `"v2"`, or `"v3"` for niquests |
| `header_mode` | `"default"`, `"lang"`, `"hints"` (plain clients only) |
| `warmup` | `"none"`, `"home"`, `"home+referer"` |
| `proxy` | `True` for a proxy recipe |

| Member | Signature |
|---|---|
| `key` | property, e.g. `"curl/chrome146/auto/default/none/direct"` |
| `to_dict` | `to_dict(self) -> dict` |
| `from_key` | `Recipe.from_key(key: str) -> Recipe`; trailing parts may be omitted, `""` or `"-"` = default |
| `from_dict` | `Recipe.from_dict(d: dict) -> Recipe` |

See [Access strings](access-strings.md#recipe-key) for the key format.

## Access

```python
@dataclass(frozen=True)
Access(recipe: Recipe, fallbacks: tuple[Recipe, ...] = (), expect: str | None = None,
       delay: float = 0.0, conc: int = 1, ok: str | None = None, n: str | None = None,
       ip: str | None = None, os: str | None = None, retry: tuple[float, ...] | None = None,
       ipv: str | None = None, sub: str | None = None, jitter: float = 0.0,
       extra: dict = {})
```

| Member | Meaning |
|---|---|
| `Access.parse(text: str) -> Access` | Parse a string (an `Access` is returned as is). Raises `ValueError` |
| `str(access)` | Serialize |
| `recipes` | property: primary then fallbacks, no duplicates |
| `with_(self, **changes) -> Access` | A copy with fields changed |
| `platform` | property: `None` for `os="profile"`, else `os` |

Field meanings are in [Access strings](access-strings.md).

## Custom handshakes

```python
import reqfind
from reqfind import Handshake, register_handshake

JA3 = "771,4865-4866-...,0-23-65281-...,29-23-24,0"   # your full JA3 string
hs = register_handshake(Handshake("mine", ja3=JA3,
                                  akamai="1:65536;2:0;4:6291456;6:262144|15663105|0|m,a,s,p"))
x = reqfind.Client(handshakes=[hs])          # tried first, as curl/hs:mine and tls/hs:mine
```

```python
@dataclass(frozen=True)
Handshake(name: str, ja3: str, akamai: str | None = None, base: str = "chrome",
          user_agent: str | None = None, permute_extensions: bool = False,
          tls_options: dict = {}, curl_extra_fp: dict = {})
Handshake.from_echo(name: str, echo: dict, base: str | None = None, **kw) -> Handshake
```

| Function | Signature |
|---|---|
| `reqfind.register_handshake` | `register(hs: Handshake) -> Handshake` |
| `reqfind.handshakes.unregister` | `unregister(name: str) -> None` |
| `reqfind.handshakes.get` | `get(name: str) -> Handshake \| None` (accepts the `hs:` prefix) |
| `reqfind.handshakes.registered` | `registered() -> list[Handshake]` |
| `reqfind.handshakes.is_custom` | `is_custom(profile: str \| None) -> bool` |
| `reqfind.handshakes.capture` | `capture(os: str = "linux", headless: bool = True, echo: str = "https://tls.peet.ws/api/all") -> dict` (needs Camoufox) |

The registry is process-global. See [Custom handshakes](../profiles/custom-handshakes.md) for the
fields and validation rules.

## Apple profiles

```python
reqfind.apple_profiles() -> list[str]
```

Every Apple app profile name (72), to use as `tls/<name>`. Discovery does not try them; pin them.
See [Apple networking](../profiles/apple-apps.md).

## RecipeCache

```python
RecipeCache(path: str | Path | None = DEFAULT_PATH)   # None = in memory
```

| Method | Signature |
|---|---|
| `hosts` | `hosts(self) -> list[str]` |
| `get` | `get(self, host: str) -> Recipe \| None` |
| `put` | `put(self, host: str, recipe: Recipe)` |
| `hit` | `hit(self, host: str)` |
| `drop` | `drop(self, host: str)` |
| `vendor_win` | `vendor_win(self, vendor: str, recipe: Recipe)` |
| `vendor_recipes` | `vendor_recipes(self, vendor: str) -> list[Recipe]` |

The file is JSON, written atomically, with no expiry. See
[Cookies, sessions and cache](../guide/cookies-and-cache.md).

## Finder and emit helpers

`reqfind.finder` is what `reqfind find` runs.

```python
from reqfind import finder

access, report = finder.find("https://example.com/api", expect="items", confirm=3)
print(access)                                   # paste into production code
print(finder.emit_scrapy(access, "https://example.com/api"))
```

| Function | Signature | Meaning |
|---|---|---|
| `find` | `find(url: str, method: str = "GET", expect: str \| None = None, confirm: int = 1, fallbacks: int = 0, conc: int = 3, os: str \| None = "linux", client: Client \| None = None, all_recipes: bool = False, retries: int = 2, retry_wait: float = 5.0, **kw) -> tuple[Access, dict]` | Search and verify; returns the access string and a report. Raises `AllBlockedError`. `**kw` may hold `use_proxy`, `delay` (default 1.0) and `ip_version` |
| `emit_scrapy` | `emit_scrapy(access: Access, url: str) -> str` | A scrapy-impersonate settings snippet |
| `scrapy_recipe` | `scrapy_recipe(access: Access) -> tuple[Recipe \| None, list[str]]` | The first recipe Scrapy can reproduce (curl with a named profile, or requests) and notes |
| `pass_rates` | `pass_rates(tested: list[dict]) -> dict[str, tuple[int, int]]` | Passed and sent per recipe |
| `format_report` | `format_report(report: dict, color: bool = False) -> str` | The report table |
| `format_summary` | `format_summary(report: dict, access: Access, color: bool = False) -> str` | The SUMMARY box |
| `format_blocked` | `format_blocked(attempts: list[dict], color: bool = False) -> str` | The attempts table on failure |
| `format_failure` | `format_failure(attempts: list[dict], ip_block: bool, color: bool = False) -> str` | The RESULT box on failure |

`find` keeps at most 12 candidates while looking for fallbacks (`MAX_FALLBACK_PROBES`). See
[Dev: find, Prod: pin](../guide/access-strings.md) and [Scrapy](../guide/scrapy.md).

## engine

`reqfind.engine` tells you what the native engine can send.

| Function | Signature | Meaning |
|---|---|---|
| `available` | `available() -> bool` | `False` when `REQFIND_ENGINE=packages`, else whether the library loads |
| `names` | `names(client: str) -> list[str]` | Profiles of `"curl"` (55), `"tls"` (83), `"wreq"` (139) or `"ios_app"` (72) the engine can send now; `[]` when unavailable. Aliases are not listed. `"hello"` gives `[]` (use `hellospec.names()`) |
| `bundled` | `bundled(client: str, profile: str) -> dict \| None` | The ported spec, whether or not the library is available |
| `bundled_wreq` | `bundled_wreq(profile: str) -> dict \| None` | A wreq profile's spec (case-insensitive) with its headers |
| `spec_for` | `spec_for(client: str, profile: str \| None) -> dict \| None` | The spec a `curl`/`tls` recipe sends, or `None` (then the package is used). Resolves aliases such as `chrome` to `chrome154` and `hs:<name>` handshakes |

## hellospec

`reqfind.native.hellospec` loads hello specs.

| Function | Signature | Meaning |
|---|---|---|
| `names` | `names() -> list[str]` | The shipped spec names, sorted |
| `load` | `load(name_or_path: str) -> dict` | A name, `"wreq:<Profile>"` (any case) or a path to a `.json` file. Unknown names raise `FileNotFoundError` listing the known ones |
| `family` | `family(spec: dict) -> str` | `"chrome"`, `"firefox"`, `"safari"`, `"app"` or `"other"` |
| `from_capture` | `from_capture(capture: dict, name: str, h2_echo: dict \| None = None, family_: str \| None = None, h1_headers: list \| None = None) -> dict` | Build a spec from a raw ClientHello capture |
| `to_http1` | `to_http1(pairs: list[tuple[str, str]], spec: dict, host: str, scheme: str = "https") -> list[tuple[str, str]]` | Reshape headers for HTTP/1.1 |
| `http3_from_capture` | `http3_from_capture(capture: dict) -> dict` | The `http3` block from a QUIC capture |

See [Spec format](../profiles/spec-format.md).

## Native engine classes

`reqfind.native` exports `HelloSession`, `AsyncHelloSession`, `HelloResponse`, `HelloError`,
`Browser`, `AsyncBrowser`, `ConsistencyError`, `Pacer`, `available()` and `version()`.

```python
HelloSession(spec: str | dict, *, proxy: str | None = None, timeout: float = 25,
             verify: bool = True, ip_version: str | None = None,
             server_name: str | None = None, connect_to: dict | None = None,
             force_http1: bool = False, session_tickets: bool = True, ech: str | None = None,
             ech_configs: dict | None = None, ech_resolver: str | None = None)
HelloSession.request(method: str, url: str, headers=None, params=None, data=None,
                     timeout: float | None = None, allow_redirects: bool = True,
                     max_redirects: int | None = None, on_redirect=None,
                     fresh_connection: bool = False) -> HelloResponse

Browser(spec: str = "chrome145", *, proxy: str | None = None, platform: str | None = None,
        lang: str | None = None, timeout: float = 25, verify: bool = True,
        ip_version: str | None = None, connect_to: dict | None = None,
        force_http1: bool = False, think: float = 0.0, subresources: bool | str = False,
        max_subresources: int = 16, strict: bool = False, seed: int | None = None,
        ech: str | None = None, ech_configs: dict | None = None, ech_resolver: str | None = None,
        server_name: str | None = None, session_tickets: bool = True)

Pacer(think: float = 0.0, sigma: float = 0.5, seed: int | None = None)
```

| Function | Signature |
|---|---|
| `reqfind.native.available` | `available() -> bool` |
| `reqfind.native.version` | `version() -> str` (e.g. `"reqhello/5"`) |
| `reqfind.native.hello.library_path` | `library_path() -> Path \| None` |
| `reqfind.native.hello.validate` | `validate(spec: dict) -> None` (raises `HelloError("invalid hello spec: ...")`) |

Every parameter and method is documented in [HelloSession and Browser](../engine/sessions.md).
