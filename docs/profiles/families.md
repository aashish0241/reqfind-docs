# Profile families

reqfind's profiles come in groups, named by the prefix you use in a recipe or access string:
`hello/` (captured from real browsers by this project), `curl/` (ported from curl_cffi), `tls/`
(ported from tls-client, plus the Apple app profiles), and `wreq/` (ported from wreq). All of them
run on reqfind's own engine, `libreqhello`, so none of those packages has to be installed. This page
explains where each group comes from, how it was verified, which groups discovery tries, and what
happens when the engine is not available. The full name list is the generated
[Profile catalog](catalog.md).

## Overview

| Prefix | Names | Distinct handshakes | Source | Verified against | In discovery |
|---|---|---|---|---|---|
| `hello/<spec>` | 8 | 8 | Captured from real browsers (and one wreq emulation) | The real browser: 0 ClientHello differences, equal JA4 / Akamai / header order | Yes, first among the fingerprints |
| `curl/<profile>` | 55 (+9 aliases) | 38 | curl_cffi 0.17.1 (curl-impersonate) | curl_cffi itself | Yes, top profile per family |
| `tls/<identifier>` | 83 | 58 | tls-client 2.0.0 | tls-client itself | Yes, top identifier per family |
| `tls/<apple app>` | 72 | 14 | Measured iPhone/Mac apps and published captures | Own lab captures | No, by name only |
| `wreq/<Profile>` | 139 | 96 | wreq 0.13.1 | wreq itself | No, by name only |

Two names with the same handshake differ only in their headers (usually the User-Agent version).
For example curl_cffi's `chrome99`, `chrome100`, `chrome101`, `chrome104`, `chrome99_android`,
`edge99` and `edge101` all send one handshake (spec id `957eae` in the catalog). Discovery tries
each such cluster only once.

```mermaid
flowchart TB
    subgraph Real["Real clients"]
        RB["Real browsers<br/>(Chromium, Brave, Chrome for Testing, Firefox)"]
        RA["Real iPhone / Mac apps"]
    end
    subgraph Libs["Other libraries"]
        LC["curl_cffi 0.17.1"]
        LT["tls-client 2.0.0"]
        LW["wreq 0.13.1"]
    end
    RB -->|"hello_capture + hello_spec<br/>spec_refresh gates"| H["reqfind/native/specs/*.json<br/>hello/…"]
    LW -->|"one capture of OkHttp5"| H
    LC & LT & LW -->|"port_profiles.py<br/>0 diffs vs the library"| E["reqfind/native/data/engine_specs.json<br/>curl/… tls/… wreq/…"]
    RA -->|"apple_lab + port_profiles --ios-apps"| E
    H & E --> ENG(["libreqhello engine"])
```

## `hello/`: captured specs

These are the most faithful profiles. Each one was recorded from a real browser on this project's
machines and is shipped only when reqfind's engine reproduces it with **zero** differing ClientHello
fields and equal JA4, JA3N, peetprint, Akamai HTTP/2 hash and header order on tls.peet.ws (see
[Capturing and refreshing specs](capturing.md)).

| Spec | Browser and build | OS in the User-Agent | Notes |
|---|---|---|---|
| `brave159` | Brave 159 (system install) | Linux | Current. No trust-anchors extension. Brave-style farbled `Accept-Language` in `Browser`. |
| `chromium159` | Chromium 159, Ubuntu snap | Ubuntu Linux | Current. Has trust anchors (0xCA34) and ML-DSA signature algorithms. Has an `http3` block. |
| `chrome156` | Chrome for Testing 156.0.8078.4, via Playwright | Linux | Stale (3 versions behind). |
| `chrome145` | Chrome for Testing 145, via Playwright | Linux | Outdated. The only spec with measured client-hint values. |
| `firefox158` | Firefox 158, Playwright build | Linux | Stale. |
| `firefox156` | Firefox 156, system snap, driven by geckodriver | Ubuntu Linux | Stale. Has an `http3` block. |
| `firefox146` | Firefox 146, Playwright build | Linux | Outdated. |
| `okhttp5` | wreq 0.13.1's OkHttp5 emulation | (app, `okhttp/5.1.0`) | **Not** from a real Android app. Headers follow OkHttp's BridgeInterceptor. Family `app`. |

