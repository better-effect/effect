# @better-effect/test

Test helpers for @better-effect/core: fake clock, fake deps, assertions.

Status: in progress.

## Entry points

| Import path           | Contents                                                                                                                      |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `@better-effect/test` | `fakeClock`, `DEFAULT_FAKE_CLOCK_START`, `fakeIds`, `assertOk`, `assertFailure`, `fakeRandom`, `fakeDeps` and `Unimplemented` |

## `fakeDeps`

`fakeDeps<Deps>({ … })` builds the deps of a test from the members that the test scripts. A call of any other member throws `Unimplemented`, and its `path` names the member. Reading a member never throws. A copy such as `{ ...deps }` holds only the scripted deps.

## `fakeRandom`

`fakeRandom({ seed })` is a repeatable random source for the `random` run option. Within one version of the package, the same seed gives the same sequence. The values may change between releases, so do not snapshot raw values. It is not for security: use `crypto.getRandomValues` for anything secret.
