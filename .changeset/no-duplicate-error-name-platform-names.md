---
'@better-effect/lint': patch
---

`no-duplicate-error-name` takes a new option `platformNames: 'errors' | 'all'`, default `'errors'` (the list it checked before). `'all'` also reserves `SuppressedError`, `DOMException`, every Web IDL `DOMException` name, the interfaces derived from `DOMException` and the `WebAssembly` error names (DL-144, DL-231). The presets do not set it.
