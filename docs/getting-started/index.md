# Getting started

This section takes you from nothing to a working request in a few minutes. You install the
package, check that the native engine loaded, make a first request, read the `Response`, and
learn how to pin the method reqfind found so production code never has to search.

<div class="grid cards" markdown>

-   **[Installation](installation.md)**

    ---

    Download the wheel from the private GitHub release, optional extras, supported Python
    versions, the bundled native library and how to verify the install.

-   **[Quick start](quickstart.md)**

    ---

    Your first request, what the `Response` tells you, the recipe reqfind found, pinning it
    with an access string, and the `reqfind find` command.

</div>

## The short version

```bash
gh release download v1.0.0 --repo OWNER/reqfind --pattern "*.whl"
pip install ./reqfind-1.0.0-py3-none-manylinux_2_34_x86_64.whl
```

```python
import reqfind

r = reqfind.get("https://example.com/")
print(r.ok, r.status, r.recipe.key)
```

!!! tip "Before you trust a result"
    `r.ok` means "got past the bot wall", not "the data is there": a login page or an empty
    app shell can be `ok=True`, and any empty body is `ok=False`. Pass `expect="<text only your
    data has>"` (or `--expect` on the command line). Current limits are listed in
    [Known issues](../guide/troubleshooting.md#known-issues).

## After this section

- Read [How it works](../guide/how-it-works.md) to understand discovery and recipes.
- Read [Dev: find, Prod: pin](../guide/access-strings.md) before you put reqfind in a
  scheduled job or a spider.
- Keep [Troubleshooting](../guide/troubleshooting.md) at hand for blocked sites.
