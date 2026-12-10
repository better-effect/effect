---
'@better-effect/cli': patch
---

The CLI now requires Node 24.8 or newer, because it uses `path.matchesGlob`. Breaking: Node 24.0 to 24.7 no longer meets the `engines.node` range.
