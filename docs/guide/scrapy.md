# Scrapy

This page explains how to take a method that reqfind verified and use it in a Scrapy spider
through the `scrapy-impersonate` package, without installing
reqfind in production. You learn how to generate the settings with `reqfind find --emit scrapy`
(or `finder.emit_scrapy` from Python), what the generated snippet contains, and which recipes
can and cannot run on Scrapy.

!!! note "There is no reqfind Scrapy middleware"
    reqfind does not ship a Scrapy downloader handler or middleware. Its Scrapy support is a
    **code generator**: it prints settings for scrapy-impersonate's
    `ImpersonateDownloadHandler`, which you paste into your spider.

## Generate the settings

```bash
reqfind find https://www.capterra.com/p/135003/Slack/reviews/ --expect hybridReviewPage --emit scrapy
```

With `--emit scrapy`, `find` verifies recipes with **each profile's own headers**
(`os=profile`), because that is what scrapy-impersonate sends. A plain `reqfind find` verifies
with reqfind's Linux User-Agent (`os=linux`), which is not what Scrapy will send.

The output (after the report) looks like this:

```python
# reqfind access, verified 2026-12-11 (3/3, IP NP). Re-run `reqfind find <url>` when it breaks.
ACCESS = "curl/safari2601/auto/default/none/direct|expect=hybridReviewPage|delay=1|conc=3|ok=2026-12-11|n=3/3|ip=NP|os=profile"
IMPERSONATE = "safari2601"
EXPECT = 'hybridReviewPage'  # real data contains this; anything else is a block

custom_settings = {
    "DOWNLOAD_HANDLERS": {
        "http": "scrapy_impersonate.ImpersonateDownloadHandler",
        "https": "scrapy_impersonate.ImpersonateDownloadHandler",
    },
    "USER_AGENT": None,
    "DEFAULT_REQUEST_HEADERS": {},
    "DOWNLOADER_MIDDLEWARES": {  # keep the browser headers intact
        "scrapy.downloadermiddlewares.useragent.UserAgentMiddleware": None,
        "scrapy.downloadermiddlewares.defaultheaders.DefaultHeadersMiddleware": None,
    },
    "TWISTED_REACTOR": "twisted.internet.asyncioreactor.AsyncioSelectorReactor",
    "CONCURRENT_REQUESTS": 3,
    "CONCURRENT_REQUESTS_PER_DOMAIN": 3,
    "DOWNLOAD_DELAY": 1,
    "COOKIES_ENABLED": False,
}

# every request: meta={"impersonate": IMPERSONATE}
# in parse(): if EXPECT not in response.text -> treat as blocked (retry / log), not as data
```

## What the snippet contains

| Item | Comes from |
|---|---|
| `ACCESS` | the verified access string, kept for reference and for `reqfind check` |
| `IMPERSONATE` | the curl profile name, for `meta={"impersonate": IMPERSONATE}` |
| `EXPECT` | the `--expect` text |
| `DOWNLOAD_HANDLERS` | scrapy-impersonate's handler for `http` and `https` |
| `USER_AGENT`, `DEFAULT_REQUEST_HEADERS`, `DOWNLOADER_MIDDLEWARES` | Scrapy's default UA and headers turned off, so only the browser's own headers go out |
| `TWISTED_REACTOR` | the asyncio reactor scrapy-impersonate needs |
| `CONCURRENT_REQUESTS[_PER_DOMAIN]` | the string's `conc` |
| `DOWNLOAD_DELAY` | the string's `delay` |
| `COOKIES_ENABLED` | `True` only if the recipe uses a warm-up |
| `USE_PROXY` | added only for a proxy recipe |

Extra comment lines appear when the recipe needs them:

- forced HTTP/1.1: `meta["impersonate_args"] = {"http_version": "v1"}`;
- a warm-up: request the home page first with the same meta (cookies on), then the target,
  with a `Referer` header for `home+referer`;
- `lang` header mode: add `{"Accept-Language": "en-US,en;q=0.9"}`;
- notes about recipes that were skipped (see below).

For a `requests` recipe, there is no `IMPERSONATE` and no download handler: plain Scrapy
settings (concurrency, delay, cookies) are printed, with `meta={}`.

## Which recipes can run on Scrapy

The export picks the **first** recipe in the string (the pinned one, then the fallbacks in
order) that Scrapy can reproduce:

| Recipe | On Scrapy |
|---|---|
| `curl/<profile>` (a named curl_cffi profile) | yes, through scrapy-impersonate |
| `requests` | yes, plain Scrapy |
| `curl/hs:<name>` (custom handshake) | no |
| `tls/...` (tls-client profiles, Apple app profiles) | no |
| `hello/...`, `wreq/...` | no |
| `niquests`, `httpx`, `httpx2` | no |

Each skipped recipe gets a note: `<key>: not reproducible with scrapy-impersonate (needs
reqfind)`. If no recipe qualifies, the snippet says "No recipe here can run on plain Scrapy"
and lists why. In that case either run that spider's requests through reqfind, or try a
`find --all` run to see whether a curl profile also works.

## From Python

```python
from reqfind import finder

access, report = finder.find("https://example.com/page", expect="data-id", os="profile")
print(finder.emit_scrapy(access, "https://example.com/page"))

recipe, notes = finder.scrapy_recipe(access)   # the recipe Scrapy can use (or None) and the skip notes
```

Use `os="profile"` so the verification uses the headers scrapy-impersonate sends. If you pass
a string verified with another `os`, `emit_scrapy` adds a note telling you to re-run with
`--emit scrapy`.

## In the spider

```python
import scrapy

ACCESS = "..."          # pasted from reqfind find --emit scrapy
IMPERSONATE = "safari2601"
EXPECT = "hybridReviewPage"

class ReviewsSpider(scrapy.Spider):
    name = "reviews"
    custom_settings = {
        # ... pasted custom_settings ...
    }

    def start_requests(self):
        yield scrapy.Request("https://www.capterra.com/p/61368/Salesforce/reviews/",
                             meta={"impersonate": IMPERSONATE})

    def parse(self, response):
        if EXPECT not in response.text:
            self.logger.warning("blocked: %s", response.url)   # retry later, do not parse
            return
        ...
```

!!! tip "Re-try like reqfind production does"
    reqfind production re-tries a blocked pinned recipe after 5 s and 15 s on a fresh session
    before giving up. Do the same in the spider for responses without `EXPECT`: borderline
    recipes (pass rate below 100 %) depend on it.

Check the string regularly with `reqfind check "<ACCESS>" <url> --repeat 3`; see
[Keep strings working](access-strings.md#3-keep-strings-working).
