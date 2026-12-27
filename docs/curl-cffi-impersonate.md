# How curl_cffi impersonation works (and how reqfind uses it)

Measured 2026-12-11 with curl_cffi 0.16.0 against the TLS echo services `tls.peet.ws/api/all`
and `tls.browserleaks.com/json`. Script used: a plain `cr.get(echo, impersonate=p)` per profile.

## 1. What `impersonate=` changes

`curl_cffi` wraps **curl-impersonate** (libcurl built on BoringSSL with browser patches).
One `impersonate="<profile>"` value sets three layers at once:

| Layer | What changes | How sites see it |
|---|---|---|
| **TLS ClientHello** | cipher list, extension list/order, supported groups, key shares, signature algorithms, GREASE, ALPS, cert compression | JA3 / JA4 |
| **HTTP/2 connection** | SETTINGS frame, WINDOW_UPDATE, pseudo-header order (`:method :authority :scheme :path`), stream priority | Akamai HTTP/2 fingerprint |
| **Default headers** | User-Agent, `sec-ch-ua*`, `accept`, `sec-fetch-*`, `accept-language`, `priority`, and their **order** | header order / values |

Without `impersonate`, curl_cffi is plain libcurl: an obviously non-browser ClientHello
(measured JA4 `t13d2712h2_b4f9224df7c1_...`, 27 ciphers) and no browser headers.

Aliases follow the installed version (`REAL_TARGET_MAP`): `chrome -> chrome146`,
`firefox -> firefox147`, `safari -> safari2601`, `safari_ios -> safari260_ios`,
`chrome_android -> chrome131_android`, `edge -> edge101`, `tor -> tor145`.

## 2. Measured: what each family really sends

| Profile | JA4 | Akamai HTTP/2 | Pseudo-header order | First headers |
|---|---|---|---|---|
| chrome146 | `t13d1516h2_8daaf6152771_d8a2da3f94cd` | `1:65536;2:0;4:6291456;6:262144\|15663105\|0\|m,a,s,p` | m,a,s,p | sec-ch-ua, sec-ch-ua-mobile, sec-ch-ua-platform, upgrade-insecure-requests, user-agent |
| chrome131 / chrome120 | `t13d1516h2_8daaf6152771_02713d6af862` | same as above | m,a,s,p | same as above |
| chrome99 / edge101 | `t13d1516h2_8daaf6152771_e5627efa2ab1` | `1:65536;3:1000;4:6291456;6:262144\|...` | m,a,s,p | same, no `priority`, no zstd |
| chrome131_android | `t13d1517h2_..._b1ff8ab2d16f` (one extension more) | same as chrome | m,a,s,p | `sec-ch-ua-platform: "Android"`, Mobile UA |
| firefox147 / firefox135 | `t13d1717h2_5b57614c22b0_3cbfd9057e0d` | `1:65536;2:0;4:131072;5:16384\|12517377\|0\|m,p,a,s` | m,p,a,s | user-agent, accept, accept-language, ... `te: trailers` |
| tor145 | `t13d1513h2_8daaf6152771_748f4c70de1c` | Firefox's | m,p,a,s | Firefox 128 UA, plus `sec-gpc: 1` |
| safari2601 | `t13d2013h2_a09f3c656075_7f0f34a4126d` | `2:0;3:100;4:2097152;9:1\|10420225\|0\|m,s,a,p` | m,s,a,p | **sec-fetch-dest first**, then user-agent |
| safari18_0 | `t13d2014h2_..._e42f34c56612` | adds `8:1` | m,s,a,p | same as Safari |
| safari260_ios | `t13d2015h2_..._c258b721e490` | Safari's | m,s,a,p | iPhone UA |

What the table shows:

- **Families differ at every layer.** Chrome, Firefox and Safari have different cipher sets
  (`8daaf...` / `5b576...` / `a09f3...`), different HTTP/2 SETTINGS and window sizes, and a
  different pseudo-header order (`m,a,s,p` / `m,p,a,s` / `m,s,a,p`).
