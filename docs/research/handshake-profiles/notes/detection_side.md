# Detection side of HTTP client impersonation (as of 2026-12-27)

Research method note: only a URL-fetch tool was available (no web search), so coverage is limited to primary pages fetched directly (FoxIO, Cloudflare blog/docs, Fastly, Scrapfly, curl_cffi docs). Several requested vendor sources (DataDome returned HTTP 403; Akamai's Black Hat HTTP/2 whitepaper came back as unparsable PDF) could not be read. Anything not verified from a fetched page is listed under Gaps, labelled as an unverified lead, and is not stated as fact.

## 1. Current fingerprint formats and which vendors use them

### Takeaway
JA3 still exists but has been largely replaced by JA4 (sorted, locality-preserving a_b_c format). JA4 is now built into almost every major CDN/WAF: Cloudflare, AWS (CloudFront and WAF), Akamai, Fastly, Google Cloud, Azure Front Door, Vercel, bunny.net and others. Cloudflare goes further and adds aggregated, per-fingerprint "JA4 Signals" over the past hour. Those signals reward fingerprints that look like real browser populations and penalise fingerprints whose traffic is mostly non-browser.

### Cited Findings
**JA3**
- JA3 (Salesforce, 2017) hashes the ordered values of TLS version, cipher suites, extensions, supported groups and EC point formats from the ClientHello. Implementations MD5-hash this string. — [Fastly, Jul 20 2022](https://www.fastly.com/blog/the-state-of-tls-fingerprinting-whats-working-what-isnt-and-whats-next); [Scrapfly](https://scrapfly.io/blog/posts/how-to-avoid-web-scraping-blocking-tls)
- JA3 implementations disagree with each other. ja3er dropped the ALPS extension (BoringSSL's application_settings, then unregistered with IANA) and mis-encoded x448 as 1035 instead of 30. Fastly therefore advised defenders not to rely on ja3er. (2022 information.) — [Fastly](https://www.fastly.com/blog/the-state-of-tls-fingerprinting-whats-working-what-isnt-and-whats-next)
- Cloudflare gives three reasons JA3 "became less useful": Chrome's extension randomisation, inconsistent results across tools, and scope limited to the ClientHello with no QUIC support. — [Cloudflare blog "JA4 fingerprints and inter-request signals", published 2024-08-12, modified 2026-07-15](https://blog.cloudflare.com/ja4-signals/)

**JA4 and the JA4+ suite**
- JA4 launched in September 2023. Its format, using Chrome on Linux as the example: `t13d1516h2_8daaf6152771_02713d6af862`.
  - Section a: protocol (t = TCP, q = QUIC, d = DTLS), TLS version (highest non-GREASE supported version), SNI flag (d = domain, i = IP), cipher count, extension count, first ALPN.
  - Section b: truncated SHA-256 of the cipher list, sorted in hex order.
  - Section c: truncated SHA-256 of the sorted extensions plus the signature algorithms in their original order.
  - GREASE values are excluded throughout.
  — [Cloudflare](https://blog.cloudflare.com/ja4-signals/)
- FoxIO says it sorts extensions because of Chrome's 2023 randomisation, and adds the signature algorithms to keep uniqueness. JA4 fingerprints "will change as application TLS libraries are updated, about once a year." — [FoxIO JA4 README](https://github.com/FoxIO-LLC/ja4)
- Example JA4 values from FoxIO's README:
  - Chrome over TCP: `t13d1517h2_8daaf6152771_cb7bf5808d99`
  - Chrome over QUIC: `q13d0312h3_55b375c5d22e_178839b6cec1`

  Note that the TCP example shows 17 extensions, against the 16 in Cloudflare's older example. This reflects newer Chrome extensions. — [FoxIO JA4 README](https://github.com/FoxIO-LLC/ja4)
- Sorting the ciphers deliberately defeats "cipher stunting", where a client randomises its cipher order. Because of the a_b_c format, GreyNoise could track a scanner that rotated one cipher by matching on JA4_ac and ignoring b. — [FoxIO README](https://github.com/FoxIO-LLC/ja4)
- The JA4+ suite comprises:
  - JA4S: server response
  - JA4H: HTTP client
  - JA4L / JA4LS: latency and light distance
  - JA4X: X.509 certificate generation
  - JA4SSH
  - JA4T / JA4TS / JA4TScan: TCP
  - JA4D / JA4D6: DHCP
  - JA4N: NTP
  - JA4Scan-TLS and JA4Scan-QUIC: active scanners

  JA4 itself is BSD-3 licensed. The others are patent-pending under the FoxIO License 1.1, and monetising them needs an OEM license. — [FoxIO README](https://github.com/FoxIO-LLC/ja4)
- JA4H:
  - It is computed per HTTP request.
  - JA4H_ab identifies the application for a given method.
  - FoxIO: "The lack of an Accept-Language is a clear indication that the application is not human interactive, ergo a bot."
  - JA4H_c is a cookie-name fingerprint, the same for all clients of one site, so discrepancies are suspicious.
  - JA4H_d tracks the individual user.
  — [FoxIO blog, Sep 26 2023](https://foxio.io/blog/ja4-network-fingerprinting)
- JA4L estimates client–server distance from handshake latency. Its JA4L_b part carries the TTL: initial TTLs are 128 for Windows, 64 for Mac/Linux/phones and 255 for network gear, which hints at the OS. FoxIO suggests a session should be revoked if the cookie (JA4H_d) suddenly changes location, OS (JA4L) and application (JA4/JA4H_ab). — [FoxIO blog](https://foxio.io/blog/ja4-network-fingerprinting)
- JA4X fingerprints how a certificate was generated. Because TLS 1.3 encrypts certificates, JA4X is mostly useful on proxies and NDR tools. It is not relevant to client impersonation. — [FoxIO blog](https://foxio.io/blog/ja4-network-fingerprinting)

**Vendor adoption**
- FoxIO's README lists JA4 support at:
  - Cloudflare, Fastly ("JA4+, ask for it"), AWS CloudFront (Oct 2024), AWS WAF (Mar 2025, including JA3/JA4 aggregation in rate-based rules)
  - Akamai (JA4 fingerprint settings in its application-security API), Google Cloud Armor, Google Cloud load balancers (Jul 2025), Azure Front Door
  - Vercel, ngrok, bunny.net, Auth0, F5 BIG-IP / F5 Distributed Cloud, HAProxy plugins (JA4/JA4H), an NGINX module, Zscaler, Palo Alto
  - and others.
  — [FoxIO README](https://github.com/FoxIO-LLC/ja4) (with linked vendor pages, e.g. [AWS WAF announcement](https://aws.amazon.com/about-aws/whats-new/2025/03/aws-waf-ja4-fingerprinting-aggregation-ja3-ja4-fingerprints-rate-based-rules/), [Akamai techdocs](https://techdocs.akamai.com/application-security/reference/get-ja4-fingerprint-settings), [Fastly VCL var](https://www.fastly.com/documentation/reference/vcl/variables/client-connection/tls-client-ja4/))

**Cloudflare specifics**
- Cloudflare exposes JA3/JA4 to Enterprise Bot Management customers in WAF custom rules, Transform Rules, Workers (`request.cf.botManagement`), logs and analytics. Two suggested uses:
  - block or challenge an attack's JA3;
  - allow a mobile app's fixed JA3 while challenging everything else.
  — [Cloudflare docs, modified 2026-05-06](https://developers.cloudflare.com/bots/additional-configurations/ja3-ja4-fingerprint/)
- With TLS session resumption, "subsequent connections ... no further fingerprint calculation" is done, so JA3/JA4 can be empty on resumed connections. — [Cloudflare docs](https://developers.cloudflare.com/bots/additional-configurations/ja3-ja4-fingerprint/)
- JA4 Signals are inter-request features computed over the last hour of Cloudflare's global traffic. Cloudflare analyses more than 15M unique JA4s per day, drawn from over 500M user agents. The fields are:
  - `browser_ratio_1h`
  - `cache_ratio_1h`
  - `h2h3_ratio_1h`
  - `heuristic_ratio_1h`
  - `reqs_quantile_1h`, `ips_quantile_1h`
  - `uas_rank_1h`, `paths_rank_1h`, `reqs_rank_1h`, `ips_rank_1h`

  Example values for latest Chrome: browser_ratio 0.942, h2h3_ratio 0.987. — [Cloudflare blog](https://blog.cloudflare.com/ja4-signals/); [Cloudflare docs](https://developers.cloudflare.com/bots/additional-configurations/ja3-ja4-fingerprint/)
- Cloudflare's bot scoring layers:
  - Heuristics engine: matches every request against "a growing database of malicious fingerprints".
  - JavaScript Detections: an invisible JS injection that identifies headless browsers.
  - Adaptive Intelligence: a supervised ML model, frequently retrained, producing a 1–99 score from headers, session characteristics and browser signals. It accounts for "the majority of all bot detections".
  - `__cf_bm` cookie: smooths a single user's score across requests.
  - The legacy Anomaly Detection engine has been retired.
  — [Cloudflare docs, modified 2026-11-05](https://developers.cloudflare.com/bots/concepts/bot-detection-engines/)

**Validation tools**
- Tools that check JA3 and the Akamai HTTP/2 fingerprint:
  - fp.impersonate.pro, which also has an HTTP/3 endpoint at `/api/http3`
  - tls.browserleaks.com/json
  - tls.peet.ws/api/all
  - Scrapfly's browser-fingerprint tool

  curl_cffi says JA3 and Akamai fingerprints "are not comprehensive" and that other fields (its `extra_fp`) can also be detected. — [curl_cffi FAQ](https://curl-cffi.readthedocs.io/en/latest/impersonate/faq.html)

### Inferences
- For a multi-profile client, JA4 (not JA3) is the identity detectors key on. Two profiles that differ only in extension order are the same JA4. Profiles that differ in cipher set, extension set, signature algorithms or ALPN are distinct JA4s and will be scored separately.
- Cloudflare's JA4 Signals mean a fingerprint is judged by its global population. A correct current-Chrome JA4 inherits a high browser_ratio. A rare or stale JA4 with few UAs, low browser_ratio and high heuristic_ratio is penalised even if the request otherwise looks clean.
- `uas_rank_1h` and `ips_rank_1h` show that Cloudflare tracks how many UAs and IPs pair with each JA4. Pairing a JA4 with a UA that real traffic never pairs it with is measurable.

### Gaps
- Exact Akamai HTTP/2 fingerprint format. The Black Hat EU 2017 whitepaper did not parse. Unverified lead: the format is `SETTINGS|WINDOW_UPDATE|PRIORITY|pseudo-header order`.
- I could not fetch any documentation of "peetprint" (tls.peet.ws's own hash).
- How Akamai Bot Manager, DataDome, Kasada and HUMAN weight TLS/HTTP2 fingerprints: no primary source was obtained, and DataDome's page returned 403. Akamai's JA4 API page is linked but was not read.
- JA3N (normalised/sorted JA3) is referenced in the curl_cffi FAQ, but I fetched no formal definition.

## 2. New signals 2023–2026 (extension shuffle, PQ key shares, ECH, ALPS, trust anchors, QUIC, TCP)

### Takeaway
Chrome's extension permutation (Chrome 110, early 2023) broke raw JA3 and pushed the industry to sorted fingerprints (JA4, JA3N). Post-quantum hybrid key shares make ClientHellos larger and version-specific. ECH hides the inner ClientHello from intermediaries, but not from the terminating server (e.g. Cloudflare), which decrypts it. TCP SYN fingerprinting (JA4T, p0f lineage) exposes OS and proxy/VPN MSS overhead. That creates a cross-layer OS consistency check that TLS impersonation cannot fix.

### Cited Findings
- In early 2023, Chromium began shuffling TLS extension order to disrupt JA3 and make the TLS ecosystem "more robust to changes". — [Cloudflare](https://blog.cloudflare.com/ja4-signals/); [FoxIO README](https://github.com/FoxIO-LLC/ja4) (citing [chromestatus 5124606246518784](https://chromestatus.com/feature/5124606246518784))
- curl_cffi: "If you were thinking about ja3, and not ja3n, then the fingerprints is already randomized, due to the extension permutation feature introduced in Chrome 110." — [curl_cffi FAQ](https://curl-cffi.readthedocs.io/en/latest/impersonate/faq.html)
- Post-quantum key agreement:
  - As of early 2024, Chrome had enabled hybrid X25519 + Kyber/ML-KEM-768 for 10% of users, about 1.8% of Cloudflare's TLS 1.3 connections, over 99% of them from Chrome. Cloudflare expected double-digit adoption by the end of 2024.
  - Chrome sends the PQ key share "the fast way": immediately, in the first ClientHello, rather than waiting for a HelloRetryRequest.
  - The ML-KEM-768 client share is 1,184 bytes, against 32 bytes for X25519, so the ClientHello no longer fits in one packet. That broke some middleboxes.
  — [Cloudflare blog "The state of the post-quantum Internet", early 2024 (dated)](https://blog.cloudflare.com/pq-2024/)
- ECH:
  - ECH splits the ClientHello into an outer part (shared SNI `cloudflare-ech.com`, non-sensitive parameters) and an encrypted inner ClientHello holding the real SNI.
  - The inner ClientHello "can only be read by Cloudflare". Intermediaries see identical-looking handshakes.
  - ECH is enabled by default on Cloudflare Free zones.
  - Networks can disable it by stripping ECH configs from DNS HTTPS records (Chrome) or via the `use-application-dns.net` canary (Firefox).
  — [Cloudflare docs, modified 2026-04-17](https://developers.cloudflare.com/ssl/edge-certificates/ech/)
- JA4T fingerprints the TCP SYN: window size, ordered TCP options, MSS and window scale. Example for Windows 11: `64240_2-1-3-1-1-4_1460_8`.
  - Windows does not use TCP option 8 (timestamps); Unix-based OSes do. iOS ends its option list with option 0.
  - An MSS below 1460 indicates tunnel, VPN or proxy overhead, and specific mobile carriers have distinctive MSS values.
  - Through a proxy, the server sees the proxy's TCP fingerprint, not the client's.
  — [FoxIO JA4T blog, Apr 23 2024](https://foxio.io/blog/ja4t-tcp-fingerprinting); [FoxIO README](https://github.com/FoxIO-LLC/ja4)
- FoxIO recommends combining unusual JA4T with unusual JA4 or JA4H for zero-false-positive rules. Its example is a scanner advertising TLS 1.1 with ALPN, an impossible combination. — [FoxIO JA4T blog](https://foxio.io/blog/ja4t-tcp-fingerprinting)
- JA4 covers QUIC (q prefix). Fastly noted (2022) the earlier CYU hash for QUIC fingerprinting, implemented in Zeek and Suricata. — [FoxIO blog](https://foxio.io/blog/ja4-network-fingerprinting); [Fastly](https://www.fastly.com/blog/the-state-of-tls-fingerprinting-whats-working-what-isnt-and-whats-next)
- Cloudflare's `h2h3_ratio_1h` signal measures the share of HTTP/2 + HTTP/3 requests per JA4. For real Chrome it is about 0.99, so an HTTP/1.1-heavy client under a Chrome JA4 is anomalous. — [Cloudflare](https://blog.cloudflare.com/ja4-signals/)

### Inferences
- A curl/BoringSSL-based Chrome profile must emit an X25519MLKEM768 share, plus its supported_groups entry, matching the Chrome version claimed in the UA. Recent Chrome JA4s include it, and its presence changes the extension/group content and the record size.
- With ECH at a Cloudflare-terminated site, Cloudflare still computes the fingerprint from what it decrypts. ECH gives no evasion benefit against the terminating CDN.

  Conversely, a client that does not attempt ECH (or GREASE ECH, where the real browser would) differs from current Chrome.

  This is unverified: I found no Cloudflare source stating whether bot JA4 is computed from the inner or outer ClientHello.
- When requests go through a proxy, the origin sees the proxy host's JA4T and TTL. A Windows Chrome UA arriving with a Linux TCP SYN (timestamps option, TTL about 64) and a datacenter MSS is a cross-layer mismatch that the HTTP client cannot correct.

### Gaps
None of these were confirmed from a fetched primary source:
- Trust Anchor IDs extension (0xCA34): Chrome rollout status and use by detectors.
- ALPS codepoint change: 17513 → 17613 (new_alps) in Chrome around v131+. Unverified lead.
- Chrome's QUIC "chaos protection" (randomising CRYPTO frame splitting and padding in Initial packets) and QUIC transport-parameter fingerprinting.
- Whether GREASE ECH is sent by default by Chrome. Unverified lead: Chrome has sent GREASE ECH since about v117–118.
- Current X25519MLKEM768 codepoint (0x11EC) and its replacement of the Kyber draft (0x6399) in Chrome 131 (Nov 2024). Unverified lead from background knowledge.
- No 2023–2026 academic papers on TLS/QUIC fingerprinting of bots were retrieved.

## 3. Cross-layer consistency checks and multi-profile rotation

### Takeaway
Detectors combine the TLS fingerprint with HTTP-layer fingerprints (JA4H: header set, Accept-Language, cookies), TCP/OS fingerprints (JA4T/TTL), per-fingerprint population statistics (JA4 Signals) and per-IP/per-session history (`__cf_bm`). Vendors use allowlists of real browser fingerprints. That makes randomised or rare profiles worse than one coherent, current, popular profile, and makes rapid fingerprint churn per IP or session an anomaly in itself.

### Cited Findings
- "As far as we know, most websites use an allowlist, not a blocklist to filter out bot traffic. So do not expect random ja3 fingerprints would work in the wild." — [curl_cffi FAQ](https://curl-cffi.readthedocs.io/en/latest/impersonate/faq.html)
- "You should not try to generate a customized random fingerprints... for a given browser version, the fingerprints are fixed. If you create a new random fingerprints, the server is easy to know that you are not using a typical browser." Random JA3 strings are also often invalid; for example, TLS 1.3 ciphers must come first and GREASE must be the first extension. — [curl_cffi FAQ](https://curl-cffi.readthedocs.io/en/latest/impersonate/faq.html)
- Choosing among real versions is acceptable, but "be aware of the browser market share, very old versions are not good choices." — [curl_cffi FAQ](https://curl-cffi.readthedocs.io/en/latest/impersonate/faq.html)
- The UA must match the profile's OS. curl_cffi ships macOS UAs and says "Fingerprints are generally the same across desktop OSes"; to look like Windows, "update the user-agent and other related headers". — [curl_cffi FAQ](https://curl-cffi.readthedocs.io/en/latest/impersonate/faq.html)
- Since curl-impersonate was posted on Hacker News, "some features and behaviors of curl_cffi is being detected by professional players". The maintainers stopped fixing some niche behaviours in public. — [curl_cffi FAQ](https://curl-cffi.readthedocs.io/en/latest/impersonate/faq.html)
- A missing Accept-Language marks a non-interactive client in JA4H. JA4H_c (cookie names) should be identical for all clients of one site. — [FoxIO blog](https://foxio.io/blog/ja4-network-fingerprinting)
- Cloudflare ranks each JA4 by the number of distinct UAs, IPs and paths seen with it (`uas_rank_1h`, `ips_rank_1h`, `paths_rank_1h`). It uses the `__cf_bm` cookie to compute a per-user request pattern that smooths the bot score across that user's requests. — [Cloudflare blog](https://blog.cloudflare.com/ja4-signals/); [Cloudflare bot engines](https://developers.cloudflare.com/bots/concepts/bot-detection-engines/)
- FoxIO's session-hijack logic flags a session whose application fingerprint (JA4 / JA4H_ab), OS (JA4L TTL) and location change abruptly. FoxIO advises looking for "dramatic changes" rather than allowlisting fixed fingerprints. — [FoxIO blog](https://foxio.io/blog/ja4-network-fingerprinting)
- Scrapfly (undated evergreen post): anti-bot services keep "massive JA3 fingerprint databases" to whitelist browser-like fingerprints and blacklist scraper ones. With real browsers at scale, "diverse collection of browser/operating-system versions can help to spread out connection through multiple fingerprints". — [Scrapfly](https://scrapfly.io/blog/posts/how-to-avoid-web-scraping-blocking-tls)

### Inferences
- Within one cookie session or one IP, switching TLS profile between requests reproduces exactly the "application changed mid-session" pattern FoxIO describes for hijack detection. That pattern is cheap to detect with `__cf_bm` plus JA4. The low-risk pattern is a sticky mapping, one profile per session and per IP or proxy exit, with a coherent bundle:
  - TLS JA4
  - HTTP/2 SETTINGS and header order
  - UA
  - sec-ch-ua
  - Accept-Language
  - OS-consistent TCP
- Spreading load across a small set of popular, current profiles, each bound to its own IPs and sessions, matches practitioner advice (Scrapfly, curl_cffi). Many rare or old profiles on one IP raise per-IP fingerprint cardinality and land on low-population JA4s.
- Accept-Language should be plausible for the exit IP's country. This is an inference; I found no fetched source documenting vendors' Accept-Language-vs-geo checks.

### Gaps
- No primary source quantified how anti-bot vendors score fingerprint churn per IP. The inference rests on Cloudflare's per-JA4 IP/UA ranks and FoxIO's session logic.
- sec-ch-ua vs TLS consistency checks, header-order checks, and Accept-Language vs IP geolocation were not documented in any fetched vendor page.
- Specific stale-version thresholds (e.g. "older than N Chrome major versions is flagged") were not found.

## 4. JavaScript device checks and IP reputation: limits of TLS impersonation

### Takeaway
TLS/HTTP impersonation only gets a request past passive network fingerprinting. Cloudflare's JS Detections and challenges, and equivalent vendor scripts, test the JavaScript runtime itself, which a non-browser HTTP client does not have. IP reputation and fingerprint blocklists apply regardless of how good the handshake is.

### Cited Findings
- curl_cffi cannot change JavaScript fingerprints: "JavaScript fingerprints are generated using JavaScript APIs provided by real browsers. curl_cffi is a python binding to a C library, with no browser or JavaScript runtime." It points users to anti-detect browsers or Playwright stealth instead. — [curl_cffi FAQ](https://curl-cffi.readthedocs.io/en/latest/impersonate/faq.html)
- Cloudflare's JavaScript Detections engine injects invisible client-side JS to identify headless browsers and malicious fingerprints, then "either blocks, challenges, or passes requests to other engines". — [Cloudflare bot engines](https://developers.cloudflare.com/bots/concepts/bot-detection-engines/)
- Cloudflare notes that fingerprints "can be easily spoofed", which is why it layers inter-request JA4 Signals and ML on top of them. — [Cloudflare blog](https://blog.cloudflare.com/ja4-signals/)
- Headless mode in Selenium, Playwright or Puppeteer does not change the TLS fingerprint, so JA3/TLS cannot detect headlessness. Detecting it requires the JS layer. — [Scrapfly](https://scrapfly.io/blog/posts/how-to-avoid-web-scraping-blocking-tls)

### Inferences
- On sites protected by JS challenges, a pure HTTP impersonation client will fail no matter which profile is used. That includes Cloudflare managed challenge/Turnstile, and (per general knowledge, unverified here) DataDome's i.js / device check, Kasada and the Akamai sensor. A practical design needs a browser fallback, or reuse of cookies solved by a browser, which then must keep the same TLS profile, UA and IP to remain consistent.
- A profile change will not undo an IP-level block (e.g. DataDome "blocked visitor"); a different exit IP is needed.

### Gaps
- I retrieved no primary technical documentation on DataDome i.js, Kasada (ips.js / x-kpsdk headers), Akamai sensor_data (`_abck` cookie) or HUMAN/PerimeterX (`_px` cookies). The DataDome page returned 403, and the other vendors were not reached within the call budget.
- How Turnstile and managed challenge bind clearance cookies (`cf_clearance`) to IP, UA or TLS fingerprint was not verified.

## 5. Practitioner recommendations for choosing and rotating impersonation profiles

### Takeaway
Practitioners converge on five points:
- Copy exact real-browser fingerprints; never randomise them.
- Prefer current, high-market-share versions.
- Keep the UA and headers consistent with the profile's OS.
- Validate against fingerprint echo services.
- Treat JA4 changes as roughly annual, so profiles must be refreshed as browsers update.

### Cited Findings
- Copy JA3 strings from sniffing tools or fp.impersonate.pro rather than generating them. Use random choice only among real versions, avoiding very old ones. — [curl_cffi FAQ](https://curl-cffi.readthedocs.io/en/latest/impersonate/faq.html)
- Verify with Wireshark, or with fp.impersonate.pro, tls.browserleaks.com, tls.peet.ws or the Scrapfly fingerprint tool. Check HTTP/3 separately. — [curl_cffi FAQ](https://curl-cffi.readthedocs.io/en/latest/impersonate/faq.html)
- Since 0.15.1, curl_cffi has a `Fingerprint` class for setting every supported field, beyond JA3 and Akamai H2. — [curl_cffi FAQ](https://curl-cffi.readthedocs.io/en/latest/impersonate/faq.html)
- Scrapfly lists the spoofing libraries:
  - utls, CycleTLS, ja3transport (Go)
  - curl-impersonate (libcurl-based)

  Python's stdlib ssl can only change ciphers and TLS version, so extensions stay detectable. — [Scrapfly](https://scrapfly.io/blog/posts/how-to-avoid-web-scraping-blocking-tls)
- JA4 fingerprints change about once a year as TLS libraries update. "Do not assume fingerprints will remain constant." — [FoxIO README](https://github.com/FoxIO-LLC/ja4)
- Defenders are told not to permanently allowlist particular fingerprints, because applications change; Cloudflare saw customers wrongly block new browser releases. Cloudflare built JA4 Signals partly so that new legitimate fingerprints could be assessed in context. — [Cloudflare blog](https://blog.cloudflare.com/ja4-signals/); [FoxIO blog](https://foxio.io/blog/ja4-network-fingerprinting)

### Inferences
Suggested profile strategy for evaluating the client:
1. Keep a small set of profiles mirroring the current top browsers: latest one or two Chrome majors on Windows and macOS, plus Safari, Firefox and Edge only if fully replicated. Update them on each browser release cycle.
2. Bind each profile to the full header bundle and the target OS, and keep it sticky per session, cookie jar and exit IP.
3. Don't mix profiles within one cookie session.
4. Make HTTP/2 vs HTTP/3 behaviour match the browser.
5. Expect JS-challenge sites to need a real browser regardless of profile.

### Gaps
- ZenRows, Apify and Bright Data engineering posts on profile rotation were not fetched (call budget and no search tool). Their recommendations are therefore not represented.
- FoxIO's ja4db.com (fingerprint-to-application database) was not queried for current browser JA4 values as of late 2026.
