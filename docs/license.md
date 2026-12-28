# License

reqfind is proprietary software. Copyright © 2026 GetDataForMe, all rights reserved. You may not
use, copy, modify or redistribute it, in whole or in part, without a written agreement with
GetDataForMe. reqfind is distributed only through private GitHub releases to people with access
to the repository. This documentation is public; reading it, or having access to a release, does
not change that.

## What this means

| Question | Answer |
|---|---|
| Is reqfind open source? | No. The licence is proprietary (`LicenseRef-Proprietary` in `pyproject.toml`). |
| Does downloading or installing a release give me a licence? | No. Access to the repository or a release wheel "does not grant any licence". |
| Can I use it in my own or my company's projects? | Only under a written agreement with GetDataForMe. |
| Can I copy, modify, fork or redistribute the code? | No, not without a written agreement. That includes parts of it, such as specs, profiles or the native engine. |
| Is there a warranty? | No. The software is provided "as is", without warranty of any kind, and the authors are not liable for damages. |
| Who do I ask? | GetDataForMe, for a written agreement. |

!!! info "This documentation is public"
    These pages are published so that people working with reqfind can read them easily. Reading
    the documentation is not a licence to use the software. The documentation describes the
    software; it does not grant rights to it.

!!! note "Third-party components"
    The native engine is built on open-source Go modules (for example bogdanfinn's tls-client,
    fhttp and uTLS fork, and `golang.org/x/net`), and the optional extras install other packages
    (curl_cffi, httpx, tls-client, niquests, httpx2, camoufox). Those components keep their own
    licences. The generated Go package `bindings/go` carries a copy of tls-client together with
    its `LICENSE` file.

## Licence text

The full text of the `LICENSE` file in the repository:

```text
Copyright (c) 2026 GetDataForMe. All rights reserved.

This software and its source code are proprietary and confidential to GetDataForMe.
Publication of the package on a public index does not grant any licence.

No permission is granted to use, copy, modify, merge, publish, distribute, sublicense
or sell copies of this software, in whole or in part, except under a written agreement
with GetDataForMe.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR
PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE
FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OF IT.
```

See also [Releasing](development/publishing.md) for how the licence is declared in the package metadata.
