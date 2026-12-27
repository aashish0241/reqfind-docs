# Encrypted Client Hello (ECH)

Encrypted Client Hello hides the real server name (SNI) and most of the ClientHello inside an
encrypted extension. Browsers send a **real** ECH extension when the site publishes an ECH
configuration in its DNS HTTPS record, and a **GREASE** (fake) one otherwise. reqfind sends
GREASE ECH by default, shaped exactly like the captured browser. With `ech="auto"` it does what
the browser does: it looks up the DNS record and sends real ECH when there is a config. This page
explains the options, the lookup, retries, how the inner hello is built, which builds support it
and how to verify it.

## GREASE vs real ECH

| | GREASE ECH (default) | Real ECH |
|---|---|---|
| Turned on by | nothing: it is the default (`ech="grease"`) | `ech="auto"`, `REQFIND_ECH=auto`, or `ech_configs={...}` |
| What is sent | the spec's `grease_ech` extension: random payload with the browser's exact lengths and cipher suites | the site's ECHConfigList encrypts an inner ClientHello; the outer hello carries the config's public name as SNI |
| DNS lookup | none | the host's HTTPS record (RFC 9460) |
| SNI visible on the wire | the real host | the config's public name |
| `response.ech_accepted` | `None` | `True` / `False` |
| TLS resumption | yes | no (see [Limitations](#limitations)) |

The real extension replaces the spec's GREASE ECH slot, so the extension order stays the
browser's. A spec without an ECH extension (`okhttp5`) never sends ECH.

## Turn it on

=== "Per session"

    ```python
    from reqfind.native import HelloSession

    with HelloSession("chromium159", ech="auto") as s:
        r = s.request("GET", "https://crypto.cloudflare.com/cdn-cgi/trace",
                      headers=[("user-agent", "Mozilla/5.0 ...")])
        print(r.ech_accepted)          # True
        print("sni=encrypted" in r.text)
    ```

=== "Process-wide"

    ```bash
    export REQFIND_ECH=auto
    export REQFIND_ECH_RESOLVER=https://cloudflare-dns.com/dns-query   # optional
    ```

=== "Browser tab"

    ```python
    from reqfind.native import Browser

    with Browser("firefox156", ech="auto") as b:
        r = b.goto("https://crypto.cloudflare.com/cdn-cgi/trace")
    ```

=== "Given configs"

    ```python
    from reqfind.native import HelloSession

    configs = {"example.com": "AEX+DQBB..."}   # base64 ECHConfigList
    s = HelloSession("chromium159", ech_configs=configs)
    ```

### Options

| Option | Env var | Default | Meaning |
|---|---|---|---|
| `ech` | `REQFIND_ECH` | `"grease"` | `"grease"`: GREASE ECH only. `"auto"`: look up the HTTPS record and send real ECH when it carries an ECHConfigList. Any other value raises `ValueError` |
| `ech_configs` | - | `{}` | `{host: base64 ECHConfigList}` used instead of DNS, kept for 24 hours per session. A non-empty dict turns on real ECH for those hosts even without `"auto"` |
| `ech_resolver` | `REQFIND_ECH_RESOLVER` | `""` | `""`: the system DNS from `/etc/resolv.conf`. Or a DNS-over-HTTPS URL such as `https://cloudflare-dns.com/dns-query` |

The keyword argument wins over the environment variable. `Browser` accepts `ech` and
`ech_resolver`; for `ech_configs` use `b.session` or a `HelloSession`.

!!! note "Through reqfind.Client"
    `Client` has no ECH option. Its engine sessions read `REQFIND_ECH` and `REQFIND_ECH_RESOLVER`,
    so set `REQFIND_ECH=auto` in the environment to make `hello/`, `curl/`, `tls/` and `wreq/`
    recipes whose spec has a GREASE ECH extension send real ECH.

## How the lookup works

```mermaid
flowchart TD
    A[request] --> B{"ech_configs has the host?"}
    B -- yes --> R[real ECH with the given list]
    B -- no --> C{"ech == 'auto', https,<br/>no proxy, not an IP literal?"}
    C -- no --> G[GREASE ECH]
    C -- yes --> D["query HTTPS record<br/>(port 443: host; else _port._https.host)"]
    D --> E{"ECHConfigList found?"}
    E -- yes --> R
    E -- no / lookup failed --> G
```

- **Name:** port 443 is looked up as the host itself. Any other port is looked up as
  `_<port>._https.<host>`, as RFC 9460 says.
- **Aliases:** one alias-mode record (priority 0) or a CNAME chain is followed, at most 3 deep.
  Among service-mode records, the lowest priority wins.
- **System DNS:** the nameservers in `/etc/resolv.conf`, over UDP with EDNS0 (1232 bytes), then
  TCP when the answer is truncated. On a system without `resolv.conf` (for example Windows), set
  a DoH URL: the lookup otherwise fails with "no nameserver".
- **DoH:** an RFC 8484 POST to the URL you give.
- **Time limit:** 3 seconds per lookup, within the request's own deadline.
- **Never fatal:** a failed lookup only means GREASE ECH. It never fails the request.

### Caching

| Result | Kept for |
|---|---|
| ECHConfigList found | the record's TTL, at most 30 minutes |
| no config, or the lookup failed | 5 minutes |
| `ech_configs` you passed | 24 hours (per session) |
| server rejected ECH without retry configs | 1 hour (per session): GREASE only for that host |

DNS answers are cached per resolver and name for the whole process. Retry configs and rejections
are kept per session.

### The proxy rule

Like Chrome, reqfind does **not** look up the HTTPS record when the request goes through a proxy:
the browser resolves nothing locally then, so GREASE ECH stays. Configs you pass in
`ech_configs` are still used through a proxy.

## Retries and rejection

```mermaid
sequenceDiagram
    participant R as reqfind
    participant S as server
    R->>S: ClientHello with real ECH
    alt accepted
        S-->>R: handshake on the inner hello (ech_accepted = True)
    else rejected, with retry configs
        S-->>R: ECH rejected + retry_configs
        R->>S: one retry with the retry configs
    else rejected, no retry configs
        S-->>R: ECH rejected
        R->>S: one retry without ECH (host skipped for 1 hour)
    end
```

- A rejection **with** retry configs is retried once with them (kept up to 30 minutes).
- A rejection **without** them means the server does not do ECH any more. The request is retried
  once with GREASE ECH and the host is skipped for an hour in that session.
- A HelloRetryRequest during real ECH is handled the same way: the connection is made again
  without ECH (uTLS would have to rebuild the inner hello).

`HelloResponse.ech_accepted` is set only when a real extension went out on the connection that
answered: `True` when the server accepted it, `False` when it did not. It is `None` when only
GREASE was sent: `ech="grease"`, no config for the host, a proxy, or a fallback without ECH.

## The inner ClientHello

Stock uTLS encrypts Go's default ClientHello as the inner hello: 3 ciphers and no ALPN, so the
server would answer HTTP/1.1. A browser would never send that. reqfind patches uTLS
(`tools/patches/utls_reqfind_ech.go`) to build the inner hello from the spec the way Chromium
(BoringSSL) does. The rules were measured with `tools/ech_capture.py` on Chromium 159: a local
DoH server hands Chromium an ECH config and `tools/ech_lab` decrypts what it sends.

| Part | Inner hello |
|---|---|
| `server_name` | the real host, sent in full |
| `encrypted_client_hello` | the inner marker, in full |
| `supported_versions` | TLS 1.3 with the outer GREASE value, in full |
| every other extension | one reference each in `ech_outer_extensions`, which comes last, in the outer order |
| left out | TLS 1.2-only extensions (`ec_point_formats`, `extended_master_secret`, `session_ticket`, `renegotiation_info`), and `padding`, `early_data`, `pre_shared_key` |
| cipher suites | the TLS 1.3 ones plus the outer GREASE value |
| legacy session ID | empty (the server copies the outer one) |
| random | its own |
| padding | zero padding to a multiple of 32 bytes (RFC 9849, 6.1.3) |

## Which builds support real ECH

Real ECH needs both the patched uTLS and the Go build tag `reqfind_utls` (file
`native-src/hello/ech_utls.go`). Without them, `ech="auto"` sends GREASE ECH only.

| Build | Real ECH |
|---|---|
| `reqfind/native/lib/libreqhello.so` from `python tools/build_hello.py` (Python `HelloSession`, `Browser`, `Client`) | **Yes** |
| `bindings/go-so/dist/libreqfind-go.so` (`build_hello.py --profiles`) | The engine can, but the `reqfind_*` C functions have no ECH option. Its `rh_request` export takes `"ech"` |
| `bindings/go` (pure Go package) | No: no patched uTLS, no tag, and `Options` has no ECH field |
| `bindings/rust` and `bindings/rust-so` (`libreqfind.so`) | No: the Rust session sends no `"ech"` field, so GREASE only |

See [Bindings](../bindings/index.md).

## Limitations

!!! warning "Where reqfind differs from a browser"
    - **No TLS resumption on real-ECH connections.** uTLS cannot put a `pre_shared_key` in the
      inner hello, so the session cache is turned off for such connections. Chrome resumes.
    - **HelloRetryRequest:** the connection is made again without ECH.
    - **DoH** is reached with Go's own TLS stack, not a browser fingerprint.
    - **Firefox specs** build their inner hello with Chromium's rules. Only Chromium was measured.
    - No lookup through a proxy (as in Chrome), so real ECH through a proxy needs `ech_configs`.

## Verify it

Cloudflare's trace endpoint reports whether the SNI was encrypted:

```python
from reqfind.native import HelloSession

with HelloSession("chromium159", ech="auto") as s:
    r = s.request("GET", "https://crypto.cloudflare.com/cdn-cgi/trace")
    print(r.ech_accepted, r.http_version)
    print([line for line in r.text.splitlines() if line.startswith("sni=")])
    # True HTTP/2.0
    # ['sni=encrypted']
```

This was verified for `chromium159` and `firefox156` over HTTP/2 on 2026-12-27.

### Tests (developers)

```bash
python tools/build_hello.py --test -run ECH   # engine vs Go's crypto/tls ECH server
pytest tests/test_ech.py                      # engine vs the Chromium capture
```

The Go tests are `TestECHWithGivenConfig`, `TestECHFromDNS`, `TestECHRetryConfigs`,
`TestECHServerWithoutECH` and `TestECHOffByDefault` in `native-src/hello/ech_test.go`.
`tests/test_ech.py` compares the engine with `tests/data/ech_real_chromium159.json` (recorded with
`tools/ech_capture.py`); its Go-based checks are skipped when Go or the library is missing.

## See also

- [Engine internals: HTTP/3, ECH, TLS resumption](../hello-engine.md#http3-ech-tls-resumption)
- [HelloSession and Browser](sessions.md)
- [Environment variables](../reference/environment.md)
