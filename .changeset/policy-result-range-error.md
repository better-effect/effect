---
'@better-effect/schedule': patch
---

A retry policy result that is negative, `NaN` or infinite now ends the retry with a `RangeError` defect instead of a
wait of 0 ms or one without end.
