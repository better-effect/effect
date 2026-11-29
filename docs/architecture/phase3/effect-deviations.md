# Effect deviations table (QG-15 Effect parity by default)

Version 29 Nov 2026 (evening). Created from the arc42 review part 2 (`phase3/VOICE-DECISIONS-2026-11-29.md` §5.4, D1 DL-26).

## 0. The rule

- better-effect matches Effect's **default behaviour** wherever it can, so an Effect user is not surprised after migrating (QG-15, DL-26).
- The implementation stays simple, and no Scala vocabulary is used (QG-11, QG-12).
- Every place where we behave differently is a row below with:
  - its **reason**, citing the goal that won over parity;
  - an **"enforced by"** cell naming the type check, build or CI check, lint rule, or runtime code that makes the difference visible or safe.
- **A row with no enforcement fails the deviations audit** (QS-42). The meta-rule DL-12 applies: what an agent can forget is enforced, and is in the agent guide.
- Effect behaviour is described in our own words from the reference clone and the behaviour spec (phase 2, 2,152 statements). No Effect text is copied (C-05, ST-46).

Column meanings:
- **Kind:**
  - **syntax**: same behaviour, different spelling;
  - **behaviour**: the observable result differs;
  - **scope**: we do not provide it;
  - **re-check**: a default decided before QG-15 that may now have to flip. Each re-check row is a user question (Q-P3-23).
- **Migration**: what `cli upgrade` writes so the migrated program keeps Effect's behaviour (CC-20 rule 11).

## 1. Deviations

### 1.1 Running and outcomes

| ID | Effect default | better-effect | Kind | Reason | Enforced by | Migration |
|---|---|---|---|---|---|---|
| DV-01 | Several runners: one resolves or rejects a promise, one gives back an exit value, one runs synchronously, one forks | One runner, `run(op, deps, { signal })`, which never rejects (DL-27) | syntax + behaviour (no rejecting runner) | QG-11 one way per task; DL-04 | API check: no other runner export. Type test: `run` returns `Promise<Result>`. Lint `no-floating-op` | The rejecting runner becomes `run`, plus an explicit `if (r.kind !== 'ok')` at the call site that reproduces the rejection where the caller relied on it |
| DV-02 | The exit holds a cause **tree** (sequential and parallel branches, failures, defects, interruptions) | A **flat** result `{ kind }` (ok, failure, defect, aborted); the other outcomes are kept in `suppressed`, with precedence defect > failure > abort (DL-15) | behaviour (shape) | QG-11 readable; QG-00 (agents switch on one field); no information lost (QG-10.6) | Types: the kind union must be exhausted by a `switch` (typescript-eslint `switch-exhaustiveness-check`, error). Test QS-19 | Cause inspection is rewritten to `kind` plus `suppressed` |
| DV-03 | The rejecting runner wraps the error in a library error object | The defect keeps the **original error object** (same identity, real stack, `instanceof` works) | behaviour | QG-02 debuggable; Sentry and Datadog see the real error | Runtime code. Test: identity assertion `r.error === thrown` | Nothing to rewrite |
| DV-04 | When several things fail at once, the reported failure follows timing and the cause tree keeps all of them | The reported outcome follows **precedence** (a defect beats an earlier typed failure); the rest are in `suppressed` | behaviour | QG-10 correctness floor (DL-15): a bug is never hidden behind an expected failure | Runtime code. Test QS-19 | Nothing to rewrite; the report notes it where `all` or `scope` is used |

### 1.2 Concurrency and cancellation

