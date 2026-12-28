# Shared library (C ABI)

`libreqfind.so` is one file with a C ABI that gives any language reqfind's engine and every
profile: C, C++, Node, PHP, Ruby, Python without the package, and more. Nothing else is needed at
runtime: no Python, no spec files. There are two builds with the **same functions, the same
profiles and the same bytes on the wire**: one from Rust (`bindings/rust-so`) and one from Go
(`bindings/go-so`, `libreqfind-go.so`). This page documents the header, the JSON formats, memory
ownership, how to build both and how to call them from C and Python.

| File | Built from | Version string | Build |
|---|---|---|---|
| `bindings/rust-so/dist/libreqfind.so` | Rust (the [Rust crate](rust.md) with the Go engine embedded and loaded from memory) | `reqfind-so/1.0.0` | `bindings/rust-so/build.sh` |
| `bindings/go-so/dist/libreqfind-go.so` | Go (`native-src/hello` with `client.go` and `profiles_abi.go`) | `reqfind-go/1.0.0` | `python tools/build_hello.py --profiles` |

!!! tip "Prebuilt files"
    Each GitHub release has both files attached for Linux x86-64, with versioned names
    (`libreqfind-1.0.0-linux_x86_64.so`, `libreqfind-go-1.0.0-linux_x86_64.so`) and `reqfind.h`:

    ```bash
    gh release download v1.0.0 --repo OWNER/reqfind --pattern "libreqfind*" --pattern reqfind.h
    ```

    Rename the file to `libreqfind.so` if you link with `-lreqfind`.

!!! danger "Not for Go programs"
    Both files contain a Go runtime. Two Go runtimes in one process are not supported, so a Go
    program must not load either. Use the [Go package](go.md).

## reqfind.h

```c
/* libreqfind.so: HTTP requests with browser and app TLS/HTTP2 fingerprints.
 *
 * Input and output are UTF-8 JSON. Every returned char* is freed with reqfind_free(), except
 * reqfind_version()'s. On failure the JSON is {"error": "..."}. All functions may be called
 * from several threads; requests block. Do not use the library in a child after fork(). */
#include <stddef.h>
#include <stdint.h>

const char *reqfind_version(void);
char *reqfind_profiles(void);
char *reqfind_request(const char *json);
char *reqfind_request_bytes(const char *json, const void *body, size_t body_len,
                            void **out_body, size_t *out_len);
void reqfind_free_body(void *body, size_t len);
char *reqfind_session_open(const char *json);
void reqfind_session_close(uint64_t id);
void reqfind_free(char *text);
```

| Function | Returns | Free with | Meaning |
|---|---|---|---|
| `reqfind_version()` | static string | **do not free** | `"reqfind-so/1.0.0"` or `"reqfind-go/1.0.0"` |
| `reqfind_profiles()` | JSON array | `reqfind_free` | Every profile name: `["curl/chrome146", "hello/okhttp5", "tls/urlsession_ios_26_5", "wreq/Opera131", ...]` |
| `reqfind_request(json)` | JSON object | `reqfind_free` | One request; the body travels inside the JSON |
| `reqfind_request_bytes(json, body, body_len, &out_body, &out_len)` | JSON object (no body) | `reqfind_free`; the body with `reqfind_free_body` | One request with bodies as raw bytes: much faster for large ones |
| `reqfind_free_body(body, len)` | - | - | Release a body from `reqfind_request_bytes` (NULL is allowed) |
| `reqfind_session_open(json)` | `{"session": id}` | `reqfind_free` | Open a session that keeps cookies and connections |
| `reqfind_session_close(id)` | - | - | Close a session |
| `reqfind_free(text)` | - | - | Release a returned string (NULL is allowed) |

A failure returns `{"error": "..."}` instead of the usual reply.

## Request JSON

```json
{"profile": "wreq/OkHttp5", "url": "https://example.com/"}
```

| Key | Type | Required | Meaning |
|---|---|---|---|
| `profile` | string | yes, unless `session` | Profile name, e.g. `curl/chrome146`, `tls/urlsession_ios_26_5`, `hello/okhttp5`, `wreq/Opera131` |
| `session` | integer | instead of `profile` | An id from `reqfind_session_open`. Cookies and connections persist, and the session's own options apply |
| `url` | string | yes | Absolute URL |
| `method` | string | no | Default `"GET"` |
| `headers` | object or array | no | `{"name": "value"}` or `[["name", "value"], ...]`. They replace the profile's header of the same name; new ones go where the browser puts them |
| `body` | string | no | Text body |
| `body_b64` | string | no | Base64 body (wins over `body`) |
| `kind` | string | no | `"navigate"` or `"xhr"`. Browser profiles send page-visit headers, or `fetch()` headers when the request has a body, is not a GET or HEAD, or accepts JSON. `kind` decides otherwise |
| `proxy`, `timeout_ms`, `max_redirects`, `force_http1`, `insecure` | | no | Session options (below) for a request without `session` |

