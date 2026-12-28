---
'@better-effect/test': minor
'@better-effect/kit': minor
---

Add `fakeRandom({ seed })` and `FakeRandomOptions`: a repeatable random source for the `random` run option. Within one version of the package, the same seed gives the same sequence. There is no promise across releases, so do not snapshot raw values. It is not for security.