- **Many versions look the same.** chrome120, chrome131 and chrome124 share one JA4 and one
  HTTP/2 fingerprint. Apart from the UA, the bytes are the same. reqfind's `profiles.json`
  measures this and groups such profiles into a **cluster**: 43 profiles make 18 clusters,
  and discovery tries each cluster only once.
- **Chrome's JA3 is not stable.** Each Chrome connection got a different `ja3_hash` because
  Chrome (and curl_cffi's Chrome profiles) shuffle the TLS extension order. JA4 sorts the
  extensions, so it stays the same. Compare JA4, not JA3.
- The OS in the UA (`macOS` / `Windows`) is fixed per profile. curl_cffi has no OS option.

## 3. How reqfind drives curl_cffi

The code is in `reqfind/strategies.py` (`Sender._session`, `Sender._curl`), `reqfind/headers.py`,
`reqfind/profiles.py`, `reqfind/fingerprint.py` and `reqfind/handshakes.py`.

1. **Recipe.** A recipe such as `curl/chrome146/auto/default/home/direct` means: client `curl`
   (curl_cffi), profile `chrome146`, HTTP version, header mode, warm-up and proxy.
2. **Session per (host, recipe, proxy).**
   `cr.Session(impersonate=profile, http_version=..., proxies=..., allow_redirects=True)`.
   The TLS and HTTP/2 layers stay the profile's, and the cookie jar persists. Warm-up
   (a home-page GET) runs on the same session.
3. **Headers are rebuilt, then sent with `default_headers=False`.** curl_cffi's built-in
   headers always describe a top-level navigation with no Referer. If headers are passed
   on top of them, curl_cffi keeps its order and appends the new ones at the end, which is
   wrong for a real browser. `headers.build()` takes the measured header list of the profile
   (`profiles.json`) and produces the browser's real order for each request type:
   - navigation with Referer: `sec-fetch-site: same-origin`, Referer at the browser's spot;
   - API call (POST, JSON body or JSON accept): `accept */*`, `sec-fetch-mode: cors`,
     `sec-fetch-dest: empty`, `origin`, `priority: u=1, i` in Chrome's real fetch order;
   - `platform="linux"` (the default) changes the UA OS to Linux and updates `sec-ch-ua-platform` to match.

   Example: Chrome 146 POST with a JSON body, as sent by reqfind:
   ```
   sec-ch-ua-platform, user-agent, sec-ch-ua, content-type, sec-ch-ua-mobile, accept(*/*),
   origin, sec-fetch-site(same-origin), sec-fetch-mode(cors), sec-fetch-dest(empty),
   referer, accept-encoding, accept-language, priority(u=1, i)
   ```
4. **Custom handshakes** (`hs:<name>`) pass `impersonate=<base>, ja3=..., akamai=...,
   extra_fp=...` to the session. curl_cffi keeps any field the JA3/Akamai strings do not
   cover from the base profile, so the base must be the same browser family
   (see `docs/tls-handshakes-firefox.md`).
5. **Discovery order** (`fingerprint.candidates`): the newest profile of each family first
   (`chrome146, safari2601, firefox147, safari260_ios, safari18_0_ios, chrome131`), then
   with warm-up, then HTTP/1.1 and header modes, then every other cluster. That is 60 curl
   recipes in full mode and 18 in `--quick`.
6. **After a curl_cffi upgrade** run `python tools/measure_profiles.py` to re-measure
   `profiles.json`.

## 4. What a fingerprint can and cannot do: G2, 2026-12-11

`https://www.g2.com/products/hubspot-marketing-hub/` returned 403 for **all 15 profiles**
tested (Chrome, Edge, Firefox, Tor, Safari desktop and iOS, Android). The page body was the
same for every profile.

- G2 is now behind **DataDome** (`x-datadome: protected`, `captcha-delivery.com`) inside
  Cloudflare. Earlier notes describe a Cloudflare managed challenge; that has changed.
- The `dd={...}` object on the block page tells why:
  - `'rt':'i'`: an **interstitial device check**. It runs `ct.captcha-delivery.com/i.js`,
    which collects a JavaScript and browser fingerprint and sends it to DataDome to get a
    valid `datadome` cookie. No TLS or HTTP/2 setting can produce that cookie.
  - `'t':'bv'`: **blocked visitor**. The IP is banned, and no captcha or check is offered.
- Our **IPv6** address was `bv` from the first request. Even the reviews RSS feed was
  blocked over IPv6. Over **IPv4** the RSS feed returned 200 and the product page got the
  `i` interstitial. After about 20 probe requests most profiles were moved to `bv` on IPv4
  as well. **Probing raises the DataDome score**, so stop early.

Conclusion: a better handshake cannot turn this page into a 200. Options that can work:

1. **A real browser passes the interstitial once.** Camoufox or Patchright, on the same IP
   that will be used later. Then reuse its `datadome` cookie in curl_cffi with the matching
   family profile and UA. DataDome binds the cookie to the IP and UA, and it expires.
2. **A residential or mobile proxy** with a clean reputation, combined with option 1.
3. **For reviews, the RSS feed** (`/products/<slug>/reviews.rss`, see
   `research-capterra-g2.md`). It works over IPv4 while the IP is not banned. It does not
   provide product-page data.
4. **Force IPv4** when the IPv6 /64 is banned: `Client(ip_version="v4")`, `reqfind --ip 4`,
   or `reqfind find --ip 4` (the access string then carries `ipv=v4`). In plain curl_cffi
   this is `curl_options={CurlOpt.IPRESOLVE: 1}`.

## 5. How reqfind reports it now

| G2 response | `challenge` | reqfind behaviour |
|---|---|---|
| `dd={'rt':'i' ...}` or `'rt':'c'` (device check / captcha) | `datadome` | browser-only: no JS sandbox; early stop after 8 browser fingerprints |
| `dd={... 't':'bv' ...}` (blocked visitor) | `datadome-ban` | IP block: direct recipes stop after **one** request; the note suggests a proxy or the other IP family |

Before this fix, the G2 page was reported as `cloudflare-challenge`, and a ban never
stopped discovery early.

Check run on 2026-12-11, one request per route:

| Route | `reviews.rss` | product page |
|---|---|---|
| default | 200 | 403 `datadome-ban` |
| `ip_version="v4"` | 200 | 403 `datadome` |

## 6. Fingerprint matrix through a residential proxy (G2, 2026-12-11)

Each request went out on a fresh IP from the rotating residential proxy `RE_PROXY_URL_2`
(AU/GB consumer ISPs), so IP reputation does not drive the comparison. Target:
`/products/hubspot-marketing-hub/`.

| Fingerprint | DataDome verdict | Meaning |
|---|---|---|
| curl `chrome146` (linux / windows / own OS; 6 of 6 IPs), `chrome120`, `safari260_ios`, `safari18_0_ios`, `tor145`, `firefox147`; tls-client `chrome_152`, `chrome_146`, `firefox_148`, `safari_ios_26_0` | `rt=i` (device check) | not flagged: the best result an HTTP client can get |
| curl `safari2601` (6 of 6 IPs), `chrome131`, `chrome124`, `chrome99`, `edge101`, `chrome131_android`, `chrome146` over HTTP/1.1 | `rt=c` + `t=bv` | flagged fingerprint: captcha and ban, even on a clean IP |
| tls-client `okhttp4_android_13` | `rt=c` | app fingerprint on a website |

No fingerprint got a 200. `rt=i` means DataDome sends its JavaScript device check
(`i.js`) to every client it does not already trust. A real browser has to run that
script; no TLS, HTTP/2 or header setting can replace it.

The fingerprint still matters for the next step. After a real browser earns the
`datadome` cookie, replay it only with a fingerprint from the `rt=i` group, of the same
browser family as that browser, and on the same IP: a Camoufox (Firefox) cookie with
curl `firefox147` or tls-client `firefox_148`; a Chrome cookie with curl `chrome146`.
Replaying it with a flagged fingerprint (for example `safari2601`) is refused at once.
