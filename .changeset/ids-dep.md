---
'@better-effect/core': minor
'@better-effect/test': minor
---

An op can now declare a source of IDs as a dep. `@better-effect/core` exports the type `IdSource` and `cryptoIds`, which
makes UUIDs and random bytes with the platform `crypto`. `@better-effect/test` exports `fakeIds` and its options type
`FakeIdsOptions`: the same seed gives the same values in the same order (DL-454).
