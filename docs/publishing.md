# Publishing reqfind to PyPI

How to build the package, check it, and upload a release to PyPI, and how users install it.
Everything runs from the `reqfind/` folder (the one with `pyproject.toml`).

**An upload is permanent.** PyPI never accepts the same version number twice, even after you
delete a release. Always rehearse on TestPyPI first and bump the version for every upload.

## What ships

| Artifact | Contents |
|---|---|
| wheel (`reqfind-X.Y.Z-py3-none-any.whl`) | the `reqfind/` package: Python modules, `data/profiles.json`, `js/sandbox.js`, the `reqfind` command |
| sdist (`reqfind-X.Y.Z.tar.gz`) | the package, `README.md`, `LICENSE`, `pyproject.toml`, `tests/` (with `tests/data/`) |

Not shipped: `tools/`, `docs/`, `jira.jsonl`, caches (see `MANIFEST.in`). `README.md` becomes the
PyPI project page. Non-Python files are only shipped when `[tool.setuptools.package-data]`
lists them; a new data file that is not listed works from the repo but is missing from installs.

## One-time setup

1. Accounts: create one on https://pypi.org and one on https://test.pypi.org (separate sites,
   separate accounts). Turn on 2FA; PyPI requires it for uploads.
2. API tokens: *Account settings → API tokens → Add API token*, scope "Entire account" for
   the first upload (the project does not exist yet). After the first release, replace it
   with a token scoped to the `reqfind` project only.
3. Store the tokens outside the repo, never in `.env` files that get committed:

   ```bash
   export UV_PUBLISH_TOKEN="pypi-..."          # in the shell for one upload, or a secret manager
   ```

   Tokens start with `pypi-`. The username for token uploads is always `__token__`.

Tools: `uv` (already used in this repo) builds and uploads; no `twine` or `build` install needed.

## Release checklist

```bash
cd reqfind

# 1. version: bump in pyproject.toml, and move the changelog notes under that version in README.md
grep '^version' pyproject.toml

# 2. tests pass
python3 -m pytest -q --ignore=tests/test_live_g2.py --ignore=tests/test_live_capterra.py

# 3. clean build into dist/
rm -rf dist && uv build

# 4. check the files: metadata renders on PyPI, and the wheel has every data file
uvx twine check dist/*
unzip -l dist/*.whl | grep -E "sandbox.js|profiles.json"     # both must be listed

# 5. install the wheel into a fresh venv OUTSIDE the repo and smoke-test it
uv venv /tmp/rq-check && . /tmp/rq-check/bin/activate
uv pip install dist/*.whl
cd /tmp && reqfind --help && python -c "import reqfind; print(reqfind.__file__)"
deactivate; cd -

# 6. rehearse on TestPyPI
uv publish --publish-url https://test.pypi.org/legacy/ --token "$TEST_PYPI_TOKEN" dist/*
uv venv /tmp/rq-test && . /tmp/rq-test/bin/activate
uv pip install --index-url https://test.pypi.org/simple/ \
               --extra-index-url https://pypi.org/simple/ reqfind==X.Y.Z   # deps come from real PyPI
deactivate

# 7. the real upload
uv publish --token "$UV_PUBLISH_TOKEN" dist/*

# 8. tag the release in git
git tag reqfind-vX.Y.Z && git push origin reqfind-vX.Y.Z
```

Step 5 matters: running from the repo hides packaging mistakes, because Python imports the
source folder instead of the installed copy. Running from `/tmp` uses the installed wheel.

## Versions

`MAJOR.MINOR.PATCH`, e.g. `0.2.0`:

- PATCH (`0.2.1`): bug fixes only.
- MINOR (`0.3.0`): new features, or behaviour changes while still `0.x`.
- MAJOR (`1.0.0`): when the public API is declared stable.

Pre-releases for testing (`0.3.0rc1`) are only installed with `pip install --pre`.

A broken release cannot be overwritten. Upload a fixed version, then *yank* the broken one on
pypi.org (*Manage → Releases → Options → Yank*): pip stops picking it unless it is pinned exactly.

## Installing (users)

```bash
pip install reqfind                 # core
pip install "reqfind[all]"          # + httpx, tls-client, geoip
pip install "reqfind==0.2.0"        # pin a version (production, Apify actors, requirements.txt)
pip install -U reqfind              # upgrade
```

`node` on `PATH` is optional and enables the JS challenge sandbox.

In a Scrapy project or Apify actor, add `reqfind==X.Y.Z` (or `reqfind[tls]==X.Y.Z`) to
`requirements.txt` and pin the version, so a new release never changes a running spider.

## Licence

The package is proprietary (`LicenseRef-Proprietary`, see `LICENSE`). Publishing on public PyPI
makes the code downloadable and readable by anyone; the licence only withholds the right to
use or redistribute it. For an internal-only install instead, use the git URL:

```bash
pip install "reqfind @ git+ssh://git@github.com/getdataforme/aashish_webscraping_team.git#subdirectory=reqfind"
```
