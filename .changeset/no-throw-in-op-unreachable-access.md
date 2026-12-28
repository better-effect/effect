---
'@better-effect/lint': patch
---

`no-throw-in-op` no longer offers `callUnreachable` where the called name would not be the `unreachable` of core because a nearer name hides it, or where the added import would clash with a name of the file or change what an undeclared `unreachable` refers to. The throw is still reported.