The "current / stale / outdated" labels come from `reqfind specs` and change as browsers ship new
versions. See [drift](choosing.md#prefer-current-browser-versions).

!!! info "`hello/wreq:<Profile>`"
    `hello/` also accepts a ported wreq profile by name: `hello/wreq:Opera131` is the same as
    `wreq/Opera131` (below).

All `hello/` specs were captured on Linux. There is no Safari, Windows, macOS or Android browser
capture: those need the real device.

## `curl/`: ported from curl_cffi

55 profiles of curl_cffi 0.17.1 (the Python binding of curl-impersonate, built on BoringSSL):
Chrome 99 to 154 (including `chrome151_macos` and `chrome152_macos`), Chrome Android, Edge,
Firefox 133 to 160, Tor 145, and Safari 15.3 to 27.0 on macOS and iOS. Use curl_cffi's names:
`curl/chrome154`, `curl/safari270`, `curl/firefox160`.

The nine curl_cffi aliases resolve to a concrete profile:

| Alias | Resolves to |
|---|---|
| `chrome` | `chrome154` |
| `edge` | `edge101` |
| `firefox` | `firefox160` |
| `safari`, `safari_beta` | `safari270` |
| `safari_ios`, `safari_ios_beta` | `safari270_ios` |
| `chrome_android` | `chrome131_android` |
| `tor` | `tor145` |

Headers: curl_cffi's own measured headers, rebuilt per request kind by reqfind (curl_cffi itself
always sends a navigation).

!!! note "`Cache-Control: max-age=0` on Chrome 152 and newer"
    curl_cffi 0.17's `chrome152`, `chrome152_macos` and `chrome154` end every request with
    `Cache-Control: max-age=0`, which real Chrome only sends on a reload (the captured Chromium
    and Chrome 156–159 specs do not). `curl/` recipes copy curl_cffi as it is; `tls/` identifiers
    that borrow these headers leave it out. For a first-visit Chrome identity prefer
    `hello/chromium159` or `hello/chrome156`. HTTP/1.1: Chrome and Firefox family rules from reqfind's captures,
Safari's order from published real requests.

## `tls/`: ported from tls-client

83 identifiers of tls-client 2.0.0 (Go, uTLS): `chrome_103` to `chrome_152`, `brave_146`, Firefox
102 to 148, Safari desktop and iOS, Opera, `okhttp4_android_7` to `_13`, some app identifiers
(`zalando_*`, `nike_*`, `mms_ios*`, `mesh_*`, `confirmed_*`), and `cloudscraper`. The `_PSK`
variants resume TLS sessions; the plain ones do not.

tls-client ships no headers, so reqfind borrows them from the closest measured curl_cffi profile of
the same family and aligns the User-Agent (and `sec-ch-ua`) with the identifier's version:
`tls/chrome_152` sends `Chrome/152`.

The same `tls/` prefix also reaches the **72 Apple app profiles**: `tls/urlsession_ios_26_5`,
`tls/alamofire_ios_18_5`, `tls/cfnetwork_macos_26_4` and so on. They imitate iPhone and Mac apps,
not Safari. `reqfind.apple_profiles()` lists them; the details are on
[Apple app profiles](apple-apps.md).

## `wreq/`: ported from wreq

139 profiles of wreq 0.13.1 (Rust, BoringSSL): Chrome 100 to 154, Edge, Firefox 109 to 152 and
private/Android variants, Opera 116 to 131, Safari 15.3 to 26.4 on macOS, iOS and iPad, and OkHttp
3.9 to 5. Use wreq's own names in any case: `wreq/Opera131`, `wreq/chrome154`. List them with
`reqfind.engine.names("wreq")`.

A `wreq/` recipe is rewritten to client `hello` with profile `wreq:<Profile>`, so its key prints as
`hello/wreq:Opera131/...`. Headers are wreq's; for OkHttp, OkHttp's own defaults, because wreq
sends a real app's User-Agent.

Discovery does not try wreq profiles. Pin them by name.

## How ported profiles were verified

`tools/port_profiles.py` (dev only) ports every curl_cffi, tls-client and wreq profile:

1. Each profile connects to a local TLS server that records its raw ClientHello and HTTP/2 preface.
   It makes 40 connections per profile, enough to see every value of the random fields (Firefox has
   six GREASE ECH variants).
2. A spec is generated from the recording.
3. reqfind's engine sends that spec to the same server.
4. The profile is written to `engine_specs.json` **only** when 0 ClientHello fields differ and the
   HTTP/2 frames are equal.

So a `curl/chrome146` request from reqfind puts the same bytes on the wire as curl_cffi's
`chrome146`, without curl_cffi installed. One deliberate difference: tls-client's `chrome_133`
offers `h3` in ALPN over TCP; reqfind's port does not.

