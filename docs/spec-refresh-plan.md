# Plan: keeping hello specs current

A hello spec is a frozen copy of one browser version: its TLS ClientHello, HTTP/2 preface and
header order. Browsers ship a major version about every 3–4 weeks, and anti-bot vendors refuse
old ones: Akamai (ufcstore.com, 2026-12-22) refused `chrome145` and `firefox146` at the first
request and let `brave159` / `chromium159` through. Specs therefore have to be refreshed on a
schedule, in **dev**. Prod needs no browser: it ships the spec JSON files and `libreqhello`.

Constraint: browsers are **run, not installed**. Only browsers already on the dev machine (or
unpacked for the capture and deleted afterwards, if allowed) are used.

## Status (2026-12-22)

Current releases (vendor APIs): Chrome 159, Firefox 162.

| Spec | From | Lag | Status |
|---|---|---|---|
| `brave159` | Brave 159 (system) | 0 | current, verified 0 diffs |
| `chromium159` | Chromium 159 (Ubuntu snap) | 0 | current, verified 0 diffs |
| `firefox158` | Firefox 158 (Playwright build) | 4 | **new**, 0 diffs, JA3/JA3N/JA4/peetprint/Akamai/headers equal |
| `firefox156` | Firefox 156 (system snap, geckodriver) | 6 | stale, verified |
| `chrome156` | Chrome for Testing 156 (Playwright) | 3 | **new** via `reqfind specs refresh`: both gates passed, test data saved |
| `chrome145` | Chrome for Testing 145 | 14 | outdated: out of discovery's default order |
| `firefox146` | Firefox 146 (Playwright) | 16 | outdated: out of discovery's default order |

Not reachable without installing a browser: Google Chrome 159 (real Chrome brand at the
current version) and Firefox 159–162.

## Part A: refresh now (done)

| Step | Result |
|---|---|
| A1 drift check of current specs | `brave159`, `chromium159`: 0 fields differ |
| A4 capture the newest installed Firefox | `firefox158`, 0 diffs, all hashes equal |
| A5 tls.peet.ws gate | JA3, JA3N, JA4, peetprint, Akamai H2, header order equal |
| A6 outdated specs | dropped from default discovery (`fingerprint.hello_specs`), still usable by name |
| A7 tests | reference captures in `tests/data/`, picked up automatically by `tests/test_hello.py` |

## Part B: automation (built)

| Step | What | Where |
|---|---|---|
| B1 | find installed browsers and versions (Brave, Chrome, Edge, Chromium snap/deb, Firefox system/snap/Playwright, Chrome for Testing) | `tools/spec_refresh.py: installed()` |
| B2 | per browser: verify its spec, capture a new one, or skip | `plan()`; `reqfind specs list` |
| B3 | capture: ClientHello ×12, HTTP/1.1 headers, tls.peet.ws; Playwright or geckodriver chosen per browser | `capture()` |
| B4 | gates: ClientHello 0 diffs (per-connection fields compared as samples), then JA3N/JA4/peetprint/Akamai/header order; a failed gate deletes the new spec | `gate_hello()`, `gate_peet()` |
| B5 | a passed spec saves `tests/data/{hello,h1,peet}_real_<spec>.json` | `save_testdata()` |
| B6 | `reqfind specs check`: verify only, exit 1 with the drifted field | weekly job |

Run on 2026-12-22 (global `reqfind`): `refresh` captured `chrome156`; `check` verified
`brave159`, `chromium159`, `firefox158`, `firefox156` at 0 diffs. Two problems were found and
fixed. (1) A false drift alarm: Chrome's GREASE ECH length is random among 4 values, and
12 captures can miss one, so per-connection fields are now compared as samples. (2) A newer
Playwright (1.66) cannot drive an older Playwright Firefox build (its h1 click timed out), so
the tool is pinned to the Playwright matching the installed builds (1.58.0).

```bash
reqfind specs list
reqfind specs refresh [--only firefox] [--keep]
reqfind specs check
```

## Part C: next

| Step | What | Needs |
|---|---|---|
| C1 | weekly `reqfind specs check` via cron or systemd timer, with a Telegram alert on exit 1 | a schedule on the dev machine |
| C2 | current Google Chrome 159 and Firefox 162 | the browsers on the dev machine (installed, or unpacked temporarily if allowed) |
| C3 | other OSes: `reqfind specs capture --bundle` on Windows / macOS / iOS / Android, then `reqfind specs import bundle.json` on dev | a capture run on each OS; Safari only from a real Mac or iPhone |
| C4 | warn in `reqfind find` when it is about to print an access string with a stale spec | small change in `find` |
| C5 | ship: bump the package version when specs change; prod re-runs `find` and pastes the new access string | release step |

## Rules

- A spec is shipped only at **0 differences** against the real browser it came from.
- The real browser is the reference, never another library's profile.
- Never edit a spec by hand to "update" a version: a version bump without a new capture is a
  contradiction (UA says 160, TLS says 159) that vendors detect.
- Prod code does not change: it names a spec in its access string; new specs arrive with a new
  package version.
