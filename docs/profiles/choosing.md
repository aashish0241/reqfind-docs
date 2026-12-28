# Choosing a profile

The short answer: let discovery choose, then pin what it found. `reqfind find <url>` tries one
profile per family against the real site and prints an access string with the first one that
worked; production then uses that one profile for every request. This page explains what to do
when you choose by hand: which group to prefer, how to keep the rest of your request consistent
with the profile, why you should stick to one profile per session, and what past measurements say
about specific sites.

## Start with discovery

```bash
reqfind find https://www.example.com/products/ --expect "Add to cart" --confirm 3
```

```python
import reqfind
from reqfind.finder import find

access, report = find("https://www.example.com/products/", expect="Add to cart", confirm=3)
x = reqfind.Client.from_access(str(access))      # production: one pinned profile
```

Discovery measures what the site actually accepts today, from your IP. That beats any rule of thumb
on this page. See [Dev: find, Prod: pin](../guide/access-strings.md).

!!! warning "Discovery itself is visible"
    Every rejected attempt tells the detector something about your IP. On strongly protected sites
    (DataDome on G2, for example), about 20 probes moved most profiles from a device check to a
    ban. Run discovery once, early, ideally from the IP you will use, and do not loop it.

## Decision table

| Your situation | Start with | Why |
|---|---|---|
| A website, no special knowledge | Discovery, or `hello/chromium159` / `hello/brave159` | Current Chrome-family specs, byte-identical to the real browsers |
| A website behind Akamai Bot Manager | `hello/brave159`, `hello/chromium159` | On ufcstore.com only these passed the edge; older specs got 403 at the first request. In the [500-site test](../research/sites-500-test.md) `hello/brave159` won 8 of reqfind's 18 Akamai sites |
| A Cloudflare site that challenges Firefox | `curl/safari2601`, `curl/safari270` | On Capterra, byte-identical Firefox got the JS challenge 3/3; Safari 26 desktop passed |
| A website behind DataDome | `curl/safari270` | It opened Saks Fifth Avenue and Petco, where curl_cffi and tls-client got DataDome's 403 ([blocked-sites test](../research/blocked-sites-test.md)) |
| You need a Firefox identity | `hello/firefox158` (newest captured) | Real Firefox bytes, including GREASE ECH; stock library Firefox profiles are wrong in several fields |
| You need a Safari identity | `curl/safari270` (macOS, the `safari` alias) or `curl/safari2601` | No real Safari capture exists here; `curl/safari2601` and `tls/safari_ios_26_0` agree on Safari 26's ClientHello |
| An Android app's API | `hello/okhttp5` with the app's own User-Agent | OkHttp's TLS and headers (from wreq's emulation) |
| An iPhone or Mac app's API | `tls/urlsession_ios_26_5` or `tls/alamofire_ios_26_5` with the app's own User-Agent | Measured on a real iPhone; see [Apple app profiles](apple-apps.md) |
| You have a capture of the exact client | A [custom handshake](custom-handshakes.md) from `Handshake.from_echo` | Pins every field of that capture |
| You need an old browser version on purpose | `curl/` or `wreq/` by name | Large version ranges; ported byte for byte from the libraries |

!!! tip "What 500 real sites showed (2026-12-28)"
    In the [500-site test](../research/sites-500-test.md) reqfind opened 392 sites, and **plain
    `requests` won 332 of them**: many sites let ordinary HTTP clients through and challenge
    anything that looks like a browser but cannot run its checks. So do not skip the plain
    clients (discovery tries them first). Among browser fingerprints, the captured
    `hello/brave159` was the strongest (32 sites, 8 of them behind Akamai), then
    `hello/chromium159` (8) and `curl/safari270` (3, on DataDome and Cloudflare). Library
    defaults lag: tls-client's default `chrome_120` opened 10 of 125 Cloudflare sites, so always
    pass a current identifier when you use tls-client directly.

## `hello/` vs `curl/` vs `tls/`

