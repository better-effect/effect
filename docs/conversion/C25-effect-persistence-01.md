# Conversion bundle C25-effect-persistence-01 (effect/persistence (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/persistence/CircuitBreaker.md -->

# packages/effect/persistence/CircuitBreaker → better-effect

Upstream purpose: A keyed circuit breaker service. Each call names a circuit by string key; the breaker asks a store for admission, runs the call, classifies how it ended (success, failure, or ignored, optionally with a server-provided wait) and records that. A circuit opens after N consecutive failures or when the failure rate over the last N calls crosses a threshold, stays open for a fixed or growing duration, then lets exactly one probe through. State lives in a store (in-memory, or Redis so that all processes share it); transitions are published as a stream.

Module disposition: **decided 30 Nov (DL-73, Q-C22-02 closed):** our own small clean-room circuit breaker in `@better-effect/schedule` is the default (closed, open, half-open; one trial call in half-open; pluggable store, memory by default; typed rejection error; named default constants). Libraries such as `cockatiel` or `opossum` are recipes for shared stores and dashboards (final picks open, Q-CB-01). The rows below still show the earlier library assumption until the breaker API is written (Q-API-schedule-11)

Package fate: see package summary (`persistence/index`)

## Exports (30)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | const | `not-needed` | Nothing to write; a breaker, limiter or queue is the object you constructed, and `instanceof` or the port type identifies it | No runtime brands (CC-08) |
| `TypeId` | type | `not-needed` | Nothing to write; a breaker, limiter or queue is the object you constructed, and `instanceof` or the port type identifies it | No runtime brands (CC-08) |
| `CircuitBreaker` | interface | `open` | Q-C22-02. Today: `const out = await use(guarded('billing-api', charge(order)))` with the `guarded` recipe below (one `cockatiel` policy per key) | Q-C22-02 (open, first recorded in C22 `http/HttpClient`): circuit breaker for ops. Candidate (a): `@better-effect/schedule` gains `breaker(op, { threshold, halfOpenAfter, isFailure })` failing with a `CircuitOpen` tag (G3 CC-02 cites PT-23 Timeouts and circuit breakers, G2 lists no breaker). Candidate (b): no primitive, a library pick (`cockatiel`, `opossum`) plus a recipe. Current assumption: (b), library plus recipe. Upstream surface to cover either way: run a call under a key, read a key's state, observe transitions |
| `CircuitBreaker` | const | `not-needed` | `deps: { circuits: Map<string, CircuitBreakerPolicy> }` if tests need to swap it; otherwise a module-level `Map` | No service tags (CC-08); a breaker is an object |
| `make` | const | `open` | Q-C22-02. Today: `circuitBreaker(handleWhenResult(isFailure), { halfOpenAfter: 10_000, breaker: new ConsecutiveBreaker(5) })`; a growing open time: `halfOpenAfter: new ExponentialBackoff({ initialDelay: 10_000, maxDelay: 3_600_000 })` | Upstream options: trip rule, open duration (fixed or a schedule indexed by consecutive openings), a cap on the open duration (default one hour), and what to do when the store is down (default: run the call unrecorded). Sub-question for Q-C22-02 (a): does `halfOpenAfter` accept a policy function `(info: { attempt }) => delayMs` like `retry` does? |
| `layer` | const | `not-needed` | `wire({ circuits: () => new Map<string, CircuitBreakerPolicy>() })` | No layers (CC-08); the composition root is `wire({ … })` |
| `TripPolicy` | type | `open` | Q-C22-02. Today: the `breaker` option of `cockatiel`: `new ConsecutiveBreaker(5)`, `new CountBreaker({ threshold: 0.5, size: 100 })` or `new SamplingBreaker({ threshold: 0.5, duration: 30_000 })` | Under candidate (a) this is a data union with a `kind` discriminant (`consecutive`, `rate`), per the conventions; `threshold` in the candidate signature would need both spellings |
| `consecutive` | const | `open` | Q-C22-02. Today: `new ConsecutiveBreaker(5)` | Opens after five failures in a row; any success resets the streak. Under (a): `breaker(op, { threshold: 5, … })` |
| `rate` | const | `open` | Q-C22-02. Today: `new CountBreaker({ threshold: 0.5, size: 100, minimumNumberOfCalls: 20 })` | Failure ratio over the last `size` calls, not judged before `minimumNumberOfCalls`. Upstream defaults: ratio 0.5, window 100, minimum equal to the window. Under (a): needs `{ rate: 0.5, window: 100, minCalls: 20 }` beside `threshold` |
| `Classifier` | type | `open` | Q-C22-02. Today: a predicate on the `Result`: `handleWhenResult((r) => { const x = r as Result<unknown, Failure>; return x.kind === 'failure' && x.error instanceof Unavailable; })` | Upstream's classifier sees the full exit and whether the call was the probe, and may be effectful. In better-effect it is the `isFailure` predicate of candidate (a): `(r: Result<A, E>) => boolean`. Aborted calls are never counted (CC-02); defects are not counted in the recipe (DL-27) |
| `Outcome` | type | `open` | Q-C22-02. Today: the boolean the predicate returns: `true` counts as a failure, `false` as a success | Upstream has three outcomes; the third (ignored: record nothing) and the server-provided wait are sub-questions for Q-C22-02 (a): `isFailure` returning `boolean \| "ignore"`? |
| `Outcome` | namespace | `not-needed` | `boolean` | A namespace of three one-field interfaces; no namespaces in erasable TS anyway (C-01) |
| `success` | const | `open` | Q-C22-02. Today: `return false` from the failure predicate | Records a success and resets the consecutive-failure streak |
| `ignored` | const | `open` | Q-C22-02. Today: no direct equivalent in `cockatiel`'s predicate (a result is handled or it is a success); aborts are skipped because the policy receives the `signal` | Typical use: a 4xx that says nothing about the health of the upstream. Counting it as a success is the usual approximation |
| `failure` | const | `open` | Q-C22-02. Today: `return true` from the failure predicate; a server-provided wait is honoured by the retry policy instead: `retry(guarded(key, call), { policy: ({ error }) => (error instanceof TooManyRequests ? error.retryAfter : undefined) })` | Upstream lets a failure carry `retryAfter`, which lengthens the open period (capped). No mainstream breaker library does this; sub-question for Q-C22-02 (a) |
| `State` | type | `open` | Q-C22-02. Today: `circuit.state` (`CircuitState.Closed`, `Open`, `HalfOpen`, `Isolated`) on the `cockatiel` policy for that key | Upstream's state also reports the remaining open time and the number of consecutive openings. Under (a): `{ kind: 'closed' } \| { kind: 'open'; retryAfter: number } \| { kind: 'half-open' }` |
| `Transition` | type | `open` | Q-C22-02. Today: `circuit.onStateChange((s) => counter.add(1, { key, state: CircuitState[s] }))`; also `onBreak`, `onHalfOpen`, `onReset` | Upstream publishes transitions on a bounded stream that drops the oldest when nobody reads. A callback wired to an OpenTelemetry counter covers the monitoring use |
| `CircuitOpen` | class | `open` | Q-C22-02. Today: `class CircuitOpen extends NamedError('CircuitOpen')<{ key: string }> {}`, produced by mapping `BrokenCircuitError` | Both candidates use the `CircuitOpen` tag (C22 wording). Upstream's carries `retryAfter`; `cockatiel`'s error does not, so the recipe leaves it out |
| `CircuitHalfOpen` | class | `open` | Q-C22-02. Today: the same `CircuitOpen` failure; read `circuit.state === CircuitState.HalfOpen` if the caller must tell the two apart | Rejection while the single probe is in flight. Sub-question for Q-C22-02 (a): one tag with a `phase` field, or two tags? |
| `CircuitBreakerStoreError` | class | `open` | Q-C22-02 (shared state). Today: nothing to write; a per-process breaker has no store that can fail | Exists only because upstream keeps breaker state in Redis. See `CircuitBreakerStore` |
| `CircuitBreakerErrorReason` | type | `not-needed` | `type BreakerFailure = CircuitOpen` in the op spec: `errors: ChargeFailed \| CircuitOpen` | Failures are flat NamedError unions (C20 convention); no wrapper-with-reason |
| `CircuitBreakerErrorReason` | const | `open` | Q-C11-09. Today: `z.object({ name: z.literal('CircuitOpen'), key: z.string() })` (valibot-style; any Standard Schema validator) if the failure has to cross a process boundary | Schema for the reason union. Schema-backed NamedError failures for cross-process errors is the already-open Q-C11-09 |
| `ErrorTypeId` | const | `not-needed` | `e instanceof CircuitOpen` or `e.name === 'CircuitOpen'` | No runtime brands |
| `ErrorTypeId` | type | `not-needed` | `CircuitOpen['name']` | No runtime brands |
| `CircuitBreakerError` | class | `not-needed` | `errors: ChargeFailed \| CircuitOpen` in the op spec; handle with `if (r.error instanceof CircuitOpen)` | A wrapper error whose only field is the real reason. The flat union says the same with one less `.reason` |
| `CircuitBreakerStore` | class | `open` | Q-C22-02 (shared state). Today: per-process breakers, one `Map` entry per key; each instance discovers a failing upstream within its own first few calls | Sub-question added by C25: if (a), is `breaker` in-process only, or does it take a store port (`admit` / `record` / `state`) so that instances share state? Neither `cockatiel` nor `opossum` ships a shared store; fleet-wide ejection is normally the job of the proxy or service mesh (outlier detection) |
| `Admission` | interface | `open` | Q-C22-02 (shared state). Today: nothing to write; the library keeps this bookkeeping private | The permit a store hands out: generation number, whether this call is the probe, consecutive openings. Only relevant if a store port is adopted |
| `layerStoreMemory` | const | `open` | Q-C22-02. Today: the default; `circuitBreaker(…)` keeps its state in memory. Drop idle keys yourself: `circuits.delete(key)` | Upstream forgets a circuit after an hour without activity. For many keys use `keyed` from `@better-effect/wire` (N-C09-04, `idleTtl` from N-C10-04) instead of a bare `Map` |
| `layerStoreRedis` | const | `open` | Q-C22-02 (shared state). Today: no library equivalent to recommend. Persist one process's view across restarts with `circuit.toJSON()` and `circuitBreaker(policy, { …, initialState })`; for fleet-wide state use the proxy or mesh | Upstream implements admission and recording as Lua scripts with a probe lease so a crashed prober does not block the circuit forever. That is the piece a `@better-effect/*` store port would have to specify |
| `layerStoreRedisConfig` | const | `open` | Q-C22-02 (shared state). Today: read options with `@better-effect/config` and pass them to whatever is constructed: `const cfg = unwrap(await run(config(schema, envSource(process.env)), {}))` | Same store, options read from configuration. Configuration is always just an argument (CC-08) |

## You already have this

**The concept is gone; write this instead** (`not-needed`, 9)

- `CircuitBreaker.TypeId (const)` → Nothing to write; a breaker, limiter or queue is the object you constructed, and `instanceof` or the port type identifies it
- `CircuitBreaker.TypeId (type)` → Nothing to write; a breaker, limiter or queue is the object you constructed, and `instanceof` or the port type identifies it
- `CircuitBreaker.CircuitBreaker (const)` → `deps: { circuits: Map<string, CircuitBreakerPolicy> }` if tests need to swap it; otherwise a module-level `Map`
- `CircuitBreaker.layer` → `wire({ circuits: () => new Map<string, CircuitBreakerPolicy>() })`
- `CircuitBreaker.Outcome (namespace)` → `boolean`
- `CircuitBreaker.CircuitBreakerErrorReason (type)` → `type BreakerFailure = CircuitOpen` in the op spec: `errors: ChargeFailed | CircuitOpen`
- `CircuitBreaker.ErrorTypeId (const)` → `e instanceof CircuitOpen` or `e.name === 'CircuitOpen'`
- `CircuitBreaker.ErrorTypeId (type)` → `CircuitOpen['name']`
- `CircuitBreaker.CircuitBreakerError` → `errors: ChargeFailed | CircuitOpen` in the op spec; handle with `if (r.error instanceof CircuitOpen)`

**Still open; what you write today** (`open`, 21)