| ID | Effect default | better-effect | Kind | Reason | Enforced by | Migration |
|---|---|---|---|---|---|---|
| DV-05 | A finished parent interrupts its still-running children, then waits | **Same default** (`onExit: 'abort'`, DL-28). Difference: every `scope` must **state** `onExit` | syntax | QG-00, QG-11: no silent default for agents | Lint `explicit-scope-exit` (error) | Writes `onExit: 'abort'` explicitly (replaces the old FIX-MIG-03) |
| DV-06 | Interruption can happen at any step boundary of the fiber, without the code asking | Cancellation is **cooperative**: the `AbortSignal` reaches every child within one event-loop turn, and code that ignores it keeps running until it stops | behaviour | DL-01 no fiber runtime (QG-02, QG-08, QG-09) | Lint `forward-signal` (error), `loop-checks-signal`, `no-orphan-promise` (error), `no-signal-swallow` (warning). Runtime: the scope waits; `abandonAfter` reports `AbandonedWork` (DL-17). Test QS-06, QS-16 | Long loops get a signal check; the report lists third-party calls that ignore the signal |
| DV-07 | The runtime yields automatically during long CPU-bound work | No automatic yielding; `yieldNow()` is explicit | behaviour | DL-01 | Lint `loop-checks-signal` (message points to `yieldNow`) | Inserts `await yieldNow()` in flagged loops |
| DV-08 | Fiber dumps and supervision of live fibers | Dev-only `liveOps()`, stripped from production | scope | DL-01, QG-08 | CI size check proves it is absent from the production build (QG-02.5) | Supervisor and fiber-dump calls map to `liveOps()` in development; production uses are reported |
| DV-09 | Uninterruptible regions | `shield(op)` (N-C08-02): the region does not see the outer abort | syntax | QG-12 familiar names | API check (banned word list) | Name rewrite |
| DV-10 | **`all` / `forEach` run one after another unless concurrency is given** | `all` is **concurrent by default** (D-61, recommended before QG-15, not decided) | **re-check** | Was: matches `Promise.all` (QG-12). Under QG-15 the default may have to flip to sequential | Today: migration writes `concurrency: 1` (FIX-MIG-02). Proposed if kept: lint `explicit-concurrency` (warning) on `all` without the option | `concurrency: 1` written when Effect had no option |
| DV-11 | **`race` = the first contender to *succeed* wins**; it fails only when all fail | `race` = the first to *settle* (like `Promise.race`); `any` = the first success (D-04 recommendation a) | **re-check** | Was: platform meaning of `race` and `any` (QG-14, QG-12). Under QG-15 the **same name with a different meaning** is the exact surprise QG-15 forbids | Migration maps Effect `race` → `any` (FIX-MIG-01). Proposed: lint `race-semantics` (warning) in the `migrate-from-effect` preset | `race` → `any` |

### 1.3 Errors and interop

| ID | Effect default | better-effect | Kind | Reason | Enforced by | Migration |
|---|---|---|---|---|---|---|
| DV-12 | Error and requirement types are inferred from generator code | **Declared** in the op spec, then checked (DL-02) | syntax | RC-2: shallow types, native `await` (QG-05, QG-11) | Compiler (subset checks on `use`). Lint `no-unannotated-factory` | The codemod writes the spec from the inferred Effect type |
| DV-13 | Generators and `pipe` chains | Plain `async`/`await` | syntax | QG-11, QG-12 | Lint `no-generator-ops`, `no-pipe-chains` (errors) | Rewrites |
| DV-14 | The promise-wrapping helpers bring one promise in, with an error mapper per call, and **no retry** | `airlock({ classify, transient })` is the only way in (DL-29). **Errors listed as `transient` are retried by default** with jittered backoff (DL-16) | **re-check** | Was: user decision DL-16 (no boilerplate, transient errors drop out of `E`). Under QG-15 a default retry Effect does not have may surprise | Lint `airlock-transient-safe` (error), `no-raw-throwing-call`. Proposed if kept: the CLI-generated airlock writes `transient: [...]` visibly, so the retry is never silent | The promise-wrapping helpers become an inline airlock with `transient: []`, so there is no retry and Effect's behaviour is kept |

### 1.4 Retry and schedule

