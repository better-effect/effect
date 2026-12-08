---
'@better-effect/schedule': patch
---

`retry` refuses a bad `times`, `delay` or policy result through an op-style failure value, and its source carries no
comments or doc blocks. The thrown `RangeError` messages are the same as before; the API report loses its
`(undocumented)` markers only.
