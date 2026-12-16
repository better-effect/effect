---
'@better-effect/schema': patch
---

`decode`, `encode` and `codec` call validators and encode functions through the package's border folder, and the
source carries no comments or doc blocks. Exports and behaviour are unchanged; the API report loses its doc
markers only.