In `reqfind_request_bytes`, a non-NULL `body` with `body_len` bytes wins over `body` and
`body_b64` in the JSON. Without `session`, each call uses a fresh one-off session, so cookies do
not carry over between calls.

## Session options

`reqfind_session_open` takes:

| Key | Type | Default | Meaning |
|---|---|---|---|
| `profile` | string | required | Profile name |
| `proxy` | string | none | `"http://user:pass@host:port"` or `"socks5://..."` |
| `timeout_ms` | integer | `25000` | Per request |
| `max_redirects` | integer | `10` | `0` returns the redirect itself. Apple profiles have their own default |
| `force_http1` | bool | `false` | HTTP/1.1 even when the server offers HTTP/2 |
| `insecure` | bool | `false` | Accept any certificate (tests only) |

There is no ECH option: the `reqfind_*` functions send GREASE ECH only.

## Response JSON

```json
{"status": 200, "url": "https://example.com/", "proto": "HTTP/2.0",
 "headers": [["content-type", "text/html"], ...], "body": "<!doctype html>..."}
```

| Key | Meaning |
|---|---|
| `status` | HTTP status |
| `url` | Final URL after redirects |
| `proto` | `"HTTP/2.0"` or `"HTTP/1.1"` |
| `headers` | `[[name, value], ...]` in the order the server sent them |
| `body` | Decoded body as text, when it is valid UTF-8 |
| `body_b64` | Base64 body instead of `body` when it is not UTF-8 |
| `error` | Present instead of the above on failure |

`reqfind_request_bytes` returns the same object **without** `body`; the body goes to
`*out_body` and `*out_len` (NULL and 0 when it is empty or on an error). The whole body is kept in
memory.

## Memory ownership

```mermaid
flowchart LR
    C["your code"] -->|"const char *json<br/>(you own it)"| L["libreqfind"]
    L -->|"char * JSON"| C2["reqfind_free(p)"]
    L -->|"void *out_body, out_len"| C3["reqfind_free_body(p, len)"]
```

- Strings you pass in stay yours; the library copies what it needs.
- Every `char *` returned is yours to free with `reqfind_free`, except `reqfind_version()`.
- A body from `reqfind_request_bytes` is freed with `reqfind_free_body(body, len)` using the
  same length. Freeing NULL is allowed.
- Do not free library memory with `free()` and do not use the library in a child process after
  `fork()`.

## Build

=== "libreqfind.so (Rust)"

    ```bash
    python3 tools/build_hello.py      # first, if the Go engine changed (from the repo root)
    cd bindings/rust-so
    ./build.sh                        # cargo build --release; writes dist/libreqfind.so and dist/reqfind.h
    cargo test                        # tests dist/libreqfind.so
    ```

    The build embeds `reqfind/native/lib/libreqhello.so`, every `reqfind/native/specs/*.json` and
    `engine_specs.json`. At runtime the Go engine is loaded from memory (`memfd`). Rebuild after
    changing the engine or a profile. **Linux x86-64 only**: it does not compile elsewhere.
    `build.sh` honours `CARGO_TARGET_DIR`.

=== "libreqfind-go.so (Go)"

    ```bash
    python tools/build_hello.py --profiles   # from the repo root; writes bindings/go-so/dist/
    ```

    This writes `libreqfind-go.so` (`.dylib` on macOS, `reqfind-go.dll` on Windows, per host) and
    copies `reqfind.h` next to it. It is built with the tags `profiles,reqfind_utls`, with the
    specs embedded. Besides the eight `reqfind_*` functions it also exports the engine's `rh_*`
    functions (`rh_request`, `rh_request_bytes`, `rh_validate`, `rh_close`, `rh_version`,
    `rh_free`); `rh_request` accepts the `"ech"` field, so real ECH is reachable through that
    lower-level path.

`tests/test_shared_libraries.py` checks that both libraries have the same ABI and send the same
bytes. See [Building the native library](../development/building.md).

## Examples

=== "C"

    ```c
    /* cc examples/get.c -I. -Ldist -lreqfind -Wl,-rpath,'$ORIGIN' -o dist/get
     * dist/get wreq/OkHttp5 https://example.com/ */
    #include <stdio.h>
    #include "reqfind.h"

    int main(int argc, char **argv) {
        char in[4096];
        if (argc != 3) return 2;
        snprintf(in, sizeof in, "{\"profile\": \"%s\", \"url\": \"%s\"}", argv[1], argv[2]);
        char *out = reqfind_request(in);
        puts(out);
        reqfind_free(out);
        return 0;
    }
    ```

