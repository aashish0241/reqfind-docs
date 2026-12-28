# Installation

This page shows you how to install reqfind, which optional extras exist and when you need
them, which Python versions are supported, what the bundled native library is and what
happens when it is missing, which optional tools the developer commands need, and how to
check that everything works.

## Install the package

reqfind is private. It is **not on PyPI**: each version is published as a release of the
private GitHub repository, with the wheel attached. You need read access to that repository.

!!! note "Placeholders on this page"
    `OWNER/reqfind` stands for the private GitHub repository, and `1.0.0` for the version you
    want. The wheel file is named `reqfind-<version>-py3-none-manylinux_2_34_x86_64.whl`.

### 1. Download the wheel

With the [GitHub CLI](https://cli.github.com/), logged in with an account that can read the
repository (`gh auth login`):

```bash
gh release download v1.0.0 --repo OWNER/reqfind --pattern "*.whl"
```

Or open the repository's **Releases** page in the browser and download the `.whl` file from
the release's assets.

### 2. Install it

```bash
pip install ./reqfind-1.0.0-py3-none-manylinux_2_34_x86_64.whl
```

Add extras in square brackets after the file name (see [Optional extras](#optional-extras)):

```bash
pip install "./reqfind-1.0.0-py3-none-manylinux_2_34_x86_64.whl[httpx,geoip]"
```

The core install has **one** dependency: `requests` (2.31 or newer), downloaded from PyPI as
usual. Browser-fingerprint requests run on reqfind's own native library, `libreqhello`, which
is inside the wheel, so you do not need `curl_cffi` or `tls-client` in production.

!!! warning "Install the wheel, not the Git URL"
    `pip install git+ssh://git@github.com/OWNER/reqfind.git` also works, but the native library
    is not in the repository (it is built at release time), so that install has **no engine**:
    no `hello/` recipes, and `curl/` / `tls/` recipes need the `curl_cffi` / `tls-client`
    packages. Use the wheel from the release.

### Pin and upgrade

To pin the version (recommended for spiders and scheduled jobs), keep the wheel file next to
your project, or put the exact file in `requirements.txt`:

```text
reqfind @ file:///opt/wheels/reqfind-1.0.0-py3-none-manylinux_2_34_x86_64.whl
```

To upgrade, download the newer release's wheel and install it the same way; pip replaces the
old version.

### Check the download (optional)

Every release also has a `SHA256SUMS` file:

```bash
gh release download v1.0.0 --repo OWNER/reqfind --pattern SHA256SUMS
sha256sum --check --ignore-missing SHA256SUMS
```

## Python versions

reqfind needs **Python 3.10 or newer**. The package metadata lists 3.10, 3.11, 3.12, 3.13
and 3.14. The `httpx2` extra needs Python 3.11 or newer; on 3.10 it installs nothing and
discovery skips `httpx2` recipes.

## Optional extras

Extras add more request clients or features. Discovery simply skips a client whose package
is not installed; it is never an error.

| Extra | Installs | Adds |
|---|---|---|
| `curl` | `curl_cffi>=0.7` | the curl_cffi package. Only needed when the native library is missing on your platform, for a `curl/` profile newer than the bundled ones, or with `REQFIND_ENGINE=packages`. Also used by the code that `reqfind replay --emit python` generates |
| `httpx` | `httpx[http2]>=0.27` | `httpx` recipes (HTTP/1.1 and HTTP/2) |
| `tls` | `tls-client>=2.0` | the tls-client package. Same rule as `curl`: only needed without the native library or with `REQFIND_ENGINE=packages` |
| `geoip` | `camoufox[geoip]` | the offline GeoLite2 database behind `Client(geoip=True)` |
| `niquests` | `niquests>=3.15` | `niquests` recipes (HTTP/1.1, HTTP/2 and HTTP/3) |
| `httpx2` | `httpx2>=2.16` (Python 3.11+) | `httpx2` recipes (HTTP/1.1 and HTTP/2) |
| `all` | all of the above | everything except the dev tools |
| `dev` | `pytest>=8`, `curl_cffi>=0.7`, `playwright`, `h2>=4`, `cryptography>=42` | running the tests and the developer tools |

```bash
pip install "./reqfind-1.0.0-py3-none-manylinux_2_34_x86_64.whl[httpx,geoip]"
pip install "./reqfind-1.0.0-py3-none-manylinux_2_34_x86_64.whl[all]"
```

Elsewhere in these docs, `<wheel>` stands for the path of that wheel file, so
`pip install "<wheel>[httpx]"` means "install the wheel with the `httpx` extra".

!!! warning "niquests replaces `urllib3` unless you tell it not to"
    `niquests` depends on `urllib3-future`, which **replaces the `urllib3` module** in your
    environment unless installed with `URLLIB3_NO_OVERRIDE=true`. When that happens, plain
    `requests` changes its own fingerprint. Install it like this:

    ```bash
    URLLIB3_NO_OVERRIDE=true pip install "<wheel>[niquests]"
    ```

    With `uv`, also pass `--no-binary-package urllib3-future`.

## The native library (`libreqhello`)

`libreqhello` is reqfind's own HTTP client, written in Go and loaded from Python with
`ctypes`. It gives reqfind full control of the TLS ClientHello and the HTTP/2 connection
preface, which is what bot walls fingerprint. In production it sends:

- every `hello/<spec>` recipe (byte-exact captures of real browsers),
- every `curl/<profile>`, `tls/<identifier>` and `wreq/<Profile>` recipe (ported profiles),
- custom `hs:<name>` handshakes.

The library is looked up in this order:

1. the path in the environment variable `REQFIND_HELLO_LIB`, if set (used as is);
2. otherwise the first of `libreqhello.so`, `libreqhello.dylib`, `reqhello.dll` that exists
   in the package folder `reqfind/native/lib/`.

### Supported platforms

!!! warning "Currently built for Linux x86-64"
    The library is compiled per operating system and CPU architecture, and a wheel carries the
    one it was built on. The wheel is built for **Linux x86-64 with glibc 2.34 or newer**
    (tagged `manylinux_2_34_x86_64`), for example Ubuntu 22.04+, Debian 12+ and RHEL 9+. pip
    refuses to install it elsewhere. The loader also knows the macOS (`.dylib`) and Windows
    (`.dll`) names, but no such builds are published at the moment.

### When the library is missing

reqfind still works without it, with fewer options:

| Feature | Without `libreqhello` |
|---|---|
| `hello/` recipes | skipped in discovery |
| `curl/` recipes | use the `curl_cffi` package if installed (`reqfind[curl]`), else skipped |
| `tls/` recipes | use the `tls-client` package if installed (`reqfind[tls]`), else skipped |
| `ip_version` with `tls/` recipes | not possible (tls-client cannot pin the IP family) |
| Apple app profiles | `_local`, `macos` and `cfnetwork` profiles fail; tls-client sends plain Safari for the others |
| `HelloSession`, `Browser` | raise `HelloError` |

So on a platform without a wheel (macOS, Windows, ARM), install from the source archive
(`reqfind-<version>.tar.gz`, also attached to the release) with the packages:

```bash
pip install "./reqfind-1.0.0.tar.gz[curl,tls]"
```

The error text when you construct a `HelloSession` or `Browser` without the library is:

```text
libreqhello not found: run `python tools/build_hello.py` or set REQFIND_HELLO_LIB
```

`python tools/build_hello.py` only exists in a source checkout; see
[Building](../development/building.md). If you already have a built library elsewhere, point
reqfind at it:

```bash
export REQFIND_HELLO_LIB=/opt/reqfind/libreqhello.so
```

To force the packages even when the library is present, set `REQFIND_ENGINE=packages`. See
[Environment variables](../reference/environment.md).

## Optional system tools

| Tool | Needed for |
|---|---|
| `node` on `PATH` | solving scripted challenge pages in the JavaScript sandbox. Without it only the built-in proof-of-work solver runs. See [Challenges](../guide/challenges.md) |
| Playwright (`pip install playwright`, then install a browser with `playwright install chromium`) | `reqfind record` (records a real browser's requests). It is in the `dev` extra |
| Camoufox (`pip install camoufox`, then `camoufox fetch`) | `reqfind capture` (records a real Firefox handshake for [custom handshakes](../profiles/custom-handshakes.md)) |

None of these are needed in production.

## Verify the install

Check that the package imports and report its version:

```bash
python -c "import reqfind; print(reqfind.__version__)"
```

```text
1.0.0
```

Check that the native library loaded:

```bash
python -c "import reqfind.native as n; print(n.available(), n.version())"
```

```text
True reqhello/5
```

`False` means the library was not found (see [above](#when-the-library-is-missing)).

Check that the command-line tool is on your `PATH`:

```bash
reqfind --help
```

!!! note
    `reqfind --help` shows only the options of the default `reqfind <url>` mode. The
    subcommands `find`, `check`, `capture`, `record`, `replay` and `specs` have their own
    help, for example `reqfind find --help`. See [Command line](../reference/cli.md).

List the bundled browser specs and their age (no network needed):

```bash
reqfind specs
```

```text
brave159     chrome   ok        browser 159 vs ~159 (cadence)
chrome145    chrome   outdated  browser 145 vs ~159 (cadence)  accept-ch
...
okhttp5      app      -         browser unknown
```

`reqfind specs` exits with code 1 when any spec is outdated. That is a reminder to refresh
specs, not an install problem. Outdated specs are left out of discovery automatically.

## Next step

Make your first request: [Quick start](quickstart.md).