| ID | Effect default | better-effect | Kind | Reason | Enforced by | Migration |
|---|---|---|---|---|---|---|
| DV-15 | `times` counts extra tries; no wait between tries unless a schedule is given | **Same** (DL-33) | none (matched) | — | Behaviour tests (D-12/D-52 statements) | — |
| DV-16 | The HTTP client's retry ignored `Retry-After` until a recent fix; schedule timing could repeat with no delay just before a boundary | `Retry-After` is honoured in the fetch recipe and in `retry` when a value carries it; timing uses integer milliseconds | behaviour (improvement) | QG-10, BP-09 (fix the rough edges, keep the default) | Runtime code. Tests in the schedule spec. Lint `no-instant-network-retry` (warning) | Nothing to rewrite |
| DV-17 | A combinator algebra builds schedules | Policy objects and options (`exponential({ base, factor, max })`, `retryIf`, `retryOnError`) | syntax | QG-11, QG-12 | API check. Types | Common combinations map one to one; others are reported (cron, breaker, limiter: D-22 open) |

### 1.5 Dependencies, time and resources

| ID | Effect default | better-effect | Kind | Reason | Enforced by | Migration |
|---|---|---|---|---|---|---|
| DV-18 | Layers: built once and shared, independent ones in parallel, typed build failures, released in reverse order, built when the program first runs | **Same** (DL-32, `wire` lazy by default) | none (matched) | — | Behaviour tests (wire spec) | Layer graphs → `wire({...})` |
| DV-19 | Service tags, layers, provide, merge and a managed runtime (several concepts) | One function `wire` plus a plain object | syntax | QG-01, QG-12 | API check | Rewrites |
| DV-20 | Default clock service, swapped in tests | **Same** (DL-08: ambient `now()` / `sleep()`, fake clock per run) | none (matched) | — | Test package | — |
| DV-21 | Scoped resources with acquire/release; finalizer errors kept in the cause | `using` / `await using` + `resource`; cleanup errors kept in the `SuppressedError` style | syntax | DL-03 platform standard | Lint `require-using` (error), `no-manual-release` (warning). Test QS-17 | Rewrites |

### 1.6 Observability

| ID | Effect default | better-effect | Kind | Reason | Enforced by | Migration |
|---|---|---|---|---|---|---|
| DV-22 | Effect's own built-in tracer records spans even without OpenTelemetry, and uses them for log correlation and error call sites. An OpenTelemetry layer forwards the spans | **No own tracer.** The standard `@opentelemetry/api` is called directly and does nothing without an SDK. The current span travels on the op context (DL-39) | behaviour (no spans without an SDK) | DL-03, QG-08. "Same result as Effect plus its OpenTelemetry layer, one layer less" | API check: no tracer export. Test: no-op without an SDK; correct parent on a runtime without `AsyncLocalStorage` | OpenTelemetry layer setup → the user's OpenTelemetry SDK setup (the report lists it) |
| DV-23 | Functions defined with the traced-function helper get a span automatically | Spans come from `traced('name', op)`; automatic spans for named ops are open (Q-P3-06) | syntax | QG-02 | Lint `name-your-ops` (warning) | The traced-function helper → `traced` |
| DV-24 | Built-in logger, log levels and log spans | No own logger: the platform `console` or the user's logger through an airlock; OpenTelemetry logs when configured | scope | DL-03, DL-05 | API check. Agent guide recipe | Log calls → `console.*` or the logger recipe; the report lists them |

### 1.7 Data and libraries

