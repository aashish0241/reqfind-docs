# Apple app profiles

This page is for you if you want reqfind to look like an iPhone or Mac app talking to its API. It
explains how such an app looks on the wire, which reqfind profiles reproduce it, and what each
claim is based on. Apple apps make their requests through one of three system APIs: **URLSession**
(the standard one), **Alamofire** (a popular library built on URLSession) and **CFNetwork**'s older
`CFHTTPStream` API (deprecated).

!!! tip "Choose Apple profiles by name"
    Discovery (`reqfind find`) never tries Apple profiles. Pick one yourself, and always send your
    app's own User-Agent: the default User-Agent is only a placeholder (`App/1 ...`).

## Quick start

```python
import reqfind
from reqfind import Client

reqfind.apple_profiles()                       # every Apple profile name (72)

x = Client.from_access("tls/urlsession_ios_26_5")
ua = {"User-Agent": "Shop/5 CFNetwork/3860.600.12 Darwin/25.5.0"}   # your app's own
r = x.get("https://api.example.com/items", headers=ua)
r = x.post("https://api.example.com/items", json={"name": "a"}, headers=ua)
```

A URLSession task that uses a delegate sends the header `priority: u=3, i`. A task with a
completion handler sends `u=3`, which is the default. To imitate a delegate-based task, set the
header yourself:

```python
r = x.get("https://api.example.com/items", headers={**ua, "priority": "u=3, i"})
```

On the command line:

```bash
reqfind check tls/alamofire_ios_26_5 <url>
```

## Which profile to use

All Apple profiles belong to the `tls` client, so their access strings start with `tls/`.

| Profile | Reproduces | ClientHello |
|---|---|---|
| `urlsession_ios_26_5`, `alamofire_ios_26_5` | iOS 26.5 app | 13 ciphers |
| `urlsession_macos_26_4`, `alamofire_macos_26_4` | macOS 26.4 app | 13 ciphers |
| the same four names + `_local` | the same apps, local hosts | 20 ciphers |
| `cfnetwork_ios_26_5`, `cfnetwork_macos_26_4` | the deprecated `CFHTTPStream` API | TLS 1.2, 22 ciphers |
| the other `urlsession_ios_*`, `alamofire_ios_*` | 31 more iOS versions | 13 ciphers |

