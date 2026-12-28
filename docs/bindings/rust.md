# Rust crate

The Rust crate `reqhello` (in `bindings/rust`) gives Rust programs reqfind's engine. It loads the
same `libreqhello` library and the same spec files as the Python package, so both languages send
the same bytes on the wire. This page shows how to build it, the full API and its limits. If you
want one self-contained file instead of the package directory, use
[libreqfind.so](shared-library.md).

```rust
let engine = reqhello::Engine::open("/path/to/reqfind")?;   // the Python package directory
let session = engine.session("hello/okhttp5")?;             // or curl/safari2601, tls/safari_ios_26_0
let r = session.get("https://example.com/")?;
println!("{} {}", r.status, r.text());
```

## Build and test

The crate is version 1.0.0 and is not published (`publish = false`). Add it as a path dependency:

```toml
[dependencies]
reqhello = { path = "/path/to/reqfind/bindings/rust" }
```

```bash
python tools/build_hello.py                    # once, from the repo root (needs Go)
cd bindings/rust && cargo test
cargo run --example get -- hello/okhttp5 https://www.ufcstore.com/
```

The example reads the package directory from `REQFIND_DIR` (default: `../../reqfind` relative to
the crate).

## What Engine::open loads

`Engine::open(package_dir)` takes the `reqfind` Python package directory (the one that contains
`native/`) and reads:

| File | Content |
|---|---|
| `native/lib/libreqhello.so` (`libreqhello.dylib` on macOS, `reqhello.dll` on Windows) | The engine |
| `native/specs/*.json` | The `hello/` specs |
| `native/data/engine_specs.json` | The ported `curl/`, `tls/` and `wreq/` profiles |

The library is loaded once and never unloaded (it holds a Go runtime). The crate uses the C
functions `rh_request_bytes`, `rh_close`, `rh_validate` and `rh_free`.

## API

### Engine

```rust
#[derive(Clone)]
pub struct Engine { /* ... */ }

impl Engine {
    pub fn open(package_dir: impl AsRef<Path>) -> Result<Self>;
    pub fn from_parts(library: &Path, ported: Value, specs: Map<String, Value>) -> Result<Self>;
    pub fn profiles(&self) -> Vec<String>;
    pub fn profile(&self, name: &str) -> Result<(Value, Headers)>;
    pub fn validate(&self, spec: &Value) -> Result<()>;
    pub fn session(&self, profile: &str) -> Result<Session>;
    pub fn session_with(&self, spec: Value, headers: Headers) -> Session;
}
```

| Method | Meaning |
|---|---|
| `open` | Load the library and the profile files from the package directory |
| `from_parts` | An engine from data already in memory: the library path, the contents of `engine_specs.json`, and the `native/specs` files by name |
| `profiles` | Every profile name: `hello/...`, `curl/...` (with aliases), `tls/...` (with Apple profiles), `wreq/...`, sorted |
| `profile` | The spec (ClientHello + HTTP/2) and default headers of a profile. `wreq/` names are case-insensitive; curl aliases resolve |
| `validate` | Check a spec without connecting |
| `session` | A session with a named profile and its default headers |
| `session_with` | A session with your own spec and default headers |

### Session

```rust
pub struct Session { /* ... */ }     // Send + Sync

impl Session {
    // builder methods (consume and return the session)
    pub fn proxy(self, url: impl Into<String>) -> Self;          // "http://user:pass@host:port" or "socks5://..."
    pub fn timeout(self, t: Duration) -> Self;                   // default 25 s
    pub fn force_http1(self, on: bool) -> Self;
    pub fn kind(self, kind: Kind) -> Self;
    pub fn danger_accept_invalid_certs(self, on: bool) -> Self;  // tests only
    pub fn max_redirects(self, n: usize) -> Self;                // 0 returns the redirect; default 10

    // requests
    pub fn get(&self, url: &str) -> Result<Response>;
    pub fn request(&self, method: &str, url: &str, headers: &[(&str, &str)],
                   body: Option<&[u8]>) -> Result<Response>;
    pub fn request_as(&self, kind: Option<Kind>, method: &str, url: &str,
                      headers: &[(&str, &str)], body: Option<&[u8]>) -> Result<Response>;
}
```

