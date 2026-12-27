# Custom handshakes (JA3 + HTTP/2)

A **custom handshake** is a profile you define yourself, from a JA3 string and an Akamai HTTP/2
string, or better, from a full tls.peet.ws capture of a real browser. You register it under a name,
and reqfind uses it as the recipe profile `hs:<name>` (`curl/hs:mine`, `tls/hs:mine`). Discovery
tries registered handshakes before any built-in fingerprint. This page shows how to build one, what
a JA3 string cannot express and where reqfind fills those values from, and how to check what is
really sent.

!!! tip "Prefer a capture over a hand-written JA3"
    A JA3 string carries only five fields. Everything else is guessed from a browser family. A
    tls.peet.ws capture (`Handshake.from_echo`) pins the exact values. If you can get the real
    client in front of [tls.peet.ws/api/all](https://tls.peet.ws/api/all), do that.

## The two strings

**JA3** is `version,ciphers,extensions,curves,point_formats`, each a `-`-separated list of decimal
numbers:

```text
771,4865-4866-4867-49195-49199-...,0-23-65281-10-11-35-16-5-13-18-51-45-43-27-17613-65037,4588-29-23-24,0
 │    │                             │                                                      │             │
 │    ciphers                       extensions, in order                                   curves        point formats
 TLS 1.2 record version (771 = 0x0303)
```

**Akamai HTTP/2** is `SETTINGS|WINDOW_UPDATE|PRIORITY|PSEUDO_HEADER_ORDER`:

```text
1:65536;2:0;4:6291456;6:262144|15663105|0|m,a,s,p
```

- SETTINGS: `id:value` pairs separated by `;`, in order. Ids 1 to 9 are accepted.
- WINDOW_UPDATE: the connection window increment.
- PRIORITY: `0` for none, or PRIORITY frames as `stream:exclusive:depends_on:weight`, separated by
  `,`.
- Pseudo-header order: `m` `:method`, `a` `:authority`, `s` `:scheme`, `p` `:path`.

## Build one

=== "From a capture (recommended)"

    Open https://tls.peet.ws/api/all in the browser you want to copy and save the JSON. Or record a
    real Firefox through Camoufox (needs `pip install camoufox` and `camoufox fetch`):

    ```bash
    reqfind capture -o firefox.json            # --os linux|windows|macos
    ```

    Then build the handshake:

    ```python
    import json
    from reqfind import Client, Handshake

    hs = Handshake.from_echo("mychrome", json.load(open("peet.json")), permute_extensions=True)
    x = Client(handshakes=[hs])     # tried first in discovery, as tls/hs:mychrome and curl/hs:mychrome
    r = x.get("https://site.com/page")
    ```

    `from_echo` takes the JA3, the Akamai string and the User-Agent from the capture, and also pins
    what the JA3 cannot carry: GREASE on or off, signature algorithms, supported versions, key
    shares, certificate compression, ALPS, delegated credentials, record size limit and the HTTP/2
    HEADERS priority. `base` defaults to the capture's browser family (from its User-Agent). Set
    `permute_extensions=True` for Chrome, which shuffles its extensions.

=== "By hand"

    ```python
    import reqfind
    from reqfind import Handshake

    hs = Handshake("mine",
                   ja3="771,4865-4866-4867-49195-49199-49196-49200-52393-52392-49171-49172-156-157-47-53,"
                       "0-23-65281-10-11-35-16-5-13-18-51-45-43-27-17613-65037,4588-29-23-24,0",
                   akamai="1:65536;2:0;4:6291456;6:262144|15663105|0|m,a,s,p",
                   base="chrome",            # profile whose request headers are sent
                   user_agent=None,          # override the base profile's UA (client hints follow)
                   permute_extensions=True,  # shuffle extensions per connection, like Chrome >= 110
                   tls_options={},           # exact values the JA3 cannot carry (see below)
                   curl_extra_fp={})         # curl_cffi ExtraFingerprints
    reqfind.register_handshake(hs)         # global registry; cached "hs:<name>" recipes need it registered
    ```

=== "Command line"

    ```bash
    # a JA3 and Akamai string, registered as "cli", tried first
    reqfind https://site.com/page --ja3 "771,4865-..." --akamai "1:65536;...|15663105|0|m,a,s,p" --hs-base chrome

    # a capture, registered as "cap" (recipes curl/hs:cap and tls/hs:cap)
    reqfind https://site.com/page --handshake firefox.json
    ```

### The `Handshake` fields

```python
@dataclass(frozen=True)
class Handshake:
    name: str                          # id in the recipe: "hs:<name>"; no "/"
    ja3: str                           # full JA3 (version,ciphers,extensions,curves,point formats)
    akamai: str | None = None          # Akamai HTTP/2 string; None = the base profile's HTTP/2
    base: str = "chrome"               # curl_cffi profile name whose headers (and order) are sent
    user_agent: str | None = None      # User-Agent instead of the base's (client hints follow)
    permute_extensions: bool = False   # shuffle TLS extension order per connection
    tls_options: dict = {}             # exact values the JA3 cannot carry (tls-client option names)
    curl_extra_fp: dict = {}           # curl_cffi ExtraFingerprints
```

Construction validates the input and raises `ValueError` for an empty name or one with `/`, a JA3
without five comma-separated fields, or an Akamai string without four `|` parts or with an unknown
setting id. It **warns** when the JA3 looks like one family (Firefox: extensions 34 and 28; Chrome:
17513 or 17613) and `base` is another.

`base` is a curl_cffi profile name or alias (`chrome`, `firefox`, `safari`, `safari_ios`,
`chrome146`, ...). It supplies the request headers, the browser family used to fill missing TLS
values, the GREASE ECH extension and, without `akamai`, the HTTP/2 preface.

## Registering and using it

The registry is global to the process:

| Call | Does |
|---|---|
| `reqfind.register_handshake(hs)` | Registers `hs` under `hs.name` and returns it |
| `reqfind.handshakes.unregister(name)` | Removes it (`"hs:"` prefix accepted) |
| `reqfind.handshakes.get(name)` | The registered handshake or `None` |
| `reqfind.handshakes.registered()` | All registered handshakes |
| `Client(handshakes=[hs, {...}])` | Registers them (dicts become `Handshake(**d)`) and tries them first in discovery |

Recipes and access strings name it with the `hs:` prefix:

```python
x = reqfind.Client.from_access("curl/hs:mine/auto/default/none/direct|expect=...")
```

!!! warning "Register before you use a cached or pinned `hs:` recipe"
    The access string stores only the name, never the JA3. A process that has not registered
    `mine` fails with `LookupError: custom handshake 'hs:mine' is not registered`. In discovery the
    cached recipe then fails and discovery runs again.

## What a JA3 cannot express, and where reqfind fills it from

On reqfind's own engine, a handshake is turned into a [hello spec](spec-format.md) by
`Handshake.spec()`. Both `curl/hs:<name>` and `tls/hs:<name>` run that same spec; the prefix only
decides which package is used if the engine is unavailable.

| Field | Taken from |
|---|---|
| Cipher list and order | the JA3, with a GREASE cipher first for Chrome and Safari bases (or `curl_extra_fp["tls_grease"]`) |
| Extension list and order | the JA3; for GREASE families a GREASE extension first and one more before `padding` / `pre_shared_key`; `pre_shared_key` added at the end when the JA3 has `supported_versions` (sent only on resumption) |
| Supported groups, point formats | the JA3 (plus GREASE for GREASE families) |
| Signature algorithms | `tls_options["supported_signature_algorithms"]`, else the base family's real list |
| Supported versions | `tls_options["supported_versions"]`, else the family's (`GREASE, 1.3, 1.2` or `1.3, 1.2`) |
| Key shares | `tls_options["key_share_curves"]`, else one classic share (two for Firefox) plus the post-quantum hybrid when it leads the curve list, with GREASE for GREASE families |
| Certificate compression | `curl_extra_fp["tls_cert_compression"]`, `tls_options["cert_compression_algo"]`, else the family's (Chrome `brotli`, Firefox and Safari `zlib`) |
| ALPS (17513 / 17613) | the codepoint from the JA3, protocols from `tls_options["alps_protocols"]` or `h2` |
| Delegated credentials (34) | `tls_options["supported_delegated_credentials_algorithms"]`, else Firefox's four algorithms |
| Record size limit (28) | `curl_extra_fp["tls_record_size_limit"]`, else 16385 |
| ALPN | always `h2, http/1.1` |
| GREASE ECH (65037) | the base curl profile's GREASE ECH, else Chrome's (AES-128-GCM, lengths 128/160/192/224) |
| Any other extension number | sent **empty** (a `raw` extension with no body) |
| TLS range | 1.2 to 1.3 when the JA3 lists `supported_versions`, else 1.2 only |
| Extension shuffle | `chrome` when `permute_extensions=True` |
| HTTP/2 | from `akamai`; without it, the base profile's preface. The HEADERS priority comes from the base, or from `tls_options["header_priority"]` |
| Request headers | the base profile's, per request kind; `user_agent` replaces its User-Agent and `sec-ch-ua*` follow |

!!! danger "Extensions with a body you did not supply are sent empty"
    A JA3 that lists, for example, trust anchors (51764) produces an empty 51764 extension, which
    no browser sends. Use `from_echo`, or a [hello spec](spec-format.md) with a `raw` extension and
    its bytes, when you need such extensions.

The accepted `tls_options` keys for the own engine are `supported_signature_algorithms`,
`supported_versions`, `key_share_curves`, `cert_compression_algo`, `alps_protocols`,
`supported_delegated_credentials_algorithms` and `header_priority`. With any other key,
`spec()` returns `None` and the recipe runs on the curl_cffi or tls-client package instead (when
installed).

??? info "On the curl_cffi and tls-client packages"
    Without the engine (or with `REQFIND_ENGINE=packages`), `curl/hs:<name>` passes
    `impersonate=<base>, ja3=..., akamai=..., extra_fp=...` to curl_cffi, and `tls/hs:<name>`
    passes the JA3 plus the filled `tls_options` to tls-client. curl_cffi applies the whole base
    profile first and a JA3 replaces only ciphers, extension order and curves, so everything else
    is inherited unless `extra_fp` sets it. That is why `from_echo` fills a complete `curl_extra_fp`
    (`tls_grease`, `tls_signature_algorithms`, `tls_cert_compression`, `tls_delegated_credential`,
    `tls_record_size_limit`, `http2_stream_weight`, `http2_stream_exclusive`) and why the base
    must be the same browser family. Measured with packages (2026-12-11): a Firefox JA3 + Akamai on
    a Chrome base gave 12 fields different from real Firefox; on a Firefox base with the full
    capture, 0. tls-client could not set Firefox's certificate compression list or record size
    limit (2 fields differ).

## Check what is sent

Never trust a custom handshake without measuring it.

### Against an echo service

`Client.fingerprint` sends a recipe to tls.peet.ws and returns JA3, JA4, Akamai hash, User-Agent and
header order. With `reference=` (a capture of the real browser) it lists every field that differs:

```python
import json
from reqfind import Client, Handshake

ref = json.load(open("firefox.json"))
x = Client(handshakes=[Handshake.from_echo("cap", ref)])
row = x.fingerprint("curl/hs:cap", reference=ref)
print(row["ja4"], row["akamai_hash"], row["diff"])     # diff == [] means identical
```

Or from the command line:

```bash
reqfind capture -o firefox.json
reqfind --no-cache --handshake firefox.json --reference firefox.json \
        --fingerprint curl/hs:cap tls/hs:cap curl/firefox147
```

The output prints one line per recipe, then `IDENTICAL to reference` or `N field(s) differ:` with
each field.

### Byte for byte, locally

An echo service shows a summary. To see every byte of the ClientHello (GREASE positions, key-share
sizes, padding, the GREASE ECH payload, total size), write the handshake's spec to a file and record
it with `tools/hello_capture.py` (repository checkout):

```python
import json
from reqfind import Handshake
hs = Handshake.from_echo("cap", json.load(open("firefox.json")))
json.dump(hs.spec(), open("/tmp/hs_cap.json", "w"), indent=1)
```

```bash
python tools/hello_capture.py hello /tmp/hs_cap.json -n 12 -o ours.json
python tools/hello_capture.py firefox -n 12 -o real.json      # or a saved real capture
python tools/hello_capture.py diff real.json ours.json        # "0 field(s) differ" is the goal
```

Nothing leaves the machine: the client connects to a local socket. See
[Capturing and refreshing specs](capturing.md).

## When to write a spec instead

A custom handshake is the quick path from a JA3 string or an echo capture. If you have raw
ClientHello bytes of the client (from `hello_capture.py`), a [hello spec](spec-format.md) is more
exact: it holds every extension's bytes, the GREASE ECH candidates, the HTTP/1.1 template and the
captured headers. Load it with `HelloSession("/path/spec.json")` or `hellospec.load(path)`.
