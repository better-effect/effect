---
'@better-effect/cache': patch
'@better-effect/kit': patch
'@better-effect/lint': patch
---

`memo` takes `inFlight: 'share' | 'separate'` instead of `shareInFlight`, `DEFAULT_SHARE_IN_FLIGHT` is now `DEFAULT_MEMO_IN_FLIGHT`, and an unknown value is a `TypeError`.