=== "C, with a session"

    ```c
    #include <stdio.h>
    #include <stdlib.h>
    #include <string.h>
    #include "reqfind.h"

    int main(void) {
        char *opened = reqfind_session_open("{\"profile\": \"hello/chromium159\", \"timeout_ms\": 10000}");
        unsigned long long id = 0;
        const char *p = strstr(opened, "\"session\":");
        if (!p) { puts(opened); reqfind_free(opened); return 1; }
        id = strtoull(p + 10, NULL, 10);
        reqfind_free(opened);

        char in[512];
        snprintf(in, sizeof in, "{\"session\": %llu, \"url\": \"https://example.com/\"}", id);
        char *out = reqfind_request(in);      /* cookies stay in the session */
        puts(out);
        reqfind_free(out);

        reqfind_session_close(id);
        return 0;
    }
    ```

=== "Python (ctypes)"

    ```python
    import ctypes, json

    lib = ctypes.CDLL("dist/libreqfind.so")
    P, N = ctypes.c_void_p, ctypes.c_size_t
    lib.reqfind_request_bytes.argtypes = [ctypes.c_char_p, ctypes.c_char_p, N,
                                          ctypes.POINTER(P), ctypes.POINTER(N)]
    lib.reqfind_request_bytes.restype = P
    lib.reqfind_session_open.argtypes = [ctypes.c_char_p]
    lib.reqfind_session_open.restype = P
    lib.reqfind_session_close.argtypes = [ctypes.c_uint64]
    lib.reqfind_free.argtypes = [P]
    lib.reqfind_free_body.argtypes = [P, N]


    def call(fn, *args):
        out = fn(*args)
        try:
            return json.loads(ctypes.string_at(out))
        finally:
            lib.reqfind_free(out)


    def fetch(upload=None, **request):
        data, size = P(), N()
        out = lib.reqfind_request_bytes(json.dumps(request).encode(), upload,
                                        len(upload or b""), data, size)
        try:
            content = (ctypes.c_char * size.value).from_address(data.value).raw if data else b""
            return json.loads(ctypes.string_at(out)), content
        finally:
            lib.reqfind_free(out)
            lib.reqfind_free_body(data, size)


    session = call(lib.reqfind_session_open,
                   json.dumps({"profile": "tls/urlsession_ios_26_5"}).encode())["session"]
    reply, content = fetch(session=session, url="https://example.com/file.zip")
    print(reply["status"], reply["proto"], len(content))
    lib.reqfind_session_close(session)
    ```

=== "Python, simple"

    ```python
    import ctypes, json

    lib = ctypes.CDLL("dist/libreqfind.so")
    lib.reqfind_request.argtypes = [ctypes.c_char_p]
    lib.reqfind_request.restype = ctypes.c_void_p
    lib.reqfind_free.argtypes = [ctypes.c_void_p]
    lib.reqfind_version.restype = ctypes.c_char_p

    print(lib.reqfind_version())   # b'reqfind-so/1.0.0' (never freed)
    out = lib.reqfind_request(json.dumps({"profile": "wreq/OkHttp5",
                                          "url": "https://example.com/"}).encode())
    reply = json.loads(ctypes.string_at(out))
    lib.reqfind_free(out)
    print(reply.get("status"), reply.get("error"))
    ```

## Limits

- Linux x86-64 is the only platform built in this repository.
- No discovery, challenge handling or warm-up (the limits of the [Rust crate](rust.md) apply).
- No real ECH through the `reqfind_*` functions. No HTTP/3, no streaming: whole bodies in memory.
- Do not use after `fork()`, and never from a Go program.

## The engine's own ABI (libreqhello)

For completeness: the Python package loads `libreqhello.so`, whose lower-level ABI the Rust
crate also uses. It takes the full spec in every request and leaves cookies and redirects to the
caller, so prefer `reqfind_*` unless you are writing a new binding.

```c
char *rh_request(char *json);       /* one request on a session (created on first use); body in "body_b64" */
char *rh_request_bytes(char *json, void *body, size_t body_len, void **out, size_t *out_len);
                                    /* raw bodies; *out also goes to rh_free (NULL when empty) */
char *rh_validate(char *json);      /* build a spec without connecting: {"ok":true} or {"error":...} */
char *rh_close(char *json);         /* {"session": id}: close the session's connections -> {"ok": bool} */
char *rh_version(void);             /* "reqhello/5" (free it with rh_free too) */
void  rh_free(char *p);
```

Every returned pointer, including `rh_version()`'s and the `*out` body, goes back to `rh_free`.
The request JSON keys are `session`, `spec`, `method`, `url`, `headers` (ordered pairs, sent as
is), `headers_http1`, `body_b64`, `timeout_ms` (default 25000), `proxy`, `insecure`,
`server_name`, `force_http1`, `ip_family` (`""`, `"v4"`, `"v6"`), `connect_to`,
`no_session_tickets`, `max_body_size` (0 = no limit), `fresh_connection`, `ech` (`""`/`"grease"`
or `"auto"`), `ech_configs` and `ech_resolver`. The reply has `status`, `proto`, `url`,
`headers`, `body_b64` (empty from `rh_request_bytes`, whose body goes to `*out`), `elapsed` (seconds) and, when set, `error`, `tls_resumed`, `ech_accepted`
and `content_encoding`. The library never follows redirects and keeps no cookies.
