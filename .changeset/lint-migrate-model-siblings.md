---
'@better-effect/lint': patch
---

`migrate-schema` now rewrites an Effect `Model.Class` whose fields are all plain into the `zod/mini` schemas `User`, `UserInsert`, `UserUpdate` and `UserJson`. It still reports each other `Model.Class` and leaves its text as it is.
