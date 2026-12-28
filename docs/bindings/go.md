# Go package

The Go package `reqfind` (in `bindings/go`) sends HTTP requests with the TLS, HTTP/2 and header
fingerprint of a browser or app, with an API modelled on curl_cffi's. It is pure Go on reqfind's
own engine: no shared library, no cgo and no Python. Every profile is compiled into the package.
This page shows how to add it to your module, the full API and its limits.

```go
import "reqfind"

r, err := reqfind.Get("https://example.com/", reqfind.Impersonate("chrome"))
fmt.Println(r.StatusCode, r.Text())
```

## Install

The module is not published. Use it from a local checkout with a `replace` directive:

```bash
go mod edit -replace=reqfind=/path/to/reqfind/bindings/go -require=reqfind@v0.0.0
go mod tidy
```

The module path is `reqfind` and its `go.mod` requires Go 1.27.5.

!!! note "Generated code"
    `bindings/go/internal/` is generated from the engine (`native-src/hello`) and a patched copy of
    tls-client. Run `python tools/build_go.py` from the repository root after changing the engine
    or a profile. It also runs `go mod tidy` and `go vet`.

## Quick examples

=== "One request"

    ```go
    r, err := reqfind.Get("https://tls.peet.ws/api/clean", reqfind.Impersonate("firefox147"))
    if err != nil {
        log.Fatal(err)
    }
    fmt.Println(r.StatusCode, r.Proto, r.URL)
    ```

=== "Session (an iPhone app)"

    ```go
    s, err := reqfind.NewSession(
        reqfind.Impersonate("urlsession"),
        reqfind.Proxy("http://user:pass@host:8080"),
    )
    if err != nil {
        log.Fatal(err)
    }
    defer s.Close()

    r, err := s.Post("https://api.example.com/items",
        reqfind.JSON(map[string]int{"a": 1}),
        reqfind.Header("User-Agent", "Shop/5 CFNetwork/3860.600.12 Darwin/25.5.0"))
    ```

=== "Context and options"

    ```go
    ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
    defer cancel()

    r, err := s.Do(ctx, "GET", "https://example.com/search",
        reqfind.Params(url.Values{"q": {"shoes"}}),
        reqfind.Cookie("session", "abc"),
        reqfind.APICall())
    if err == nil {
        err = r.RaiseForStatus()
    }
    ```

The repository has a runnable example:

```bash
cd bindings/go
go run ./examples/get urlsession https://tls.peet.ws/api/clean
```

## Profiles

`Impersonate(name)` picks the profile. Without it the profile is `DefaultProfile` (`"chrome"`).

| Name you pass | Resolves to |
|---|---|
| `urlsession` | `tls/urlsession_ios_26_5` |
| `alamofire` | `tls/alamofire_ios_26_5` |
| `cfnetwork` | `tls/cfnetwork_ios_26_5` |
| `okhttp` | `hello/okhttp5` |
| a name with `/`, e.g. `wreq/Safari26_4` | used as is (the engine reports an unknown one) |
| a bare name, e.g. `chrome` (→ `chrome154`), `chrome146`, `safari` (→ `safari270`), `firefox147` | searched in `curl/`, `tls/`, `wreq/`, `hello/` in that order, case-insensitive |

The short names are case-insensitive. An unknown bare name gives the error
`unknown profile "<name>"`. `reqfind.Profiles()` lists every full name.

## API

### Constants and functions

```go
const DefaultProfile = "chrome"

func Profiles() []string

func Do(ctx context.Context, method, u string, opts ...Option) (*Response, error)
func Get(u string, opts ...Option) (*Response, error)
func Head(u string, opts ...Option) (*Response, error)
func Post(u string, opts ...Option) (*Response, error)
func Put(u string, opts ...Option) (*Response, error)
func Patch(u string, opts ...Option) (*Response, error)
func Delete(u string, opts ...Option) (*Response, error)
```

The package functions send one request in a session of their own, then close it.

### Session

```go
type Session struct{ /* ... */ }

func NewSession(opts ...Option) (*Session, error)
func (s *Session) Close()
func (s *Session) Cookies(rawURL string) []*http.Cookie
func (s *Session) SetCookies(rawURL string, cookies ...*http.Cookie) error
func (s *Session) Do(ctx context.Context, method, rawURL string, opts ...Option) (*Response, error)
func (s *Session) Get(u string, opts ...Option) (*Response, error)
func (s *Session) Head(u string, opts ...Option) (*Response, error)
func (s *Session) Post(u string, opts ...Option) (*Response, error)
func (s *Session) Put(u string, opts ...Option) (*Response, error)
func (s *Session) Patch(u string, opts ...Option) (*Response, error)
func (s *Session) Delete(u string, opts ...Option) (*Response, error)
```

