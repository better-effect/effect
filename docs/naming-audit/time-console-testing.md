# Naming audit: Time, console, logging, files and testing

Part of the [naming audit](README.md). Rows: the Effect exports of these modules that become a better-effect API (disposition core, package or new-in-be). The column "Effect export" links to the migration page of the export.

32 rows: keep 29, keep (decided by the owner) 0, revert-candidate 0, revert (decided by the owner) 1, other owner decision 2, unclear 0. Kinds: same-name 1, rename 7, shape-change 19, merged 5, split 0.

Columns: ID (quote it in review comments); Effect export; better-effect name or shape; Kind; Rule (1 platform, 2 Effect, 3 Rust, 4 new name with a reason); Reason; Decision ids; Tag; Proposal or question.

## effect/Clock

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TIM-001 | [`Clock.Clock`](../migration/exports/effect/Clock.md#Clock) | `Clock` type (`{ now, sleep, monotonic? }`), `clock` option of `run` | same-name | 2 | same name and meaning; a plain object instead of a service | CC-04 | keep |  |
| TIM-002 | [`Clock.clockWith`](../migration/exports/effect/Clock.md#clockWith) | destructure `now` / `sleep` from the op body context | shape-change | 4 | no service accessor: the clock functions are on the body context | CC-04 | keep |  |
| TIM-003 | [`Clock.currentTimeMillis`](../migration/exports/effect/Clock.md#currentTimeMillis) | `now()` from the op context | rename | 1 | `Date.now()` word, same epoch-ms meaning | CC-04, PC-118 | keep |  |

## effect/Console

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TIM-004 | [`Console.consoleWith`](../migration/exports/effect/Console.md#consoleWith) | `deps.log` (declared dep) | shape-change | 4 | no console service: output is a declared dep only when it must be replaceable | DV-19 | keep |  |

## effect/DateTime

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TIM-005 | [`DateTime.now`](../migration/exports/effect/DateTime.md#now) | `Temporal.Instant.fromEpochMilliseconds(now())` | shape-change | 1 | date-time type is the platform `Temporal`; time comes from the op clock | CC-04 | keep |  |
| TIM-006 | [`DateTime.nowAsDate`](../migration/exports/effect/DateTime.md#nowAsDate) | `new Date(now())` | shape-change | 1 | platform `Date` | CC-04 | keep |  |
| TIM-007 | [`DateTime.isFuture`](../migration/exports/effect/DateTime.md#isFuture) | `t.epochMilliseconds > now()` | shape-change | 1 | a platform comparison, no helper | CC-04 | keep |  |
| TIM-008 | [`DateTime.isPast`](../migration/exports/effect/DateTime.md#isPast) | `t.epochMilliseconds < now()` | shape-change | 1 | a platform comparison, no helper | CC-04 | keep |  |
| TIM-009 | [`DateTime.setZoneCurrent`](../migration/exports/effect/DateTime.md#setZoneCurrent) | `t.toZonedDateTimeISO(deps.timeZone)` | shape-change | 1 | platform `Temporal` method with a declared zone dep | CC-04 | keep |  |
| TIM-010 | [`DateTime.withCurrentZone`](../migration/exports/effect/DateTime.md#withCurrentZone) | `provide(op, { timeZone })` (IANA zone id) | merged | 1 | all zone-setting variants collapse into one dep; `timeZone` is the `Intl` option name | CC-04 | keep |  |
| TIM-011 | [`DateTime.withCurrentZoneLocal`](../migration/exports/effect/DateTime.md#withCurrentZoneLocal) | `provide(op, { timeZone })` (IANA zone id) | merged | 1 | all zone-setting variants collapse into one dep; `timeZone` is the `Intl` option name | CC-04 | keep |  |
| TIM-012 | [`DateTime.withCurrentZoneOffset`](../migration/exports/effect/DateTime.md#withCurrentZoneOffset) | `provide(op, { timeZone })` (IANA zone id) | merged | 1 | all zone-setting variants collapse into one dep; `timeZone` is the `Intl` option name | CC-04 | keep |  |
| TIM-013 | [`DateTime.withCurrentZoneNamed`](../migration/exports/effect/DateTime.md#withCurrentZoneNamed) | `provide(op, { timeZone })` (IANA zone id) | merged | 1 | all zone-setting variants collapse into one dep; `timeZone` is the `Intl` option name | CC-04 | keep |  |
| TIM-014 | [`DateTime.nowInCurrentZone`](../migration/exports/effect/DateTime.md#nowInCurrentZone) | `Temporal.Instant…toZonedDateTimeISO(deps.timeZone)` | shape-change | 1 | platform `Temporal` chain | CC-04 | keep |  |

## effect/FileSystem

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TIM-015 | [`FileSystem.makeNoop`](../migration/exports/effect/FileSystem.md#makeNoop) | plain fake object via `fakeDeps({ files })` (`@better-effect/test`) | shape-change | 4 | fakes are plain objects, no service constructor | DV-32 | keep |  |
| TIM-016 | [`FileSystem.layerNoop`](../migration/exports/effect/FileSystem.md#layerNoop) | `fakeDeps({ files: fake })` passed to `run` | shape-change | 4 | no layers; fakes go in the deps object | DV-19, DV-32 | keep |  |

## effect/Formatter

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TIM-017 | [`Formatter.formatPropertyKey`](../migration/exports/effect/Formatter.md#formatPropertyKey) | internal to `ParseError` message building | shape-change | 4 | not public API | DL-132 | keep |  |
| TIM-018 | [`Formatter.formatPath`](../migration/exports/effect/Formatter.md#formatPath) | path rendered by `formatIssues` / `ParseError` message | merged | 4 | path formatting is part of issue formatting, not a separate export | D-32, DL-132 | keep |  |

## effect/Logger

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TIM-019 | [`Logger.layer`](../migration/exports/effect/Logger.md#layer) | `wire({ log: () => makeLogger(…) })` entry | shape-change | 4 | no layers: the logger is a dep built by `wire` | DV-19 | keep |  |

## effect/Terminal

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TIM-020 | [`Terminal.QuitError`](../migration/exports/effect/Terminal.md#QuitError) | your own `class Quit extends NamedError("Quit")` | shape-change | 4 | error becomes app-owned; app errors take domain names | Q-RB-01, DL-58 | keep |  |
| TIM-021 | [`Terminal.isQuitError`](../migration/exports/effect/Terminal.md#isQuitError) | `recover(op, { Quit: … })` or `error.name === "Quit"` | shape-change | 4 | guards become a `name` key or check | CC-01, DL-58 | keep |  |

## effect/TextDiff

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TIM-022 | [`TextDiff.TextDiffError`](../migration/exports/effect/TextDiff.md#TextDiffError) | your own `class PatchRejected extends NamedError("PatchRejected")` | shape-change | 4 | error becomes app-owned with a domain name for the case | Q-RB-01, DL-58 | keep |  |
| TIM-023 | [`TextDiff.isTextDiffError`](../migration/exports/effect/TextDiff.md#isTextDiffError) | `recover(op, { PatchRejected: … })` or a `name` check | shape-change | 4 | guards become a `name` key or check | CC-01, DL-58 | keep |  |

## effect/testing/TestClock

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TIM-024 | [`TestClock.TestClock`](../migration/exports/effect/testing/TestClock.md#TestClock) | `FakeClock` from `fakeClock()` (`@better-effect/test`) | rename | 1 | "fake timers" is the JS test-tool word (Vitest, Jest, Sinon); matches `fakeDeps` | Q-P03-05, D-53, DV-32 | keep |  |
| TIM-025 | [`TestClock.make`](../migration/exports/effect/testing/TestClock.md#make) | `fakeClock()` | shape-change | 1 | bare factory, plain object, nothing to dispose | Q-P03-05, D-53, PC-118 | keep |  |
| TIM-026 | [`TestClock.adjust`](../migration/exports/effect/testing/TestClock.md#adjust) | `clock.advance(ms)` | rename | 1 | Vitest/Jest `advanceTimersByTime` word; forward-only, as Effect's `adjust` | Q-P03-05 | keep |  |
| TIM-027 | [`TestClock.setTime`](../migration/exports/effect/testing/TestClock.md#setTime) | `clock.setTime(time)` | rename | 4 | owner Q65: Effect's name, also the platform's Date.prototype.setTime | Q-P03-05, Q65 | **revert (decided Q65)** | rename `clock.set` → `clock.setTime` (decided Q65) |

## effect/testing/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TIM-028 | [`index.TestClock`](../migration/exports/effect/testing/index.md#TestClock) | `fakeClock()` from `@better-effect/test` | rename | 1 | same as `TestClock.TestClock` | Q-P03-05, D-53 | keep |  |

## vitest/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TIM-029 | [`index.effect`](../migration/exports/vitest/index.md#effect) | plain `it` + `fakeClock()` + `run` | shape-change | 4 | no runner wrapper; runner-neutral helpers passed explicitly | DV-32, D-53 | keep |  |
| TIM-030 | [`index.layer`](../migration/exports/vitest/index.md#layer) | `beforeAll` / `afterAll` (or `await using`) + `fakeDeps` | shape-change | 4 | no layers; suite sharing written with runner hooks | DV-32, D-53, Q-C40-05 | keep |  |

## vitest/utils

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TIM-031 | [`utils.assertSuccess`](../migration/exports/vitest/utils.md#assertSuccess) | `assertOk(result)` → value | rename | 4 | owner Q64: assert says it throws (node:assert), and Ok follows the result kind | D-53, Q-C40-03, D-01, Q64 | **decided Q64: assertOk / assertFailure** | rename `expectOk` / `expectFailure` (decided Q64) |
| TIM-032 | [`utils.assertFailure`](../migration/exports/vitest/utils.md#assertFailure) | `assertFailure(result, name)` → error | rename | 4 | owner Q64: assert says it throws (node:assert), and Ok follows the result kind | D-53, Q-C40-03, Q64 | **decided Q64: assertOk / assertFailure** | rename `expectOk` / `expectFailure` (decided Q64) |

Inconsistencies found while auditing this group: 4, listed under "time-console-testing" in the [inconsistency files](README.md#inconsistencies).