| ID | Effect default | better-effect | Kind | Reason | Enforced by | Migration |
|---|---|---|---|---|---|---|
| DV-25 | Own schema library, with decode **and encode** | Any Standard Schema validator through `decode(schema)(input)`. An encode API from us is leaning "no" (D-07, open) | scope | DL-03, QG-04 | API check. Types: `StandardSchemaV1` | Schemas → valibot (the default package, C-13) or the user's validator (bring-your-own mode) |
| DV-26 | Own stream with pull semantics, chunks and a large operator set | Async iterables and Web Streams with a small operator set (D-45) | scope + behaviour (no chunk model) | DL-03, QG-08 | API check (frozen set). Behaviour tests | Common operators map one to one; the rest are reported |
| DV-27 | `Deferred`: settled once, can fail with a typed error, can be interrupted | Platform `Promise.withResolvers()` (DL-34). Its rejection is untyped | behaviour (untyped rejection) | DL-34 native first | Lint `no-platform-duplicate`. Migration wraps a typed failure as a `Tagged` error value | `Deferred` → `Promise.withResolvers()` |
| DV-28 | `Ref` / `SynchronizedRef` | Plain variables; `semaphore` where an update spans an `await` | scope | Single-threaded JavaScript; QG-11 | Lint `no-shared-op-state` (state across runs) | Ref → variable; a synchronized update → `semaphore(1)` |
| DV-29 | Request batching inside `all` when batching is turned on | An explicit `batch(loader, { maxBatch, windowMs })`, with DataLoader semantics | syntax + behaviour (time window) | DL-34 (own code justified by Effect parity); QG-11 | Behaviour tests (cache spec) | Request resolvers → `batch` |
| DV-30 | HTTP, SQL, RPC, AI, cluster, workflow and platform packages | **No packages.** Libraries are used directly, through optional airlock recipes in both directions (DL-05) | scope | DL-05, QG-13 | Docs CI (CC-16 Recipe conformance), QS-41 | The CLI generates airlocks into `airlocks/` (`recipes-plan.md` §4) |
| DV-31 | One package `effect` | Separate packages plus the umbrella `@better-effect/kit` with subpath exports (DL-30) | syntax | C-06, QG-08 | Build: per-subpath size budget, publint | Imports rewritten to `@better-effect/kit/...` (or the separate packages in bring-your-own mode) |

### 1.8 Testing and tooling

| ID | Effect default | better-effect | Kind | Reason | Enforced by | Migration |
|---|---|---|---|---|---|---|
| DV-32 | A test-runner wrapper runs each test as an Effect and wires the test clock automatically | Runner-neutral helpers: `fakeClock`, `fakeDeps`, `expectOk`, `expectFailure`, passed explicitly | syntax | C-11, QG-04 | Test package API | Test wrappers → plain tests + helpers |
| DV-33 | An optional language-service plugin with extra diagnostics | Lint rules (Rslint / typescript-eslint); no plugin required (C-01) | syntax (tooling) | F-14, C-01 | Lint presets; `cli init` adds them | `cli init` installs the preset |

## 2. Matched by design (no deviation)

These are listed so that an audit sees parity was checked, not assumed:
- scope exit abort (DV-05, apart from the explicit-statement rule);
- retry counts and no default wait (DV-15);
- Layer behaviour through `wire` (DV-18);
- the ambient clock (DV-20);
- redacted secrets in `config` (D-50);
- typed config errors listing every problem (`ConfigError`);
- once-only, reverse-order finalization (DV-21).

## 3. Propagation list: earlier decisions reversed or touched by the evening review

The table counts the lines that still carry the old meaning. The counts are lines across the folder; some are Effect-side text that only needs its "better-effect" column changed. Today the propagation pass walks this list (R1 RISK-15).

