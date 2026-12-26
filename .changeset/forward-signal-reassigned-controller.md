---
'@better-effect/lint': patch
---

`forward-signal` no longer reports the signal of a controller variable that is assigned again after its declaration. The rule cannot know which controller such a variable holds.
