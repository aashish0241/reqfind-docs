# reqfind documentation (private)

The documentation of reqfind, a Python request client that finds, per host, the access method
that works (HTTP client, browser impersonation profile, custom TLS/HTTP2 handshake, warm-up,
proxy) and caches it.

**This repository is private and the docs are not published.** There is no public website:
GitHub Pages is switched off. Read the Markdown files under `docs/` here on GitHub, or build
and browse the site locally:

    pip install -r requirements.txt
    mkdocs serve        # http://127.0.0.1:8000

The pages are written in the private reqfind repository (`docs/` and `mkdocs.yml`) and
copied here; edit them there. This copy matches reqfind commit `112d563` (version 1.0.0 plus
unreleased changes, see docs/development/changelog.md).
