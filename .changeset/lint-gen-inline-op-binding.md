---
'@better-effect/lint': patch
---

`migrate-gen` converts a directly yielded inline op only when its builder is the `op` of better-effect. A generator that yields the op of another factory stays as it is and gets a report. A migrate rule no longer withholds a fix because of a local type, or because of a local name that does not hide the import at that place.