- `CircuitBreaker.CircuitBreaker (interface)` → Q-C22-02. Today: `const out = await use(guarded('billing-api', charge(order)))` with the `guarded` recipe below (one `cockatiel` policy per key)
- `CircuitBreaker.make` → Q-C22-02. Today: `circuitBreaker(handleWhenResult(isFailure), { halfOpenAfter: 10_000, breaker: new ConsecutiveBreaker(5) })`; a growing open time: `halfOpenAfter: new ExponentialBackoff({ initialDelay: 10_000, maxDelay: 3_600_000 })`
- `CircuitBreaker.TripPolicy` → Q-C22-02. Today: the `breaker` option of `cockatiel`: `new ConsecutiveBreaker(5)`, `new CountBreaker({ threshold: 0.5, size: 100 })` or `new SamplingBreaker({ threshold: 0.5, duration: 30_000 })`
- `CircuitBreaker.consecutive` → Q-C22-02. Today: `new ConsecutiveBreaker(5)`
- `CircuitBreaker.rate` → Q-C22-02. Today: `new CountBreaker({ threshold: 0.5, size: 100, minimumNumberOfCalls: 20 })`
- `CircuitBreaker.Classifier` → Q-C22-02. Today: a predicate on the `Result`: `handleWhenResult((r) => { const x = r as Result<unknown, Failure>; return x.kind === 'failure' && x.error instanceof Unavailable; })`
- `CircuitBreaker.Outcome (type)` → Q-C22-02. Today: the boolean the predicate returns: `true` counts as a failure, `false` as a success
- `CircuitBreaker.success` → Q-C22-02. Today: `return false` from the failure predicate
- `CircuitBreaker.ignored` → Q-C22-02. Today: no direct equivalent in `cockatiel`'s predicate (a result is handled or it is a success); aborts are skipped because the policy receives the `signal`
- `CircuitBreaker.failure` → Q-C22-02. Today: `return true` from the failure predicate; a server-provided wait is honoured by the retry policy instead: `retry(guarded(key, call), { policy: ({ error }) => (error instanceof TooManyRequests ? error.retryAfter : undefined) })`
- `CircuitBreaker.State` → Q-C22-02. Today: `circuit.state` (`CircuitState.Closed`, `Open`, `HalfOpen`, `Isolated`) on the `cockatiel` policy for that key
- `CircuitBreaker.Transition` → Q-C22-02. Today: `circuit.onStateChange((s) => counter.add(1, { key, state: CircuitState[s] }))`; also `onBreak`, `onHalfOpen`, `onReset`
- `CircuitBreaker.CircuitOpen` → Q-C22-02. Today: `class CircuitOpen extends NamedError('CircuitOpen')<{ key: string }> {}`, produced by mapping `BrokenCircuitError`
- `CircuitBreaker.CircuitHalfOpen` → Q-C22-02. Today: the same `CircuitOpen` failure; read `circuit.state === CircuitState.HalfOpen` if the caller must tell the two apart
- `CircuitBreaker.CircuitBreakerStoreError` → Q-C22-02 (shared state). Today: nothing to write; a per-process breaker has no store that can fail
- `CircuitBreaker.CircuitBreakerErrorReason (const)` → Q-C11-09. Today: `z.object({ name: z.literal('CircuitOpen'), key: z.string() })` (valibot-style; any Standard Schema validator) if the failure has to cross a process boundary
- `CircuitBreaker.CircuitBreakerStore` → Q-C22-02 (shared state). Today: per-process breakers, one `Map` entry per key; each instance discovers a failing upstream within its own first few calls
- `CircuitBreaker.Admission` → Q-C22-02 (shared state). Today: nothing to write; the library keeps this bookkeeping private
- `CircuitBreaker.layerStoreMemory` → Q-C22-02. Today: the default; `circuitBreaker(…)` keeps its state in memory. Drop idle keys yourself: `circuits.delete(key)`
- `CircuitBreaker.layerStoreRedis` → Q-C22-02 (shared state). Today: no library equivalent to recommend. Persist one process's view across restarts with `circuit.toJSON()` and `circuitBreaker(policy, { …, initialState })`; for fleet-wide state use the proxy or mesh
- `CircuitBreaker.layerStoreRedisConfig` → Q-C22-02 (shared state). Today: read options with `@better-effect/config` and pass them to whatever is constructed: `const cfg = unwrap(await run(config(schema, envSource(process.env)), {}))`

## Use these instead

<!-- voice3 30 Nov -->
**Default (DL-73):** the breaker in `@better-effect/schedule`. Use a library breaker below only when you need a store shared between processes or a dashboard, and then use it for those calls instead of ours: the lint rule `no-mixed-breakers` flags a project that uses both. The migration maps this module to our breaker with Effect's options written out: trip policy, open duration, rejection mode, store-error mode; interruption stays ignored (migration SP-20, T-22). The 2–3 library picks are not final (Q-CB-01).


A circuit breaker with a pluggable distributed store, a generation counter and a transition stream. The circuit it most reliably opens is the one in the reader.

