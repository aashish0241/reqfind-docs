# Reference

This section lists every public name, field, option and variable of reqfind 1.0.0 in one place.
The guide pages explain *how* and *why*; these pages are for looking things up. Every signature
here was taken from the code.

| Page | What it covers |
|---|---|
| [Python API](python-api.md) | Module functions, `Client`, `Recipe`, `Access`, `Handshake`, `RecipeCache`, finder helpers, `engine`, `hellospec`, and the native classes |
| [Response and errors](response-and-errors.md) | `Response`, `HelloResponse`, `AllBlockedError`, `RecipeBroken`, `HelloError`, `ConsistencyError` and other exceptions |
| [Command line](cli.md) | `reqfind` and its subcommands `find`, `check`, `capture`, `record`, `replay`, `specs`, with every option and exit code |
| [Access strings](access-strings.md) | The exact grammar of an access string, every field and the parse errors |
| [Environment variables](environment.md) | Every variable reqfind and its tools read |

## The public package

```python
import reqfind

reqfind.__version__     # '1.0.0'
reqfind.__all__
# ['Client', 'Recipe', 'Response', 'AllBlockedError', 'RecipeCache', 'Handshake',
#  'Access', 'RecipeBroken', 'register_handshake', 'apple_profiles',
#  'request', 'get', 'post', 'default_client']
```

Other modules you may import directly:

| Module | Use |
|---|---|
| `reqfind.native` | `HelloSession`, `AsyncHelloSession`, `HelloResponse`, `HelloError`, `Browser`, `AsyncBrowser`, `ConsistencyError`, `Pacer`, `available`, `version` |
| `reqfind.native.hellospec` | Load and list hello specs |
| `reqfind.engine` | Which curl/tls/wreq profiles the engine can send |
| `reqfind.finder` | `find()` and the report and Scrapy helpers behind `reqfind find` |
| `reqfind.handshakes` | The custom-handshake registry |

## Conventions

- Types are shown as in the code (`str | None`). "required" means there is no default.
- Paths such as `~/.cache/reqfind/recipes.json` are the defaults on the machine that runs
  reqfind.
- For the engine classes in depth, see [HelloSession and Browser](../engine/sessions.md).