| Change | Old text | conversion/ | ledger/ | phase2/api | phase2/spec | reconcile/ | phase3/ |
|---|---|---|---|---|---|---|---|
| DL-27 `runOrThrow` dropped | `runOrThrow` | 456 | 151 | 123 | 22 | 30 | 15 |
| DL-29 `fromPromise` dropped | `fromPromise` | 571 | 253 | 109 | 23 | 76 | 24 |
| DL-34 `deferred` dropped (word count, includes Effect's `Deferred` rows and unrelated uses) | `deferred` | 115 | 37 | 51 | 32 | 43 | 9 |
| DL-28 abort default (word "join"; includes unrelated uses) | `join` | 217 | 84 | 276 | 60 | 161 | 51 |

Other artefacts to update in the propagation pass:
- **Behaviour spec:** the 14 statements re-based to join in the final pass (reason "Q-API-core-04 join") go back to abort. The statements about defects propagating as thrown errors are re-based to the `defect` kind (DL-27).
- **API specs:**
  - `core.md` / `core.d.ts`: remove `runOrThrow` and `fromPromise`; `scope` options `{ onExit: 'abort' | 'join' }`; `run` never rejects.
  - `wire.md`: lazy by default, typed build failures.
  - `schedule.md`: defaults match Effect (no PT-20 by default).
  - `sync.md`: drop `deferred`.
  - The stream and config specs carry "Q-API-core-04 decided join" wording.
- **Lint plan (`lint-and-tooling-plan.md`):** new rules `explicit-scope-exit` (error), `no-instant-network-retry` (warning); proposed `explicit-concurrency`, `race-semantics`.
- **Migration (`migration-automatic.md`):**
  - FIX-MIG-03 is no longer needed (abort is the default), but `explicit-scope-exit` still asks for the option to be written out.
  - `tryPromise` maps to an inline airlock with `transient: []`.
  - New rules: incremental bridge (QG-03.4); harness polish loop (DL-31).
- **R5:**
  - D-63 / Q-API-core-04 is re-decided (abort).
  - D-13, D-18 and Q-C09-04 are closed.
  - D-61, D-04 and DL-16's default become re-check questions (Q-P3-23).
- **G8 conventions:** the CLI and kit names need the PC checks (options last etc.). Add the WinterTC Minimum Common Web API standard row (DL-36). Native first (PT-31) becomes a row.

## 4. Re-check questions for the user (Q-P3-23)

Three earlier defaults now conflict with QG-15. Each is a real choice between parity and another goal.

1. **DV-10 `all` default:** sequential like Effect, or concurrent like `Promise.all`? Recommendation: **sequential by default**, plus a lint warning that asks for an explicit `concurrency`. That gives parity for migrants, and the explicit option is the one agents read correctly (QG-00).
2. **DV-11 `race`:**
   - Option (a): keep the platform meaning and live with a same-name surprise.
   - Option (b): make `race` mean first success, like Effect, which then differs from `Promise.race`.
   - Option (c): drop the name `race` and keep only `any` (first success) and `firstSettled` (first to settle).

   Recommendation: **(c)**, because a name that means two things in the two worlds the user comes from fails both QG-12 and QG-15.
3. **DV-14 airlock transient retry on by default:**
   - Option (a): keep it, with the transient list always written visibly.
   - Option (b): off by default, like Effect.

   Recommendation: **(a)**. The retry happens only for errors the airlock author listed by name, so it is not a hidden default, and the CLI-generated airlocks from migration start with an empty list (Effect behaviour kept).

## Best practices and caveats (to discuss)

- BP-01 Parity needs an oracle. Source type: own analysis. The behaviour spec (2,152 statements written from Effect's tests) is the parity oracle. A deviation that is not in this table but shows up as a failing parity statement is a bug in this table.
- BP-02 "Enforced by" must be real. Source type: own design rule (DL-12, DL-26). Several cells name lint rules that are only proposed (`explicit-concurrency`, `race-semantics`) or not yet in the lint plan (`explicit-scope-exit`, `no-instant-network-retry`). Until those rules exist, the audit must mark the rows "enforcement planned", not pass them.
- BP-03 Matching a default copies its complaints. Source type: own analysis + user (G1 BP-09). Example: DV-15/DV-16. Match the default, fix the rough edges around it, and warn where it is risky.
- BP-04 A deviation table drifts. Source type: industry experience (compatibility matrices go stale). Proposed: generate the "Effect default" column from behaviour-spec IDs, so a re-based statement flags its row.
