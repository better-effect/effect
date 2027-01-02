---
'@better-effect/lint': patch
---

The fix of `no-platform-duplicate` writes a valid import when it removes the only named import beside a default import, or a default import beside named imports. It keeps the comments between them.
