# reqfind documentation

Source of the reqfind documentation site: **https://aashish0241.github.io/reqfind-docs/**

reqfind is a Python request client that finds, per host, the access method that works (HTTP
client, browser impersonation profile, custom TLS/HTTP2 handshake, warm-up, proxy) and caches it.

This repository holds only the documentation. It is generated from the private reqfind repository
(`tools/publish_docs.py`); edit the pages there. Every push to `main` builds the site with MkDocs
Material and deploys it to GitHub Pages.

    pip install -r requirements.txt
    mkdocs serve        # http://127.0.0.1:8000
