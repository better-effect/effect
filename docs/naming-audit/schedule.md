# Naming audit: Schedule, ExecutionPlan and RateLimiter

Part of the [naming audit](README.md). Rows: the Effect exports of these modules that become a better-effect API (disposition core, package or new-in-be). The column "Effect export" links to the migration page of the export.

33 rows: keep 30, keep (decided by the owner) 1, revert-candidate 0, revert (decided by the owner) 2, other owner decision 0, unclear 0. Kinds: same-name 2, rename 2, shape-change 24, merged 4, split 1.

Columns: ID (quote it in review comments); Effect export; better-effect name or shape; Kind; Rule (1 platform, 2 Effect, 3 Rust, 4 new name with a reason); Reason; Decision ids; Tag; Proposal or question.

## effect/ExecutionPlan

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SCH-001 | [`ExecutionPlan.ExecutionPlan`](../migration/exports/effect/ExecutionPlan.md#ExecutionPlan) | `FallbackStep<A, E, R>[]` (plain array type) | shape-change | 4 | no plan object: the steps are a plain array that `fallback` takes | N-C09-01 | keep |  |
| SCH-002 | [`ExecutionPlan.make`](../migration/exports/effect/ExecutionPlan.md#make) | `fallback(op, steps)` | shape-change | 4 | building and applying a plan become one call; `fallback` names the failover semantics | N-C09-01 | keep |  |
| SCH-003 | [`ExecutionPlan.Metadata`](../migration/exports/effect/ExecutionPlan.md#Metadata) | `AttemptPosition { attempt, step, stepAttempt }` on each `AttemptEvent` | shape-change | 4 | metadata becomes fields of the `onAttempt` event; migration text still says `AttemptInfo` | N-C09-01, D-52 | keep |  |
| SCH-004 | [`ExecutionPlan.AttemptStart`](../migration/exports/effect/ExecutionPlan.md#AttemptStart) | `AttemptEvent` with `kind: "start"` | shape-change | 4 | separate interfaces become members of one data union told apart by `kind` | N-C09-01, D-29 | keep |  |
| SCH-005 | [`ExecutionPlan.AttemptSuccess`](../migration/exports/effect/ExecutionPlan.md#AttemptSuccess) | `AttemptEvent` with `kind: "ok"` | shape-change | 4 | union member; `ok` mirrors the `Result` kind | N-C09-01, D-29, D-01 | keep |  |
| SCH-006 | [`ExecutionPlan.AttemptFailure`](../migration/exports/effect/ExecutionPlan.md#AttemptFailure) | `AttemptEvent` with `kind: "failure"` | shape-change | 4 | union member; `failure` mirrors the `Result` kind | N-C09-01, D-29, D-01 | keep |  |
| SCH-007 | [`ExecutionPlan.Event`](../migration/exports/effect/ExecutionPlan.md#Event) | `AttemptEvent<A, E>` union | rename | 4 | bare `Event` (module prefix dropped) would shadow the DOM global `Event`: platform clash | N-C09-01 | keep |  |

## effect/Schedule

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SCH-008 | [`Schedule.Schedule`](../migration/exports/effect/Schedule.md#Schedule) | `Policy` type: `(info) => number \| undefined` | shape-change | 4 | combinator algebra with input/output channels becomes one plain delay function; different semantics | DV-17 | keep |  |
| SCH-009 | [`Schedule.InputMetadata`](../migration/exports/effect/Schedule.md#InputMetadata) | `PolicyInfo` (the `info` argument of a policy) | shape-change | 4 | metadata becomes the single argument of the policy function | DV-17, D-52 | keep |  |
| SCH-010 | [`Schedule.Metadata`](../migration/exports/effect/Schedule.md#Metadata) | `PolicyInfo` (same argument) | merged | 4 | input and output metadata collapse into one `info` object; no output value exists | DV-17 | keep |  |
| SCH-011 | [`Schedule.fromStep`](../migration/exports/effect/Schedule.md#fromStep) | a plain `Policy` function (no factory) | shape-change | 4 | a policy already is the step function, so no constructor is needed | DV-17, DL-21 | keep |  |
| SCH-012 | [`Schedule.fromStepWithMetadata`](../migration/exports/effect/Schedule.md#fromStepWithMetadata) | a plain `Policy` function (no factory) | shape-change | 4 | same as `fromStep`; `info.elapsed` is always present | DV-17, DL-21 | keep |  |
| SCH-013 | [`Schedule.duration`](../migration/exports/effect/Schedule.md#duration) | options `times: 1, delay` on `retry` | shape-change | 4 | a one-off wait is an option of `retry`, not a schedule value | DL-33 | keep |  |
| SCH-014 | [`Schedule.during`](../migration/exports/effect/Schedule.md#during) | `maxElapsed(policy, ms)` on `repeat` | merged | 4 | one wrapper caps total time for `during` and `upTo`; pairs with `maxDelay`, the backoff-library term |  | keep |  |
| SCH-015 | [`Schedule.exponential`](../migration/exports/effect/Schedule.md#exponential) | `exponential({ base, factor, maxDelay })` | same-name | 2 | same name and meaning; options object instead of positional args | RT-03, Q-API-schedule-02 | keep |  |
| SCH-016 | [`Schedule.jittered`](../migration/exports/effect/Schedule.md#jittered) | `jitter(policy)` | rename | 4 | owner Q62: JS retry libraries (p-retry, exponential-backoff, AWS) and Rust (tokio-retry, backoff) say jitter, and it reads naturally as an option | DV-17, Q62 | **keep (decided Q62)** |  |
| SCH-017 | [`Schedule.recurs`](../migration/exports/effect/Schedule.md#recurs) | option `times` on `retry` | shape-change | 4 | count of extra tries is an option of retry, not a schedule value | DL-33, CC-06 | keep |  |
| SCH-018 | [`Schedule.spaced`](../migration/exports/effect/Schedule.md#spaced) | option `delay` on `retry` / `repeat` | shape-change | 4 | fixed spacing is an option, opt-in | DL-33 | keep |  |
| SCH-019 | [`Schedule.tap`](../migration/exports/effect/Schedule.md#tap) | option `onAttempt` (callback) | shape-change | 4 | a side-effect combinator becomes an `on`+noun callback option | N-C09-01, PC-038 | keep |  |
| SCH-020 | [`Schedule.upTo`](../migration/exports/effect/Schedule.md#upTo) | `maxElapsed(policy, ms)` | merged | 4 | `upTo` misreads as a cap on one delay (that is `maxDelay`); `maxElapsed` says total time |  | keep |  |
| SCH-021 | [`Schedule.while`](../migration/exports/effect/Schedule.md#while) | options `retryIf` (values) and `retryOnError` (errors) on `retry` | split | 4 | one predicate split by what it filters: values vs typed failures (Q17); `while` is a JS keyword | Q17, DV-17, D-52 | keep |  |
| SCH-022 | [`Schedule.forever`](../migration/exports/effect/Schedule.md#forever) | `repeat(op, { delay })` with no `times` (ends on the signal) | shape-change | 4 | unbounded is the default of `repeat`; `retry` is always bounded | CC-06, D-52 | keep |  |
| SCH-023 | [`Schedule.once`](../migration/exports/effect/Schedule.md#once) | option `times: 1` on `retry` | shape-change | 4 | count becomes an option | DL-33 | keep |  |

## effect/persistence/RateLimiter

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SCH-024 | [`RateLimiter.RateLimiter`](../migration/exports/effect/persistence/RateLimiter.md#RateLimiter) | `rateLimiter(options)(op)` wrapper, type `RateLimiter` | shape-change | 4 | owner Q63: Effect's name (also Rust's governor::RateLimiter); a bare limiter reads as a concurrency cap | DL-81, DL-101, PC-118, Q63 | **revert (decided Q63)** | rename `limiter` → `rateLimiter` (decided Q63) |
| SCH-025 | [`RateLimiter.make`](../migration/exports/effect/persistence/RateLimiter.md#make) | `rateLimiter({ limit, windowMs, key })` | shape-change | 4 | owner Q63: Effect's name (also Rust's governor::RateLimiter); a bare limiter reads as a concurrency cap | DL-101, PC-118, DL-58, Q63 | **revert (decided Q63)** | rename `limiter` → `rateLimiter` (decided Q63) |
| SCH-026 | [`RateLimiter.makeWithRateLimiter`](../migration/exports/effect/persistence/RateLimiter.md#makeWithRateLimiter) | option `wait: true` on `limiter` | shape-change | 4 | a second constructor becomes a boolean option | DL-81 | keep |  |
| SCH-027 | [`RateLimiter.sleep`](../migration/exports/effect/persistence/RateLimiter.md#sleep) | option `wait: true` on `limiter` | shape-change | 4 | an explicit sleep call becomes opt-in waiting inside the wrapper, stopped by the signal | DL-81 | keep |  |
| SCH-028 | [`RateLimiter.RateLimitExceeded`](../migration/exports/effect/persistence/RateLimiter.md#RateLimitExceeded) | `RateLimitExceeded { key, retryAfterMs, limit, remaining }` | same-name | 2 | same name and meaning; flat, `name` replaces `_tag` | DL-86, DV-41, DL-58 | keep |  |
| SCH-029 | [`RateLimiter.RateLimitStoreError`](../migration/exports/effect/persistence/RateLimiter.md#RateLimitStoreError) | the store airlock's own failure (no class) | shape-change | 4 | store errors come from the store's airlock; the limiter adds no class | DL-82 | keep |  |
| SCH-030 | [`RateLimiter.ConsumeResult`](../migration/exports/effect/persistence/RateLimiter.md#ConsumeResult) | fields of `RateLimitExceeded` | shape-change | 4 | a success record is not needed; the failure carries the numbers | DL-86, DV-41 | keep |  |
| SCH-031 | [`RateLimiter.RateLimiterStore`](../migration/exports/effect/persistence/RateLimiter.md#RateLimiterStore) | `StateStore` (`get` / `set`) | merged | 4 | one store interface shared by breaker, limiter and memo, so a limiter-only name would be wrong | DL-101, DL-112 | keep |  |
| SCH-032 | [`RateLimiter.makeMemoryStore`](../migration/exports/effect/persistence/RateLimiter.md#makeMemoryStore) | nothing: memory is the default store | shape-change | 4 | the default needs no export | DL-81 | keep |  |
| SCH-033 | [`RateLimiter.makeStoreRedis`](../migration/exports/effect/persistence/RateLimiter.md#makeStoreRedis) | `store` from `@better-effect/redis` recipe package | shape-change | 4 | Redis binding moves to a recipe package that keeps Effect's package name | DL-82, DL-83, DL-86 | keep |  |

Inconsistencies found while auditing this group: 26, listed under "schedule" in the [inconsistency files](README.md#inconsistencies).