- [cockatiel](https://www.npmjs.com/package/cockatiel): circuit breaker with consecutive, count-window and time-window trip rules, plus timeout and bulkhead. Fits because: counts `Result` failures through `handleWhenResult`, so typed failures never have to be thrown; `execute(fn, signal)` forwards the `AbortSignal`
- [opossum](https://www.npmjs.com/package/opossum): circuit breaker around one async function, with rolling statistics and events. Fits because: plain promise in, plain promise out; a reasonable choice when you already export its stats to Prometheus

Recipe under the current assumption (library). One breaker per key, typed rejection, defects and aborts not counted:

```ts reference
import { circuitBreaker, handleWhenResult, ConsecutiveBreaker, BrokenCircuitError } from 'cockatiel';
import { op, run, NamedError, type Op, type Result } from '@better-effect/core';

class CircuitOpen extends NamedError('CircuitOpen')<{ key: string }> {}

const newCircuit = () =>
  circuitBreaker(handleWhenResult((r) => (r as Result<unknown, unknown>).kind !== 'ok'), {
    halfOpenAfter: 10_000,
    breaker: new ConsecutiveBreaker(5),
  });
const circuits = new Map<string, ReturnType<typeof newCircuit>>();

export const guarded = <A, E, R extends object>(key: string, inner: Op<A, E, R>) =>
  op<{ errors: E | CircuitOpen; deps: R }>('guarded')(async ({ deps, signal, fail }) => {
    let circuit = circuits.get(key);
    if (!circuit) circuits.set(key, (circuit = newCircuit()));
    try {
      const r = await circuit.execute(() => run(inner, deps, { signal }), signal);
      return r.kind === 'ok' ? r.value : fail(r.error);
    } catch (e) {
      if (e instanceof BrokenCircuitError) return fail(new CircuitOpen({ key }));
      throw e; // defect or abort: not a breaker outcome (DL-27)
    }
  });
```

If Q-C22-02 is answered with candidate (a), the same call site becomes `breaker(inner, { threshold: 5, halfOpenAfter: 10_000, isFailure })` from `@better-effect/schedule` and the recipe above is its reference behaviour.

## Notes and gaps

- This module and C22 `HttpClient.withCircuitBreaker` / `circuitBreakerClassifier` are one decision, Q-C22-02. Candidates and the current assumption are unchanged: (a) `breaker(op, { threshold, halfOpenAfter, isFailure })` in `@better-effect/schedule` failing with a `CircuitOpen` tag, or (b) a library (`cockatiel`, `opossum`) plus a recipe; assumption (b). No duplicate question was opened.
- Sub-questions this module adds to Q-C22-02 (they only matter if the answer is (a)): 1. keys: `breaker(op, …)` wraps one op, upstream is keyed per call; is the key an option (`key: (…args) => string`) or does the user hold one breaker per key (a `Map`, or `keyed` N-C09-04)? 2. shared state: in-process only, or a store port so several processes share a circuit (upstream ships a Redis store)? 3. trip rules: only consecutive failures (`threshold`), or also a failure ratio over a call window? 4. outcomes: can `isFailure` say "ignore", and can a failure carry a server-provided wait that extends the open time? 5. open time: fixed `halfOpenAfter`, or a policy function of the number of consecutive openings? 6. observability: a callback, or a span event / metric emitted through `@opentelemetry/api`?
- Behaviour differences to know when using the recipe: upstream counts every non-interrupted failure by default, including defects; the recipe counts typed failures only. Upstream rejects with the remaining open time in the error; `cockatiel` does not expose it on `BrokenCircuitError`.
- When the breaker store is unreachable upstream runs the call unrecorded by default (fail-open) and logs. A per-process breaker has no such failure mode, which is one argument for candidate (b) or for an in-process-only (a).
- Order with other wrappers, either way: `retry(guarded(key, timeout(call, 2_000)), { times: 3, retryOnError: (e) => !(e instanceof CircuitOpen) })`. The timeout is inside so a slow upstream counts as a failure; the retry is outside and does not hammer an open circuit.
- Target docs page: "Retry and repeat", section "Circuit breakers (upstream `CircuitBreaker`)", showing the upstream service next to the recipe.
- Open (`CircuitBreaker (interface)`): Q-C22-02 (open, first recorded in C22 `http/HttpClient`): circuit breaker for ops. Candidate (a): `@better-effect/schedule` gains `breaker(op, { threshold, halfOpenAfter, isFailure })` failing with a `CircuitOpen` tag (G3 CC-02 cites PT-23 Timeouts and circuit breakers, G2 lists no breaker). Candidate (b): no primitive, a library pick (`cockatiel`, `opossum`) plus a recipe. Current assumption: (b), library plus recipe. Upstream surface to cover either way: run a call under a key, read a key's state, observe transitions
- Open (`make`): Upstream options: trip rule, open duration (fixed or a schedule indexed by consecutive openings), a cap on the open duration (default one hour), and what to do when the store is down (default: run the call unrecorded). Sub-question for Q-C22-02 (a): does `halfOpenAfter` accept a policy function `(info: { attempt }) => delayMs` like `retry` does?
- Open (`TripPolicy`): Under candidate (a) this is a data union with a `kind` discriminant (`consecutive`, `rate`), per the conventions; `threshold` in the candidate signature would need both spellings
- Open (`consecutive`): Opens after five failures in a row; any success resets the streak. Under (a): `breaker(op, { threshold: 5, … })`
- Open (`rate`): Failure ratio over the last `size` calls, not judged before `minimumNumberOfCalls`. Upstream defaults: ratio 0.5, window 100, minimum equal to the window. Under (a): needs `{ rate: 0.5, window: 100, minCalls: 20 }` beside `threshold`
- Open (`Classifier`): Upstream's classifier sees the full exit and whether the call was the probe, and may be effectful. In better-effect it is the `isFailure` predicate of candidate (a): `(r: Result<A, E>) => boolean`. Aborted calls are never counted (CC-02); defects are not counted in the recipe (DL-27)
- Open (`Outcome (type)`): Upstream has three outcomes; the third (ignored: record nothing) and the server-provided wait are sub-questions for Q-C22-02 (a): `isFailure` returning `boolean | "ignore"`?
- Open (`success`): Records a success and resets the consecutive-failure streak
- Open (`ignored`): Typical use: a 4xx that says nothing about the health of the upstream. Counting it as a success is the usual approximation
- Open (`failure`): Upstream lets a failure carry `retryAfter`, which lengthens the open period (capped). No mainstream breaker library does this; sub-question for Q-C22-02 (a)
- Open (`State`): Upstream's state also reports the remaining open time and the number of consecutive openings. Under (a): `{ kind: 'closed' } | { kind: 'open'; retryAfter: number } | { kind: 'half-open' }`
- Open (`Transition`): Upstream publishes transitions on a bounded stream that drops the oldest when nobody reads. A callback wired to an OpenTelemetry counter covers the monitoring use
- Open (`CircuitOpen`): Both candidates use the `CircuitOpen` tag (C22 wording). Upstream's carries `retryAfter`; `cockatiel`'s error does not, so the recipe leaves it out
- Open (`CircuitHalfOpen`): Rejection while the single probe is in flight. Sub-question for Q-C22-02 (a): one tag with a `phase` field, or two tags?
- Open (`CircuitBreakerStoreError`): Exists only because upstream keeps breaker state in Redis. See `CircuitBreakerStore`
- Open (`CircuitBreakerErrorReason (const)`): Schema for the reason union. Schema-backed NamedError failures for cross-process errors is the already-open Q-C11-09
- Open (`CircuitBreakerStore`): Sub-question added by C25: if (a), is `breaker` in-process only, or does it take a store port (`admit` / `record` / `state`) so that instances share state? Neither `cockatiel` nor `opossum` ships a shared store; fleet-wide ejection is normally the job of the proxy or service mesh (outlier detection)
- Open (`Admission`): The permit a store hands out: generation number, whether this call is the probe, consecutive openings. Only relevant if a store port is adopted
- Open (`layerStoreMemory`): Upstream forgets a circuit after an hour without activity. For many keys use `keyed` from `@better-effect/wire` (N-C09-04, `idleTtl` from N-C10-04) instead of a bare `Map`
- Open (`layerStoreRedis`): Upstream implements admission and recording as Lua scripts with a probe lease so a crashed prober does not block the circuit forever. That is the piece a `@better-effect/*` store port would have to specify
- Open (`layerStoreRedisConfig`): Same store, options read from configuration. Configuration is always just an argument (CC-08)

---
<!-- file: api/packages/effect/persistence/KeyValueStore.md -->

# packages/effect/persistence/KeyValueStore → better-effect

Upstream purpose: A key-value service for strings and bytes: get, set, remove, clear (all or by prefix), size, keys, has, read-modify-write. Constructors derive the optional operations from a minimal set, a string-only backing gets bytes through base64, a prefix view namespaces keys, and a schema view stores validated JSON. Backings: in-memory map, one file per key in a directory, a SQL table, and Web Storage.

Module disposition: not-needed → a narrow app-defined port in `deps` (three or four async methods) over the store you already have: `Map`, `localStorage`, `node:fs/promises`, a `Keyv` instance; typed values through `decode(schema)(JSON.parse(raw))`

Package fate: see package summary (`persistence/index`)

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `KeyValueStore` | interface | `open` | Q-C25-01. Today: your own port, `type KeyValueStore = { get(key: string): Promise<string \| undefined>; set(key: string, value: string, ttl?: number): Promise<void>; delete(key: string): Promise<void> }`, or a `Keyv` instance used directly | Q-C25-01: does a `@better-effect/*` package export a general key-value port type (get / set with optional TTL / delete, perhaps `has`), and is it the same type as the `store` port that `memo` may accept (Q-C11-03)? Candidates: (a) one exported port type in `@better-effect/cache`, structurally compatible with Keyv; (b) no port, every app defines its own (R3 mapping style). Current assumption: (b) |
| `MakeOptions` | type | `not-needed` | An object literal that satisfies your port: `const store: KeyValueStore = { get: async (k) => m.get(k), set: async (k, v) => void m.set(k, v), delete: async (k) => void m.delete(k) }` | Upstream needs a constructor to fill in the nine optional members. A three-member port has nothing to fill in |
| `MakeStringOptions` | type | `not-needed` | The same object literal; store bytes as text with `bytes.toBase64()` (`Buffer.from(bytes).toString('base64')` on Node 24) | Options for a string-only backing. Runtime floor for `toBase64` is being reconciled (C-02) |
| `KeyValueStoreError` | class | `core` | `class KeyValueStoreError extends NamedError('KeyValueStoreError')<{ method: string; key?: string; cause: unknown }> {}`; lift calls with `airlock({ classify: (cause) => new KeyValueStoreError({ method: 'get', key, cause }) })(() => deps.store.get(key))` | App-defined, one per port (R3 mapping style). `NamedError` is from `@better-effect/core` |
| `KeyValueStore` | const | `not-needed` | `op<{ deps: { store: KeyValueStore } }>('loadUser')(async ({ deps }) => deps.store.get(key))` | No service tags; a dependency is a named field of `deps` (CC-08) |
| `make` | const | `not-needed` | `const store: KeyValueStore = { get, set, delete: del }` | An object literal is the constructor |
| `makeStringOnly` | const | `platform` | Write: `await store.set(key, bytes.toBase64())`; read: `Uint8Array.fromBase64(raw)` (Node 24: `Buffer.from(bytes).toString('base64')` and `new Uint8Array(Buffer.from(raw, 'base64'))`) | Upstream guesses on read whether a string is base64 and falls back to UTF-8 bytes. Knowing which keys hold bytes is cheaper than guessing |
| `prefix` | const | `not-needed` | `new Keyv({ store, namespace: 'tenant-a' })`, or by hand: `const scoped = (store: KeyValueStore, p: string): KeyValueStore => ({ get: (k) => store.get(p + k), set: (k, v, t) => store.set(p + k, v, t), delete: (k) => store.delete(p + k) })` | A view that prepends a prefix to every key |
| `layerMemory` | const | `platform` | `wire({ store: () => memoryKeyValueStore() })` where `memoryKeyValueStore` wraps `new Map<string, string>()` (recipe below) | Also the test double: `fakeDeps({ store: memoryKeyValueStore() })` with `@better-effect/test` |
| `layerFileSystem` | const | `platform` | `readFile(join(dir, encodeURIComponent(key)), 'utf8')`, `writeFile(join(dir, encodeURIComponent(key)), value)`, `rm(path, { force: true })` from `node:fs/promises`; create the directory once with `mkdir(dir, { recursive: true })` | One file per key, key URL-encoded into the file name; a missing file (`ENOENT`) is `undefined`. See C09 `FileSystem` → platform; Q-C09-03 for the error type |
| `LayerSqlOptions` | interface | `out-of-scope` | The table name is an argument of your own constructor: `new Keyv(new KeyvPostgres({ uri, table: 'kv' }))` | Options of the SQL backing (table name) |
| `layerSql` | const | `out-of-scope` | `new Keyv(new KeyvPostgres({ uri: process.env.DATABASE_URL }))`, or one upsert through the SQL library you already use: `db.insert(kv).values({ id, value }).onConflictDoUpdate({ target: kv.id, set: { value } })` | Upstream creates its table on first use, per dialect. In better-effect schema changes are a migration at deploy time (C16 stance); SQL goes through the library behind the SQL recipe (`airlocks/sql.ts`) (DL-05) |
| `SchemaStore` | interface | `package` | Two ops over the port: `const getUser = (id: string) => op<{ errors: ParseError; deps: { store: KeyValueStore } }>('getUser')(async ({ deps, use }) => { const raw = await deps.store.get(id); return raw === undefined ? undefined : use(decode(User)(JSON.parse(raw))); })` | `decode` and `ParseError` from `@better-effect/schema`; `User` is any Standard Schema validator. Absent is `undefined`, not an option type |
| `toSchemaStore` | const | `package` | Read: `decode(User)(JSON.parse(raw))`; write: `await deps.store.set(id, JSON.stringify(user))` with `const User = z.object({ id: z.string(), name: z.string() })` (valibot-style; any Standard Schema validator) | Standard Schema validates in one direction; if the stored form differs from the in-memory form, the encode side is Q-C08-11 |
| `layerStorage` | const | `platform` | `wire({ store: () => storageKeyValueStore(localStorage) })`; underneath: `localStorage.getItem(key) ?? undefined`, `localStorage.setItem(key, value)`, `localStorage.removeItem(key)` | `setItem` throws when the quota is exceeded; map it to a typed failure with `airlock` if the op should recover, otherwise it is a defect (DL-27) |

## You already have this

**The platform already does it** (`platform`, 4)

- `KeyValueStore.makeStringOnly` → Write: `await store.set(key, bytes.toBase64())`; read: `Uint8Array.fromBase64(raw)` (Node 24: `Buffer.from(bytes).toString('base64')` and `new Uint8Array(Buffer.from(raw, 'base64'))`)
- `KeyValueStore.layerMemory` → `wire({ store: () => memoryKeyValueStore() })` where `memoryKeyValueStore` wraps `new Map<string, string>()` (recipe below)
- `KeyValueStore.layerFileSystem` → `readFile(join(dir, encodeURIComponent(key)), 'utf8')`, `writeFile(join(dir, encodeURIComponent(key)), value)`, `rm(path, { force: true })` from `node:fs/promises`; create the directory once with `mkdir(dir, { recursive: true })`
- `KeyValueStore.layerStorage` → `wire({ store: () => storageKeyValueStore(localStorage) })`; underneath: `localStorage.getItem(key) ?? undefined`, `localStorage.setItem(key, value)`, `localStorage.removeItem(key)`

**The concept is gone; write this instead** (`not-needed`, 5)

- `KeyValueStore.MakeOptions` → An object literal that satisfies your port: `const store: KeyValueStore = { get: async (k) => m.get(k), set: async (k, v) => void m.set(k, v), delete: async (k) => void m.delete(k) }`
- `KeyValueStore.MakeStringOptions` → The same object literal; store bytes as text with `bytes.toBase64()` (`Buffer.from(bytes).toString('base64')` on Node 24)
- `KeyValueStore.KeyValueStore (const)` → `op<{ deps: { store: KeyValueStore } }>('loadUser')(async ({ deps }) => deps.store.get(key))`
- `KeyValueStore.make` → `const store: KeyValueStore = { get, set, delete: del }`
- `KeyValueStore.prefix` → `new Keyv({ store, namespace: 'tenant-a' })`, or by hand: `const scoped = (store: KeyValueStore, p: string): KeyValueStore => ({ get: (k) => store.get(p + k), set: (k, v, t) => store.set(p + k, v, t), delete: (k) => store.delete(p + k) })`

**Not our product area; write this instead** (`out-of-scope`, 2)

- `KeyValueStore.LayerSqlOptions` → The table name is an argument of your own constructor: `new Keyv(new KeyvPostgres({ uri, table: 'kv' }))`
- `KeyValueStore.layerSql` → `new Keyv(new KeyvPostgres({ uri: process.env.DATABASE_URL }))`, or one upsert through the SQL library you already use: `db.insert(kv).values({ id, value }).onConflictDoUpdate({ target: kv.id, set: { value } })`

**In `@better-effect/core`** (`core`, 1)

- `KeyValueStore.KeyValueStoreError` → `class KeyValueStoreError extends NamedError('KeyValueStoreError')<{ method: string; key?: string; cause: unknown }> {}`; lift calls with `airlock({ classify: (cause) => new KeyValueStoreError({ method: 'get', key, cause }) })(() => deps.store.get(key))`

**In another `@better-effect/*` package** (`package`, 2)

- `KeyValueStore.SchemaStore` → Two ops over the port: `const getUser = (id: string) => op<{ errors: ParseError; deps: { store: KeyValueStore } }>('getUser')(async ({ deps, use }) => { const raw = await deps.store.get(id); return raw === undefined ? undefined : use(decode(User)(JSON.parse(raw))); })`
- `KeyValueStore.toSchemaStore` → Read: `decode(User)(JSON.parse(raw))`; write: `await deps.store.set(id, JSON.stringify(user))` with `const User = z.object({ id: z.string(), name: z.string() })` (valibot-style; any Standard Schema validator)

**Still open; what you write today** (`open`, 1)

- `KeyValueStore.KeyValueStore (interface)` → Q-C25-01. Today: your own port, `type KeyValueStore = { get(key: string): Promise<string | undefined>; set(key: string, value: string, ttl?: number): Promise<void>; delete(key: string): Promise<void> }`, or a `Keyv` instance used directly

## Use these instead

`get`, `set`, `remove`, and then twelve more members so that `Map` can feel underdressed.

- [keyv](https://www.npmjs.com/package/keyv): one small get/set/delete interface over many backends, with TTL and namespaces. Fits because: promise-based and structurally typed, so `deps: { store: Keyv }` or your own narrower port both work; a `Map` is the default store
- [@keyv/redis](https://www.npmjs.com/package/@keyv/redis): Redis backing for Keyv (siblings exist for Postgres, SQLite, Valkey). Fits because: swapping the backing is one constructor argument at the composition root
- [idb-keyval](https://www.npmjs.com/package/idb-keyval): promise wrapper over IndexedDB for browsers. Fits because: async and structured-clone values, where `localStorage` is sync and string-only

Nothing to install for the common cases: `new Map<string, string>()`, `localStorage`, `node:fs/promises`. A port and two implementations, complete:

```ts
export type KeyValueStore = {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string, ttl?: number): Promise<void>;
  delete(key: string): Promise<void>;
};

export const memoryKeyValueStore = (m = new Map<string, string>()): KeyValueStore => ({
  get: async (k) => m.get(k),
  set: async (k, v) => void m.set(k, v),
  delete: async (k) => void m.delete(k),
});

export const storageKeyValueStore = (s: Storage): KeyValueStore => ({
  get: async (k) => s.getItem(k) ?? undefined,
  set: async (k, v) => s.setItem(k, v),
  delete: async (k) => s.removeItem(k),
});
```

## Notes and gaps

- Why not a port in the library today: G2 has no storage building block, and the R3 case study defines ports per application. The only place better-effect itself would consume a KV port is a persistent tier under `memo` (Q-C11-03). Q-C25-01 asks whether that port, if it comes, is exported for general use.
- Operations upstream has that the three-method port lacks, and what to write: `has` → `(await store.get(k)) !== undefined`; `modify` → read, compute, write (not atomic upstream either); `clear` / `keys` / `size` → use the backing directly (`map.clear()`, `keyv.clear()`), they do not belong on a port every backend must implement; `clearPrefix` → a namespace per tenant and `keyv.clear()`.
- Bytes: upstream stores `Uint8Array` values natively where the backing allows and as base64 elsewhere. In better-effect choose per key; binary blobs usually belong in object storage or the file system, not in a string KV.
- Target docs page: "Batching and caching", section "Persistent caches", subsection "Key-value stores (upstream `KeyValueStore`)", showing the upstream service next to the port recipe.
- Open (`KeyValueStore (interface)`): Q-C25-01: does a `@better-effect/*` package export a general key-value port type (get / set with optional TTL / delete, perhaps `has`), and is it the same type as the `store` port that `memo` may accept (Q-C11-03)? Candidates: (a) one exported port type in `@better-effect/cache`, structurally compatible with Keyv; (b) no port, every app defines its own (R3 mapping style). Current assumption: (b)

---
<!-- file: api/packages/effect/persistence/Persistable.md -->

# packages/effect/persistence/Persistable → better-effect

Upstream purpose: A protocol for cacheable requests: an object that exposes a string primary key and a pair of schemas (success and error), so that the outcome of handling it can be serialised, stored and read back. Includes a class factory that builds such request types, type-level extractors, a TTL function type, and helpers that encode and decode a stored outcome.

Module disposition: not-needed → function arguments plus options: the key is `memo(op, { key })`, the TTL is `ttl(result)`, and the value validator is passed at the one place bytes are read back (`decode(User)(JSON.parse(raw))`)

Package fate: see package summary (`persistence/index`)

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `symbol` | const | `not-needed` | Nothing to write; the validator is an ordinary argument: `decode(User)(JSON.parse(raw))` | No protocol symbol for attaching schemas to request objects |
| `Persistable` | interface | `not-needed` | `memo(loadUser, { key: (id: string) => id, ttl: (r) => (r.kind === 'ok' ? 60_000 : 0), capacity: 1024 })` | A request object with a primary key and schemas becomes: the function arguments, a key function and a validator. See C11 `PrimaryKey` → not-needed |
| `Any` | type | `not-needed` | Nothing to write; there is no request base type to be generic over | Upper bound for generic helpers |
| `SuccessSchema` | type | `standard` | `typeof User` | The validator is a value you already hold |
| `Success` | type | `standard` | `StandardSchemaV1.InferOutput<typeof User>` (valibot: `z.output<typeof User>`), or `ValueOf<typeof loadUser>` for the op (N-C08-03) | Type of the cached value |
| `ErrorSchema` | type | `standard` | `typeof UserFailureSchema`, only if failures are stored at all | See `exitSchema` for whether they are (Q-C11-09) |
| `Error` | type | `core` | `ErrorOf<typeof loadUser>` (N-C08-03) | Type of the declared failures of the op |
| `DecodingServices` | type | `not-needed` | Nothing to write; a Standard Schema validator has no service requirements. What an op needs is its `deps` spec | Upstream schemas can require services to decode |
| `EncodingServices` | type | `not-needed` | Nothing to write; `JSON.stringify(value)` needs no services | Same, for encoding |
| `Services` | type | `not-needed` | Nothing to write; see the two rows above | Union of the two |
| `TimeToLiveFn` | type | `package` | `ttl: (r: Result<User, UserFailure>) => (r.kind === 'ok' ? 3_600_000 : 5_000)` on `memo` (`@better-effect/cache`, B-02) | TTL from the outcome. Upstream also passes the request; with `memo` the key arguments are in closure scope if the TTL depends on them |
| `Class` | const | `not-needed` | `const loadUser = (id: string) => op<{ errors: NotFound; deps: { db: Db } }>('loadUser')(async ({ deps }) => …)`; the "request" is the call `loadUser(id)` | Factory for request classes with a tag, payload fields, primary key and schemas. A function with parameters already is that |
| `exitSchema` | const | `open` | Q-C11-09. Today: store successes only and validate them: `const Stored = z.object({ value: User, storedAt: z.number() })` | Upstream builds one schema for the whole outcome (success, typed failure, defect) so that failures are cached too. A `Result` is plain data, but a `NamedError` failure loses its class in JSON; whether better-effect offers schema-backed NamedError failures for cross-process use is the already-open Q-C11-09. Negative caching in memory works today through `ttl(result)` |
| `serializeExit` | const | `platform` | `JSON.stringify({ value: user, storedAt: Date.now() })` | For successes. Failures: Q-C11-09 (see `exitSchema`). Inside an op use `now()` from the context so tests can control time |
| `deserializeExit` | const | `package` | `const r = await run(decode(Stored)(JSON.parse(raw)), {}); if (r.kind === 'ok') return r.value.value;` and treat `r.kind !== 'ok'` as a cache miss | `decode` from `@better-effect/schema`. An entry that no longer decodes (the shape changed between deploys) is a miss, as upstream treats it |

## You already have this

**The platform already does it** (`platform`, 1)

- `Persistable.serializeExit` → `JSON.stringify({ value: user, storedAt: Date.now() })`

**A standard already covers it** (`standard`, 3)

- `Persistable.SuccessSchema` → `typeof User`
- `Persistable.Success` → `StandardSchemaV1.InferOutput<typeof User>` (valibot: `z.output<typeof User>`), or `ValueOf<typeof loadUser>` for the op (N-C08-03)
- `Persistable.ErrorSchema` → `typeof UserFailureSchema`, only if failures are stored at all

**The concept is gone; write this instead** (`not-needed`, 7)

- `Persistable.symbol` → Nothing to write; the validator is an ordinary argument: `decode(User)(JSON.parse(raw))`
- `Persistable.Persistable` → `memo(loadUser, { key: (id: string) => id, ttl: (r) => (r.kind === 'ok' ? 60_000 : 0), capacity: 1024 })`
- `Persistable.Any` → Nothing to write; there is no request base type to be generic over
- `Persistable.DecodingServices` → Nothing to write; a Standard Schema validator has no service requirements. What an op needs is its `deps` spec
- `Persistable.EncodingServices` → Nothing to write; `JSON.stringify(value)` needs no services
- `Persistable.Services` → Nothing to write; see the two rows above
- `Persistable.Class` → `const loadUser = (id: string) => op<{ errors: NotFound; deps: { db: Db } }>('loadUser')(async ({ deps }) => …)`; the "request" is the call `loadUser(id)`

**In `@better-effect/core`** (`core`, 1)

- `Persistable.Error` → `ErrorOf<typeof loadUser>` (N-C08-03)

**In another `@better-effect/*` package** (`package`, 2)

- `Persistable.TimeToLiveFn` → `ttl: (r: Result<User, UserFailure>) => (r.kind === 'ok' ? 3_600_000 : 5_000)` on `memo` (`@better-effect/cache`, B-02)
- `Persistable.deserializeExit` → `const r = await run(decode(Stored)(JSON.parse(raw)), {}); if (r.kind === 'ok') return r.value.value;` and treat `r.kind !== 'ok'` as a cache miss

**Still open; what you write today** (`open`, 1)

- `Persistable.exitSchema` → Q-C11-09. Today: store successes only and validate them: `const Stored = z.object({ value: User, storedAt: z.number() })`

## Use these instead

To cache `getUser(id)` you first define a class describing the act of wanting a user.

- [valibot](https://www.npmjs.com/package/valibot): Standard Schema validator for the stored shape. Fits because: the only schema needed is the one you decode stored JSON with; any Standard Schema library works

Nothing else to install: the key is a function, the TTL is a function, the payload is the argument list.

## Notes and gaps

- The module exists upstream because its cache, resolver and cluster layers all need "a thing with an identity and a serialisable outcome". better-effect has no such cross-cutting request object: `memo` takes a key function (C10), `batch` takes a loader (C11), and durable execution is delegated (DL-05).
- The one real capability here that better-effect does not have yet is storing typed failures across processes. It is tracked as Q-C11-09 (schema-backed NamedError) and, for the store itself, Q-C11-03. No new question was opened.
- Target docs page: "Batching and caching", section "Persistent caches", subsection "Request classes (upstream `Persistable`)", as a platform-note: the upstream class next to a function, a key function and a validator.
- Open (`exitSchema`): Upstream builds one schema for the whole outcome (success, typed failure, defect) so that failures are cached too. A `Result` is plain data, but a `NamedError` failure loses its class in JSON; whether better-effect offers schema-backed NamedError failures for cross-process use is the already-open Q-C11-09. Negative caching in memory works today through `ttl(result)`

---
<!-- file: api/packages/effect/persistence/PersistedCache.md -->

# packages/effect/persistence/PersistedCache → better-effect

Upstream purpose: A two-tier cache for persistable requests: a small in-memory cache (default capacity 1024, default TTL ten seconds) in front of a persistent store with its own TTL. A miss in memory reads the store; a miss there runs the lookup and writes the outcome (success or typed failure) back. Entries that fail to decode count as misses. Invalidation removes from both tiers.

Module disposition: open → Q-C11-03 (already open from C11 `RequestResolver.persisted`): does `memo` in `@better-effect/cache` take a `store` port for a persistent tier? Today: `memo` around a read-through op over a KV port

Package fate: see package summary (`persistence/index`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `PersistedCache` | interface | `open` | Q-C11-03. Today: the handle returned by `memo(readThrough, { key, ttl, capacity, inFlight: 'share' })`; `await use(loadUser(id))` | Q-C11-03: does `memo` accept a `store` port (`get` / `set` with TTL / `delete`, in the style of a KV binding or Keyv), or is persistence always written by hand in the op? Upstream surface to cover: get, invalidate in both tiers, access to the in-memory tier |
| `make` | const | `open` | Q-C11-03. Today: the read-through recipe below; invalidate both tiers with `await deps.store.delete(key(id)); loadUser.invalidate(id)` (handle from N-C08-01) | Upstream options: store id, persistent TTL from the outcome, in-memory capacity (1024) and TTL (ten seconds). Sub-points for Q-C11-03: separate TTLs per tier; whether typed failures are persisted (needs Q-C11-09); who validates stored values (a Standard Schema validator option) |

## You already have this

**Still open; what you write today** (`open`, 2)

- `PersistedCache.PersistedCache` → Q-C11-03. Today: the handle returned by `memo(readThrough, { key, ttl, capacity, inFlight: 'share' })`; `await use(loadUser(id))`
- `PersistedCache.make` → Q-C11-03. Today: the read-through recipe below; invalidate both tiers with `await deps.store.delete(key(id)); loadUser.invalidate(id)` (handle from N-C08-01)

## Use these instead

A cache in front of a cache, configured with a class describing the question. The lookup function is in there somewhere.

- [keyv](https://www.npmjs.com/package/keyv): the persistent tier: get / set with TTL / delete over Redis, Postgres, SQLite. Fits because: promise-based; structurally a candidate for the `store` port of Q-C11-03
- [@keyv/redis](https://www.npmjs.com/package/@keyv/redis): Redis backing for it. Fits because: one constructor argument at the composition root

Today, with what G2 already has (`memo` is the memory tier, the op body is the persistent tier):

```ts reference
import { op, run } from '@better-effect/core';
import { memo } from '@better-effect/cache';
import { decode } from '@better-effect/schema';

const readThrough = (id: string) =>
  op<{ errors: NotFound | ApiDown; deps: { store: KeyValueStore; api: UserApi } }>('readThrough')(async ({ deps, use }) => {
    const raw = await deps.store.get(`user:${id}`);
    if (raw !== undefined) {
      const hit = await run(decode(User)(JSON.parse(raw)), {});
      if (hit.ok) return hit.value; // undecodable entry = miss
    }
    const user = await use(fetchUser(id));
    await deps.store.set(`user:${id}`, JSON.stringify(user), 3_600_000);
    return user;
  });

export const loadUser = memo(readThrough, {
  key: (id: string) => id,
  ttl: (r) => (r.kind === 'ok' ? 10_000 : 0),
  capacity: 1024,
  inFlight: 'share',
});
```

If Q-C11-03 is answered yes, the body collapses to `memo(fetchUser, { key, ttl, capacity, store: { port: deps.store, schema: User, ttl: () => 3_600_000 } })` (shape to be decided there).

## Notes and gaps

- This is the overlap with `@better-effect/cache` the batch brief asks about. `memo` (C10 `Cache`) covers the in-memory tier completely: key, result-dependent TTL, shared in-flight lookups, capacity, and the handle of N-C08-01 (`invalidate`, `invalidateAll`, `refresh`, `peek`, `set`). The persistent tier is the single gap, already recorded as Q-C11-03; this module adds weight and three sub-points to it rather than a new question.
- Difference in the recipe: upstream persists typed failures as well as successes; the recipe persists successes only and caches failures in memory through `ttl(result)` if wanted. Persisting failures needs a serialisable failure (Q-C11-09).
- Concurrency across processes: neither upstream nor the recipe locks the store, so two processes missing at the same time both run the lookup. `inFlight` de-duplicates within one process only. If one-lookup-per-fleet matters, that is a distributed lock and out of scope.
- Target docs page: "Batching and caching", section "Persistent caches (upstream `PersistedCache`)", showing the upstream constructor next to the recipe.
- Open (`PersistedCache`): Q-C11-03: does `memo` accept a `store` port (`get` / `set` with TTL / `delete`, in the style of a KV binding or Keyv), or is persistence always written by hand in the op? Upstream surface to cover: get, invalidate in both tiers, access to the in-memory tier
- Open (`make`): Upstream options: store id, persistent TTL from the outcome, in-memory capacity (1024) and TTL (ten seconds). Sub-points for Q-C11-03: separate TTLs per tier; whether typed failures are persisted (needs Q-C11-09); who validates stored values (a Standard Schema validator option)

---
<!-- file: api/packages/effect/persistence/PersistedQueue.md -->

# packages/effect/persistence/PersistedQueue → better-effect

Upstream purpose: A durable, named work queue of schema-encoded items. Producers enqueue with an optional id, delay and de-duplication mode. Consumers take one item inside a scope: finishing the handler acknowledges it, failing it schedules a retry with backoff (default: up to ten attempts, exponential from one second, capped at five minutes), and an item that cannot be decoded is dead-lettered and skipped. Stores: in-memory, Redis (Lua scripts, lock refresh, polling) and SQL (several dialects, own table). A cleanup layer deletes old finished items on a schedule.

Module disposition: out-of-scope → a durable job-queue library (`bullmq` on Redis, `pg-boss` or `graphile-worker` on Postgres); the worker handler is `unwrap(await run(handle(job.data), deps))`; in-process hand-off stays `@better-effect/sync` `channel`

Package fate: see package summary (`persistence/index`)

## Exports (18)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | const | `not-needed` | Nothing to write; a breaker, limiter or queue is the object you constructed, and `instanceof` or the port type identifies it | No runtime brands (CC-08) |
| `TypeId` | type | `not-needed` | Nothing to write; a breaker, limiter or queue is the object you constructed, and `instanceof` or the port type identifies it | No runtime brands (CC-08) |
| `PersistedQueue` | interface | `out-of-scope` | Produce: `await emails.add('send', payload, { jobId, delay: 5_000 })`. Consume: `new Worker('emails', async (job) => unwrap(await run(handle(job.data), deps)), { connection })` (`bullmq`) | Upstream: `offer` returns the id; `take` runs a handler and acknowledges on success. In a queue library returning from the handler is the acknowledgement and throwing is the retry |
| `PersistedQueueFactory` | class | `out-of-scope` | `const emails = new Queue<EmailJob>('emails', { connection })` | A service that makes named queues. The class constructor does that |
| `make` | const | `out-of-scope` | `new Queue<EmailJob>('emails', { connection, defaultJobOptions: { attempts: 10, backoff: { type: 'exponential', delay: 1_000 } } })` | Name, payload schema, max attempts (default ten) and retry schedule. The payload schema becomes a `decode(EmailJob)(job.data)` at the top of the handler |
| `makeFactory` | const | `out-of-scope` | Nothing to write; `new Queue(name, { connection })` needs no factory | Builds the factory from the store service |
| `layer` | const | `not-needed` | `wire({ emails: ({ redis }: { redis: Redis }) => new Queue('emails', { connection: redis }) })` | No layers (CC-08); the composition root is `wire({ … })` |
| `layerCleanup` | const | `out-of-scope` | Retention is a job option: `removeOnComplete: { age: 30 * 24 * 3600 }, removeOnFail: { age: 90 * 24 * 3600 }` (`bullmq`, seconds); `pg-boss`: `deleteAfterSeconds` on the queue | Upstream runs a background sweep every hour, deleting finished items older than thirty days. Queue libraries do this themselves; nothing to schedule |
| `ErrorTypeId` | const | `not-needed` | `e instanceof QueueUnavailable` | No runtime brands |
| `ErrorTypeId` | type | `not-needed` | `QueueUnavailable['name']` | No runtime brands |
| `PersistedQueueError` | class | `out-of-scope` | `airlock({ classify: (cause) => new QueueUnavailable({ cause }) })(() => emails.add('send', data))` with `class QueueUnavailable extends NamedError('QueueUnavailable')<{ cause: unknown }> {}` | App-defined, one per port (R3 mapping style); same spelling as C15 `ClusterError.PersistenceError` |
| `PersistedQueueStore` | class | `out-of-scope` | Nothing to implement; the library owns its Redis keys or Postgres tables. For tests, a port: `type Emails = { enqueue(job: EmailJob): Op<void, QueueUnavailable, {}> }` | The low-level store contract (offer, take with lock, cleanup) |
| `isDeadLetterCause` | const | `out-of-scope` | In the handler: `const p = await run(decode(EmailJob)(job.data), {}); if (p.kind !== 'ok') throw new UnrecoverableError('undecodable payload')`; inspect later with `await emails.getFailed()` | Upstream dead-letters an item it cannot decode and moves on. `UnrecoverableError` skips the remaining attempts; `pg-boss` has a `deadLetter` queue option |
| `layerStoreMemory` | const | `package` | In-process and not durable: `const jobs = channel<EmailJob>({ capacity: 1000 })` from `@better-effect/sync`. In tests: `fakeDeps({ emails: { enqueue: (job) => op<{}>('enqueue')(async () => void sent.push(job)) } })` from `@better-effect/test` | An in-memory store is either a test double or an in-process channel; neither needs a queue abstraction |
| `makeStoreRedis` | const | `out-of-scope` | `new Queue('emails', { connection: { host, port } })` and `new Worker('emails', handler, { connection, lockDuration: 30_000, stalledInterval: 30_000 })` | Upstream options: key prefix, poll interval, lock refresh interval and lock expiration; the same knobs under the library's names |
| `layerStoreRedis` | const | `not-needed` | `wire({ emails: ({ redis }: { redis: Redis }) => new Queue('emails', { connection: redis }) })` | No layers (CC-08) |
| `makeStoreSql` | const | `out-of-scope` | `const boss = new PgBoss(process.env.DATABASE_URL!); await boss.start(); await boss.createQueue('emails'); await boss.send('emails', payload, { singletonKey: id, startAfter: 5, retryLimit: 10, retryBackoff: true })`; consume: `await boss.work('emails', async ([job]) => unwrap(await run(handle(job.data), deps)))` | Upstream creates its table and indexes per dialect at start. `pg-boss` creates and migrates its own schema on `start()`; turn that off and run it at deploy if boot-time DDL is not allowed (C16 stance) |
| `layerStoreSql` | const | `not-needed` | `wire({ boss: async ({ config }: { config: Config }) => { const boss = new PgBoss(config.databaseUrl); await boss.start(); return boss; } })` | No layers (CC-08). Stop it at shutdown with `await boss.stop()` |

## You already have this

**The concept is gone; write this instead** (`not-needed`, 7)

- `PersistedQueue.TypeId (const)` → Nothing to write; a breaker, limiter or queue is the object you constructed, and `instanceof` or the port type identifies it
- `PersistedQueue.TypeId (type)` → Nothing to write; a breaker, limiter or queue is the object you constructed, and `instanceof` or the port type identifies it
- `PersistedQueue.layer` → `wire({ emails: ({ redis }: { redis: Redis }) => new Queue('emails', { connection: redis }) })`
- `PersistedQueue.ErrorTypeId (const)` → `e instanceof QueueUnavailable`
- `PersistedQueue.ErrorTypeId (type)` → `QueueUnavailable['name']`
- `PersistedQueue.layerStoreRedis` → `wire({ emails: ({ redis }: { redis: Redis }) => new Queue('emails', { connection: redis }) })`
- `PersistedQueue.layerStoreSql` → `wire({ boss: async ({ config }: { config: Config }) => { const boss = new PgBoss(config.databaseUrl); await boss.start(); return boss; } })`

**Not our product area; write this instead** (`out-of-scope`, 10)

- `PersistedQueue.PersistedQueue` → Produce: `await emails.add('send', payload, { jobId, delay: 5_000 })`. Consume: `new Worker('emails', async (job) => unwrap(await run(handle(job.data), deps)), { connection })` (`bullmq`)
- `PersistedQueue.PersistedQueueFactory` → `const emails = new Queue<EmailJob>('emails', { connection })`
- `PersistedQueue.make` → `new Queue<EmailJob>('emails', { connection, defaultJobOptions: { attempts: 10, backoff: { type: 'exponential', delay: 1_000 } } })`
- `PersistedQueue.makeFactory` → Nothing to write; `new Queue(name, { connection })` needs no factory
- `PersistedQueue.layerCleanup` → Retention is a job option: `removeOnComplete: { age: 30 * 24 * 3600 }, removeOnFail: { age: 90 * 24 * 3600 }` (`bullmq`, seconds); `pg-boss`: `deleteAfterSeconds` on the queue
- `PersistedQueue.PersistedQueueError` → `airlock({ classify: (cause) => new QueueUnavailable({ cause }) })(() => emails.add('send', data))` with `class QueueUnavailable extends NamedError('QueueUnavailable')<{ cause: unknown }> {}`
- `PersistedQueue.PersistedQueueStore` → Nothing to implement; the library owns its Redis keys or Postgres tables. For tests, a port: `type Emails = { enqueue(job: EmailJob): Op<void, QueueUnavailable, {}> }`
- `PersistedQueue.isDeadLetterCause` → In the handler: `const p = await run(decode(EmailJob)(job.data), {}); if (p.kind !== 'ok') throw new UnrecoverableError('undecodable payload')`; inspect later with `await emails.getFailed()`
- `PersistedQueue.makeStoreRedis` → `new Queue('emails', { connection: { host, port } })` and `new Worker('emails', handler, { connection, lockDuration: 30_000, stalledInterval: 30_000 })`
- `PersistedQueue.makeStoreSql` → `const boss = new PgBoss(process.env.DATABASE_URL!); await boss.start(); await boss.createQueue('emails'); await boss.send('emails', payload, { singletonKey: id, startAfter: 5, retryLimit: 10, retryBackoff: true })`; consume: `await boss.work('emails', async ([job]) => run(handle(job.data), deps).then(expectOk))`

**In another `@better-effect/*` package** (`package`, 1)

- `PersistedQueue.layerStoreMemory` → In-process and not durable: `const jobs = channel<EmailJob>({ capacity: 1000 })` from `@better-effect/sync`. In tests: `fakeDeps({ emails: { enqueue: (job) => op<{}>('enqueue')(async () => void sent.push(job)) } })` from `@better-effect/test`

## Use these instead

A job queue, with visibility timeouts and dead letters, filed under "persistence" next to the path resolver. Job queues are a product category; several good ones exist.

- [bullmq](https://www.npmjs.com/package/bullmq): Redis-backed queue with delay, attempts and backoff, job ids for de-duplication, stalled-job recovery. Fits because: the processor is an async function; a `.then` that rejects on a non-ok result turns a typed failure into the throw that triggers its retry
- [pg-boss](https://www.npmjs.com/package/pg-boss): Postgres-backed queue (`SKIP LOCKED`) with retries, `singletonKey`, dead-letter queues and cron. Fits because: no extra infrastructure when Postgres is already there; promise API
- [graphile-worker](https://www.npmjs.com/package/graphile-worker): Postgres job queue with low-latency `LISTEN/NOTIFY` pickup. Fits because: jobs can be enqueued from SQL in the same transaction as the business write

Recipe (the same shape as C15/C16 cluster recipes):

```ts reference
import { Queue, Worker, UnrecoverableError } from 'bullmq';
import { run } from '@better-effect/core';
import { decode } from '@better-effect/schema';

const emails = new Queue('emails', {
  connection,
  defaultJobOptions: { attempts: 10, backoff: { type: 'exponential', delay: 1_000 }, removeOnComplete: { age: 30 * 24 * 3600 } },
});
await emails.add('send', { to, template }, { jobId: `welcome:${userId}`, delay: 5_000 });

const worker = new Worker(
  'emails',
  async (job) => {
    const payload = await run(decode(EmailJob)(job.data), {});
    if (!payload.ok) throw new UnrecoverableError('undecodable payload'); // dead letter, no retry
    unwrap(await run(sendEmail(payload.value, { attempt: job.attemptsMade + 1 }), deps));
  },
  { connection, lockDuration: 30_000 },
);
```

## Notes and gaps

- Fate: out of scope, consistent with cluster (C15/C16: durable engines and queues) and DL-05. better-effect ships no queue; the docs get a recipe and picks. G2 has no queue recipe, so by the C13 convention this is out-of-scope with a recipe rather than `recipe`.
- Mapping of upstream semantics: custom id with de-duplication → `jobId` (`bullmq` ignores an `add` whose `jobId` already exists) or `singletonKey` (`pg-boss`); `delay` → `delay` in ms / `startAfter`; attempts metadata → `job.attemptsMade`; retry schedule → `attempts` + `backoff`; lock expiration and refresh → `lockDuration` / stalled-job checks; acknowledgement on scope exit → returning from the handler.
- Cancellation: pass the worker's shutdown into the op, e.g. `unwrap(await run(handle(job.data), deps, { signal: shutdown.signal }))`, and call `await worker.close()` before aborting so in-flight jobs finish or are returned to the queue (CC-02).
- In-process work hand-off is not this module: `@better-effect/sync` `channel` (C11 `Queue`) covers it. The line is durability: if a crash may lose the item, it is a channel; if not, it is a queue library.
- Target docs page: a new out-of-scope page "Queues and Redis: bring a client library", section "Durable queues (upstream `PersistedQueue`)", with the upstream API next to the recipe.

---
<!-- file: api/packages/effect/persistence/Persistence.md -->

# packages/effect/persistence/Persistence → better-effect

Upstream purpose: The typed result store behind the cache and the persisted resolver. A `Persistence` service creates named stores; each store reads and writes the outcome of a persistable request (single or many at once), encoding through the request's schemas and applying a TTL computed from the outcome. Underneath sits a raw backing-store service for JSON objects with optional expiry, implemented for memory, Redis, SQL (one shared table, or one table per store) and any `KeyValueStore`. Entries that fail to decode during a batch read are dropped in the background.

Module disposition: not-needed → a KV client in `deps` (`Keyv`, or your own port) with a namespace per store and TTL in ms; typed reads are `decode(schema)(…)`. The typed tier under `memo` is Q-C11-03

Package fate: see package summary (`persistence/index`)

## Exports (17)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `PersistenceError` | class | `core` | `class StoreError extends NamedError('StoreError')<{ cause: unknown }> {}` and `airlock({ classify: (cause) => new StoreError({ cause }) })(() => deps.users.get(id))` | App-defined, one per port (R3 mapping style). `NamedError` is from `@better-effect/core` |
| `Persistence` | class | `open` | Q-C11-03. Today: one client per store id: `new Keyv({ store, namespace: 'users', ttl: 3_600_000 })` | A factory of typed stores by id with a TTL function. In better-effect its only consumer would be `memo`; whether `memo` takes a store port is Q-C11-03 |
| `PersistenceStore` | interface | `package` | Read: `const raw = await deps.users.get(id); const r = raw === undefined ? undefined : await run(decode(User)(raw), {})`; write: `await deps.users.set(id, user, ttl)`; many: `await deps.users.getMany(ids)` | `decode` from `@better-effect/schema`. Upstream methods: get, getMany, set, setMany, remove, clear, all keyed by request objects; here keyed by the string the key function returns |
| `BackingPersistence` | class | `not-needed` | `const storeFor = (id: string) => new Keyv({ store, namespace: id })` | A factory of raw stores by id; a namespace option does that |
| `BackingPersistenceStore` | interface | `open` | Q-C11-03. Today: the `Keyv` instance (`get`, `getMany`, `set(key, value, ttl)`, `delete`, `clear`), or your own `KeyValueStore` port | This interface (get, getMany, set with TTL, setMany, remove, clear over JSON objects) is the natural shape of the `store` port asked about in Q-C11-03. Sub-point added by C25: if the port exists, are `getMany` / `setMany` part of it (so `batch` plus `memo` can read a whole batch in one round trip), or optional? |
| `layer` | const | `not-needed` | `wire({ users: ({ store }: { store: Store }) => new Keyv({ store, namespace: 'users' }) })` | No layers (CC-08); the composition root is `wire({ … })` |
| `layerBackingMemory` | const | `platform` | `new Keyv({ namespace: 'users' })` (its default store is a `Map`), or `new Map<string, { value: User; expires: number }>()` by hand | Process-local, grouped by store id, entries expire lazily on read |
| `layerBackingSqlMultiTable` | const | `out-of-scope` | `new Keyv(new KeyvPostgres({ uri, table: 'cache_users' }), { namespace: 'users' })` | One table per store id, created on first use. Table creation at boot is not a better-effect behaviour (C16 stance); a store package or a migration owns the DDL |
| `layerBackingSql` | const | `out-of-scope` | `new Keyv(new KeyvPostgres({ uri }), { namespace: 'users' })`, or your own table through the SQL library: `db.select().from(cache).where(and(eq(cache.store, 'users'), eq(cache.id, id), gt(cache.expires, new Date())))` | One shared table keyed by store id and key, with an expiry column and a periodic delete of expired rows. SQL goes through the library behind the SQL recipe (`airlocks/sql.ts`) (DL-05) |
| `layerBackingRedis` | const | `out-of-scope` | `new Keyv(new KeyvRedis(process.env.REDIS_URL!), { namespace: 'users', ttl: 3_600_000 })`; by hand: `await redis.set(key(id), JSON.stringify(user), 'PX', ttl)` | Keys prefixed by store id, TTL by Redis expiry, batch writes in one script upstream (a pipeline or `MSET` plus `PEXPIRE` by hand) |
| `layerBackingKvs` | const | `not-needed` | Nothing to write; your KV port already is the store. Expiry on a store without TTL: save `{ value, expires }` and check `expires > now()` on read | Adapts a `KeyValueStore` to the backing interface by wrapping values with an expiry timestamp |
| `layerKvs` | const | `not-needed` | `wire({ users: ({ store }: { store: KeyValueStore }) => store })` | No layers (CC-08) |
| `layerMemory` | const | `not-needed` | `wire({ users: () => new Keyv({ namespace: 'users' }) })`; in tests `fakeDeps({ users: new Map() })` behind your port | No layers (CC-08) |
| `layerRedis` | const | `not-needed` | `wire({ users: ({ config }: { config: Config }) => new Keyv(new KeyvRedis(config.redisUrl), { namespace: 'users' }) })` | No layers (CC-08) |
| `layerSqlMultiTable` | const | `not-needed` | `wire({ users: ({ config }: { config: Config }) => new Keyv(new KeyvPostgres({ uri: config.databaseUrl, table: 'cache_users' })) })` | No layers (CC-08) |
| `layerSql` | const | `not-needed` | `wire({ users: ({ config }: { config: Config }) => new Keyv(new KeyvPostgres({ uri: config.databaseUrl }), { namespace: 'users' }) })` | No layers (CC-08) |
| `unsafeTtlToExpires` | const | `platform` | `const expires = ttl === undefined ? null : now() + ttl` | `now()` from the op context so `@better-effect/test` `fakeClock` controls it. Durations are ms numbers (conventions), so this is an addition |

## You already have this

**The platform already does it** (`platform`, 2)

- `Persistence.layerBackingMemory` → `new Keyv({ namespace: 'users' })` (its default store is a `Map`), or `new Map<string, { value: User; expires: number }>()` by hand
- `Persistence.unsafeTtlToExpires` → `const expires = ttl === undefined ? null : now() + ttl`

**The concept is gone; write this instead** (`not-needed`, 8)

- `Persistence.BackingPersistence` → `const storeFor = (id: string) => new Keyv({ store, namespace: id })`
- `Persistence.layer` → `wire({ users: ({ store }: { store: Store }) => new Keyv({ store, namespace: 'users' }) })`
- `Persistence.layerBackingKvs` → Nothing to write; your KV port already is the store. Expiry on a store without TTL: save `{ value, expires }` and check `expires > now()` on read
- `Persistence.layerKvs` → `wire({ users: ({ store }: { store: KeyValueStore }) => store })`
- `Persistence.layerMemory` → `wire({ users: () => new Keyv({ namespace: 'users' }) })`; in tests `fakeDeps({ users: new Map() })` behind your port
- `Persistence.layerRedis` → `wire({ users: ({ config }: { config: Config }) => new Keyv(new KeyvRedis(config.redisUrl), { namespace: 'users' }) })`
- `Persistence.layerSqlMultiTable` → `wire({ users: ({ config }: { config: Config }) => new Keyv(new KeyvPostgres({ uri: config.databaseUrl, table: 'cache_users' })) })`
- `Persistence.layerSql` → `wire({ users: ({ config }: { config: Config }) => new Keyv(new KeyvPostgres({ uri: config.databaseUrl }), { namespace: 'users' }) })`

**Not our product area; write this instead** (`out-of-scope`, 3)

- `Persistence.layerBackingSqlMultiTable` → `new Keyv(new KeyvPostgres({ uri, table: 'cache_users' }), { namespace: 'users' })`
- `Persistence.layerBackingSql` → `new Keyv(new KeyvPostgres({ uri }), { namespace: 'users' })`, or your own table through the SQL library: `db.select().from(cache).where(and(eq(cache.store, 'users'), eq(cache.id, id), gt(cache.expires, new Date())))`
- `Persistence.layerBackingRedis` → `new Keyv(new KeyvRedis(process.env.REDIS_URL!), { namespace: 'users', ttl: 3_600_000 })`; by hand: `await redis.set(key(id), JSON.stringify(user), 'PX', ttl)`

**In `@better-effect/core`** (`core`, 1)

- `Persistence.PersistenceError` → `class StoreError extends NamedError('StoreError')<{ cause: unknown }> {}` and `airlock({ classify: (cause) => new StoreError({ cause }) })(() => deps.users.get(id))`

**In another `@better-effect/*` package** (`package`, 1)

- `Persistence.PersistenceStore` → Read: `const raw = await deps.users.get(id); const r = raw === undefined ? undefined : await run(decode(User)(raw), {})`; write: `await deps.users.set(id, user, ttl)`; many: `await deps.users.getMany(ids)`

**Still open; what you write today** (`open`, 2)

- `Persistence.Persistence` → Q-C11-03. Today: one client per store id: `new Keyv({ store, namespace: 'users', ttl: 3_600_000 })`
- `Persistence.BackingPersistenceStore` → Q-C11-03. Today: the `Keyv` instance (`get`, `getMany`, `set(key, value, ttl)`, `delete`, `clear`), or your own `KeyValueStore` port

## Use these instead

A service that makes stores that wrap a service that makes backing stores. Somewhere at the bottom there is a `SET key value PX ttl`.

- [keyv](https://www.npmjs.com/package/keyv): namespaced get / set with TTL / delete / getMany over pluggable stores. Fits because: a namespace is upstream's store id, `ttl` is in ms like every better-effect duration
- [@keyv/redis](https://www.npmjs.com/package/@keyv/redis): Redis backing. Fits because: expiry handled by Redis itself
- [@keyv/postgres](https://www.npmjs.com/package/@keyv/postgres): Postgres backing. Fits because: for when the database is the only infrastructure

Composition root, the whole of `layerRedis` / `layerSql` / `layerMemory`:

```ts reference
import Keyv from 'keyv';
import KeyvRedis from '@keyv/redis';

const deps = await wire({
  users: ({ config }: { config: Config }) =>
    new Keyv({ store: config.redisUrl ? new KeyvRedis(config.redisUrl) : new Map(), namespace: 'users', ttl: 3_600_000 }),
});
```

## Notes and gaps

- Two layers upstream (typed store over raw backing store) become one object: the KV client. The typed layer is a `decode` call at the read site.
- Q-C11-03 is the governing open question for `Persistence` and `BackingPersistenceStore`: if `memo` takes a `store` port, this module's raw backing interface is the obvious candidate shape and Keyv is structurally close to it. If not, everything here stays a recipe. Q-C25-01 (in `KeyValueStore`) asks whether such a port would also be exported for general use.
- Outcomes vs values: upstream stores the full outcome including typed failures (see `Persistable.exitSchema`, Q-C11-09). The recipes store successful values.
- Batch reads: upstream removes undecodable entries in the background during `getMany`. By hand: `await deps.users.delete(id)` when `decode` fails, or let the TTL take them.
- Target docs page: "Batching and caching", section "Persistent caches (upstream `Persistence`)", with the upstream layer list next to the `wire` snippets.
- Open (`Persistence`): A factory of typed stores by id with a TTL function. In better-effect its only consumer would be `memo`; whether `memo` takes a store port is Q-C11-03
- Open (`BackingPersistenceStore`): This interface (get, getMany, set with TTL, setMany, remove, clear over JSON objects) is the natural shape of the `store` port asked about in Q-C11-03. Sub-point added by C25: if the port exists, are `getMany` / `setMany` part of it (so `batch` plus `memo` can read a whole batch in one round trip), or optional?

---
<!-- file: api/packages/effect/persistence/RateLimiter.md -->

# packages/effect/persistence/RateLimiter → better-effect

Upstream purpose: A keyed rate limiter service with state in a store. `consume` takes tokens for a key under a limit per window, using a fixed-window or token-bucket algorithm, and either fails when the limit is exceeded or reports how long to wait; helpers sleep for that delay or wrap an effect with it. A second, adaptive mode learns a limit from server feedback (status and retry-after) through a cooldown and learning phase. Stores: in-memory and Redis (Lua scripts).

Module disposition: package → our limiter in `@better-effect/schedule` (decided 30 Nov, DL-81; API 1 Dec, DL-101): `limiter({ limit, window })(op)`, token bucket by default, memory store by default, fails at once with a flat `RateLimitExceeded` (DL-86), waiting opt-in; shared limits through the Redis recipe package; adaptive 429 mode is a recipe (DL-86). One limiter library per project: lint `no-mixed-rate-limiters` (DL-88).

Package fate: see package summary (`persistence/index`)

## Exports (26)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | const | `not-needed` | Nothing to write; the limiter is the function you built with `limiter(…)` | No runtime brands (CC-08) |
| `TypeId` | type | `not-needed` | Nothing to write | No runtime brands (CC-08) |
| `RateLimiter` | interface | `package` | `limiter({ limit, window, key?, store?, algorithm?, wait? })(op)` from `@better-effect/schedule` (DL-81, DL-101) | A wrapper, not a service |
| `RateLimiter` | const | `not-needed` | Nothing to provide: `limiter` is a plain function; share one with a module-level constant or through `deps.ts` | No service tags (CC-08) |
| `make` | const | `package` | `const perTenant = limiter({ limit: 100, window: 60_000, key: tenantId })` | Token bucket by default; migration writes `algorithm: "fixed-window"` where the old call left it unset (DV-40, `@deprecated`, DL-121) |
| `layer` | const | `not-needed` | Nothing to wire for the memory store; for Redis pass `store` (see `makeStoreRedis`) | No layers (CC-08) |
| `makeWithRateLimiter` | const | `package` | `limiter({ limit, window, wait: true })(op)` waits for a slot instead of failing; the wait stops on the signal |  |
| `sleep` | function | `package` | `limiter({ limit, window, wait: true })(op)` | Waiting is opt-in (DL-81) |
| `ErrorTypeId` | const | `not-needed` | `e.name === "RateLimitExceeded"` | Failures are told apart by `name` (DL-58) |
| `ErrorTypeId` | type | `not-needed` | `RateLimitExceeded["name"]` |  |
| `RateLimitExceeded` | class | `package` | `RateLimitExceeded { key, retryAfter, limit, remaining }` from `@better-effect/schedule`, flat, no wrapper (DL-86, DV-41) | The codemod rewrites reads of the old reason fields |
| `RateLimitStoreError` | class | `package` | A store failure is the typed failure of the store airlock (for Redis: the Redis recipe package's error class); our limiter adds no own class for it | Shared state only |
| `RateLimiterErrorReason` | type | `not-needed` | `errors: RateLimitExceeded` in the op spec |  |
| `RateLimiterErrorReason` | const | `standard` | `z.object({ name: z.literal("RateLimitExceeded"), key: z.string(), retryAfter: z.number(), limit: z.number(), remaining: z.number() })` on the receiving side (D-24, DL-115) |  |
| `RateLimiterError` | class | `not-needed` | Nothing: there is no outer wrapper (DL-86) |  |
| `ConsumeResult` | interface | `package` | The fields of `RateLimitExceeded` (`retryAfter`, `limit`, `remaining`) feed `Retry-After` / `RateLimit-Remaining` headers at the edge |  |
| `AdaptivePhase` | type | `recipe` | The adaptive-limit recipe (DL-86, Q-RL-03): learns limits from HTTP 429 + `Retry-After` | Migration maps adaptive sites to the recipe with the same behaviour |
| `AdaptiveConsumeOptions` | interface | `recipe` | Options of the adaptive-limit recipe: key, tokens, the fallback limit and window used until a limit is learned (DL-86) |  |
| `AdaptiveConsumeResult` | interface | `recipe` | The adaptive-limit recipe reports delay and phase (DL-86) |  |
| `AdaptiveFeedbackOptions` | interface | `recipe` | The adaptive-limit recipe takes the response status and `Retry-After` (DL-86) |  |
| `RateLimiterStore` | class | `package` | `StateStore` (`get` / `set`) from `@better-effect/schedule`, shared with the breaker and memo (DL-101, DL-112) |  |
| `makeMemoryStore` | const | `package` | Nothing to write: memory is the default store |  |
| `layerStoreMemory` | const | `not-needed` | Nothing to write |  |
| `makeStoreRedis` | const | `package` | `store` from the Redis recipe package (`@better-effect/redis`, node-redis on Node, DL-82, DL-86), with a key prefix | Shared limits across processes |
| `layerStoreRedis` | const | `not-needed` | `limiter({ limit, window, store: redisStore })` |  |
| `layerStoreRedisConfig` | const | `not-needed` | Read the Redis URL in `config.ts` (DL-124) and build the store in `deps.ts` |  |

## You already have this

Fixed windows, token buckets, and a limiter that goes through phases called cooldown, learning and learned. Most of us just wanted ten requests per second; that is now one line.

```ts reference
import { limiter, RateLimitExceeded } from '@better-effect/schedule';

const LOGIN_LIMIT = 10; // per minute, per user (a named constant, DL-124)
const loginLimit = (userId: string) => limiter({ limit: LOGIN_LIMIT, window: 60_000, key: userId });

export const login = (userId: string, password: string) =>
  loginLimit(userId)(checkPassword(userId, password)); // errors: … | RateLimitExceeded
```

- Over the limit the op fails at once with `RateLimitExceeded { key, retryAfter, limit, remaining }`; `wait: true` waits instead and stops on the signal.
- Shared limits across processes: `store` from the Redis recipe package (node-redis on Node).
- At the HTTP edge the shared `toResponse` helper turns `RateLimitExceeded` into a 429 with `Retry-After` (DL-97).

## Use these instead

None: our limiter covers what this module does (DL-81, DL-82: recipe packages exist only for what Effect provides). A concurrency cap ("at most N running at once") is `semaphore` from `@better-effect/sync`, not a rate limit.

## Notes and gaps

- Decided: Q-C22-03 and Q-RL-01 (DL-81), Q-RL-02, Q-RL-03, Q-RL-04 (DL-86), Q-API-schedule-11 (DL-101), Q-LT-32 (DL-88). Deviations: DV-40 (default algorithm), DV-41 (flat error).
- Migration (SP-21, T-23): every option written out; `algorithm: "fixed-window"` where it was unset, marked `@deprecated` (DL-121).
- Server-side request limiting (per client IP or API key, with response headers) belongs to the inbound airlock of the HTTP framework, built on the same `limiter`.
- Target docs page: "Retry and repeat", section "Rate limits (upstream `RateLimiter`)".

---
<!-- file: api/packages/effect/persistence/Redis.md -->

# packages/effect/persistence/Redis → better-effect

Upstream purpose: A minimal Redis service that the other persistence modules build on: send a raw command, subscribe to a pub/sub channel as a queue of messages, evaluate a typed Lua script (loaded once, called by hash, reloaded if the server forgot it), and reserve a dedicated connection from a pool for blocking or transactional commands. A constructor assembles the service from driver callbacks; driver packages supply those.

Module disposition: out-of-scope → the Redis client itself in `deps` (`ioredis`, `redis`, or `@upstash/redis` on fetch-only runtimes), each call lifted with `airlock`. Whether a thin a user-owned redis recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/redis.ts`) exists is Q-C25-02; current assumption: recipe

Package fate: see package summary (`persistence/index`)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RedisMessage` | interface | `out-of-scope` | `sub.on('message', (channel: string, message: string) => handle(channel, message))` after `await sub.subscribe('events')` (`ioredis`) | A `{ channel, message }` pair. To consume as a stream, push into a `channel` from `@better-effect/sync` inside the listener and iterate it |
| `Redis` | class | `open` | Q-C25-02. Today: `deps: { redis: Redis }` with `new Redis(process.env.REDIS_URL!)` from `ioredis`; calls lifted with `airlock({ classify: (cause) => new RedisFailed({ cause }) })(() => deps.redis.get(key))` | Q-C25-02: does better-effect ship a thin a user-owned redis recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/redis.ts`) (typed failure, `AbortSignal`, `traced` spans around commands) or is Redis a recipe page with picks? G2 lists no Redis recipe, so by the C13 convention the working answer is out-of-scope plus recipe. package-or-recipe is a user-owned decision (H1 §6); same family as Q-C14-01 and Q-C20-01 |
| `Connection` | interface | `out-of-scope` | `const conn = redis.duplicate(); try { await conn.blpop('jobs', 5); } finally { conn.disconnect(); }` | A dedicated connection for blocking commands, `MULTI`, or subscriber mode. With explicit resource management: `await using stack = new AsyncDisposableStack(); stack.defer(() => conn.quit())` |
| `PoolOptions` | interface | `out-of-scope` | Nothing to configure for ordinary commands: the client multiplexes one connection. For a bounded number of dedicated connections guard `redis.duplicate()` with `semaphore` from `@better-effect/sync` | Min/max connections, idle and acquire timeouts for reserved connections. A general `pool` primitive is the already-open Q-C10-02 |
| `make` | const | `out-of-scope` | `const redis = new Redis(process.env.REDIS_URL!)`; at shutdown `await redis.quit()` | Assembles the service from driver callbacks (send, subscribe, connect). The driver is the service |
| `RedisError` | class | `out-of-scope` | `class RedisFailed extends NamedError('RedisFailed')<{ cause: unknown }> {}` | App-defined, one per port (R3 mapping style) |
| `Script` | interface | `out-of-scope` | The method `defineCommand` adds to the client, typed by a declaration: `interface TokenCommands { takeToken(key: string, limit: number, window: number): Promise<[number, number]> }` | Typed descriptor of a Lua script: source, number of keys, parameter mapping, result type |
| `script` | const | `out-of-scope` | `redis.defineCommand('takeToken', { numberOfKeys: 1, lua })` then `await redis.takeToken(key, 100, 60_000)` | The client sends the script by hash and re-sends the source when the server has not seen it, which is the caching upstream implements by hand |

## You already have this

**Not our product area; write this instead** (`out-of-scope`, 7)

- `Redis.RedisMessage` → `sub.on('message', (channel: string, message: string) => handle(channel, message))` after `await sub.subscribe('events')` (`ioredis`)
- `Redis.Connection` → `const conn = redis.duplicate(); try { await conn.blpop('jobs', 5); } finally { conn.disconnect(); }`
- `Redis.PoolOptions` → Nothing to configure for ordinary commands: the client multiplexes one connection. For a bounded number of dedicated connections guard `redis.duplicate()` with `semaphore` from `@better-effect/sync`
- `Redis.make` → `const redis = new Redis(process.env.REDIS_URL!)`; at shutdown `await redis.quit()`
- `Redis.RedisError` → `class RedisFailed extends NamedError('RedisFailed')<{ cause: unknown }> {}`
- `Redis.Script` → The method `defineCommand` adds to the client, typed by a declaration: `interface TokenCommands { takeToken(key: string, limit: number, window: number): Promise<[number, number]> }`
- `Redis.script` → `redis.defineCommand('takeToken', { numberOfKeys: 1, lua })` then `await redis.takeToken(key, 100, 60_000)`

**Still open; what you write today** (`open`, 1)

- `Redis.Redis` → Q-C25-02. Today: `deps: { redis: Redis }` with `new Redis(process.env.REDIS_URL!)` from `ioredis`; calls lifted with `airlock({ classify: (cause) => new RedisFailed({ cause }) })(() => deps.redis.get(key))`

## Use these instead

A Redis client interface, so that the Redis client can be wrapped before being wrapped. `redis.get(key)` was not effectful enough.

- [ioredis](https://www.npmjs.com/package/ioredis): full-featured Redis / Valkey client: pipelines, pub/sub, cluster, Lua via `defineCommand`. Fits because: every command returns a promise; what BullMQ and `rate-limiter-flexible` accept as their connection
- [redis](https://www.npmjs.com/package/redis): the official Node client. Fits because: typed commands and promise API; pick it when you want the vendor-maintained client
- [@upstash/redis](https://www.npmjs.com/package/@upstash/redis): Redis over HTTP. Fits because: the only kind that runs on fetch-only runtimes (Workers, edge); no sockets, no pool

Recipe:

```ts reference
import { Redis } from 'ioredis';
import { airlock, op, NamedError } from '@better-effect/core';

class RedisFailed extends NamedError('RedisFailed')<{ cause: unknown }> {}

const redis = new Redis(process.env.REDIS_URL!);
redis.defineCommand('takeToken', { numberOfKeys: 1, lua: TAKE_TOKEN_LUA });

export const getSession = (id: string) =>
  op<{ errors: RedisFailed; deps: { redis: Redis } }>('getSession')(async ({ deps, use }) =>
    use(airlock({ classify: (cause) => new RedisFailed({ cause }) })(() => deps.redis.get(`session:${id}`))),
  );
```

## Notes and gaps

- Fate under the working assumption: out of scope with a recipe. The module is infrastructure for its siblings (queue, limiter, breaker, result store), all of which are libraries or open questions in better-effect, so nothing in `@better-effect/*` needs a Redis abstraction today.
- Q-C25-02 is recorded, not decided: recipe vs recipe is on the user's list (H1 §6). If the answer is "recipe", its surface would be small: `command(redis, (r, signal) => r.get(key))` returning an `Op` with a `RedisFailed` tag and a span.
- Cancellation: Redis commands are not abortable once written. The op stops waiting on abort (the promise is abandoned); blocking commands should use a short server-side timeout in a loop that checks `signal.aborted` (CC-02).
- Observability: `@opentelemetry/instrumentation-ioredis` and `@opentelemetry/instrumentation-redis` create command spans without any wrapper (C24: stock OpenTelemetry SDK).
- Target docs page: the out-of-scope page "Queues and Redis: bring a client library", section "Redis (upstream `persistence/Redis`)".
- Open (`Redis`): Q-C25-02: does better-effect ship a thin a user-owned redis recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/redis.ts`) (typed failure, `AbortSignal`, `traced` spans around commands) or is Redis a recipe page with picks? G2 lists no Redis recipe, so by the C13 convention the working answer is out-of-scope plus recipe. package-or-recipe is a user-owned decision (H1 §6); same family as Q-C14-01 and Q-C20-01

---
<!-- file: api/packages/effect/persistence/UserDirectories.md -->

# packages/effect/persistence/UserDirectories → better-effect

Upstream purpose: Resolves where an application should keep its per-user files: the home directory, and config, data, cache and state directories for a given app name. Follows `XDG_*` variables when they hold absolute paths on any platform, otherwise `~/Library/...` on macOS, `%APPDATA%` / `%LOCALAPPDATA%` on Windows and the `~/.config`, `~/.local/share`, `~/.cache`, `~/.local/state` defaults elsewhere. Reads the environment through the config provider; a second constructor fixes the platform for tests.

Module disposition: platform → `homedir()` from `node:os`, `process.platform` and three environment variables; as a function of `(app, platform, env)` it is fifteen lines, or `env-paths`

Package fate: see package summary (`persistence/index`)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | const | `not-needed` | Nothing to write; the result is a string | No runtime brands (CC-08) |
| `TypeId` | type | `not-needed` | Nothing to write; the result is a string | No runtime brands (CC-08) |
| `UserDirectories` | interface | `platform` | `homedir()` from `node:os`; `userDir('config', 'myapp')` with the function below, or `envPaths('myapp', { suffix: '' }).config` | Five members: home, config, data, cache, state. `env-paths` uses slightly different conventions (macOS config under `Library/Preferences`, a `Config` / `Data` subfolder on Windows, `log` instead of `state`); keep the function below if existing installs must keep their paths |
| `UserDirectories` | const | `not-needed` | `deps: { dirs: { config: string; data: string; cache: string; state: string } }`, resolved once at the composition root | No service tags (CC-08). Paths are plain data, so tests pass literals |
| `make` | const | `platform` | `const dirs = { config: userDir('config', 'myapp'), data: userDir('data', 'myapp'), cache: userDir('cache', 'myapp'), state: userDir('state', 'myapp') }` | Upstream reads the environment through its config provider and fails with a platform error when the home variable is unset. `homedir()` falls back to the OS user database on POSIX; when it cannot determine a home it throws, which is a start-up defect (DL-27) |
| `layer` | const | `not-needed` | `wire({ dirs: () => ({ config: userDir('config', 'myapp'), data: userDir('data', 'myapp'), cache: userDir('cache', 'myapp'), state: userDir('state', 'myapp') }) })` | No layers (CC-08); the composition root is `wire({ … })` |
| `layerPlatform` | const | `not-needed` | `userDir('config', 'myapp', 'win32', { APPDATA: 'C:\\Users\\ada\\AppData\\Roaming' }, 'C:\\Users\\ada')` | Fixing the platform for tests is passing the platform (and environment) as arguments |

## You already have this

**The platform already does it** (`platform`, 2)

- `UserDirectories.UserDirectories (interface)` → `homedir()` from `node:os`; `userDir('config', 'myapp')` with the function below, or `envPaths('myapp', { suffix: '' }).config`
- `UserDirectories.make` → `const dirs = { config: userDir('config', 'myapp'), data: userDir('data', 'myapp'), cache: userDir('cache', 'myapp'), state: userDir('state', 'myapp') }`

**The concept is gone; write this instead** (`not-needed`, 5)

- `UserDirectories.TypeId (const)` → Nothing to write; the result is a string
- `UserDirectories.TypeId (type)` → Nothing to write; the result is a string
- `UserDirectories.UserDirectories (const)` → `deps: { dirs: { config: string; data: string; cache: string; state: string } }`, resolved once at the composition root
- `UserDirectories.layer` → `wire({ dirs: () => ({ config: userDir('config', 'myapp'), data: userDir('data', 'myapp'), cache: userDir('cache', 'myapp'), state: userDir('state', 'myapp') }) })`
- `UserDirectories.layerPlatform` → `userDir('config', 'myapp', 'win32', { APPDATA: 'C:\\Users\\ada\\AppData\\Roaming' }, 'C:\\Users\\ada')`

## Use these instead

Finding `~/.config` is a service with a type id and two layers. It lives in the persistence package, presumably because directories persist.

- [env-paths](https://www.npmjs.com/package/env-paths): config, data, cache, log and temp directories per OS. Fits because: a pure function returning strings; put the result in `deps` once at the composition root

Nothing to install: `node:os`, `node:path` and `process.env`. The upstream rules as one function (same directories as upstream, so existing installs keep their paths):

```ts
import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';

type Kind = 'config' | 'data' | 'cache' | 'state';
const XDG = { config: 'XDG_CONFIG_HOME', data: 'XDG_DATA_HOME', cache: 'XDG_CACHE_HOME', state: 'XDG_STATE_HOME' } as const;
const UNIX = { config: '.config', data: '.local/share', cache: '.cache', state: '.local/state' } as const;

export const userDir = (
  kind: Kind,
  app: string,
  platform: string = process.platform,
  env: Record<string, string | undefined> = process.env,
  home: string = homedir(),
): string => {
  const p = platform === 'win32' ? win32 : posix;
  const xdg = env[XDG[kind]];
  if (xdg && p.isAbsolute(xdg)) return p.join(xdg, app);
  if (platform === 'win32') {
    const roaming = kind === 'config' || kind === 'data';
    const base = env[roaming ? 'APPDATA' : 'LOCALAPPDATA'] ?? p.join(home, 'AppData', roaming ? 'Roaming' : 'Local');
    return kind === 'cache' ? p.join(base, app, 'Cache') : p.join(base, app);
  }
  if (platform === 'darwin') return p.join(home, 'Library', kind === 'cache' ? 'Caches' : 'Application Support', app);
  return p.join(home, UNIX[kind], app);
};
```

## Notes and gaps

- Fate: platform. Belongs with C09 `FileSystem` → `node:fs/promises` and `Path` → `node:path`. Only meaningful on runtimes with a file system; browsers and Workers have no user directories.
- The directory is resolved, not created: follow with `await mkdir(dir, { recursive: true })` from `node:fs/promises` before the first write (upstream does not create it either).
- If configuration should flow through `@better-effect/config` instead of `process.env` (for tests or non-Node runtimes), pass the env record explicitly: `userDir('config', 'myapp', process.platform, env)`.
- Target docs page: "Files, paths and terminals: use the runtime", section "Per-user directories (upstream `UserDirectories`)", as a platform-note with the upstream service next to the function.

---
<!-- file: api/packages/effect/persistence/index.md -->

# packages/effect/persistence/index → better-effect

Upstream purpose: Barrel of upstream's persistence package (`effect/unstable/persistence`): a string/binary key-value service with memory, file, SQL and Web Storage backings; a typed result store and a two-tier cache on top of it; a durable work queue on Redis or SQL; a rate limiter and a circuit breaker with shared state in Redis; a Redis client abstraction with Lua scripting; and a resolver for per-user config/data/cache directories.

Module disposition: not-needed → no `@better-effect/persistence`. Stores are a client object in `deps` behind a narrow app-defined port (R3 mapping style); caching stays `@better-effect/cache` `memo` / `batch`; queues, Redis and SQL are libraries (DL-05)

Package fate: not needed as a package. Nine modules, nine fates: `KeyValueStore`, `Persistable` and `Persistence` dissolve into a port in `deps` plus `decode` (not needed; the port type itself is Q-C25-01); `PersistedCache` is `memo` with a store, which is the already-open Q-C11-03; `PersistedQueue` is out of scope (a durable job queue library, same stance as cluster in C15/C16); `Redis` is out of scope with a recipe (recipe vs recipe is Q-C25-02); `CircuitBreaker` and `RateLimiter` stay open under Q-C22-02 and Q-C22-03 with the same candidates and the same working assumption (library plus recipe); `UserDirectories` is platform (`node:os` plus environment variables)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `CircuitBreaker` | namespace-re-export | `open` | Q-C22-02. Today: `circuitBreaker(handleWhenResult((r) => (r as Result<unknown, unknown>).kind !== 'ok'), { halfOpenAfter: 10_000, breaker: new ConsecutiveBreaker(5) })` from `cockatiel` | See `persistence/CircuitBreaker`. Q-C22-02 (open, first recorded in C22 `http/HttpClient`): circuit breaker for ops. Candidate (a): `@better-effect/schedule` gains `breaker(op, { threshold, halfOpenAfter, isFailure })` failing with a `CircuitOpen` tag (G3 CC-02 cites PT-23 Timeouts and circuit breakers, G2 lists no breaker). Candidate (b): no primitive, a library pick (`cockatiel`, `opossum`) plus a recipe. Current assumption: (b), library plus recipe |
| `KeyValueStore` | namespace-re-export | `not-needed` | `deps: { store: KeyValueStore }` with `type KeyValueStore = { get(key: string): Promise<string \| undefined>; set(key: string, value: string, ttl?: number): Promise<void>; delete(key: string): Promise<void> }`, implemented by a `Map`, `localStorage` or a `Keyv` instance | See `persistence/KeyValueStore`; whether better-effect exports that port type is Q-C25-01 |
| `Persistable` | namespace-re-export | `not-needed` | `memo(loadUser, { key: (id: string) => id, ttl: (r) => (r.kind === 'ok' ? 60_000 : 0) })`; the value validator is passed where bytes are read back: `decode(User)(JSON.parse(raw))` | See `persistence/Persistable` |
| `PersistedCache` | namespace-re-export | `open` | Q-C11-03. Today: `memo` around a read-through op: `const hit = await deps.store.get(key); if (hit !== undefined) return JSON.parse(hit)` | See `persistence/PersistedCache`. Q-C11-03: does `memo` take a `store` port for a persistent backing? |
| `PersistedQueue` | namespace-re-export | `out-of-scope` | `await emails.add('send', payload, { jobId, delay: 5_000 })` and `new Worker('emails', async (job) => unwrap(await run(handle(job.data), deps)), { connection })` with `bullmq` | See `persistence/PersistedQueue` |
| `Persistence` | namespace-re-export | `not-needed` | `new Keyv({ store: new KeyvRedis(url), namespace: 'users', ttl: 3_600_000 })` in `deps` | See `persistence/Persistence`; the store port for `memo` is Q-C11-03 |
| `RateLimiter` | namespace-re-export | `open` | Q-C22-03. Today, in-process and waiting: `const gate = pThrottle({ limit: 10, interval: 1000 })(async () => {})` then `await gate()`; shared and failing: `limiter.consume(key)` from `rate-limiter-flexible` | See `persistence/RateLimiter`. Q-C22-03 (open, first recorded in C22 `http/HttpClient`): rate limiter for ops. Candidate (a): a primitive in `@better-effect/sync` or `@better-effect/schedule` (N starts per interval, optional key). Candidate (b): no primitive, a library pick (`p-throttle`) plus a recipe. Current assumption: (b), library plus recipe |
| `Redis` | namespace-re-export | `out-of-scope` | `deps: { redis: Redis }` with `new Redis(process.env.REDIS_URL!)` from `ioredis`; each call lifted with `airlock` | See `persistence/Redis`; recipe vs recipe is Q-C25-02 |
| `UserDirectories` | namespace-re-export | `platform` | `homedir()` from `node:os`, `process.env.XDG_CONFIG_HOME`, `process.env.APPDATA`; or `envPaths('myapp', { suffix: '' }).config` | See `persistence/UserDirectories` |

## You already have this

**The platform already does it** (`platform`, 1)

- `persistence.UserDirectories` → `homedir()` from `node:os`, `process.env.XDG_CONFIG_HOME`, `process.env.APPDATA`; or `envPaths('myapp', { suffix: '' }).config`

**The concept is gone; write this instead** (`not-needed`, 3)

- `persistence.KeyValueStore` → `deps: { store: KeyValueStore }` with `type KeyValueStore = { get(key: string): Promise<string | undefined>; set(key: string, value: string, ttl?: number): Promise<void>; delete(key: string): Promise<void> }`, implemented by a `Map`, `localStorage` or a `Keyv` instance
- `persistence.Persistable` → `memo(loadUser, { key: (id: string) => id, ttl: (r) => (r.kind === 'ok' ? 60_000 : 0) })`; the value validator is passed where bytes are read back: `decode(User)(JSON.parse(raw))`
- `persistence.Persistence` → `new Keyv({ store: new KeyvRedis(url), namespace: 'users', ttl: 3_600_000 })` in `deps`

**Not our product area; write this instead** (`out-of-scope`, 2)

- `persistence.PersistedQueue` → `await emails.add('send', payload, { jobId, delay: 5_000 })` and `new Worker('emails', async (job) => unwrap(await run(handle(job.data), deps)), { connection })` with `bullmq`
- `persistence.Redis` → `deps: { redis: Redis }` with `new Redis(process.env.REDIS_URL!)` from `ioredis`; each call lifted with `airlock`

**Still open; what you write today** (`open`, 3)

- `persistence.CircuitBreaker` → Q-C22-02. Today: `circuitBreaker(handleWhenResult((r) => (r as Result<unknown, unknown>).kind !== 'ok'), { halfOpenAfter: 10_000, breaker: new ConsecutiveBreaker(5) })` from `cockatiel`
- `persistence.PersistedCache` → Q-C11-03. Today: `memo` around a read-through op: `const hit = await deps.store.get(key); if (hit !== undefined) return JSON.parse(hit)`
- `persistence.RateLimiter` → Q-C22-03. Today, in-process and waiting: `const gate = pThrottle({ limit: 10, interval: 1000 })(async () => {})` then `await gate()`; shared and failing: `limiter.consume(key)` from `rate-limiter-flexible`

## Use these instead

One package that is a key-value store, a cache, a job queue, a Redis client, a rate limiter, a circuit breaker and an XDG path resolver. "Persistence" is doing a lot of persisting.

- [keyv](https://www.npmjs.com/package/keyv): key-value interface over Map, Redis, Postgres, SQLite and friends, with TTL and namespaces. Fits because: plain promises; the instance is the port you put in `deps`
- [ioredis](https://www.npmjs.com/package/ioredis): Redis client with Lua script registration and pub/sub. Fits because: the client is the dependency; no wrapper service in between
- [bullmq](https://www.npmjs.com/package/bullmq): durable job queue on Redis (delay, retries, de-duplication). Fits because: the worker handler is one `unwrap(await run(op, deps))`
- [cockatiel](https://www.npmjs.com/package/cockatiel): circuit breaker, timeout and bulkhead policies. Fits because: forwards an `AbortSignal`; interim answer for Q-C22-02
- [rate-limiter-flexible](https://www.npmjs.com/package/rate-limiter-flexible): fixed-window and token-style limits with memory, Redis and SQL stores. Fits because: promise API; interim answer for the shared-state half of Q-C22-03

## Notes and gaps

- Package fate: not needed. There is no `@better-effect/persistence` in G2 and this batch does not propose one. What upstream groups here is, in better-effect, either `@better-effect/cache` (already in G1/G2), a client library in `deps`, or the platform.
- Overlap with `@better-effect/cache` (C10 `Cache` → `memo`, C11 `Request` / `RequestResolver` → `batch`): in-memory caching and batching are covered. The one missing piece is a persistent tier under `memo`, which C11 already recorded as Q-C11-03 (`RequestResolver.persisted`). `PersistedCache` and `Persistence` refer to that question; no duplicate was opened.
- Coherence with decided area fates: SQL-backed stores go through the SQL library you already use (G2 lists the SQL recipe (`airlocks/sql.ts`)) or a ready-made store package; nothing here creates tables on boot (same stance as C16 `SqlMessageStorage`: migrations are a deploy step). Durable queues follow cluster (out of scope, durable engines and queues).
- `CircuitBreaker` and `RateLimiter` are answered together with C22: same Q-ids, same candidates, same working assumption. This batch adds sub-questions to them (keys, shared state across processes, fail vs wait, adaptive limits) instead of new ids; see the two module files.
- New open questions from this batch: Q-C25-01 (does better-effect export a general key-value port type, and is it the `memo` store port of Q-C11-03?) and Q-C25-02 (Redis: a user-owned redis recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/redis.ts`) or recipe? package-or-recipe is a user-owned decision, H1 §6).
- Target docs pages: "Batching and caching" gets a section "Persistent caches (upstream `PersistedCache`, `Persistence`, `KeyValueStore`)"; "Retry and repeat" gets "Circuit breakers and rate limits (upstream `CircuitBreaker`, `RateLimiter`)"; a new out-of-scope page "Queues and Redis: bring a client library"; "Files, paths and terminals: use the runtime" gets "Per-user directories (upstream `UserDirectories`)". Nothing is dropped from the docs.
- Open (`CircuitBreaker`): See `persistence/CircuitBreaker`. Q-C22-02 (open, first recorded in C22 `http/HttpClient`): circuit breaker for ops. Candidate (a): `@better-effect/schedule` gains `breaker(op, { threshold, halfOpenAfter, isFailure })` failing with a `CircuitOpen` tag (G3 CC-02 cites PT-23 Timeouts and circuit breakers, G2 lists no breaker). Candidate (b): no primitive, a library pick (`cockatiel`, `opossum`) plus a recipe. Current assumption: (b), library plus recipe
- Open (`PersistedCache`): See `persistence/PersistedCache`. Q-C11-03: does `memo` take a `store` port for a persistent backing?
- Open (`RateLimiter`): See `persistence/RateLimiter`. Q-C22-03 (open, first recorded in C22 `http/HttpClient`): rate limiter for ops. Candidate (a): a primitive in `@better-effect/sync` or `@better-effect/schedule` (N starts per interval, optional key). Candidate (b): no primitive, a library pick (`p-throttle`) plus a recipe. Current assumption: (b), library plus recipe
