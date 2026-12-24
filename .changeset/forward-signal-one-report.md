---
'@better-effect/lint': patch
---

`forward-signal` no longer reports a call that `no-raw-library-call` reports, so one call gives one report. In the `recommended` preset such a call is now a warning, not an error. The new option `noRawLibraryCall` of `forward-signal` takes the `allow` and `airlockDirs` values of `no-raw-library-call`.
