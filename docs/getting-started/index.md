# Getting started

This section takes you from nothing to a working request in a few minutes. You install the
package, check that the native engine loaded, make a first request, read the `Response`, and
learn how to pin the method reqfind found so production code never has to search.

<div class="grid cards" markdown>

-   **[Installation](installation.md)**

    ---

    `pip install reqfind`, optional extras, supported Python versions, the bundled native
    library and how to verify the install.

-   **[Quick start](quickstart.md)**

    ---

    Your first request, what the `Response` tells you, the recipe reqfind found, pinning it
    with an access string, and the `reqfind find` command.

</div>

## The short version

```bash
pip install reqfind
```

```python
import reqfind

r = reqfind.get("https://example.com/")
print(r.ok, r.status, r.recipe.key)
```

## After this section

- Read [How it works](../guide/how-it-works.md) to understand discovery and recipes.
- Read [Dev: find, Prod: pin](../guide/access-strings.md) before you put reqfind in a
  scheduled job or a spider.
- Keep [Troubleshooting](../guide/troubleshooting.md) at hand for blocked sites.
