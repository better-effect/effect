---
'@better-effect/lint': patch
---

`migrate-schedule` names the error classes that a `while` predicate retries, as in `retryOnError: 'Unavailable'`. A predicate that decides by more than the error class is now reported and its call stays as it is; before, the predicate was copied.