- The plain 13-cipher names are for public hosts.
- The `_local` names are for an app connecting to `localhost` or a `*.local` name. Why there are
  two variants is explained under [Open question: 13 or 20 ciphers](#open-question-13-or-20-ciphers).
- The 31 older iOS versions come from published captures, not from our own measurements.

!!! note "Per-request behaviour only on measured profiles"
    Only the profiles in the first four rows change their header order per request (see
    [What the profiles reproduce](#what-the-profiles-reproduce)). The other iOS versions keep one
    fixed header order, because we have no measurements of those versions.

## What was measured

The profiles are based on a test app (Swift, Alamofire 5.12.2) talking to our own HTTPS server,
captured on **2026-12-24**. The captures live in the research folder, not in this repository;
`tests/data/apple_native.json` holds the part the tests need.

| Part | iPhone 11, iOS 26.5 | Simulator, iOS 26.5 | macOS 26.4.1 |
|---|---|---|---|
| URLSession: ClientHello, HTTP/2, headers, cookies, redirects | yes | yes | yes |
| Alamofire: the same | yes | yes | yes |
| CFHTTPStream: ClientHello | yes | yes | yes |
| CFHTTPStream: headers, redirects, cookies | **no** | yes | yes |

- On the iPhone, CFHTTPStream refused the test certificate, so only its ClientHello was captured.
- The iPhone captures really come from a physical device: they reached the server over Wi-Fi from
  another address, while the others came over loopback.
- For URLSession and Alamofire, all three systems sent the same header orders and had the same
  outcomes.

## What the profiles reproduce

Everything below was seen in the captures and is reproduced by the profiles.

**HTTP/2**

- SETTINGS `2:0;4:2097152;3:100;9:1`; on macOS `4:4194304`.
- WINDOW_UPDATE 10485760.
- Pseudo-header order `:method :scheme :path :authority`.
- No PRIORITY frames.

**Header order** depends on the request. GET, GET after a redirected POST, and POST each have
their own order, with or without cookies, and HTTP/1.1 differs from HTTP/2. All orders are in
`ORDERS` in `reqfind/native/apple.py`.

**HTTP/1.1**

- No `Priority` header.
- `Connection: keep-alive` is sent. This holds even for the very first request, when only the TLS
  handshake shows that the server picked HTTP/1.1.

**Redirects**

- 301, 302 and 303 turn a POST into a GET.
- 307 and 308 send the POST again.
- After 20 redirects the client gives up.

**CFHTTPStream** behaves quite differently:

- HTTP/1.1 only, no ALPN, empty session ID.
- Headers `Host, Connection, User-Agent`; a POST adds `Content-Type, Content-Length`.
- No stored cookies.
- A POST is sent again after *every* redirect status.
- It gives up after 19 redirects.

## Open question: 13 or 20 ciphers

Our own captures show **20 ciphers** for URLSession and Alamofire. Published captures of real iOS 26
apps show **13**.

- **Likely reason:** App Transport Security (ATS), Apple's policy for app connections, treats local
  host names differently. Our test server only had local names (`localhost`, `minimac.local`).
- **Not proven:** we have not confirmed this, and we did not check the published captures
  ourselves.
- **What reqfind does:** it ships both. The plain names use 13 ciphers; the `_local` names use the
  20 we measured.
- **How to settle it:** capture the test app against a server with a public DNS name.

## Limits

**Coverage**

- One iPhone, one iOS version, one macOS version, language `en-US` only.
- Not measured: methods other than GET and POST, uploads and streamed bodies, caching and
  conditional requests, HTTP authentication, proxies, background sessions, TLS resumption, HTTP/3.
- Other methods use the POST order, and headers that were not in the captures go last, in your
  order. Both are our choice, not measured behaviour.

**Differences from a real app**

- HTTP/3: URLSession can use it, reqfind cannot.
- reqfind decodes every response and reuses connections. `CFHTTPStream` returned bodies undecoded
  and opened a connection per request.
- Certificates are verified as for every profile. An app's certificate pinning is not part of this.

**Engine requirements**

- The profiles need reqfind's own engine, version `reqhello/4` or newer.
- With `REQFIND_ENGINE=packages`, tls-client sends plain Safari for the `urlsession_ios_*` and
  `alamofire_ios_*` versions it can map. The `_local`, `macos` and `cfnetwork` profiles raise an
  error instead.

!!! warning "Three copies of the rules"
    The rules in `reqfind/native/apple.py` are duplicated in Rust (`bindings/rust/src/apple.rs`)
    and Go (`native-src/hello/client.go`). Change all three together;
    `tests/test_shared_libraries.py` runs the lab check on both.

## Where the code lives

- `reqfind/native/apple.py`: headers and redirects.
- `reqfind/handshakes.py`: `APPLE_MEASURED`.
- `tools/port_profiles.py`: ClientHello and HTTP/2 frames.

## Check and refresh (developers)

These commands compare the profiles with the captures and regenerate the data derived from them.

```bash
python tools/apple_lab.py check        # all measured profiles against the lab server and the captures
python tools/so_lab.py bindings/rust-so/dist/libreqfind.so    # the same check for a shared library
python tools/apple_lab.py fixture      # rewrite tests/data/apple_native.json from the captures
python tools/port_profiles.py --ios-apps    # rewrite the Apple profiles in engine_specs.json
python -m pytest tests/test_apple.py   # the lab part is skipped if the research folder is absent
```

What `check` does:

1. Starts the lab server with a new certificate and trusts its CA through `SSL_CERT_FILE`.
2. Sends the native app's 28 calls per listener.
3. Compares ClientHello, HTTP/2 frames, headers (names, order, values), every redirected request,
   outcomes and the number of connections.

Known differences are listed in `KNOWN` in the script: the 13-cipher list, and decoding and
connection reuse for `cfnetwork`.

## See also

- [Choosing a profile](choosing.md)
- [Profile families](families.md)
- [HelloSession and Browser](../engine/sessions.md)
- [Bindings](../bindings/index.md)
