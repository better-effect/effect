---
'@better-effect/lint': patch
---

`no-comments` accepts `@mirrors <target>` on a public export: a block whose mirror tag TypeScript is certain to read as a tag (ordinary `{@link}` tags, `@deprecated`, `@internal` and an https `@see` may precede it) needs no summary and no `@see`.
