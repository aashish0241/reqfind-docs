# Impersonation profiles

An **impersonation profile** tells reqfind how to look like one specific browser or app on the
wire: which TLS ClientHello to send, how to open the HTTP/2 connection, and which request headers
to send in which order. Anti-bot systems read all of these before they look at your request, so a
profile that matches a real, current browser decides whether you even reach the page. reqfind
ships 345 profile names (plus aliases). Its own `hello/` profiles were recorded from real browsers
byte for byte, and every other profile was ported from another library and checked against it. This
section explains what a profile is, what it contains, where each group comes from, how to pick
one, and how to build or refresh your own.

## Why servers care about your handshake

Before your first header arrives, your client has already said a lot about itself. A browser and a
Python script both open a TCP connection, start TLS, and (usually) speak HTTP/2. But they do each
step differently, and the differences are stable enough to be used as an ID card.

A protection service such as Cloudflare, Akamai, DataDome or Kasada looks at several layers of the
same connection:

```mermaid
flowchart TB
    subgraph L1["1. TLS ClientHello (first packet of TLS)"]
        direction LR
        A1["cipher suites<br/>and their order"] --- A2["extensions<br/>and their values"] --- A3["groups, key shares,<br/>signature algorithms"] --- A4["GREASE, ECH,<br/>padding, ALPN"]
    end
    subgraph L2["2. HTTP/2 connection preface"]
        direction LR
        B1["SETTINGS frame<br/>(ids, values, order)"] --- B2["WINDOW_UPDATE"] --- B3["stream priority"] --- B4["pseudo-header order"]
    end
    subgraph L3["3. HTTP request headers"]
        direction LR
        C1["User-Agent,<br/>sec-ch-ua*"] --- C2["Accept, sec-fetch-*,<br/>priority"] --- C3["header order<br/>and name case"] --- C4["Cookie position"]
    end
    L1 --> F1(["JA3 · JA4 · peetprint"])
    L2 --> F2(["Akamai HTTP/2 fingerprint"])
    L3 --> F3(["header-order checks, JA4H"])
    F1 & F2 & F3 --> V{{"Does every layer agree<br/>with one real, current browser?"}}
```