A session is one client identity: a connection pool and a cookie jar. Dropping it closes the
session in the library.

- `headers` in `request` replace the profile's header of the same name in place. New ones go
  where the browser puts them; for apps they go first, as OkHttp does.
- `max_redirects` defaults to 10. Apple profiles have their own limit (URLSession and Alamofire
  20, CFNetwork 19).
- `kind` sets every request of a browser profile to a page visit or an API call. Without it, a
  request is an API call when it has a body, is not a GET or HEAD, or accepts JSON.
- `request_as` sends one request with another `Kind` than the session's (`None`: chosen per
  request).

### Kind

```rust
pub enum Kind {
    Navigate,   // a page visit
    Xhr,        // fetch() or XMLHttpRequest made by a page of the site
}
```

### Response

```rust
pub struct Response {
    pub status: u16,
    pub url: String,      // final URL, after redirects
    pub proto: String,    // "HTTP/2.0" or "HTTP/1.1"
    pub headers: Headers, // in the order the server sent them
    pub body: Vec<u8>,
}

impl Response {
    pub fn header(&self, name: &str) -> Option<&str>;  // first value, any case
    pub fn text(&self) -> String;                      // UTF-8, invalid bytes replaced
    pub fn json(&self) -> Result<Value>;
}
```

### Errors and types

```rust
pub enum Error {
    Load(String),            // the library or a data file could not be loaded
    UnknownProfile(String),  // no such profile
    Request(String),         // network, TLS, bad URL, too many redirects, a body cut off
}
pub type Result<T> = std::result::Result<T, Error>;
pub type Headers = Vec<(String, String)>;
```

`Error` implements `Display` (`load: ...`, `unknown profile "..."`, `request: ...`) and
`std::error::Error`.

## Example

```rust
use std::time::Duration;
use reqhello::{Engine, Kind};

fn main() -> Result<(), reqhello::Error> {
    let engine = Engine::open("/path/to/reqfind")?;
    let s = engine
        .session("tls/urlsession_ios_26_5")?
        .timeout(Duration::from_secs(10))
        .proxy("http://user:pass@host:8080");

    let ua = ("User-Agent", "Shop/5 CFNetwork/3860.600.12 Darwin/25.5.0");
    let body = br#"{"name":"a"}"#;
    let r = s.request("POST", "https://api.example.com/items",
                      &[ua, ("Content-Type", "application/json")], Some(&body[..]))?;
    println!("{} {} {:?}", r.status, r.proto, r.header("content-type"));

    let page = engine.session("hello/chromium159")?;
    let r = page.request_as(Some(Kind::Navigate), "GET", "https://example.com/", &[], None)?;
    println!("{}", r.text());
    Ok(())
}
```

## What is included

- All profiles with their default headers, cookies, redirects, proxy, timeout and HTTP/1.1.
- The Apple clients' per-request header order, redirect and cookie rules (`src/apple.rs`), for
  `tls/urlsession_ios_26_5`, `tls/alamofire_ios_26_5`, `tls/cfnetwork_ios_26_5` and the other
  measured ones. See [Apple networking](../profiles/apple-apps.md).
- Browser headers for a page visit or `fetch()` (`src/browser.rs`).

## Limits

- **Only in Python:** discovery, challenge handling, warm-up and custom handshakes.
- **No real ECH:** the session never sends the `"ech"` field, so only GREASE ECH goes out.
- No HTTP/3, no `Browser` tab features.
- **Calls block.** In async code use `tokio::task::spawn_blocking`.
- The library file is per platform. Only Linux x86-64 is built in this repository.

## See also

- [Shared library (C ABI)](shared-library.md): the same crate wrapped into one file.
- [Bindings overview](index.md)
