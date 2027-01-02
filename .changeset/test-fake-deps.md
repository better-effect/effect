---
'@better-effect/test': minor
'@better-effect/kit': minor
---

Add `fakeDeps(scripted?)`, `FakeDepsInput` and `Unimplemented`: a test scripts only the deps that it needs, and a call of any other member throws `Unimplemented`, which names the member. Reading a member never throws.
