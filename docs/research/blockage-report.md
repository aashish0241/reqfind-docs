# Blockage report, 24 December 2026

On 24 December 2026 every card in the "Blockage" list of the GetDataForMe scraping board (233
tickets, sites that scrapers could not get through) was re-tested with reqfind. 102 tickets now
open their page, 44 more sites open but the ticket named no exact page to check, 86 stay unsolved,
and one ticket was not a website at all. Nearly every win came from a browser impersonation profile
on reqfind's own engine, most often `curl/chrome146`. This page summarises the raw report; the full
per-ticket data is in the files linked at the end.

!!! warning "A snapshot, not a guarantee"
    Tested once, without a proxy, from Nepal, with up to 6 profiles per page. Blocked pages were
    tried again with a homepage warm-up and up to 20 more profiles. Results depend on the network,
    the date and each site's current protection. **OK means reqfind opens the ticket's page; it
    does not mean the scraper for that ticket is finished.**

## Totals

| Outcome | Tickets | Share | Meaning |
|---|---:|---:|---|
| **OK** | 102 | 44% | reqfind opens the ticket's page |
| **Site opens** | 44 | 19% | the site lets reqfind in, but the ticket names no exact page, so its data could not be checked |
| **Unsolved** | 86 | 37% | blocked, unreachable, behind a login, or the link is dead |
| **Not a site** | 1 | 0% | an internal tool task, nothing to open |
| **Total** | **233** | | 232 from the Blockage list, 1 from the Backlog |

```mermaid
pie showData title Outcomes (233 tickets)
    "OK" : 102
    "Site opens" : 44
    "Unsolved" : 86
    "Not a site" : 1
```

### OK: is the data in the page?

| Detail | Tickets |
|---|---:|
| Page opens, data is in it | 62 |
| Page opens, data missing | 40 |

"Data missing" means the HTML arrives but the wanted data is not in it. The reasons recorded:

| Why the data is missing | Tickets |
|---|---:|
| data, results or job list loads by script | 29 |
| only a search form | 3 |
| product is there, reviews are not | 3 |
| product is there, reviews load separately | 3 |
| list is in an embedded tool | 1 |
| valuation values not in the page | 1 |

These pages need the site's own data API (the request the page's script makes), not a different
handshake. See [Making requests](../guide/making-requests.md) and `reqfind record` / `replay` in the
[Command line](../reference/cli.md) reference.

### What the tickets gave to test

| Address in the ticket | Tickets |
|---|---:|
| an exact page | 173 |
| only the site | 32 |
| no address at all | 28 |

## Winning profiles

The `profile` column is the first profile that opened the page. It is a profile name, not a full
recipe (client, HTTP version, header mode, warm-up and proxy are not in the export).

| Profile | OK | Site opens | Total |
|---|---:|---:|---:|
| `curl/chrome146` | 83 | 36 | **119** |
| `curl/safari2601` | 4 | 7 | 11 |
| `wreq/OkHttp5` | 8 | 1 | 9 |
| `tls/alamofire_ios_26_5` | 3 | 0 | 3 |
| `tls/urlsession_ios_26_5` | 1 | 0 | 1 |
| `curl/chrome131_android` | 1 | 0 | 1 |
| `curl/safari260_ios` | 1 | 0 | 1 |
| `wreq/Chrome154` | 1 | 0 | 1 |
| **All** | **102** | **44** | **146** |

By profile family: 132 wins on ported curl_cffi profiles (`curl/`), 10 on ported wreq profiles
(`wreq/`), 4 on Apple app profiles (`tls/`). All of these profiles run on reqfind's own engine
when `libreqhello` is built; no curl_cffi, tls-client or wreq package is needed for them.

!!! tip "What this says about profile choice"
    One current desktop Chrome profile opened most sites. The app-shaped identities (OkHttp,
    URLSession, Alamofire) opened several sites where the desktop browsers did not, for example
    pages on acmetools.com, glassdoor.com, justdial.com, lids.com, ufcstore.eu, upwork.com,
    adidas.com, apartments.com, ebay.com and yoox.com. Discovery does not try `wreq/` profiles
    or most Apple app profiles (they are usable by name only); pin them with an access string
    when they win. See
    [Choosing a profile](../profiles/choosing.md).

## Why 86 tickets stay unsolved

| Reason | Tickets |
|---|---:|
| blocked by bot protection or a site check | 49 |
| not reachable from this network | 13 |
| needs a login or the mobile app | 12 |
| ticket URL is dead | 12 |

### Blocked: by what

Grouped from the report's "blocked by" column (49 tickets):

| Protection | Tickets | Raw labels in the report |
|---|---:|---|
| Cloudflare | 16 | `cloudflare` |
| Site-specific checks | 10 | prom.ua check (3), Google check (2), Ozon captcha (2), BuiltWith check, Lazada check (opened once, then failed 6 of 6), Shein check |
| DataDome | 5 | `datadome` |
| AWS WAF | 5 | empty 202 (AWS WAF likely) (3), Human Verification (AWS WAF likely), `aws-waf` |
| Imperva | 3 | `imperva` (2), Imperva likely |
| Akamai | 2 | `akamai` |
| Kasada | 2 | `kasada` |
| PerimeterX | 1 | `perimeterx` |
| Other | 5 | country not allowed (NP) (2), empty page, plain 403, server error 500 |

Most of these are the browser-only walls reqfind does not solve on its own: Cloudflare managed
challenges, DataDome device checks, Kasada and Akamai sensor scripts. They need a real browser once
(and then a cookie handoff), a different exit IP, or both. The
[handshake profiles report](handshake-profiles/report.md) analyses these blocks and ranks the work
that would address them; see also [Blocks and challenges](../guide/challenges.md).

### Not reachable, login, dead links

| Detail | Reason | Tickets |
|---|---|---:|
| not reachable from this network | DNS answers `127.0.0.1` on this network | 9 |
| | bad certificate | 2 |
| | no answer (timeout) | 2 |
| needs login or app | | 12 |
| ticket URL is dead | dead link | 9 |
| | listing gone (404), old link redirected to the homepage, product gone | 3 |

The 13 "not reachable" tickets are network problems on the test machine (local DNS filtering,
timeouts), not bot protection; they should be re-tested from another network or through a proxy.

## Raw files

The full report has one row per ticket, with the tested URL, outcome, detail, reason and profile.

- [blockage-report-2026-12-24.csv](../blockage-report-2026-12-24.csv): columns `status`, `detail`,
  `reason`, `ticket`, `owner`, `url`, `profile`, `trello`, `list`, `ticket_has`
- [blockage-report-2026-12-24.html](../blockage-report-2026-12-24.html): the same data as a
  filterable HTML page with summary cards

!!! note "How the counts were made"
    The tables on this page were counted from the CSV (233 rows) and match the summary cards of
    the HTML report. Grouping of the "blocked by" labels into vendors is done on this page.
