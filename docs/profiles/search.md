# Profile search

Search every impersonation profile reqfind ships (captured `hello/` specs, the curl_cffi, tls-client
and wreq ports, and the Apple app profiles) by name, browser, version, operating system, User-Agent,
or by fingerprint: **JA4**, **JA3** / **JA3N** hash, **Akamai HTTP/2** string or hash. Click a row
for its full fingerprints and the access string to use it.

The fingerprints are **measured**: `python tools/gen_docs.py --fingerprints` runs every distinct
handshake through reqfind's engine against a local socket and computes them from the ClientHello
bytes that were actually sent. Profiles with a Chrome-style extension shuffle have a different JA3
on every connection, so only their JA3N (sorted extensions) and JA4 are listed.

!!! tip "Search tips"
    Words are combined with AND: `safari ios 26`, `firefox windows`, `X25519MLKEM768 okhttp`.
    Paste a fingerprint to find who sends it: `t13d1517h2_8daaf6152771_33f857a189cb`,
    `8527da8b8a640065e72ec6b6f99764f3`. Link a search with `?q=...`.

<div id="pf-search" markdown="0">
  <div class="pf-controls">
    <input id="pf-q" type="search" placeholder="Name, browser, OS, User-Agent, JA4, JA3 hash, Akamai…" autocomplete="off">
    <select id="pf-group"><option value="">All groups</option></select>
    <select id="pf-family"><option value="">All families</option></select>
  </div>
  <div id="pf-count">Loading…</div>
  <div class="md-typeset__table">
  <table>
    <thead><tr><th>Access string</th><th>Family</th><th>TLS</th><th>Ciphers</th><th>Key shares</th><th>JA4</th><th>HTTP/3 block</th></tr></thead>
    <tbody id="pf-body"></tbody>
  </table>
  </div>
</div>

Groups: `hello` captured browser specs · `curl` curl_cffi port · `tls` tls-client port · `wreq` wreq
port · `apple` iPhone/Mac app clients. See [Profile families](families.md) and the static
[Profile catalog](catalog.md).