!!! warning "Ports inherit their library's mistakes"
    The rule is "equal to the library", not "equal to the browser". Measured against real
    browsers, some upstream profiles are wrong, and the ports copy them on purpose:

    - curl_cffi `firefox147`: Chrome-style GREASE ECH lengths and AES-128 only (real Firefox uses
      one fixed length and AES-128 or ChaCha20), and 17 ciphers where Firefox 158 sends 15.
    - tls-client `firefox_147` / `firefox_148`: GREASE ECH with AES-256-GCM (Firefox never offers
      it), missing `ecdsa_sha1`, and 19 ciphers in `firefox_148`.
    - tls-client `chrome_146` sends trust anchors (0xCA34) that Chromium 145 did not.
    - curl_cffi `safari260_ios`: an iOS 26 User-Agent over an older Safari ClientHello (no
      post-quantum key share, with padding).

    For Chrome and Firefox, prefer the `hello/` specs captured from real browsers. Sources:
    `docs/research/clienthello-comparison.md` and `docs/research/firefox-tls-handshakes.md` in the repository.

After upgrading curl_cffi or tls-client in dev, run `python tools/port_profiles.py` again. With
wreq importable too, its profiles are re-ported; otherwise the existing ones are kept.
`python tools/port_profiles.py --ios-apps` rebuilds only the Apple app profiles.

## Which families discovery tries

Discovery (`reqfind find <url>`, or any `Client()` without an access string) tries recipes cheapest
first and stops at the first one that returns real data. The browser-fingerprint part of the order:

```mermaid
flowchart TD
    P["plain clients<br/>requests, niquests, httpx, httpx2"] --> C["your custom handshakes<br/>tls/hs:NAME, curl/hs:NAME"]
    C --> A0["hello/ browser specs<br/>Chrome family first, newest first,<br/>outdated specs left out"]
    A0 --> A["curl/ top profile per family<br/>chrome, safari, firefox, safari_ios,<br/>safari18_0_ios, chrome131, chrome_android"]
    A --> A2["tls/ newest non-PSK per family<br/>chrome, firefox, safari_ios, safari<br/>(okhttp4 replaced by hello/okhttp5)"]
    A2 --> APP["hello/okhttp5 (app specs)"]
    APP --> B["the same with home-page warm-up"]
    B --> CD["full mode only: HTTP/1.1, header modes,<br/>every other curl/ cluster, tls/ _PSK variants"]
    CD --> PX["proxy stages, if a proxy is configured"]
```

Details:

- **`hello/` specs** come first among the browser fingerprints. Specs whose browser is more than six
  major versions behind (`chrome145` and `firefox146` today) are left out, because vendors refuse
  them at the edge. Name one explicitly to use it anyway:
  `Client(hello=["chrome145"])` or an access string. `Client(hello=False)` turns `hello/` off.
- **`curl/`** tries curl_cffi's top picks, resolved to concrete names, one per cluster. In full mode
  every other cluster follows, newest first.
- **`tls/`** tries the newest non-PSK identifier of each family. Because `hello/okhttp5` exists,
  tls-client's `okhttp4_android_*` is skipped. The `_PSK` variants come in full mode.
- **Never tried**: `wreq/` profiles and the Apple app profiles. Pin them by name.

Two recipes that put the same bytes on the wire are tried only once. The complete order, with the
plain clients and proxy stages, is in [How it works](../guide/how-it-works.md).

## When the engine is not available

Every profile above needs `libreqhello`. If it is missing (it is built per OS and architecture), or
if you set `REQFIND_ENGINE=packages`:

| Group | What happens |
|---|---|
| `hello/` | Not available. Discovery skips it; `HelloSession` / `Browser` raise `HelloError`. |
| `curl/` | Runs on the installed curl_cffi package (`pip install "<wheel>[curl]"`), with curl_cffi's own profile list. |
| `tls/` | Runs on the installed tls-client package (`pip install "<wheel>[tls]"`). It cannot pin the IP family (`ip_version`). |
| Apple app profiles | tls-client sends plain Safari for the `urlsession_ios_*` / `alamofire_ios_*` versions it can map; `_local`, `macos` and `cfnetwork` profiles raise an error. |
| `wreq/` | Not available. |

A package is also used when a profile is newer than the bundled specs (a curl_cffi or tls-client
name reqfind does not know). `REQFIND_ENGINE` only recognizes the value `packages`; see
[Environment variables](../reference/environment.md).
