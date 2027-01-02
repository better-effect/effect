---
'@better-effect/cli': patch
---

`repair` widens spec members with quoted or string-literal computed keys, and getters, in place without adding duplicate members. It leaves a spec alone when the member to widen is a method, a setter alone or has no type.