If the layers tell different stories (a Chrome User-Agent over a Python TLS stack, or a Firefox
ClientHello with Chrome's HTTP/2 settings), the request is easy to flag.

### The fingerprints in plain words

You will meet these names throughout the docs and in tools such as
[tls.peet.ws](https://tls.peet.ws/api/all):

| Name | Built from | What to know |
|---|---|---|
| **JA3** | The TLS version, cipher list, extension list, elliptic curves and point formats of the ClientHello, as decimal numbers, then hashed with MD5 | The oldest TLS fingerprint. Chrome shuffles its extension order on every connection, so Chrome's JA3 hash changes every time. It cannot see values such as signature algorithms or key shares. |
| **JA3N** | JA3 with the extension list sorted | Stable for Chrome, because the shuffle no longer matters. |
| **JA4** | A readable prefix plus two hashes, for example `t13d1517h2_8daaf6152771_cb7bf5808d99` | `t13` = TCP and TLS 1.3, `d` = a domain name in SNI, `15` ciphers, `17` extensions, `h2` = first ALPN value. Then a hash of the sorted ciphers and a hash of the sorted extensions plus signature algorithms. GREASE values are ignored. This is the industry standard today; Cloudflare, AWS, Akamai and others use it. |
| **peetprint** | tls.peet.ws's own TLS fingerprint | Covers more fields than JA3, such as supported versions, ALPN, groups, signature algorithms and certificate compression. |
| **Akamai HTTP/2 fingerprint** | `SETTINGS|WINDOW_UPDATE|PRIORITY|PSEUDO_HEADER_ORDER` | For Chrome: `1:65536;2:0;4:6291456;6:262144|15663105|0|m,a,s,p`. `m,a,s,p` means the pseudo-headers go `:method :authority :scheme :path`. Firefox sends `m,p,a,s`, Safari `m,s,a,p`. |
| **Header order** | The names of the request headers, in the order they are sent | Every browser has its own order, and it changes with the kind of request (page load, `fetch()`, script, image). |

!!! info "GREASE"
    *GREASE* values are random placeholder numbers that Chrome and Safari put into cipher lists,
    extension lists and other fields to keep servers tolerant of unknown values. They are random
    per connection, so fingerprints skip them. A profile only has to put them in the right
    *places*; reqfind does that.

!!! warning "A good handshake is necessary, not sufficient"
    A perfect fingerprint gets you *eligible*: it stops the edge from refusing you at the first
    request. It does not run JavaScript, solve a challenge, or clean a banned IP. See
    [Blocks and challenges](../guide/challenges.md) and [Choosing a profile](choosing.md).

## How reqfind uses profiles

A profile is one part of a **recipe**. The recipe key `hello/chromium159/auto/default/none/direct`
means: client `hello` (reqfind's own engine), profile `chromium159`, automatic HTTP version, default
headers, no warm-up, no proxy. See [How it works](../guide/how-it-works.md) for the other parts.

```mermaid
flowchart LR
    subgraph Dev["Dev: find"]
        D1["reqfind find URL"] --> D2["try families<br/>cheapest first"] --> D3["first profile that<br/>gets real data wins"]
    end
    subgraph Prod["Prod: pin"]
        P1["access string<br/>hello/chromium159/... plus expect, ok, delay"] --> P2["Client.from_access()"] --> P3["every request uses<br/>that one profile"]
    end
    D3 -->|"prints"| P1
```

- **Discovery** (`reqfind find <url>`, or a plain `Client()`) tries one profile per family and
  stops at the first one that returns real data. It tries the captured `hello/` browsers first,
  then the top `curl/` profile of each family, then the top `tls/` identifiers, and so on. See
  [Profile families](families.md#which-families-discovery-tries) for the exact order.
- **Production** pins one profile in an [access string](../guide/access-strings.md). No more
  probing: the same identity on every request, which is also what protection systems expect from
  a real visitor.

All profiles run on reqfind's own TLS/HTTP/2 engine, `libreqhello`. You do not need curl_cffi or
tls-client installed. See [Engine](../engine/index.md).

## In this section

| Page | Read it when |
|---|---|
| [What a profile contains](anatomy.md) | You want to know every layer a profile controls, with real values. |
| [Profile families](families.md) | You want to know where `hello/`, `curl/`, `tls/`, `wreq/` and the Apple profiles come from and how they were verified. |
| [Profile catalog](catalog.md) | You need the full list of names with their TLS and HTTP/2 summary (generated). |
| [Choosing a profile](choosing.md) | You need to decide which profile to pin. |
| [Custom handshakes](custom-handshakes.md) | You have a JA3 and an Akamai string, or a tls.peet.ws capture, and want to send exactly that. |
| [Apple app profiles](../apple-networking.md) | You are imitating an iPhone or Mac app (URLSession, Alamofire, CFNetwork). |
| [Spec format](spec-format.md) | You want to read or write a profile's JSON. |
| [Capturing and refreshing specs](capturing.md) | You maintain reqfind and need to add a new browser version. |

## How reqfind compares with other libraries

??? abstract "Other libraries model profiles differently"
    Most scraping clients bundle the same three layers (TLS, HTTP/2, headers) into one profile
    object. They differ in how the profile is written down, how it was obtained, and how fresh it
    is. Summary of the [handshake research report](../research/handshake-profiles/report.md):

    | Library | How a profile is represented | Custom profiles | Notes |
    |---|---|---|---|
    | **curl_cffi** (curl-impersonate) | Presets compiled into patched BoringSSL, plus `ja3=`, `akamai=`, `extra_fp=` and a `Fingerprint` class | JA3 + Akamai strings + extras | A JA3 only replaces ciphers, extension order and curves; everything else comes from the base preset. GREASE ECH lengths are hard-coded in BoringSSL, so Firefox's are wrong. |
    | **tls-client** (Go, uTLS) | Go `ClientProfile` objects, identifiers such as `chrome_146` | JA3 + options | Its Firefox profiles offer ciphers and GREASE ECH values real Firefox does not. |
    | **wreq / rnet** (Rust, BoringSSL) | An `Emulation` enum with typed TLS and HTTP/2 options | No fingerprint strings, by design | Firefox's GREASE ECH is also BoringSSL's. |
    | **primp** (Rust) | Rust enum on a forked rustls | None documented | reqfind measured a malformed ALPS value in its Chrome profiles. |
    | **surf** (Go) | Whole-browser emulation: headers, client hints, HPACK, ECH and QUIC policies per browser | HelloSpec / HelloID | One profile per platform. |
    | **reqfind** | **Captured JSON specs** run by its own uTLS-based engine | From a real-browser capture, or JA3 + Akamai | `hello/` specs are recorded from real browsers and shipped only at zero differences. Ported profiles reproduce their source library exactly. HTTP/3 is captured but not sent yet. |

    The key difference: other libraries ship profiles that someone *believed* match a browser.
    reqfind *records* the browser and treats the spec as data, so a new browser version is a new
    capture, not new code. See [Capturing and refreshing specs](capturing.md).
