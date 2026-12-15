# No comments in code, tests or tools

No comments in code, tests or tools, except a `// workaround: <link>` to the issue or upstream bug, and tool directives (lint disables, `@ts-expect-error`) with a reason. A code exception to a lint rule is an inline disable at that place with a reason, never a config-level rule off. Public exports may carry one `/** */` block: a summary sentence, `@deprecated` / `@internal` tags, and `@see` linking the API's doc page; no `@example`. Examples live only in doc pages and recipes, and every code sample there is type-checked and executed in CI.