=== "hello/ (captured)"

    Prefer these for Chrome and Firefox. They are recorded from the real browser and match it on
    every ClientHello field, HTTP/2 frame and header, including details the libraries get wrong
    (Firefox's GREASE ECH, Chromium 159's trust anchors and ML-DSA signature algorithms). They also
    carry the browser's own HTTP/1.1 template and, for `chrome145`, measured client hints.
    `hello/brave159` was the browser fingerprint that won most often in the
    [500-site test](../research/sites-500-test.md#methods-reqfind-used).

    Limits: only Linux desktop browsers, a handful of versions, no Safari.

=== "curl/ (curl_cffi port)"

    The widest proven track record: in the 2026-12-24 blockage report `curl/chrome146` won 83 of
    102 solved hosts. The bundled data is curl_cffi 0.17.1 (Chrome up to 154, Safari 27.0,
    Firefox 160). It covers Safari (desktop and iOS), Chrome Android, Edge and Tor, which
    `hello/` does not. It copies curl_cffi exactly, mistakes included (see
    [Profile families](families.md#how-ported-profiles-were-verified)).

=== "tls/ (tls-client port)"

    A second, distinct set of ClientHellos (tls-client's Go uTLS profiles). Useful as a different
    fingerprint when curl's are flagged, and for newer Chrome versions (`chrome_150`, `chrome_152`)
    and app identifiers. Its Firefox profiles differ from real Firefox in ciphers and GREASE ECH.
    The `_PSK` variants are the ones that resume TLS sessions. tls-client's own default,
    `chrome_120`, is too old for hard sites ([blocked-sites test](../research/blocked-sites-test.md)).

=== "wreq/ (wreq port)"

    The largest version range (Chrome up to 154, Firefox up to 152, Opera, Safari 26.x, OkHttp 3 to
    5). Not tried by discovery; pin by name when you need a specific version.

## Keep the identity consistent

A profile is one browser on one OS. Everything else you send must agree with it.

**Do not hand-edit the version.** A Chrome 159 ClientHello with a `Chrome/160` User-Agent is a
contradiction detectors look for. Get a new capture instead.

**Match the OS.** The `hello/` specs were captured on Linux, and reqfind claims Linux in desktop
User-Agents by default (`platform="linux"`), because the server can also see your machine's TCP/IP
stack (TTL, window size, TCP options), and that is Linux for a Linux scraper. You can change the
claimed OS for desktop Chrome, Edge and Firefox profiles:

```python
import reqfind
from reqfind.native import Browser

reqfind.Client(platform="windows")                # Client: rewrite desktop UAs to Windows
Browser("chromium159", platform="macos")          # one tab, User-Agent claims macOS
```

Safari, iOS and Android User-Agents are never rewritten: they exist only on their own OS. A claim
that does not match the machine (or proxy) that opens the TCP connection is a warning, not an
error, because a proxy changes what the server sees.

**Check a spec before you use it.** `reqfind specs` checks every shipped spec for drift and
contradictions:

```text
$ reqfind specs
brave159     chrome   ok        browser 159 vs ~159 (cadence)
chrome145    chrome   outdated  browser 145 vs ~159 (cadence)  accept-ch
    warn  drift          spec chrome145 is browser 145, current is about 159 (outdated): re-capture it
chromium159  chrome   ok        browser 159 vs ~159 (cadence)
firefox158   firefox  stale     browser 158 vs ~162 (cadence)
...
okhttp5      app      -         browser unknown
```

`--platform windows` checks the OS you intend to claim, `--online` asks Chrome's and Mozilla's
release APIs instead of estimating, `--json` prints machine-readable output. The command exits 1
when a spec is outdated or has a consistency error. The checks:

| Code | Level | Meaning |
|---|---|---|
| `ua-family` | error | The User-Agent names another browser than the ClientHello is |
| `ua-version` | error | The User-Agent's major version differs from the captured browser's |
| `hints-on-non-chromium` | error | `sec-ch-ua*` headers on Firefox or Safari |
| `hints-version`, `hints-platform`, `hints-mobile`, `hints-full-version` | error | `sec-ch-ua*` values disagree with the User-Agent |
| `tcp-os` | warn | The claimed OS differs from the machine's TCP/IP stack |
| `http1` | warn | HTTP/1.1 forced on Chrome or Firefox, which use HTTP/2 when offered |
| `drift` | warn | The spec is stale or outdated |

`Browser` runs the same checks when a tab opens (`b.issues`; `strict=True` raises
`ConsistencyError`). In code: `reqfind.native.consistency.check(spec, headers, platform=...)`.

## One profile per session and IP

Real visitors do not change browsers between page loads. Detectors notice when one IP or one cookie
jar shows a series of different fingerprints, and anti-bot cookies (`cf_clearance`, `datadome`,
`_abck`) are bound to the identity that earned them.

- In production, pin **one** profile in the access string. Fallbacks (`fb=`) are tried only when
  the primary fails, not rotated.
- reqfind keeps sessions and cookies per (host, recipe, proxy), so a cookie earned by one profile is
  never sent with another.
- If you hand cookies over from a real browser (`Browser.from_playwright`), use the spec of the same
  browser family and version that earned them. A cookie replayed under a flagged fingerprint was
  refused at once on G2.
- Do not rotate profiles to "look random". Uncommon or library-only fingerprints have a worse
  reputation than a current browser's.

## Prefer current browser versions

Browsers ship a major version every three to four weeks, and vendors refuse old ones. On
ufcstore.com (Akamai, 2026-12-22) `chrome145`, `firefox146` and `firefox156` got 403 at the first
request, while `brave159` and `chromium159` passed to the challenge.

reqfind estimates each spec's age (`reqfind.native.drift`):

| Status | Lag behind the current release | Effect |
|---|---|---|
| `ok` | 0-2 major versions | Used normally |
| `stale` | 3-6 | Used, with a `drift` warning |
| `outdated` | more than 6 | Left out of discovery's default order; still usable by name |

At the time of writing the current releases are about Chrome 159 and Firefox 162, so `brave159` and
`chromium159` are current, `chrome156`, `firefox156` and `firefox158` are stale, and `chrome145` and
`firefox146` are outdated. Safari and app specs have no estimate. Run `reqfind specs` for today's
status; new specs arrive with new reqfind versions ([Capturing and refreshing specs](capturing.md)).

## Mobile and app targets

APIs used by apps often expect app traffic, not a browser:

- **Android**: `hello/okhttp5`. Pass the target app's own User-Agent; the default is
  `okhttp/5.1.0`. Its handshake comes from wreq's OkHttp5 emulation, not from a real app.
  tls-client's `okhttp4_android_*` identifiers are also available as `tls/...`.
- **iPhone / Mac**: `tls/urlsession_ios_<version>`, `tls/alamofire_ios_<version>`,
  `tls/cfnetwork_*`. Pass the app's own User-Agent; the default is a placeholder (`App/1 ...`).
  Discovery never tries these. See [Apple app profiles](apple-apps.md).
- An app fingerprint on a website looks odd: tls-client `okhttp4_android_13` got DataDome's captcha
  on G2 where browser profiles got the softer device check.

## What past measurements showed

These are snapshots from the project's notes. Sites change; re-measure with `reqfind find`.

| Site (date) | Protection | Result |
|---|---|---|
| ufcstore.com (2026-12-22) | Akamai Bot Manager | Gate 1 (edge): `brave159`, `chromium159` pass; `chrome145`, `firefox146`, `firefox156` get 403. HTML pages then need a real browser for the behavioural challenge. The `/api/data/v1/team` JSON API answered 50/50 on `brave159` and `chromium159` without a browser. |
| Capterra reviews (2026-12) | Cloudflare | `curl/safari2601` passed (3/3); `tls/safari_ios_26_0` passed 2/3. Byte-identical Firefox (`curl/hs:cap`), `tls/hs:cap` and `curl/firefox147` got the JS challenge 3/3. `curl/safari260_ios` (older ClientHello under an iOS 26 UA) failed 0/4. |
| G2 (2026-12-11) | DataDome inside Cloudflare | No profile got a 200: a real browser has to run DataDome's device check. `curl/chrome146` and others got the softer `rt=i` check; `curl/safari2601`, `chrome131`, `chrome124`, `chrome99`, `edge101` were flagged (`rt=c` / ban). |

The lesson from all three: handshake quality decides *eligibility* at the edge, and the browser
family matters on some sites. Past that point, JavaScript challenges and IP reputation decide.
See [Blocks and challenges](../guide/challenges.md).
