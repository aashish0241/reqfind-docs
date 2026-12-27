// Profile search (docs/profiles/search.md). Data: docs/assets/profiles.json, measured by
// `python tools/gen_docs.py --fingerprints` from the ClientHellos reqfind's engine sends.
(function () {
  "use strict";
  const root = document.getElementById("pf-search");
  if (!root) return;
  const base = document.querySelector('script[src*="profile-search.js"]').src.replace(/profile-search\.js.*$/, "");
  const $ = (sel) => root.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let rows = [];

  // every searchable value of a profile, lower case
  const haystack = (r) => [r.access, r.group, r.family, r.ua, r.tls, r.key_shares, r.ech, r.akamai, r.akamai_hash,
    r.captured_from, r.spec_id, r.fp.ja3, r.fp.ja3_hash, r.fp.ja3n_hash, r.fp.ja4, r.http3 ? "http3" : ""]
    .filter(Boolean).join(" ").toLowerCase();

  function matches(r, terms, group, family) {
    if (group && r.group !== group) return false;
    if (family && r.family !== family) return false;
    return terms.every((t) => r._h.includes(t));
  }

  function detail(r) {
    const fp = r.fp || {};
    const line = (k, v) => v ? `<tr><th>${k}</th><td><code>${esc(v)}</code></td></tr>` : "";
    return `<table class="pf-detail">
      ${line("Access string", r.access)}
      ${line("User-Agent", r.ua)}
      ${line("JA4", fp.ja4)}
      ${line("JA3", fp.ja3 || "varies per connection (extension order is shuffled)")}
      ${line("JA3 hash", fp.ja3_hash)}
      ${line("JA3N hash", fp.ja3n_hash)}
      ${line("Akamai HTTP/2", r.akamai || "HTTP/1.1 only")}
      ${line("Akamai hash", r.akamai_hash)}
      ${line("ClientHello bytes", (fp.hello_bytes || []).join(", "))}
      ${line("Handshake id", r.spec_id)}
      ${line("Captured from", r.captured_from)}
      </table>
      <p><code>Client.from_access("${esc(r.access)}")</code></p>`;
  }

  function render() {
    const terms = $("#pf-q").value.toLowerCase().split(/\s+/).filter(Boolean);
    const group = $("#pf-group").value, family = $("#pf-family").value;
    const hits = rows.filter((r) => matches(r, terms, group, family));
    const ids = new Set(hits.map((r) => r.spec_id));
    $("#pf-count").textContent = `${hits.length} of ${rows.length} profiles · ${ids.size} distinct handshakes`;
    $("#pf-body").innerHTML = hits.slice(0, 400).map((r, i) => `
      <tr class="pf-row" data-i="${rows.indexOf(r)}">
        <td><code>${esc(r.access)}</code></td><td>${esc(r.family)}</td><td>${esc(r.tls)}</td>
        <td>${r.ciphers}</td><td>${esc(r.key_shares)}</td><td><code>${esc(r.fp.ja4 || "")}</code></td>
        <td>${r.http3 ? "yes" : ""}</td></tr>`).join("");
  }

  $("#pf-body").addEventListener("click", (e) => {
    const tr = e.target.closest(".pf-row");
    if (!tr) return;
    const next = tr.nextElementSibling;
    if (next && next.classList.contains("pf-open")) { next.remove(); return; }
    const r = rows[+tr.dataset.i];
    tr.insertAdjacentHTML("afterend", `<tr class="pf-open"><td colspan="7">${detail(r)}</td></tr>`);
  });

  fetch(base + "profiles.json").then((x) => x.json()).then((data) => {
    rows = data.profiles.map((r) => Object.assign(r, { _h: haystack(r) }));
    const opts = (key) => [...new Set(rows.map((r) => r[key]))].sort()
      .map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join("");
    $("#pf-group").insertAdjacentHTML("beforeend", opts("group"));
    $("#pf-family").insertAdjacentHTML("beforeend", opts("family"));
    const q = new URLSearchParams(location.search).get("q");
    if (q) $("#pf-q").value = q;
    ["#pf-q", "#pf-group", "#pf-family"].forEach((s) => $(s).addEventListener("input", render));
    render();
  }).catch((err) => { $("#pf-count").textContent = "Could not load profiles.json: " + err; });
})();
