# reqfind documentation

The public documentation website of reqfind, a Python request client that finds, per host, the
access method that works (HTTP client, browser impersonation profile, custom TLS/HTTP2
handshake, warm-up, proxy) and caches it.

reqfind itself is proprietary and distributed privately; this repository holds only the
documentation. The pages are written in the reqfind repository and copied here with
`tools/publish_docs.py`; edit them there. Every push to `main` builds the site with MkDocs
Material and deploys it to GitHub Pages.

    pip install -r requirements.txt
    mkdocs serve        # http://127.0.0.1:8000
