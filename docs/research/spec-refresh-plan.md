# Keeping hello specs current

A hello spec is a frozen copy of one browser version: its TLS ClientHello, HTTP/2 preface and
header order. Browsers ship a major version about every 3–4 weeks and anti-bot vendors refuse
old ones, so specs have to be refreshed on a schedule, in **dev**. This page tracks what has
been refreshed, the tooling that automates it, and what is still open.

!!! abstract "Summary"
    - Akamai (ufcstore.com, 2026-12-22) refused `chrome145` and `firefox146` at the first
      request and let `brave159` / `chromium159` through: old specs get blocked.
    - Current specs: `brave159` and `chromium159` (lag 0), plus new `firefox158` and
      `chrome156`, all verified at 0 differences against the real browser.
    - `reqfind specs list | refresh | check` automates finding browsers, capturing, gating and
      saving test data (`tools/spec_refresh.py`).
    - Still open: a weekly scheduled check, Google Chrome 159 and Firefox 162, and captures on
      other operating systems.
    - Prod needs no browser: it ships the spec JSON files and `libreqhello`.

    Measured 2026-12-22 on the dev machine (Linux).

!!! note "Constraint: run, never install"
    Browsers are **run, not installed**. Only browsers already on the dev machine (or unpacked
    for the capture and deleted afterwards, if allowed) are used.

## Spec status

Current releases on 2026-12-22 (vendor APIs): **Chrome 159**, **Firefox 162**. "Lag" is the
number of major versions behind the current release.

| Spec | Captured from | Lag | Status |
|---|---|---:|---|
| `brave159` | Brave 159 (system) | 0 | current, 0 diffs |
| `chromium159` | Chromium 159 (Ubuntu snap) | 0 | current, 0 diffs |
| `firefox158` | Firefox 158 (Playwright build) | 4 | **new**, 0 diffs |
| `chrome156` | Chrome for Testing 156 (Playwright) | 3 | **new**, both gates passed |
| `firefox156` | Firefox 156 (system snap, geckodriver) | 6 | stale, verified |
| `chrome145` | Chrome for Testing 145 | 14 | outdated |
| `firefox146` | Firefox 146 (Playwright) | 16 | outdated |

- `firefox158`: JA3, JA3N, JA4, peetprint, Akamai H2 and header order all equal to the real
  browser.
- `chrome156`: made by `reqfind specs refresh`; test data saved.
- Outdated specs (`chrome145`, `firefox146`) are out of discovery's default order but still
  usable by name.
- Not reachable without installing a browser: Google Chrome 159 (the real Chrome brand at the
  current version) and Firefox 159–162.

## Done: refresh by hand

- [x] **A1 Drift check** of current specs: `brave159`, `chromium159` have 0 fields that differ.
- [x] **A4 Capture** the newest installed Firefox: `firefox158`, 0 diffs, all hashes equal.
- [x] **A5 tls.peet.ws gate**: JA3, JA3N, JA4, peetprint, Akamai H2 and header order equal.
- [x] **A6 Outdated specs** dropped from default discovery (`fingerprint.hello_specs`), still
      usable by name.
- [x] **A7 Tests**: reference captures in `tests/data/`, picked up automatically by
      `tests/test_hello.py`.

## Built: automation

All steps live in `tools/spec_refresh.py` and are exposed as `reqfind specs`.

| Step | What | Where |
|---|---|---|
| B1 | find installed browsers and versions | `installed()` |
| B2 | per browser: verify, capture, or skip | `plan()`; `reqfind specs list` |
| B3 | capture a browser | `capture()` |
| B4 | gate the new spec | `gate_hello()`, `gate_peet()` |
| B5 | save test data for a passed spec | `save_testdata()` |
| B6 | verify only (weekly job) | `reqfind specs check` |

- **B1** finds Brave, Chrome, Edge, Chromium (snap/deb), Firefox (system/snap/Playwright) and
  Chrome for Testing.
- **B3** captures the ClientHello ×12, HTTP/1.1 headers and tls.peet.ws; Playwright or
  geckodriver is chosen per browser.
- **B4** has two gates: ClientHello 0 diffs (per-connection fields compared as samples), then
  JA3N / JA4 / peetprint / Akamai / header order. A failed gate deletes the new spec.
- **B5** writes `tests/data/{hello,h1,peet}_real_<spec>.json`.
- **B6** exits 1 and names the drifted field.

```bash
reqfind specs list
reqfind specs refresh [--only firefox] [--keep]
reqfind specs check
```

### First run (2026-12-22)

With the global `reqfind`: `refresh` captured `chrome156`; `check` verified `brave159`,
`chromium159`, `firefox158` and `firefox156` at 0 diffs. Two problems were found and fixed:

1. **False drift alarm.** Chrome's GREASE ECH length is random among 4 values, and 12 captures
   can miss one. Per-connection fields are now compared as samples.
2. **Playwright version mismatch.** A newer Playwright (1.66) cannot drive an older Playwright
   Firefox build (its h1 click timed out). The tool is pinned to the Playwright matching the
   installed builds (1.58.0).

## Next

- [ ] **C1 Weekly check**: `reqfind specs check` via cron or a systemd timer, with a Telegram
      alert on exit 1. Needs a schedule on the dev machine.
- [ ] **C2 Current browsers**: Google Chrome 159 and Firefox 162. Needs the browsers on the dev
      machine (installed, or unpacked temporarily if allowed).
- [ ] **C3 Other OSes**: `reqfind specs capture --bundle` on Windows / macOS / iOS / Android,
      then `reqfind specs import bundle.json` on dev. Needs a capture run on each OS; Safari only
      from a real Mac or iPhone.
- [ ] **C4 Stale-spec warning** in `reqfind find` when it is about to print an access string
      with a stale spec. A small change in `find`.
- [ ] **C5 Ship**: bump the package version when specs change; prod re-runs `find` and pastes
      the new access string. A release step.

## Rules

- A spec is shipped only at **0 differences** against the real browser it came from.
- The real browser is the reference, never another library's profile.
- Never edit a spec by hand to "update" a version: a version bump without a new capture is a
  contradiction (UA says 160, TLS says 159) that vendors detect.
- Prod code does not change: it names a spec in its access string; new specs arrive with a new
  package version.

## Reproduce

```bash
reqfind specs list                      # installed browsers and what each would do
reqfind specs refresh --only firefox    # capture + gates; failed specs are deleted
reqfind specs check                     # verify only; exit 1 names the drifted field
pytest tests/test_hello.py              # reference captures in tests/data/
```

## Limits and risks

- **Only installed browsers.** Without installing, Google Chrome 159 and Firefox 159–162 cannot
  be captured, so Firefox specs lag 4+ versions.
- **Linux only so far.** Windows, macOS, iOS and Android identities need a capture run on that
  OS (C3).
- **Playwright pinning.** The tool depends on Playwright 1.58.0 matching the installed builds;
  upgrading Playwright can break Firefox captures.
- **No schedule yet.** Until C1 runs, drift is found only when someone runs `reqfind specs check`.

## See also

- [Case: ufcstore (Akamai)](case-ufcstore.md): where old specs were refused at the edge
- [Capturing a browser](../profiles/capturing.md)
- [Spec format](../profiles/spec-format.md)
- [Handshake profiles report](handshake-profiles/report.md): item P1-5, automated spec freshness
