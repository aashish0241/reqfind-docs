# Apple networking: URLSession, Alamofire, CFNetwork

How an iPhone or Mac app looks on the wire, which reqfind profiles reproduce it, and what each
claim is based on. Code: `reqfind/native/apple.py` (headers, redirects), `reqfind/handshakes.py`
(`APPLE_MEASURED`), `tools/port_profiles.py` (ClientHello and HTTP/2 frames).

## Use

```python
import reqfind
from reqfind import Client

reqfind.apple_profiles()                       # every Apple profile name (72)

x = Client.from_access("tls/urlsession_ios_26_5")
ua = {"User-Agent": "Shop/5 CFNetwork/3860.600.12 Darwin/25.5.0"}   # your app's own
r = x.get("https://api.example.com/items", headers=ua)
r = x.post("https://api.example.com/items", json={"name": "a"}, headers=ua)

# A URLSession task that uses a delegate sends "u=3, i"; one with a completion handler "u=3" (default)
r = x.get("https://api.example.com/items", headers={**ua, "priority": "u=3, i"})
```

On the command line: `reqfind check tls/alamofire_ios_26_5 <url>`. Discovery does not try Apple profiles:
choose them by name. The default User-Agent is a placeholder (`App/1 ...`).

| Profile (client `tls`) | Reproduces | ClientHello |
|---|---|---|
| `urlsession_ios_26_5`, `alamofire_ios_26_5` | iOS 26.5 app | 13 ciphers (public hosts) |
| `urlsession_macos_26_4`, `alamofire_macos_26_4` | macOS 26.4 app | 13 ciphers (public hosts) |
| the same four names + `_local` | the same apps, connecting to `localhost` or `*.local` | 20 ciphers |
| `cfnetwork_ios_26_5`, `cfnetwork_macos_26_4` | the deprecated `CFHTTPStream` API | TLS 1.2, 22 ciphers |
| the other `urlsession_ios_*`, `alamofire_ios_*` | 31 more iOS versions, from published captures | 13 ciphers |

Only the profiles in the first four rows have the per-request behaviour below. The others keep one fixed
header order, because we have no measurements of those versions.

## What was measured

Source: a test app (Swift, Alamofire 5.12.2) and our own HTTPS server, 2026-12-24. The captures are in the
research folder, not in this repository; `tests/data/apple_native.json` holds the part the tests need.

| Part | iPhone 11, iOS 26.5 | Simulator, iOS 26.5 | macOS 26.4.1 |
|---|---|---|---|
| URLSession: ClientHello, HTTP/2, headers, cookies, redirects | yes | yes | yes |
| Alamofire: the same | yes | yes | yes |
| CFHTTPStream: ClientHello | yes | yes | yes |
| CFHTTPStream: headers, redirects, cookies | **no** (it refused the test certificate) | yes | yes |

That the iPhone captures come from a physical device was checked: they reached the server over Wi-Fi from
another address, the others over loopback. For URLSession and Alamofire, the three systems sent the same
header orders and had the same outcomes.

Results, all reproduced by the profiles:

- **HTTP/2**: SETTINGS `2:0;4:2097152;3:100;9:1`, on macOS `4:4194304`; WINDOW_UPDATE 10485760; pseudo-headers
  `:method :scheme :path :authority`; no PRIORITY.
- **Header order** depends on the request: GET, GET after a redirected POST, POST, each with or without
  cookies, and HTTP/1.1 differs from HTTP/2. All orders are in `ORDERS` in `apple.py`.
- **HTTP/1.1**: no `Priority`; `Connection: keep-alive` is sent. This also holds for the very first request,
  when only the TLS handshake shows that the server picked HTTP/1.1.
- **Redirects**: 301, 302 and 303 turn a POST into a GET; 307 and 308 send it again. After 20 redirects the
  client gives up.
- **CFHTTPStream**: HTTP/1.1 only, no ALPN, empty session ID, headers `Host, Connection, User-Agent` (POST adds
  `Content-Type, Content-Length`), no stored cookies, a POST is sent again after *every* redirect status, 19
  redirects.

## Open question: 13 or 20 ciphers

Our captures show 20 ciphers for URLSession and Alamofire. Published captures of real iOS 26 apps show 13. The
likely reason is App Transport Security, which treats local host names differently, and our test server only
had local names (`localhost`, `minimac.local`). We have not proved this, and we did not check the published
captures ourselves. So both exist: the plain names use 13, `_local` uses the 20 we measured. To settle it,
capture the test app against a server with a public DNS name.

## Limits

- One iPhone, one iOS version, one macOS version, language `en-US` only.
- Not measured: methods other than GET and POST, uploads and streamed bodies, caching and conditional
  requests, HTTP authentication, proxies, background sessions, TLS resumption, HTTP/3. Other methods use the
  POST order, and headers that were not in the captures go last, in your order. Both are our choice.
- HTTP/3: URLSession can use it, reqfind cannot.
- Every response is decoded, and connections are reused. `CFHTTPStream` returned bodies undecoded and opened a
  connection per request.
- The profiles need reqfind's own engine, version `reqhello/4` or newer. With `REQFIND_ENGINE=packages`,
  tls-client sends plain Safari for the `urlsession_ios_*` and `alamofire_ios_*` versions it can map; the
  `_local`, `macos` and `cfnetwork` profiles raise an error instead.
- Rust (`bindings/rust/src/apple.rs`) and Go (`native-src/hello/client.go`) have their own copy of the rules in
  `apple.py`. Change all three together; `tests/test_shared_libraries.py` runs the lab check on both.
- Certificates are verified as for every profile. Certificate pinning of an app is not part of this.

## Check and refresh (dev)

```bash
python tools/apple_lab.py check        # all measured profiles against the lab server and the captures
python tools/so_lab.py bindings/rust-so/dist/libreqfind.so    # the same check for a shared library
python tools/apple_lab.py fixture      # rewrite tests/data/apple_native.json from the captures
python tools/port_profiles.py --ios-apps    # rewrite the Apple profiles in engine_specs.json
python -m pytest tests/test_apple.py   # the lab part is skipped if the research folder is absent
```

`check` starts the server with a new certificate, trusts its CA through `SSL_CERT_FILE`, sends the native
app's 28 calls per listener and compares ClientHello, HTTP/2 frames, headers (names, order, values),
every redirected request, outcomes and the number of connections. Known differences are listed in `KNOWN` in
the script: the 13-cipher list, and decoding and connection reuse for `cfnetwork`.
