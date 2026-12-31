# @better-effect/test

Test helpers for @better-effect/core: fake clock, fake deps, assertions.

Status: in progress.

## Entry points

| Import path           | Contents                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| `@better-effect/test` | `fakeClock`, `DEFAULT_FAKE_CLOCK_START`, `fakeIds`, `assertOk`, `assertFailure` and `fakeRandom` |

## `fakeRandom`

`fakeRandom({ seed })` is a repeatable random source for the `random` run option. Within one version of the package, the same seed gives the same sequence. The values may change between releases, so do not snapshot raw values. It is not for security: use `crypto.getRandomValues` for anything secret.