A `Session` keeps cookies and connections between requests and is safe for concurrent use. The
options given to `NewSession` are the defaults of every request; options given to a request are
applied after them. `Cookies` returns what a request to the URL would send; `SetCookies` stores
cookies as if the URL had set them. Cancelling `ctx` ends a request (the error then wraps
`ctx.Err()`). The `Get`, `Post`, ... methods use `context.Background()`.

### Options

`type Option func(*config)`. Some options belong to the session: passing them to one request of a
session returns the error `<Option> belongs to NewSession, not to one request of a session`.

| Option | Scope | Meaning |
|---|---|---|
| `Impersonate(name string)` | session | The profile (see above) |
| `Proxy(u string)` | session | `"http://user:pass@host:port"` or `"socks5://..."` |
| `HTTP1()` | session | Send HTTP/1.1 also to servers that offer HTTP/2 |
| `InsecureSkipVerify()` | session | Accept any TLS certificate (tests only) |
| `Header(name, value string)` | request | Replace the profile's header of that name, or add one |
| `Cookie(name, value string)` | request | Sent together with the session's cookies; wins over one of the same name |
| `Params(v url.Values)` | request | Added to the URL's query |
| `Body(b []byte)` | request | Raw body; set `Content-Type` with `Header` |
| `JSON(v any)` | request | JSON body (no HTML escaping), `Content-Type: application/json` |
| `Form(v url.Values)` | request | Form body, `Content-Type: application/x-www-form-urlencoded` |
| `Timeout(d time.Duration)` | request | Per request; each redirect counts as a new one. Default 25 s |
| `MaxRedirects(n int)` | request | `0` returns the redirect itself. Default 10; Apple clients have their own limits |
| `PageVisit()` | request | Send a browser profile's page-visit headers |
| `APICall()` | request | Send a browser profile's `fetch()` headers |

Request options passed to `NewSession` act as defaults for every request.

!!! info "Page visit or API call"
    Unlike curl_cffi, a browser profile sends the headers of `fetch()` for API calls and those of
    a page visit for the rest. A request is an API call when it has a body, is not a GET or HEAD,
    or its `Accept` asks for JSON. `PageVisit()` and `APICall()` decide otherwise.

### Response

```go
type Response struct {
    StatusCode int
    URL        string      // after redirects
    Proto      string      // "HTTP/2.0" or "HTTP/1.1"
    Headers    Headers
    Content    []byte      // decoded body
    History    []*Response // the redirects before this response
}

func (r *Response) Text() string
func (r *Response) JSON(v any) error
func (r *Response) OK() bool             // StatusCode < 400
func (r *Response) RaiseForStatus() error // "<url>: status <code>" for 4xx and 5xx

type Headers [][2]string                  // in the order the server sent them
func (h Headers) Get(name string) string  // first value, any case, or ""
func (h Headers) Values(name string) []string
```

## curl_cffi to Go

| curl_cffi | Go package |
|---|---|
| `impersonate="chrome"` | `Impersonate("chrome")` |
| `requests.Session(...)` | `NewSession(...)` |
| `headers=`, `cookies=`, `params=` | `Header`, `Cookie`, `Params` |
| `json=`, `data=` | `JSON`, `Form` or `Body` |
| `timeout=`, `proxy=`, `verify=False` | `Timeout`, `Proxy`, `InsecureSkipVerify` |
| `max_redirects=`, `allow_redirects=False` | `MaxRedirects(n)`, `MaxRedirects(0)` |
| `http_version="v1"` | `HTTP1()` |
| `r.status_code`, `r.text`, `r.content`, `r.json()` | `r.StatusCode`, `r.Text()`, `r.Content`, `r.JSON(&v)` |

## Limits

- Not included: discovery, challenge handling, warm-up, custom handshakes, WebSocket, streaming,
  HTTP/3. The whole body is read into memory.
- **No real ECH.** The package has no patched uTLS and no `reqfind_utls` tag, and has no ECH
  option: it sends GREASE ECH only.
- No `Browser` tab features (subresources, client hints, referrer policy).
- Do not load `libreqfind.so` or `libreqfind-go.so` from a Go program: two Go runtimes in one
  process are not supported. This package is the Go binding.

## Tests

```bash
cd bindings/go
go test ./...
REQFIND_LIVE=1 go test -run Live     # live tests against real sites
```

## See also

- [Bindings overview](index.md)
- [Profile catalog](../profiles/catalog.md)
- [Apple networking](../profiles/apple-apps.md)
