# Releasing

This page is for maintainers. It explains how a reqfind version is built, checked and published.
reqfind is private: releases are **GitHub releases of the private repository**, with the wheel
and source archive attached. Nothing is uploaded to PyPI. Users install the wheel as described in
[Installation](../getting-started/installation.md).

!!! warning "Never upload reqfind to PyPI"
    PyPI is public and keeps every upload forever. reqfind's code and the native engine are
    proprietary. Release only through the private GitHub repository.

## What a release contains

| File | Contents |
|---|---|
| `reqfind-X.Y.Z-py3-none-manylinux_2_34_x86_64.whl` | the `reqfind/` package with the native engine `libreqhello.so`, the specs and data files, the JS sandbox and the `reqfind` command. Installs on Linux x86-64 with glibc 2.34+ |
| `reqfind-X.Y.Z.tar.gz` | source archive: the package, `README.md`, `LICENSE`, `pyproject.toml`, `tests/`. It has **no engine** and no `native-src/`, so an install from it has no `hello/` recipes |
| `libreqfind-X.Y.Z-linux_x86_64.so` | the all-in-one C library built from Rust (`bindings/rust-so`): engine and every profile inside, for any language. See [Shared library](../bindings/shared-library.md) |
| `libreqfind-go-X.Y.Z-linux_x86_64.so` | the same C library built from Go (`bindings/go-so`) |
| `reqfind.h` | the C header for both libraries |
| `SHA256SUMS` | checksums of all files above |

- Not shipped: `tools/`, `docs/`, `native-src/`, `bindings/` and caches (see `MANIFEST.in`).
- Non-Python files are only shipped when `[tool.setuptools.package-data]` in `pyproject.toml`
  lists them. A new data file that is not listed works from the repository but is missing from
  installs; `tools/build_release.py` checks the important ones.

### Why the wheel is tagged for Linux

The wheel carries a compiled library (cgo), so it only works on the platform it was built on.
`tools/build_release.py` retags it from `py3-none-any` to `py3-none-manylinux_<glibc>_<arch>`,
reading the glibc level from the library. pip then refuses to install it on macOS, Windows, ARM
or an older Linux, instead of installing a package whose engine cannot load. See
[Wheels and platforms](building.md#wheels-and-platforms).

## Before the first release

1. **Repository.** The code lives in a private GitHub repository. Give every user who should
   install reqfind read access (a team in the organisation is easiest).
2. **Tools on the release machine.** Linux x86-64, `uv`, Go 1.27.5 or newer (for
   `tools/build_hello.py`), a Rust toolchain (`cargo`, for `bindings/rust-so`), Python 3.11+ to
   run the release script, and the
   [GitHub CLI](https://cli.github.com/) logged in with write access (`gh auth login`).
3. **Remote.** `git remote -v` must show the private repository as `origin`.

## Release checklist

Work through these steps in order. `X.Y.Z` stands for the new version, for example `1.0.0`.

### 1. Bump the version

Set the same version in five places:

- `version` in `pyproject.toml`
- `__version__` in `reqfind/__init__.py`
- `version` in `bindings/rust/Cargo.toml` (Rust crate)
- `version` in `bindings/rust-so/Cargo.toml` (`libreqfind.so`, reported as `reqfind-so/X.Y.Z`)
- `fullVersion` in `native-src/hello/profiles_abi.go` (`libreqfind-go.so`, reported as `reqfind-go/X.Y.Z`)

The release script refuses to run when they differ.

### 2. Update the changelog

In [the changelog](changelog.md), move the *Unreleased* notes under a new `## X.Y.Z (date)`
heading, and leave an empty *Unreleased* section at the top.

### 3. Run the tests and the linter

```bash
pytest
ruff check reqfind tests tools
```

The suite uses local servers only. Read the skip list: a skipped engine test usually means the
library or a dev package is missing.

### 4. Build and check the release files

Rebuild the engine and both C libraries, so all of them carry the same engine and version, then
run the release script:

```bash
python tools/build_hello.py               # libreqhello (Python wheel)
python tools/build_hello.py --profiles    # bindings/go-so/dist/libreqfind-go.so
(cd bindings/rust-so && ./build.sh)       # bindings/rust-so/dist/libreqfind.so (embeds libreqhello)
python tools/build_go.py                  # keep the Go package in sync with the engine
python tools/build_release.py --skip-engine
```

Also run the binding tests: `cargo test` in `bindings/rust` and `bindings/rust-so`, and
`go test ./...` in `bindings/go`.

The script:

1. checks that the five versions agree and that the tag `vX.Y.Z` does not exist yet;
2. rebuilds `libreqhello` from `native-src/hello` (`tools/build_hello.py`); pass
   `--skip-engine` to use the library already in `reqfind/native/lib/`;
3. builds the wheel and the source archive into a clean `dist/` with `uv build`;
4. retags the wheel for this platform (see [above](#why-the-wheel-is-tagged-for-linux));
5. checks that the wheel holds the engine, the specs, the data files and the JS sandbox;
6. installs the wheel into a fresh virtual environment outside the repository, imports it,
   checks the version and that the engine loads, and runs `reqfind --help`;
7. checks that both C libraries report `X.Y.Z` and copies them, with `reqfind.h`, into `dist/`
   under versioned names (`--no-bindings` leaves them out);
8. writes `dist/SHA256SUMS`.

!!! note "Why the smoke test runs outside the repository"
    Inside the checkout, Python imports the source folder instead of the installed wheel, so a
    missing data file would go unnoticed.

### 5. Commit and tag

```bash
git add -A
git commit -m "release: reqfind X.Y.Z"
git tag -a vX.Y.Z -m "reqfind X.Y.Z"
git push origin main vX.Y.Z
```

### 6. Create the GitHub release

Write the release notes (the changelog section of this version is a good start) into a file,
then:

```bash
gh release create vX.Y.Z dist/reqfind-X.Y.Z-*.whl dist/reqfind-X.Y.Z.tar.gz \
    dist/libreqfind-*X.Y.Z-linux_x86_64.so dist/reqfind.h dist/SHA256SUMS \
    --title "reqfind X.Y.Z" --notes-file notes.md
```

### 7. Check the release

From another machine or a clean directory, as a user would:

```bash
gh release download vX.Y.Z --repo OWNER/reqfind --pattern "*.whl"
python -m venv /tmp/rf && /tmp/rf/bin/pip install ./reqfind-X.Y.Z-*.whl
/tmp/rf/bin/python -c "import reqfind, reqfind.native as n; print(reqfind.__version__, n.available())"
```

## Versions

Versions follow `MAJOR.MINOR.PATCH`:

| Change | Bump | Example |
|---|---|---|
| Bug fixes, new or refreshed specs and profiles | PATCH | `1.0.0` to `1.0.1` |
| New features that keep old code working | MINOR | `1.0.1` to `1.1.0` |
| Changes that break existing code or access strings | MAJOR | `1.1.0` to `2.0.0` |

- Pre-releases use a suffix, for example `1.1.0rc1`, and are created with
  `gh release create ... --prerelease`.
- A tag is never moved. If a release is broken, publish a new version with the fix and mark the
  broken release in its notes; delete it only if nobody has installed it.

## See also

- [Installation](../getting-started/installation.md): how users install a release
- [Building the native library](building.md): `tools/build_hello.py`, patches, platforms
- [Changelog](changelog.md)
- [License](../license.md)
