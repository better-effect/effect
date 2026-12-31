# Conversion bundle P03-docs-v4 (P03-docs-v4 (R6 ledger fixes 29 Nov))


---
<!-- file: web/content/docs/v4/scheduling/cookbook.mdx.md -->

# Schedule cookbook → better-effect

Upstream page: content/docs/v4/scheduling/cookbook.mdx

What it teaches:
- Honouring a server Retry-After: wait the larger of the backoff and the server value carried on the error
- Polling at an interval the server dictates in a successful response, with a cap on checks
- A hard deadline over the whole retry loop is a timeout around it; a timeout inside limits each attempt
- Phased retry: a few quick tries, then slow ones
- Recording each planned retry (attempt number, error, chosen delay) before the wait
- Tests fork the program, advance a test clock, then join

Page disposition: merge into better-effect page "Retry and repeat" (`@better-effect/schedule`), section "Recipes (upstream: Schedule cookbook: Retry-After, server-directed polling, deadlines, phases, retry telemetry)"

Target: better-effect page "Retry and repeat" (`@better-effect/schedule`), section "Recipes (upstream: Schedule cookbook: Retry-After, server-directed polling, deadlines, phases, retry telemetry)". Reason: Every recipe is a `retry` call with a policy function; the policy receives the error or value, so server-directed delays need no schedule input typing.

## better-effect page outline

- Retry-After: `policy: ({ attempt, error }) => Math.max(backoff(attempt), error.retryAfterMs)`
- Server-directed polling: `retryIf` on the pending value, `policy: ({ value }) => value.pollAfterMs`
- Deadline for the whole loop: `timeout(retry(…), 250)`; per attempt: `retry(timeout(op, 250), …)`
- Quick then slow: `policy: ({ attempt }) => (attempt <= 3 ? 100 : 5000)`
- Recording retries: a line in the policy, or `traced` spans per attempt (RT-03)
- Testing each recipe with `fakeClock`: start the run, `await clock.advance(ms)`, await the result

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
class RateLimited extends NamedError("RateLimited")<{ retryAfterMs: number }> {}

// 1. follow Retry-After, never faster than the backoff
const download = retry(downloadReport, {
  times: 4,
  retryOnError: "RateLimited",
  policy: ({ attempt, error }) => Math.max(1000 * 2 ** (attempt - 1), (error as RateLimited).retryAfterMs),
});

// 2. poll at the interval the server asks for
const status = await use(retry(getExportStatus, {
  times: 9,
  retryIf: (s) => s.name === "Pending",
  policy: ({ value }) => (value as Pending).pollAfterMs,
}));
if (status.name !== "Ready") return fail(new ExportNotReady());

// 3. one deadline for attempts and waits together
await use(timeout(retry(loadInventory, { times: 4, policy: exponential({ base: 100 }) }), 250));

// 5. record each planned retry
const events: { retry: number; status: number; delayMs: number }[] = [];
await use(retry(fetchInvoice, {
  times: 4,
  policy: ({ attempt, error }) => {
    const delayMs = 100 * 2 ** (attempt - 1);
    events.push({ retry: attempt, status: (error as GatewayError).status, delayMs });
    return delayMs;
  },
}));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.retry` | package | `@better-effect/schedule` `retry(op, { times, delay \| policy, retryIf, retryOnError })` | always bounded; default jittered exponential (CC-06) |
| `Effect.repeat` | package | `@better-effect/schedule` `repeat(op, { times, delay \| policy })` |  |
| `Schedule.modifyDelay` | platform | `(i) => { const d = base(i); return d === undefined ? d : Math.min(d, 10_000); }` | policy-as-function, proposed in P02; reused here; aligned to API ledger packages/effect/Schedule#modifyDelay (R-B) |
| `Schedule.max` | platform | `(i) => { const a = p(i), b = q(i); return a === undefined \|\| b === undefined ? undefined : Math.max(a, b); }` | same P02 proposal; aligned to API ledger packages/effect/Schedule#max (R-B) |
| `Schedule.setInputType` | open | `(error as RateLimited).retryAfterMs` inside the policy today | Q-P03-06: should the policy `info` be typed by the op error and value types? |
| `Schedule.concat` | platform | `(i) => (i.attempt <= 3 ? 100 : i.attempt <= 6 ? 5_000 : undefined)` | same P02 proposal; aligned to API ledger packages/effect/Schedule#concat (R-B) |
| `Schedule.tap` | package | `retry(op, { times: 3, onAttempt: (event) => log.warn({ kind: event.kind, attempt: event.position.attempt, step: event.position.step, stepAttempt: event.position.stepAttempt, duration: event.kind === 'start' ? undefined : event.duration }) })` | or `traced` spans per attempt (RT-03); aligned to API ledger packages/effect/Schedule#tap (R-B) |
| `Schedule.exponential` | package | `@better-effect/schedule` `exponential({ base, factor, max })` |  |
| `Schedule.upTo` | package | `{ times: 4 }`; for elapsed time `maxElapsed(30_000, policy)` | G2 `@better-effect/schedule` |
| `Schedule.recurs` | package | `@better-effect/schedule` `{ times: n }` |  |
| `Schedule.spaced` | package | `@better-effect/schedule` `delay: ms` |  |
| `Effect.schedule` | package | `await sleep(delay); await use(repeat(op, { delay, times }))` | named in the page intro only |
| `Effect.timeout` | core | `timeout(op, ms)` | on `AbortSignal.timeout` + `AbortSignal.any` (CC-02) |
| `Effect.filterOrFail` | platform | `if (status.name !== "Ready") return fail(new ExportNotReady());` | an `if` |
| `Effect.flip` | not-needed | `const r = await run(op, deps); if (r.kind !== 'ok') r.error` | no channel swap; read the error from the `Result` |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.suspend` | not-needed | `const good = op()(async () => i++)`: the body runs on every call | a function is already suspended |
| `Effect.sync` | platform | the statement itself, inside the body | the body is already deferred; wrapping a statement in a thunk adds nothing; aligned to API ledger packages/effect/Effect#sync (R-B) |
| `Effect.forkChild` | core | `group.spawn(op)` inside `scope` | child signal linked to the scope |
| `Fiber.join` | core | `await` the handle returned by `group.spawn` | typed failure propagates to the scope |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Data.TaggedError` | core | `class X extends NamedError("X")<{…}> {}` | plain class, `name` literal, erasable syntax |
| `Clock.currentTimeMillis` | core | `now()` from the op context | CC-04 |
| `TestClock.adjust` | package | `await clock.advance(60_000)` on a `fakeClock()` from `@better-effect/test` | advance API shape: Q-P03-05 |
| `TestClock.layer` | package | `run(op, deps, { clock: fakeClock(0) })` | no layer; the clock is a run option (DL-08) |
| `Duration.Duration` | platform | `number` of milliseconds |  |
| `Duration.seconds` | platform | `n * 1000` | milliseconds everywhere |
| `Duration.toMillis` | platform | `ms` itself, or `duration.total("milliseconds")` for a `Temporal.Duration` |  |
| `Duration.max / zero` | platform | `Math.max(a, b)`, `0` | durations are numbers of milliseconds |
| `TimeoutError (from Effect.timeout)` | open | `timeout(op, 250)` fails with a timeout error today | Q-C08-01: typed `TimeoutError` tag in `E`, or platform `TimeoutError` as abort reason? |

## You already have this

Five recipes, each a different combinator. In all five the answer is a number of milliseconds.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Effect.filterOrFail` → `if (status.name !== "Ready") return fail(new ExportNotReady());` (an `if`)
- `Duration.Duration` → `number` of milliseconds
- `Duration.seconds` → `n * 1000` (milliseconds everywhere)
- `Duration.toMillis` → `ms` itself, or `duration.total("milliseconds")` for a `Temporal.Duration`
- `Duration.max / zero` → `Math.max(a, b)`, `0` (durations are numbers of milliseconds)

Gone by design:

- `Effect.flip` → `const r = await run(op, deps); if (r.kind !== 'ok') r.error` (no channel swap; read the error from the `Result`)
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `Effect.suspend` → `const good = op()(async () => i++)`: the body runs on every call (a function is already suspended)
- `Effect.sync` → `console.log(message)`: a statement in the op body (the body is already deferred; wrapping a statement in a thunk adds nothing)


## Notes and gaps

- Reuses the P02 proposal "custom policy as a plain function" for modifyDelay, max, concat and tap; no new proposal here.
- OPEN: Q-P03-06: the P02 policy proposal types `info.error` and `info.value` as `unknown`. The Retry-After and polling recipes read fields from them, so each needs a cast. Make `Policy<E, A>` generic so `retry(op, { policy })` infers both from the op?
- OPEN: Jitter is on by default (PT-20). The recipes assert exact request times (0, 2000, 4000, 8000). Does a custom `policy` function bypass default jitter, or do tests pass `jitter: false`?

---
<!-- file: web/content/docs/v4/scheduling/cron.mdx.md -->

# Scheduling work with cron → better-effect

Upstream page: content/docs/v4/scheduling/cron.mdx

What it teaches:
- Cron suits calendar times (06:30 on weekdays in a named zone); spaced or fixed schedules suit intervals
- Five fields, optional leading seconds field, lists and steps; day-of-month and weekday combine as alternatives
- Use a named time zone or UTC, never the server zone; test around daylight-saving changes
- Parse the configured expression before starting, preview the next runs, run the job in the background and stop it on shutdown
- The schedule is in-process: missed runs are not recovered

Page disposition: platform-note: better-effect page "Retry and repeat" (`@better-effect/schedule`), section "Calendar schedules (upstream: Cron, Schedule.cron): a cron library or the platform scheduler"

Target: better-effect page "Retry and repeat" (`@better-effect/schedule`), section "Calendar schedules (upstream: Cron, Schedule.cron): a cron library or the platform scheduler". Reason: Calendar scheduling is out of scope for `@better-effect/schedule` (C08: Cron module out of scope, Q-C08-08 open); a cron library computes the next time and ambient `sleep` waits for it.

## better-effect page outline

- When cron, when an interval (`repeat` with `delay`)
- Validate configuration at startup: construct the cron object, turn a throw into a typed failure
- Preview: `cron.nextRuns(3, from)`
- Run: loop of `sleep(msToNext)` then the job, inside a `scope`; shutdown aborts the signal
- Time zones and DST: the cron library documents skipped and repeated hours
- Durability: use the platform scheduler; the op is the handler

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import { Cron } from "croner";

class InvalidCron extends NamedError("InvalidCron")<{ text: string; cause: unknown }> {}

const reportJob = op<{ errors: InvalidCron; deps: { config: ReportConfig } }>('reportJob')(async ({ deps, use, fail, now, sleep, signal }) => {
  let cron: Cron;
  try { cron = new Cron(deps.config.expression, { timezone: deps.config.timeZone }); }
  catch (cause) { return fail(new InvalidCron({ text: deps.config.expression, cause })); }

  const nextThree = cron.nextRuns(3, new Date(now()));   // preview
  while (!signal.aborted) {
    const next = cron.nextRun(new Date(now()));
    if (!next) return;
    await sleep(next.getTime() - now());
    await use(generateReport);
  }
});
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schedule.cron` | open | `await sleep(cron.nextRun(new Date(now())).getTime() - now())` in a loop, with a cron library | Q-C08-08 stays open: cron policy in `@better-effect/schedule`, or library only?; Q-C08-08 (cron policy vs library + platform scheduler) |
| `Cron.parse` | out-of-scope | `try { cron = new Cron(text, { timezone }); } catch (cause) { return fail(new InvalidCron({ text, cause })); }` | C08 mapping |
| `Cron.sequence` | out-of-scope | `cron.nextRuns(3, new Date("2026-01-01T12:00:00Z"))` | C08 mapping |
| `Effect.fromResult` | core | `if (r.kind !== 'ok') return fail(r.error); const value = r.value;` | a `Result` is a plain object |
| `Effect.schedule` | package | `await sleep(delay); await use(repeat(op, { delay, times }))` | first run waits too |
| `Schedule.spaced` | package | `@better-effect/schedule` `delay: ms` |  |
| `Schedule.fixed` | platform | `policy: (i) => interval - (i.elapsed % interval)` | aligned to API ledger packages/effect/Schedule#fixed (R-B); an `every: ms` option is Q-U-P02-40 |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(reportJob, deps, { signal: controller.signal });` | no fiber handle |
| `Fiber.interrupt` | open | `controller.abort(); await done;` during shutdown | Q-C09-01 (abort handle on spawn) |
| `Effect.sync` | platform | the statement itself, inside the body | the body is already deferred; wrapping a statement in a thunk adds nothing; aligned to API ledger packages/effect/Effect#sync (R-B) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

A cron parser inside an effect system. The page itself ends by recommending an external scheduler for anything that must survive a restart.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Fiber.interrupt` → `controller.abort(); await done;` during shutdown

Gone by design:

- `Effect.sync` → `console.log(message)`: a statement in the op body (the body is already deferred; wrapping a statement in a thunk adds nothing)

Out of scope:

- `Schedule.cron` → `await sleep(cron.nextRun(new Date(now())).getTime() - now())` in a loop, with a cron library (Q-C08-08 stays open: cron policy in `@better-effect/schedule`, or library only?)
- `Cron.parse` → `try { cron = new Cron(text, { timezone }); } catch (cause) { return fail(new InvalidCron({ text, cause })); }` (C08 mapping)
- `Cron.sequence` → `cron.nextRuns(3, new Date("2026-01-01T12:00:00Z"))` (C08 mapping)


## Use these instead

`Schedule.cron`: calendar arithmetic bundled with a concurrency runtime. The platform scheduler already has a pager attached.

- Nothing to install: for durable jobs, the platform scheduler (EventBridge Scheduler, Workers Cron Triggers, Kubernetes CronJob) invoking an op
- [croner](https://www.npmjs.com/package/croner) (MIT): cron parsing, next-run computation, time zones, in-process scheduling. Zero dependencies; `nextRun()` returns a `Date`, so `sleep(next - now())` keeps the wait abortable and testable with `fakeClock`.

## Notes and gaps

- OPEN: Q-C08-08 (reused): cron policy in `@better-effect/schedule`, or library plus platform scheduler only?

---
<!-- file: web/content/docs/v4/scheduling/using-schedules.mdx.md -->

# Using schedules → better-effect

Upstream page: content/docs/v4/scheduling/using-schedules.mdx

What it teaches:
- Three triggers for running again: after success (repeat), after a wait before the very first run (schedule), after failure (retry)
- The first run of repeat and retry is immediate; the schedule only governs the extra runs
- Stopping on a result value with until / while, capped with times
- Repetition stops at the first failure unless the action handles it; a fallback variant receives the failure
- Nothing is durable: jobs live only while the process does

Page disposition: merge into better-effect page "Retry and repeat" (`@better-effect/schedule`), section "repeat, delayed first run, retry (upstream: Using schedules, Effect.repeat / Effect.schedule / Effect.retry)"

Target: better-effect page "Retry and repeat" (`@better-effect/schedule`), section "repeat, delayed first run, retry (upstream: Using schedules, Effect.repeat / Effect.schedule / Effect.retry)". Reason: Same capability in `@better-effect/schedule` with options instead of schedule values; polling on a result is `retryIf(value)` (B-01).

## better-effect page outline

- `repeat(op, { times, delay })`: run again after success
- `retry(op, { times, delay | policy })`: run again after failure; always bounded (CC-06)
- Polling until a value is ready: `retry(check, { times: 9, delay: 100, retryIf: (s) => s !== "complete" })`
- First run must wait: `await sleep(delay)` before the loop
- A failure ends `repeat`; handle the tolerable ones inside the op with `recover`
- After the loop fails: `orElse(repeat(…), fallback)`
- In-process only: no persistence, no catch-up after a restart

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const checkJobStatus = op<{ deps: { jobs: Jobs } }>('checkJobStatus')(async ({ deps, signal }) => deps.jobs.status("job-1", signal));

// poll every 100 ms, at most ten checks, stop when complete
const status = await use(retry(checkJobStatus, {
  times: 9,
  delay: 100,
  retryIf: (s) => s !== "complete",
}));

// hourly cleanup whose first run also waits an hour
await sleep(3_600_000);
await use(repeat(removeExpiredCacheFiles, { delay: 3_600_000, times: 24 }));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.repeat` | package | `@better-effect/schedule` `repeat(op, { times, delay \| policy })` |  |
| `Effect.repeat({ schedule, until, while, times })` | package | `retry(check, { times: 9, delay: 100, retryIf: (s) => s !== "complete" })` | a value predicate drives the loop (B-01); naming question Q-P03-07 |
| `Effect.schedule` | package | `await sleep(delay); await use(repeat(op, { delay, times }))` | first run waits too |
| `Effect.retry` | package | `@better-effect/schedule` `retry(op, { times, delay \| policy, retryIf, retryOnError })` | always bounded; default jittered exponential (CC-06) |
| `Effect.repeatOrElse` | package | `orElse(repeat(op, { delay, times }), (error) => fallback(error))` | `orElse` from core; no schedule metadata is passed |
| `Schedule.spaced` | package | `@better-effect/schedule` `delay: ms` |  |
| `Schedule.recurs` | package | `@better-effect/schedule` `{ times: n }` |  |
| `Effect.logInfo` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | your logger as a dep; no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#logInfo (R-B) |
| `Effect.sync` | platform | the statement itself, inside the body | the body is already deferred; wrapping a statement in a thunk adds nothing; aligned to API ledger packages/effect/Effect#sync (R-B) |
| `Effect.suspend` | not-needed | `const good = op()(async () => i++)`: the body runs on every call | a function is already suspended |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runSync` | not-needed | `const r = await run(op, deps)`; for pure code just call the function | every Op is async |
| `Schedule (the value)` | not-needed | `{ times: 2, delay: 100 }`: an options object | policies are functions (P02 proposal); no schedule algebra |

## You already have this

Three entry points and a schedule value, to say "again, after a pause, up to n times".

What the upstream page reaches for, and what you write instead:

Open standards:

- `Effect.logInfo` → `deps.log.info("start")` (your logger as a dep; no logger shipped (CC-07))

Gone by design:

- `Effect.sync` → `console.log(message)`: a statement in the op body (the body is already deferred; wrapping a statement in a thunk adds nothing)
- `Effect.suspend` → `const good = op()(async () => i++)`: the body runs on every call (a function is already suspended)
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `Effect.runSync` → `const r = await run(op, deps)`; for pure code just call the function (every Op is async)
- `Schedule (the value)` → `{ times: 2, delay: 100 }`: an options object (policies are functions (P02 proposal); no schedule algebra)


## Notes and gaps

- OPEN: Q-P03-07: polling until a value is ready is written `retry(op, { retryIf })` today, which reads oddly for a successful result. Offer `repeat(op, { until: (value) => … })` as the same thing under the name people look for, or keep one spelling (DL-04, one way per concept)?
- OPEN: Reused from P02: is an unbounded `repeat` allowed when a `signal` ends it, given CC-06 bounds every retry?

---
<!-- file: web/content/docs/v4/schema/advanced-usage.mdx.md -->

# Schema: Advanced Usage → better-effect

Upstream page: content/docs/v4/schema/advanced-usage.mdx

What it teaches:
- Declaring schemas for opaque types with a guard, and for generic containers with a parser plus a link to an encoded representation
- Branded types: from scratch, or reusing an existing brand constructor
- Field-level control: optional vs exact optional keys, null treated as missing, decoding defaults, constructor defaults, annotations, renaming the encoded key
- Representing optional fields as Option values in four flavours
- Transforming between optional and required fields in either direction
- Extending structs by spreading fields, adding fields to every union member, renaming properties
- Recursive and mutually recursive schemas need explicit type (and encoded type) annotations

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Fields, defaults, brands, recursion (upstream: Schema advanced usage: declare, brand, optional / optionalKey, withDecodingDefault, OptionFrom*, encodeKeys, fieldsAssign, suspend)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Fields, defaults, brands, recursion (upstream: Schema advanced usage: declare, brand, optional / optionalKey, withDecodingDefault, OptionFrom*, encodeKeys, fieldsAssign, suspend)". Reason: All field-level modelling is validator territory; the Option-typed variants disappear because better-effect uses `T | undefined` (P01).

## better-effect page outline

- Opaque types: `z.instanceof`, `z.custom<T>(guard)`
- Brands: validator `.brand`, see "Branded values"
- Optional, nullable, nullish; null as missing: `.nullish().transform((v) => v ?? undefined)`
- Defaults: `z.prefault(S, 1)`; null and undefined both defaulted: `.nullish().transform((v) => v ?? 1)`
- No Option: optional fields are `T | undefined`
- Renaming wire keys: destructure in a `.transform` (or a codec for both directions)
- Extending: `.extend`, spread of `.shape`
- Recursion: `z.lazy` with an explicit type annotation

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const Product = z.object({
  quantity: z.pipe(z.nullish(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())), z.transform((v) => v ?? 1)),   // missing, undefined or null → 1
  name: z.optional(z.string()),                                       // string | undefined
});

const PersonWire = z.object({ name: z.string(), AGE: z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()) })
  .transform(({ AGE, ...rest }) => ({ ...rest, age: AGE }));          // rename on decode

const Category = z.object({
  name: z.string(),
  get subcategories() { return z.array(Category); },                 // recursive, inferred
});

const UserId = z.string().brand<"UserId">();
type UserId = z.output<typeof UserId>;
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.declare` | standard | `z.custom<File>((v) => v instanceof File)` |  |
| `Schema.File` | standard | `z.file()` |  |
| `Schema.declareConstructor` | standard | `const setOf = <S extends z.ZodType>(item: S) => z.set(item)`; from a wire array: `z.pipe(z.array(item), z.transform((xs) => new Set(xs)))` | generic schemas are generic functions |
| `Schema.link` | standard | `{ schema: z.pipe(z.string(), z.transform((name) => new File([], name))), encode: (f) => f.name }` | the validator pairs a representation with a type |
| `Schema.Constraint` | standard | `S extends StandardSchemaV1` |  |
| `Schema.Array` | standard | `z.array(z.number())` | add `.readonly()` for a readonly output type |
| `SchemaParser.decodeUnknownEffect` | package | `decode(schema)(input)` | one decode entry point |
| `SchemaIssue.InvalidType` | standard | `ctx.issues.push({ code: "custom", message: "Expected ReadonlySet", input: ctx.value })` |  |
| `SchemaTransformation.transform` | standard | `{ schema: z.pipe(from, z.transform((a) =>)), encode: (b) => … }`; one way: `z.transform((a) =>)` |  |
| `SchemaGetter.transform` | standard | `z.transform((value) =>)` |  |
| `Arbitrary.schema / sampleEffect` | out-of-scope | `fc.sample(fc.string().map((name) => new File([], name)), 2)` with `fast-check` | see the property-testing section |
| `toCodecArbitrary annotation` | out-of-scope | `fc.string().map((name) => new File([], name))`: the arbitrary is written next to the type |  |
| `identifier / title / description annotations` | standard | `z.meta({ id: "File", description: "The File type in JavaScript" })` |  |
| `Brand.Brand` | platform | `type UserId = string & { readonly __brand: "UserId" }` | P01 mapping |
| `Brand.nominal` | platform | `const UserId = (s: string) => s as UserId` | P01 mapping |
| `Schema.brand` | standard | `z.string().brand<"UserId">()` | see "Branded values" (P01) |
| `Schema.fromBrand` | standard | `z.pipe(z.string(), z.transform((s) => UserId(s)))` | reuse the cast function |
| `.make (branded constructor)` | standard | `z.parse(UserId, "123")` |  |
| `Schema.annotateKey` | standard | `z.meta({ title: "Age" })` on the field schema |  |
| `Schema.encodeKeys` | standard | `z.transform(({ AGE, ...rest }) => ({ ...rest, age: AGE }))`; both directions: `{ schema: z.pipe(Wire, z.transform(decode)), encode }` |  |
| `Schema.optional` | standard | `z.optional(z.string())` | key may be absent or `undefined` |
| `Schema.optionalKey` | standard | `z.optional(z.string())`; exact form in valibot: `z.exactOptional(z.string())` | exact optionality depends on the validator |
| `Schema.NullOr` | standard | `z.nullable(z.string())` |  |
| `Schema.Never` | standard | `z.never()` |  |
| `optional + NullOr with transformOptional (null as missing)` | standard | `z.pipe(z.nullish(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())), z.transform((v) => v ?? undefined))` |  |
| `SchemaGetter.transformOptional` | standard | `z.optional(S) then z.transform((v) => (v === "" ? undefined : v))` | `undefined` plays the role of the missing key |
| `SchemaGetter.required` | standard | `z.object({ id: z.string() })` | aligned to API ledger packages/effect/SchemaGetter#required (R-B) |
| `Schema.withDecodingDefaultType / withDecodingDefaultTypeKey` | standard | `z.prefault(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), 1)` | missing or `undefined` → default; key-only form: `z.exactOptional(schema, 1)` in valibot |
| `Schema.withConstructorDefault` | standard | `z.prefault(z.number(), 0)`; lazy: `z.prefault(S, () => Date.now())` |  |
| `Schema.OptionFromOptional / OptionFromOptionalKey / OptionFromOptionalNullOr / Schema.Option` | not-needed | `z.optional(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()))` → `number \| undefined`; with null: `.nullish().transform((v) => v ?? undefined)` | `T \| undefined` replaces Option (P01) |
| `Option.filter / orElseSome / flatten / flatMap / liftPredicate` | platform | `v === "" ? undefined : v`, `v ?? 1` | conditional expressions and `??` |
| `Option.none` | platform | `undefined` |  |
| `Option.some` | platform | `x` (the value itself) | `T \| undefined` replaces Option |
| `Option.isNone` | platform | `x === undefined` | `T \| undefined` replaces Option |
| `Option.getOrElse` | platform | `x ?? fallback` |  |
| `Predicate.isNotNull / isNotNullish` | platform | `v !== null`, `v != null` |  |
| `identity` | platform | `(x) => x` |  |
| `Schema.fieldsAssign / Struct.assign / spreading .fields` | standard | `Original.extend({ c: z.string(), d: z.string() })`, or `z.object({ ...A.shape, ...B.shape })` |  |
| `Union .mapMembers + Tuple.map` | platform | `z.union(members.map((m) => m.extend(extra)))` | `Array.prototype.map` |
| `Struct.omit` | platform | `const { password, ...safe } = user` | aligned to API ledger packages/effect/Struct#omit (R-B) |
| `Struct.fields` | standard | `Original.shape` |  |
| `Schema.StructWithRest` | standard | `z.catchall(z.object({ a: z.number() }), z.number())`, or `z.looseObject({ … })` to keep unknown keys |  |
| `Schema.Record` | standard | `z.record(z.string(), z.number())` |  |
| `Schema.Union` | standard | `z.union([z.string(), z.number()])` |  |
| `Schema.Boolean` | standard | `z.boolean()` |  |
| `Schema.Literal` | standard | `z.literal("a")` |  |
| `Schema.Literals` | standard | `z.enum(["a", "b", "c"])` |  |
| `Schema.suspend` | standard | `z.object({ name: z.string(), subcategories: z.array(z.lazy((): z.ZodMiniType => Category)) })` | recursion goes through `z.lazy` with an explicit type annotation |
| `Schema.Codec` | standard | `StandardSchemaV1<Input, Output>` from `@standard-schema/spec` | two type parameters, no service parameters |
| `Schema.Struct.Type / Schema.Struct.Encoded` | standard | `z.output<typeof Category>` / `z.input<typeof Category>` | recursive schemas need an explicit `z.ZodMiniType<>…>` annotation |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.Finite` | standard | `z.number()` | `z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too |
| `Schema.FiniteFromString` | standard | `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` | two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }` |
| `Schema.decodeUnknownSync` | standard | `const user = z.parse(User, input)` | aligned to API ledger packages/effect/Schema#decodeUnknownSync (R-B) |
| `Schema.encodeSync` | open | `PersonCodec.encode(value)` (validator-native today) | Q-C08-11: does `@better-effect/schema` offer an encode direction? |
| `Schema.decodeTo` | standard | `z.transform(fn)` (one way), `z.pipe(S, next)` (chain), or `{ schema: z.pipe(from, z.transform(decode)), encode }` (two way) |  |
| `Effect.map` | core | `map(op, f)` or an expression after `await use(op)` | single call shape, no dual form |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

Optional, exact-optional, nullable, nullish, each with and without defaults, each also as Option: a 4 × 2 × 2 table. `??` handles most of it.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Brand.Brand` → `type UserId = string & { readonly __brand: "UserId" }` (P01 mapping)
- `Brand.nominal` → `const UserId = (s: string) => s as UserId` (P01 mapping)
- `Option.filter / orElseSome / flatten / flatMap / liftPredicate` → `v === "" ? undefined : v`, `v ?? 1` (conditional expressions and `??`)
- `Option.none` → `undefined`
- `Option.some` → `x` (the value itself) (`T | undefined` replaces Option)
- `Option.isNone` → `x === undefined` (`T | undefined` replaces Option)
- `Option.getOrElse` → `x ?? fallback`
- `Predicate.isNotNull / isNotNullish` → `v !== null`, `v != null`
- `identity` → `(x) => x`
- `Union .mapMembers + Tuple.map` → `z.union(members.map((m) => m.extend(extra)))` (`Array.prototype.map`)

Open standards:

- `Schema.declare` → `z.custom<File>((v) => v instanceof File)`
- `Schema.File` → `z.file()`
- `Schema.declareConstructor` → `const setOf = <S extends z.ZodType>(item: S) => z.set(item)`; from a wire array: `z.pipe(z.array(item), z.transform((xs) => new Set(xs)))` (generic schemas are generic functions)
- `Schema.link` → `{ schema: z.pipe(z.string(), z.transform((name) => new File([], name))), encode: (f) => f.name }` (the validator pairs a representation with a type)
- `Schema.Constraint` → `S extends StandardSchemaV1`
- `Schema.Array` → `z.array(z.number())` (add `.readonly()` for a readonly output type)
- `SchemaIssue.InvalidType` → `ctx.issues.push({ code: "custom", message: "Expected ReadonlySet", input: ctx.value })`
- `SchemaTransformation.transform` → `{ schema: z.pipe(from, z.transform((a) =>)), encode: (b) => … }`; one way: `z.transform((a) =>)`
- `SchemaGetter.transform` → `z.transform((value) =>)`
- `identifier / title / description annotations` → `z.meta({ id: "File", description: "The File type in JavaScript" })`
- `Schema.brand` → `z.string().brand<"UserId">()` (see "Branded values" (P01))
- `Schema.fromBrand` → `z.pipe(z.string(), z.transform((s) => UserId(s)))` (reuse the cast function)
- `.make (branded constructor)` → `z.parse(UserId, "123")`
- `Schema.annotateKey` → `z.meta({ title: "Age" })` on the field schema
- `Schema.encodeKeys` → `z.transform(({ AGE, ...rest }) => ({ ...rest, age: AGE }))`; both directions: `{ schema: z.pipe(Wire, z.transform(decode)), encode }`
- `Schema.optional` → `z.optional(z.string())` (key may be absent or `undefined`)
- `Schema.optionalKey` → `z.optional(z.string())`; exact form in valibot: `z.exactOptional(z.string())` (exact optionality depends on the validator)
- `Schema.NullOr` → `z.nullable(z.string())`
- `Schema.Never` → `z.never()`
- `optional + NullOr with transformOptional (null as missing)` → `z.pipe(z.nullish(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())), z.transform((v) => v ?? undefined))`
- `SchemaGetter.transformOptional` → `z.optional(S) then z.transform((v) => (v === "" ? undefined : v))` (`undefined` plays the role of the missing key)
- `Schema.withDecodingDefaultType / withDecodingDefaultTypeKey` → `z.prefault(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), 1)` (missing or `undefined` → default; key-only form: `z.exactOptional(schema, 1)` in valibot)
- `Schema.withConstructorDefault` → `z.prefault(z.number(), 0)`; lazy: `z.prefault(S, () => Date.now())`
- `Schema.fieldsAssign / Struct.assign / spreading .fields` → `Original.extend({ c: z.string(), d: z.string() })`, or `z.object({ ...A.shape, ...B.shape })`
- `Struct.omit` → `Original.omit({ c: true })`
- `Struct.fields` → `Original.shape`
- `Schema.StructWithRest` → `z.catchall(z.object({ a: z.number() }), z.number())`, or `z.looseObject({ … })` to keep unknown keys
- `Schema.Record` → `z.record(z.string(), z.number())`
- `Schema.Union` → `z.union([z.string(), z.number()])`
- `Schema.Boolean` → `z.boolean()`
- `Schema.Literal` → `z.literal("a")`
- `Schema.Literals` → `z.enum(["a", "b", "c"])`
- `Schema.suspend` → `z.object({ name: z.string(), subcategories: z.array(z.lazy((): z.ZodMiniType => Category)) })` (recursion goes through `z.lazy` with an explicit type annotation)
- `Schema.Codec` → `StandardSchemaV1<Input, Output>` from `@standard-schema/spec` (two type parameters, no service parameters)
- `Schema.Struct.Type / Schema.Struct.Encoded` → `z.output<typeof Category>` / `z.input<typeof Category>` (recursive schemas need an explicit `z.ZodMiniType<>…>` annotation)
- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.String` → `z.string()`
- `Schema.Finite` → `z.number()` (`z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too)
- `Schema.FiniteFromString` → `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` (two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }`)
- `Schema.decodeTo` → `z.transform(fn)` (one way), `z.pipe(S, next)` (chain), or `{ schema: z.pipe(from, z.transform(decode)), encode }` (two way)

Gone by design:

- `SchemaGetter.required` → `encode: (v) => v` in a codec
- `Schema.OptionFromOptional / OptionFromOptionalKey / OptionFromOptionalNullOr / Schema.Option` → `z.optional(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()))` → `number | undefined`; with null: `.nullish().transform((v) => v ?? undefined)` (`T | undefined` replaces Option (P01))
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)

Out of scope:

- `Arbitrary.schema / sampleEffect` → `fc.sample(fc.string().map((name) => new File([], name)), 2)` with `fast-check` (see the property-testing section)
- `toCodecArbitrary annotation` → `fc.string().map((name) => new File([], name))`: the arbitrary is written next to the type


## Use these instead

Property signatures with separate type-side and encoded-side optionality. Sometimes a key is just missing.

- [zod](https://www.npmjs.com/package/zod) (MIT): schema validation with static types, codecs, JSON Schema output. Implements Standard Schema, so `decode(schema)(input)` accepts it unchanged; plain values in, plain values out.
- [valibot](https://www.npmjs.com/package/valibot) (MIT): modular, tree-shakeable schema validation. Implements Standard Schema; a few hundred bytes per used check, which suits edge workers (C-02).
- [arktype](https://www.npmjs.com/package/arktype) (MIT): validation from TypeScript-like type syntax, compiled at definition time. Implements Standard Schema; fast validators without a build step.

---
<!-- file: web/content/docs/v4/schema/annotations.mdx.md -->

# Schema Annotations → better-effect

Upstream page: content/docs/v4/schema/annotations.mdx

What it teaches:
- Schemas carry optional metadata on the decoded side, the encoded side, or a key
- Built-in keys cover naming, documentation, examples, messages, parse options and hooks for each derivation
- A parse option controls how many effectful sub-parsers run concurrently
- A decoding fallback recovers from an issue with a replacement value, possibly effectfully
- Custom annotation keys can be declared, typed through module augmentation, and read back

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Metadata on schemas (upstream: Schema annotations, catchDecoding, concurrency parse option)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Metadata on schemas (upstream: Schema annotations, catchDecoding, concurrency parse option)". Reason: Metadata lives in the validator (zod registries and `.meta`); the two behavioural items map to `.catch` and to running ops with `all({ concurrency })` after decoding.

## better-effect page outline

- Documentation metadata: `z.meta({ id, title, description, examples })`; it flows into `z.toJSONSchema`
- Typed custom metadata: `z.meta({ deprecated: true })` in the pipe, `z.globalRegistry.get(schema)` to read
- Fallback on failure: `z.catch(S, value)`
- Concurrency of async checks: not a schema concern; decode, then `all(checks, { concurrency })`
- Messages: see the Messages section

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const Password = z.string("not a string")
  .min(1, { error: "required" })
  .max(10, { error: "must be at most 10 characters long" })
  .meta({ id: "Password", title: "password", description: "A secret string used to authenticate a user", examples: ["1Ki77y"] });

type Deprecated = { deprecated?: boolean };
const Old = z.string().check(z.meta({ deprecated: true }));
const isDeprecated = (s: z.ZodType) => deprecated.get(s)?.deprecated ?? false;

const WithFallback = z.catch(z.string(), "<fallback>");

// three async checks, all at once: after decoding, as ops
const items = await use(decode(z.tuple([z.string(), z.string(), z.string()]))(input));
await use(all(items.map((item, i) => checkItem(i, item)), { concurrency: "unbounded" }));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.annotate` | standard | `.meta({ id: "Password", title: "password", description: "…" })` | zod registry metadata |
| `Schema.annotateKey` | standard | `z.meta({ title: "Age" })` on the field schema |  |
| `Schema.annotateEncoded` | standard | `{ schema: z.pipe(z.string().check(z.meta({ title: "Encoded text" })), z.transform()), encode: … }`: annotate the input schema | the input half is its own schema |
| `identifier / title / description / documentation / examples / default` | standard | `z.meta({ id: "Password", title: "password", description: "…", examples: ["1Ki77y"] })` |  |
| `expected / message / messageMissingKey / messageUnexpectedKey` | standard | `z.string("not a string")`, `.min(1, { error: "required" })` | see Messages |
| `parseOptions annotation` | standard | `z.strictObject({ … })` on the node that needs it |  |
| `toJsonSchema / arbitraryConstraint / toCodec* / toFormatter / toEquivalence (derivation hooks)` | not-needed | `toJsonSchema(s, { override: (ctx) => { … } })` for JSON Schema; the others have no derivation to hook |  |
| `concurrency parse option` | core | `await use(all(items.map(check), { concurrency: "unbounded" }))` after `decode` | async checks that matter are ops |
| `Schema.decode / decodeEffect` | package | `decode(schema)(input)` |  |
| `Schema.catchDecoding` | standard | `z.catch(z.string(), "<fallback>")`; with logging: `recover(decode(S)(input), { ParseError: (e) => { log.warn(e.message); return "<fallback>"; } })` |  |
| `Effect.succeedSome` | platform | `return value` | no Option wrapper; aligned to API ledger packages/effect/Effect#succeedSome (R-B) |
| `Custom annotation (symbol key + module augmentation)` | standard | `z.string().check(z.meta({ deprecated: true })); read back with `v.getMetadata(schema)`` | typed without augmenting a module |
| `Schema.resolveAnnotations` | standard | `deprecated.get(schema)?.deprecated ?? false` |  |
| `Schema.Top` | standard | `z.ZodType` (validator-neutral: `StandardSchemaV1`) |  |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.check` | standard | chained validator methods: `z.string().check(z.minLength(1), z.maxLength(2))` |  |
| `Schema.isNonEmpty` | standard | `.min(1, { error: "required" })` |  |
| `Schema.makeFilter` | standard | `z.refine((s) => s.length >= 10, "a string at least 10 characters long")` |  |
| `Schema.Tuple` | standard | `z.tuple([z.string(), z.number()])` |  |
| `Schema.decodeUnknownSync` | standard | `const user = z.parse(User, input)` | aligned to API ledger packages/effect/Schema#decodeUnknownSync (R-B) |
| `Schema.decodeUnknownEffect` | package | `decode(Person)(input)` → `Op<Person, ParseError>` | async validators are awaited |
| `SchemaGetter.checkEffect` | not-needed | After decoding: `if (!(await use(isAllowed(dto.email)))) return fail(new Rejected())` | checks that need deps belong in the op, after `decode`; aligned to API ledger packages/effect/SchemaGetter#checkEffect (R-B) |
| `SchemaGetter.passthrough` | platform | `(x) => x` | aligned to API ledger packages/effect/SchemaGetter#passthrough (R-B) |
| `SchemaIssue.Issue` | standard | `StandardSchemaV1.Issue` (`{ message, path? }`) inside `ParseError.issues` |  |
| `Duration.Input` | open | `1000` (milliseconds as a `number`) | open question on `Temporal.Duration` input recorded in P01; Q-C08-06 |
| `Option.Option` | platform | `T \| undefined` |  |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#log (R-B) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

Twenty built-in annotation keys, most of them wiring one derivation to another. With no derivations there is less to wire.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Duration.Input` → `1000` (milliseconds as a `number`) (open question on `Temporal.Duration` input recorded in P01)
- `Option.Option` → `T | undefined`

Open standards:

- `Schema.annotate` → `.meta({ id: "Password", title: "password", description: "…" })` (zod registry metadata)
- `Schema.annotateKey` → `z.meta({ title: "Age" })` on the field schema
- `Schema.annotateEncoded` → `{ schema: z.pipe(z.string().check(z.meta({ title: "Encoded text" })), z.transform()), encode: … }`: annotate the input schema (the input half is its own schema)
- `identifier / title / description / documentation / examples / default` → `z.meta({ id: "Password", title: "password", description: "…", examples: ["1Ki77y"] })`
- `expected / message / messageMissingKey / messageUnexpectedKey` → `z.string("not a string")`, `.min(1, { error: "required" })` (see Messages)
- `parseOptions annotation` → `z.strictObject({ … })` on the node that needs it
- `Schema.catchDecoding` → `z.catch(z.string(), "<fallback>")`; with logging: `recover(decode(S)(input), { ParseError: (e) => { log.warn(e.message); return "<fallback>"; } })`
- `Custom annotation (symbol key + module augmentation)` → `z.string().check(z.meta({ deprecated: true })); read back with `v.getMetadata(schema)`` (typed without augmenting a module)
- `Schema.resolveAnnotations` → `deprecated.get(schema)?.deprecated ?? false`
- `Schema.Top` → `z.ZodType` (validator-neutral: `StandardSchemaV1`)
- `Schema.String` → `z.string()`
- `Schema.check` → chained validator methods: `z.string().check(z.minLength(1), z.maxLength(2))`
- `Schema.isNonEmpty` → `.min(1, { error: "required" })`
- `Schema.makeFilter` → `z.refine((s) => s.length >= 10, "a string at least 10 characters long")`
- `Schema.Tuple` → `z.tuple([z.string(), z.number()])`
- `SchemaGetter.checkEffect` → `z.refine(async (username) => await isValid(username), "Invalid username")` (checks that need deps belong in the op, after `decode`)
- `SchemaIssue.Issue` → `StandardSchemaV1.Issue` (`{ message, path? }`) inside `ParseError.issues`
- `Effect.log` → `deps.log.info("msg", { key })` (your logger as a dep) or `logs.getLogger("app").emit({ body: "msg" })` from `@opentelemetry/api-logs` (no logger shipped (CC-07))

Gone by design:

- `toJsonSchema / arbitraryConstraint / toCodec* / toFormatter / toEquivalence (derivation hooks)` → `toJsonSchema(s, { override: (ctx) => { … } })` for JSON Schema; the others have no derivation to hook
- `Effect.succeedSome` → `return "<fallback>"` (no Option wrapper)
- `SchemaGetter.passthrough` → `encode: (x) => x` in `z.codec`, or nothing with a one-way `.transform`


## Use these instead

A metadata bus inside the schema AST. A `WeakMap` keyed by schema does the same for the one key you actually need.

- [zod](https://www.npmjs.com/package/zod) (MIT): schema validation with static types, codecs, JSON Schema output. Implements Standard Schema, so `decode(schema)(input)` accepts it unchanged; plain values in, plain values out.
- [valibot](https://www.npmjs.com/package/valibot) (MIT): modular, tree-shakeable schema validation. Implements Standard Schema; small per-check footprint for edge workers (C-02).

---
<!-- file: web/content/docs/v4/schema/arbitrary.mdx.md -->

# Schema to Arbitrary → better-effect

Upstream page: content/docs/v4/schema/arbitrary.mdx

What it teaches:
- An arbitrary describes how to generate values and how to shrink a failing one; main use is property-based testing
- Deriving a generator from a schema, sampling with a seed, and how built-in checks guide generation
- Custom filters can describe constructive constraints; opaque ones cause discards
- Generation targets the decoded type; property checks stop at the first failure, shrink it, and return a replay token
- Combinators for mapping and combining generators; custom shrinking; generators for opaque declarations
- When derivation throws

Page disposition: platform-note: better-effect page "Testing" (`@better-effect/test`), section "Property-based tests (upstream: Arbitrary, Schema to Arbitrary)"

Target: better-effect page "Testing" (`@better-effect/test`), section "Property-based tests (upstream: Arbitrary, Schema to Arbitrary)". Reason: Out of scope for better-effect (DL-05 spirit: use the ecosystem): property testing is `fast-check`; an Op is a promise-returning function, so `fc.asyncProperty` runs it directly.

## better-effect page outline

- Write the arbitrary next to the schema: `fc.record({ name: fc.string({ minLength: 1 }), age: fc.integer({ min: 18, max: 80 }) })`
- Keep them honest: a property that every generated value passes `decode(Person)(value)`
- Sampling: `fc.sample(arb, { numRuns: 10, seed: 1 })`
- Properties over ops: `fc.asyncProperty(arb, async (input) => (await run(op(input), fakeDeps)).kind === 'ok')`
- Replay: `{ seed, path }` from the failure report
- Round-trips for codecs: `decode(encode(x))` equals `x`
- With `fakeClock` for time-dependent ops

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import fc from "fast-check";

const personArb = fc.record({ name: fc.string({ minLength: 1 }), age: fc.integer({ min: 18, max: 80 }) });

// the arbitrary and the schema agree
await fc.assert(fc.asyncProperty(personArb, async (p) => (await run(decode(Person)(p), {})).kind === 'ok'), { numRuns: 100, seed: 42 });

// a failing property shrinks: reports 5 as the minimal counterexample, plus seed and path to replay
fc.assert(fc.property(fc.integer({ min: 0, max: 100 }), (n) => n < 5), { seed: 42 });

const palindrome = fc.string().map((half) => half + [...half].reverse().join(""));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Arbitrary.schema` | out-of-scope | `fc.record({ name: fc.string({ minLength: 1 }), age: fc.integer({ min: 18, max: 80 }) })` with `fast-check` | written by hand next to the schema; a property checks they agree |
| `Arbitrary.sampleEffect` | out-of-scope | `fc.sample(personArb, { numRuns: 10, seed: 1 })` |  |
| `Arbitrary.checkEffect` | out-of-scope | `await fc.check(fc.asyncProperty(arb, async (v) => (await run(op(v), deps)).kind === 'ok'), { numRuns: 100, seed: 42 })` | returns `{ failed, counterexample, seed, counterexamplePath }` |
| `Arbitrary.formatCheckFailure` | out-of-scope | `await fc.assert(property, { seed: 42 })`: throws with the shrunk counterexample, seed and path |  |
| `replay token` | out-of-scope | `fc.assert(property, { seed, path: "0:1:3" })` |  |
| `Arbitrary.map / filter / filterMap / flatMap` | out-of-scope | `arb.map(f)`, `arb.filter(pred)`, `arb.chain(f)` |  |
| `Arbitrary.all` | out-of-scope | `fc.record({ name: fc.constantFrom("Alice", "Dante", "Marta"), bio: palindrome })`, `fc.tuple(a, b)` |  |
| `Constant` | out-of-scope | `fc.constant(value)` |  |
| `arbitraryConstraint annotation` | out-of-scope | `fc.integer({ min: 0, max: 65_535 })`: the constraint is the arbitrary |  |
| `custom shrink option` | out-of-scope | `fc.integer({ min: 0, max: 100 })` shrinks toward 0 by itself; custom: extend `fc.Arbitrary` |  |
| `toCodecArbitrary annotation` | out-of-scope | `fc.stringMatching(/^user_[a-z]+$/).map((v) => new UserId(v))` |  |
| `maxDiscards / SampleError / Exhausted` | out-of-scope | `fc.assert(property, { maxSkipsPerRun: 100 })` with `fc.pre(condition)` |  |
| `Order.Number` | platform | `(a, b) => a - b` | P01 mapping |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.NonEmptyString` | standard | `z.string().check(z.minLength(1))` |  |
| `Schema.Int` | standard | `z.int()` |  |
| `Schema.isBetween` | standard | `.min(1).max(10)` (`.gte(1).lte(10)`) |  |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.isMinLength` | standard | `.min(3)` |  |
| `Schema.isMaxLength` | standard | `.max(20)` |  |
| `Schema.isPattern` | standard | `.regex(/^[a-z0-9_]+$/)` |  |
| `Schema.makeFilter` | standard | `z.refine((s) => s.length >= 10, "a string at least 10 characters long")` |  |
| `Schema.Number` | standard | `z.number()` |  |
| `Schema.FiniteFromString` | standard | `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` | two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }` |
| `Schema.toEncoded` | standard | the input half kept as its own const: `const QuantityWire = z.string().check(z.minLength(3))`; type: `z.input<typeof S>` |  |
| `Schema.Literals` | standard | `z.enum(["a", "b", "c"])` |  |
| `Schema.declare` | standard | `z.custom<File>((v) => v instanceof File)` |  |
| `Schema.link` | standard | `{ schema: z.pipe(z.string(), z.transform((name) => new File([], name))), encode: (f) => f.name }` | the validator pairs a representation with a type |
| `Schema.Never` | standard | `z.never()` |  |
| `SchemaGetter.transform` | standard | `z.transform((value) =>)` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

A property-testing engine inside the standard library, marked unstable. fast-check has been stable for a while.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Order.Number` → `(a, b) => a - b` (P01 mapping)

Open standards:

- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.NonEmptyString` → `z.string().check(z.minLength(1))`
- `Schema.Int` → `z.int()`
- `Schema.isBetween` → `.min(1).max(10)` (`.gte(1).lte(10)`)
- `Schema.String` → `z.string()`
- `Schema.isMinLength` → `.min(3)`
- `Schema.isMaxLength` → `.max(20)`
- `Schema.isPattern` → `.regex(/^[a-z0-9_]+$/)`
- `Schema.makeFilter` → `z.refine((s) => s.length >= 10, "a string at least 10 characters long")`
- `Schema.Number` → `z.number()`
- `Schema.FiniteFromString` → `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` (two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }`)
- `Schema.toEncoded` → the input half kept as its own const: `const QuantityWire = z.string().check(z.minLength(3))`; type: `z.input<typeof S>`
- `Schema.Literals` → `z.enum(["a", "b", "c"])`
- `Schema.declare` → `z.custom<File>((v) => v instanceof File)`
- `Schema.link` → `{ schema: z.pipe(z.string(), z.transform((name) => new File([], name))), encode: (f) => f.name }` (the validator pairs a representation with a type)
- `Schema.Never` → `z.never()`
- `SchemaGetter.transform` → `z.transform((value) =>)`

Out of scope:

- `Arbitrary.schema` → `fc.record({ name: fc.string({ minLength: 1 }), age: fc.integer({ min: 18, max: 80 }) })` with `fast-check` (written by hand next to the schema; a property checks they agree)
- `Arbitrary.sampleEffect` → `fc.sample(personArb, { numRuns: 10, seed: 1 })`
- `Arbitrary.checkEffect` → `await fc.check(fc.asyncProperty(arb, async (v) => (await run(op(v), deps)).kind === 'ok'), { numRuns: 100, seed: 42 })` (returns `{ failed, counterexample, seed, counterexamplePath }`)
- `Arbitrary.formatCheckFailure` → `await fc.assert(property, { seed: 42 })`: throws with the shrunk counterexample, seed and path
- `replay token` → `fc.assert(property, { seed, path: "0:1:3" })`
- `Arbitrary.map / filter / filterMap / flatMap` → `arb.map(f)`, `arb.filter(pred)`, `arb.chain(f)`
- `Arbitrary.all` → `fc.record({ name: fc.constantFrom("Alice", "Dante", "Marta"), bio: palindrome })`, `fc.tuple(a, b)`
- `Constant` → `fc.constant(value)`
- `arbitraryConstraint annotation` → `fc.integer({ min: 0, max: 65_535 })`: the constraint is the arbitrary
- `custom shrink option` → `fc.integer({ min: 0, max: 100 })` shrinks toward 0 by itself; custom: extend `fc.Arbitrary`
- `toCodecArbitrary annotation` → `fc.stringMatching(/^user_[a-z]+$/).map((v) => new UserId(v))`
- `maxDiscards / SampleError / Exhausted` → `fc.assert(property, { maxSkipsPerRun: 100 })` with `fc.pre(condition)`


## Use these instead

`Arbitrary.schema`: generators derived from schemas, by a module whose replay tokens "may change between releases".

- [fast-check](https://www.npmjs.com/package/fast-check) (MIT): property-based testing: arbitraries, shrinking, seeds and replay paths. Framework-free; `fc.asyncProperty` awaits `run(op, deps)` as it is.
- [@fast-check/vitest](https://www.npmjs.com/package/@fast-check/vitest) (MIT): `test.prop` integration for Vitest. Seeds and counterexamples reported by the runner you already use.

## Notes and gaps

- Earlier ledger rows already point property tests over Ops at `fast-check` with `fakeClock`; this page gives them a home in the Testing page.

---
<!-- file: web/content/docs/v4/schema/basic-usage.mdx.md -->

# Schema: Basic Usage → better-effect

Upstream page: content/docs/v4/schema/basic-usage.mdx

What it teaches:
- Schemas for primitives, unique symbols, literals and unions of literals (with picking a subset)
- Template literal schemas, and a parser variant that splits the string into typed parts
- Native enums, unions (member order matters), nullable helpers, discriminated unions and adding a discriminant by transformation
- Tuples (optional and rest elements, element annotations), arrays, non-empty arrays, mutability
- Records with string, symbol, literal, template and refined keys; key transformations are disallowed
- Structs, index signatures and their conflicts, tagged structs, class-instance schemas
- Deriving structs: pick, omit, partial, required
- Schemas expose their parts (literals, members, elements, fields)

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Defining shapes is the validator job (upstream: Schema basic usage: primitives, literals, unions, tuples, arrays, records, structs, tags, pick / omit / partial)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Defining shapes is the validator job (upstream: Schema basic usage: primitives, literals, unions, tuples, arrays, records, structs, tags, pick / omit / partial)". Reason: better-effect defines no schema constructors (DL-03); every construct on the page has a direct spelling in a Standard Schema validator, shown side by side.

## better-effect page outline

- Side-by-side table: upstream constructor → valibot spelling (any Standard Schema validator works the same way)
- Primitives, literals, enums as const objects (C-09 bans `enum` in better-effect sources, not in yours)
- Unions and discriminated unions; order of members
- Tuples, arrays, records
- Objects: strip / strict / loose; tags are literal fields
- Deriving: `pick`, `omit`, `partial`, `required`, `extend`
- All of them go through `decode(schema)(input)` unchanged

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const Circle = z.object({ kind: z.literal("circle"), radius: z.number() });
const Square = z.object({ kind: z.literal("square"), sideLength: z.number() });
const Shape = z.discriminatedUnion("kind", [Circle, Square]);

const Fruit = z.object({ id: z.number(), category: z.enum(["sweet", "citrus", "tropical"]) });
const SweetAndCitrus = Fruit.extend({ category: Fruit.shape.category.extract(["sweet", "citrus"]) });

const Picked = z.pick(z.object({ a: z.string(), b: z.number(), c: z.boolean() }), { 'a': true, 'c': true });

const shape = await use(decode(Shape)(input));   // Op<Circle | Square, ParseError>
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.String` | standard | `z.string()` |  |
| `Schema.Finite` | standard | `z.number()` | `z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too |
| `Schema.Boolean` | standard | `z.boolean()` |  |
| `Schema.BigInt / Symbol / Undefined / Void / Any / Unknown / Never / Null` | standard | `z.bigint()`, `z.symbol()`, `z.undefined()`, `z.void()`, `z.any()`, `z.unknown()`, `z.never()`, `z.null()` |  |
| `Schema.ObjectKeyword` | standard | `z.custom<object>((v) => (typeof v === "object" && v !== null), |, | typeof v === "function")` |  |
| `Schema.revealCodec` | not-needed | hover the schema: `z.ZodType<Output, Input>` | no opaque views to reveal |
| `Schema.UniqueSymbol` | standard | `z.literal(mySymbol)` (valibot literals accept symbols) |  |
| `Schema.Literal` | standard | `z.literal("a")` |  |
| `Schema.Literals` | standard | `z.enum(["a", "b", "c"])` |  |
| `Literals .literals / .pick` | standard | `Category.options`, `Category.extract(["sweet", "citrus"])` |  |
| `Schema.TemplateLiteral` | standard | `z.string().check(z.regex(/^https:\/\/.*\.(?:com|net)$/))` |  |
| `Schema.TemplateLiteralParser` | standard | `z.pipe(z.string().check(z.regex(/^(\d+)a(.+)$/)), z.transform((s) => { const [, n, rest] = s.match(/^(\d+)a(.+)$/)!; return [Number(n), "a", rest] as const; }))` | a regex with groups and a transform |
| `Schema.Enum` | standard | `const Fruits = { Apple: 0, Banana: 1 } as const; z.enum(Fruits)` | valibot `z.enum` accepts enum-like objects; members stay on `Fruits.Apple` |
| `Schema.Union` | standard | `z.union([z.string(), z.number()])` |  |
| `Schema.NullOr / NullishOr / UndefinedOr` | standard | `z.nullable(z.string())`, `z.nullish(z.string())`, `z.optional(z.string())` |  |
| `Discriminated union` | standard | `z.discriminatedUnion("kind", [Circle, Square])` |  |
| `Schema.tagDefaultOmit` | standard | `Circle.transform((c) => ({ ...c, kind: "circle" as const }))` | adds the discriminant on decode |
| `Union .members / .mapMembers` | standard | `Shape.options` |  |
| `Schema.Tuple` | standard | `z.tuple([z.string(), z.number()])` |  |
| `Schema.TupleWithRest` | standard | `z.tuple([z.string(), z.optional(z.number())], z.boolean())` | elements after the rest need a custom check |
| `Tuple .elements / .rest` | standard | `z.tuple([...tuple1.def.items, z.boolean()])` | validator internals; prefer keeping the element list in a const |
| `annotateKey (tuple elements)` | standard | `z.number().check(z.meta({ title: "X", description: "X coordinate" }))` |  |
| `Schema.toJsonSchemaDocument` | standard | `toJsonSchema(Person)` (valibot: `toJsonSchema(Person)` from `@valibot/to-json-schema`) | the validator emits JSON Schema; `@better-effect/schema` only consumes Standard Schema |
| `Schema.Array` | standard | `z.array(z.number())` | add `.readonly()` for a readonly output type |
| `Schema.mutable / mutableKey` | not-needed | `z.array(z.number())` already infers `number[]`; opt in to readonly with `.readonly()` | zod output types are mutable by default |
| `Schema.$Array / Schema.$Record (type names)` | standard | `z.ZodArray<z.ZodNumber>`, `z.ZodRecord<z.ZodString, z.ZodNumber>` | rarely written by hand |
| `Array .value / Record .key, .value` | standard | `schema.element`; `schema.keyType`, `schema.valueType` |  |
| `Schema.NonEmptyArray` | standard | `z.tuple([z.number()], z.number())` (type `[number, ...number[]]`), or `z.array(z.number()).check(z.minLength(1))` |  |
| `Schema.Record` | standard | `z.record(z.string(), z.number())` |  |
| `Record with literal / template / refined keys` | standard | `z.record(z.enum(["a", "b"]), z.number())`, `z.record(z.string().check(z.startsWith("a")), z.number())`, `z.record(z.string().check(z.minLength(2)), z.number())` | zod fails on a key that does not match; use `z.partialRecord` or filter first to drop them |
| `Record.mapKeys (key transformation)` | platform | `Object.fromEntries(Object.entries(record).map(([k, v]) => [k.trim(), v]))` in a `.transform` |  |
| `identity` | platform | `(x) => x` |  |
| `Schema.Trim` | standard | `z.string().check(z.trim())` |  |
| `Schema.Trimmed` | standard | `z.string().check(z.refine((s) => s === s.trim()))` | check only, no change |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.StructWithRest` | standard | `z.catchall(z.object({ a: z.number() }), z.number())`, or `z.looseObject({ … })` to keep unknown keys |  |
| `Struct .fields / .records / .mapFields` | standard | `Person.shape`; `Person.extend({ … })` |  |
| `Struct.map(Schema.mutableKey) / Struct.map(Schema.optional) / Struct.map(Schema.optionalKey)` | platform | `Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)])) as { [K in keyof typeof o]: R }` | aligned to API ledger packages/effect/Struct#map (R-B) |
| `Schema.requiredKey` | standard | `Person.required()` |  |
| `Struct.pick / Struct.omit` | standard | `Person.pick({ a: true, c: true })`, `Person.omit({ b: true })` |  |
| `Schema.tag / TaggedStruct` | standard | `z.object({ name: z.literal("User"), name: z.string(), age: z.number() })` | for a constructor that fills the tag: `name: z.prefault(z.literal("User"), "User")` |
| `SchemaAST.LiteralValue` | platform | `string \| number \| boolean \| bigint \| null` |  |
| `.make (struct constructor)` | standard | `z.parse(User, { name: "John", age: 44 })` | see default constructors |
| `Schema.instanceOf` | standard | `z.instanceof(MyData)` |  |
| `Schema.declare` | standard | `z.custom<File>((v) => v instanceof File)` |  |
| `Schema.makeFilter` | standard | `z.refine((s) => s.length >= 10, "a string at least 10 characters long")` |  |
| `Schema.toType` | standard | the output half of a codec kept as its own const: `const Quantity = z.number().check(z.gte(2))`; type: `z.output<typeof S>` | no projection function; name both halves |
| `Schema.decodeUnknownResult` | standard | `const r = await User["~standard"].validate(input)` | aligned to API ledger packages/effect/Schema#decodeUnknownResult (R-B) |
| `Result.isFailure` | platform | `r.kind !== 'ok'` | aligned to API ledger packages/effect/Result#isFailure (R-B) |
| `Schema.optional` | standard | `z.optional(z.string())` | key may be absent or `undefined` |
| `Schema.optionalKey` | standard | `z.optional(z.string())`; exact form in valibot: `z.exactOptional(z.string())` | exact optionality depends on the validator |
| `Schema.brand` | standard | `z.string().brand<"UserId">()` | see "Branded values" (P01) |
| `Schema.isPattern` | standard | `.regex(/^[a-z0-9_]+$/)` |  |
| `Schema.isMinLength` | standard | `.min(3)` |  |
| `Schema.FiniteFromString` | standard | `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` | two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }` |
| `Schema.NonEmptyString` | standard | `z.string().check(z.minLength(1))` |  |
| `Schema.decodeUnknownSync` | standard | `const user = z.parse(User, input)` | aligned to API ledger packages/effect/Schema#decodeUnknownSync (R-B) |
| `Schema.decodeSync` | standard | `const user = z.parse(User, input)` | aligned to API ledger packages/effect/Schema#decodeSync (R-B) |
| `Schema.encodeSync` | open | `PersonCodec.encode(value)` (validator-native today) | Q-C08-11: does `@better-effect/schema` offer an encode direction? |
| `Schema.decodeTo` | standard | `z.transform(fn)` (one way), `z.pipe(S, next)` (chain), or `{ schema: z.pipe(from, z.transform(decode)), encode }` (two way) |  |
| `SchemaTransformation.transform` | standard | `{ schema: z.pipe(from, z.transform((a) =>)), encode: (b) => … }`; one way: `z.transform((a) =>)` |  |

## You already have this

A second spelling for every TypeScript type constructor. Your validator already has one; a third would be a hobby.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Record.mapKeys (key transformation)` → `Object.fromEntries(Object.entries(record).map(([k, v]) => [k.trim(), v]))` in a `.transform`
- `identity` → `(x) => x`
- `SchemaAST.LiteralValue` → `string | number | boolean | bigint | null`

Open standards:

- `Schema.String` → `z.string()`
- `Schema.Finite` → `z.number()` (`z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too)
- `Schema.Boolean` → `z.boolean()`
- `Schema.BigInt / Symbol / Undefined / Void / Any / Unknown / Never / Null` → `z.bigint()`, `z.symbol()`, `z.undefined()`, `z.void()`, `z.any()`, `z.unknown()`, `z.never()`, `z.null()`
- `Schema.ObjectKeyword` → `z.custom<object>((v) => (typeof v === "object" && v !== null) || typeof v === "function")`
- `Schema.UniqueSymbol` → `z.literal(mySymbol)` (valibot literals accept symbols)
- `Schema.Literal` → `z.literal("a")`
- `Schema.Literals` → `z.enum(["a", "b", "c"])`
- `Literals .literals / .pick` → `Category.options`, `Category.extract(["sweet", "citrus"])`
- `Schema.TemplateLiteral` → `z.string().check(z.regex(/^https:\/\/.*\.(?:com|net)$/))`
- `Schema.TemplateLiteralParser` → `z.pipe(z.string().check(z.regex(/^(\d+)a(.+)$/)), z.transform((s) => { const [, n, rest] = s.match(/^(\d+)a(.+)$/)!; return [Number(n), "a", rest] as const; }))` (a regex with groups and a transform)
- `Schema.Enum` → `const Fruits = { Apple: 0, Banana: 1 } as const; z.enum(Fruits)` (valibot `z.enum` accepts enum-like objects; members stay on `Fruits.Apple`)
- `Schema.Union` → `z.union([z.string(), z.number()])`
- `Schema.NullOr / NullishOr / UndefinedOr` → `z.nullable(z.string())`, `z.nullish(z.string())`, `z.optional(z.string())`
- `Discriminated union` → `z.discriminatedUnion("kind", [Circle, Square])`
- `Schema.tagDefaultOmit` → `Circle.transform((c) => ({ ...c, kind: "circle" as const }))` (adds the discriminant on decode)
- `Union .members / .mapMembers` → `Shape.options`
- `Schema.Tuple` → `z.tuple([z.string(), z.number()])`
- `Schema.TupleWithRest` → `z.tuple([z.string(), z.optional(z.number())], z.boolean())` (elements after the rest need a custom check)
- `Tuple .elements / .rest` → `z.tuple([...tuple1.def.items, z.boolean()])` (validator internals; prefer keeping the element list in a const)
- `annotateKey (tuple elements)` → `z.number().check(z.meta({ title: "X", description: "X coordinate" }))`
- `Schema.toJsonSchemaDocument` → `toJsonSchema(Person)` (valibot: `toJsonSchema(Person)` from `@valibot/to-json-schema`) (the validator emits JSON Schema; `@better-effect/schema` only consumes Standard Schema)
- `Schema.Array` → `z.array(z.number())` (add `.readonly()` for a readonly output type)
- `Schema.$Array / Schema.$Record (type names)` → `z.ZodArray<z.ZodNumber>`, `z.ZodRecord<z.ZodString, z.ZodNumber>` (rarely written by hand)
- `Array .value / Record .key, .value` → `schema.element`; `schema.keyType`, `schema.valueType`
- `Schema.NonEmptyArray` → `z.tuple([z.number()], z.number())` (type `[number, ...number[]]`), or `z.array(z.number()).check(z.minLength(1))`
- `Schema.Record` → `z.record(z.string(), z.number())`
- `Record with literal / template / refined keys` → `z.record(z.enum(["a", "b"]), z.number())`, `z.record(z.string().check(z.startsWith("a")), z.number())`, `z.record(z.string().check(z.minLength(2)), z.number())` (zod fails on a key that does not match; use `z.partialRecord` or filter first to drop them)
- `Schema.Trim` → `z.string().check(z.trim())`
- `Schema.Trimmed` → `z.string().check(z.refine((s) => s === s.trim()))` (check only, no change)
- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.StructWithRest` → `z.catchall(z.object({ a: z.number() }), z.number())`, or `z.looseObject({ … })` to keep unknown keys
- `Struct .fields / .records / .mapFields` → `Person.shape`; `Person.extend({ … })`
- `Struct.map(Schema.mutableKey) / Struct.map(Schema.optional) / Struct.map(Schema.optionalKey)` → (mutable by default), `Person.partial()`
- `Schema.requiredKey` → `Person.required()`
- `Struct.pick / Struct.omit` → `Person.pick({ a: true, c: true })`, `Person.omit({ b: true })`
- `Schema.tag / TaggedStruct` → `z.object({ name: z.literal("User"), name: z.string(), age: z.number() })` (for a constructor that fills the tag: `name: z.prefault(z.literal("User"), "User")`)
- `.make (struct constructor)` → `z.parse(User, { name: "John", age: 44 })` (see default constructors)
- `Schema.instanceOf` → `z.instanceof(MyData)`
- `Schema.declare` → `z.custom<File>((v) => v instanceof File)`
- `Schema.makeFilter` → `z.refine((s) => s.length >= 10, "a string at least 10 characters long")`
- `Schema.toType` → the output half of a codec kept as its own const: `const Quantity = z.number().check(z.gte(2))`; type: `z.output<typeof S>` (no projection function; name both halves)
- `Schema.optional` → `z.optional(z.string())` (key may be absent or `undefined`)
- `Schema.optionalKey` → `z.optional(z.string())`; exact form in valibot: `z.exactOptional(z.string())` (exact optionality depends on the validator)
- `Schema.brand` → `z.string().brand<"UserId">()` (see "Branded values" (P01))
- `Schema.isPattern` → `.regex(/^[a-z0-9_]+$/)`
- `Schema.isMinLength` → `.min(3)`
- `Schema.FiniteFromString` → `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` (two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }`)
- `Schema.NonEmptyString` → `z.string().check(z.minLength(1))`
- `Schema.decodeTo` → `z.transform(fn)` (one way), `z.pipe(S, next)` (chain), or `{ schema: z.pipe(from, z.transform(decode)), encode }` (two way)
- `SchemaTransformation.transform` → `{ schema: z.pipe(from, z.transform((a) =>)), encode: (b) => … }`; one way: `z.transform((a) =>)`

Gone by design:

- `Schema.revealCodec` → hover the schema: `z.ZodType<Output, Input>` (no opaque views to reveal)
- `Schema.mutable / mutableKey` → `z.array(z.number())` already infers `number[]`; opt in to readonly with `.readonly()` (zod output types are mutable by default)


## Use these instead

`Schema.String`, `Schema.Struct`, `Schema.Union`: the type system, re-typed with capital letters.

- [zod](https://www.npmjs.com/package/zod) (MIT): schema validation with static types, codecs, JSON Schema output. Implements Standard Schema, so `decode(schema)(input)` accepts it unchanged; plain values in, plain values out.
- [valibot](https://www.npmjs.com/package/valibot) (MIT): modular, tree-shakeable schema validation. Implements Standard Schema; a few hundred bytes per used check, which suits edge workers (C-02).
- [arktype](https://www.npmjs.com/package/arktype) (MIT): validation from TypeScript-like type syntax, compiled at definition time. Implements Standard Schema; fast validators without a build step.

---
<!-- file: web/content/docs/v4/schema/canonical-codecs.mdx.md -->

# Canonical Codecs → better-effect

`jsonText` on this page is the shared JSON-text codec: `z.codec(z.string(), z.json(), { decode: (s, ctx) => { try { return JSON.parse(s) } catch { ctx.issues.push({ code: "invalid_format", format: "json", input: s }); return z.NEVER } }, encode: (v) => JSON.stringify(v) })`, kept in `domain/schemas.ts`. Bad JSON becomes a `ParseError` issue, never a throw (S-schema-09, DL-104).

Upstream page: content/docs/v4/schema/canonical-codecs.mdx

What it teaches:
- From one schema, derive a codec to JSON-compatible data, to a tree of strings (query strings, forms, config), or to a plain structural representation for optics
- Derivation builds a codec; you still run it with the usual encode and decode functions
- Built-in types have default representations; an explicit encoding already in the schema is respected
- Opaque declarations need an annotation naming their representation, with a lookup order per format
- JSON Schema generation describes the encoded side of the derived JSON codec

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Wire formats (upstream: canonical codecs: toCodecJson, toCodecStringTree, toCodecIso)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Wire formats (upstream: canonical codecs: toCodecJson, toCodecStringTree, toCodecIso)". Reason: No derivation in better-effect: the wire schema is declared with the validator (codecs where two directions are needed); string-typed inputs use coercing schemas; optics are not provided.

## better-effect page outline

- Declare the wire shape: codecs for Date, URL, bigint
- Decode from JSON: `decode(Event)(JSON.parse(text))`
- Encode: validator `z.encode` today (Q-C08-11)
- Query strings and forms: `Object.fromEntries(new URLSearchParams(qs))` + `z.coerce.*`
- Class instances: `{ ...person }` out, `new Person(fields)` in
- JSON Schema describes the input side: `toJsonSchema(Event, { io: "input" })`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const IsoDate = { schema: z.pipe(z.iso.datetime(), z.transform((s) => new Date(s))), encode: (d) => d.toISOString() };
const Href = { schema: z.pipe(z.url(), z.transform((s) => new URL(s))), encode: (u) => u.href };
const Event = z.object({ createdAt: IsoDate, links: z.array(Href) });

const event = await use(decode(Event)(JSON.parse(body)));       // Date and URL objects
const wire = Event.encode(event);                            // strings again

// query string → typed search
const Search = z.object({ page: z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()), exact: z.pipe(z.enum(['true', 'false', '1', '0', 'yes', 'no', 'on', 'off']), z.transform((s) => ['true', '1', 'yes', 'on'].includes(s))), tags: z.array(z.string()) });
const params = new URLSearchParams(location.search);
const search = await use(decode(Search)({ page: params.get("page"), exact: params.get("exact"), tags: params.getAll("tags") }));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.toCodecJson` | standard | write the wire schema with codecs: `{ schema: z.pipe(z.iso.datetime(), z.transform((s) => new Date(s))), encode: (d) => d.toISOString() }` | no derivation; the JSON shape is what you declare |
| `Schema.Json` | platform | `type Json = string \| number \| boolean \| null \| Json[] \| { [k: string]: Json }`; schema: `jsonText` |  |
| `Schema.toCodecStringTree / Schema.StringTree` | standard | `z.object({ page: z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), exact: z.pipe(z.enum(['true', 'false', '1', '0', 'yes', 'no', 'on', 'off']), z.transform((s) => ['true', '1', 'yes', 'on'].includes(s))), tags: z.array(z.string()) })` fed from `URLSearchParams` / `FormData` | coercing schemas instead of a derived string codec |
| `Schema.toCodecIso / Schema.toIso` | not-needed | `{ ...person }` to get plain fields, `new Person(fields)` to go back; updates: `{ ...p, age: 37 }` | no optics module |
| `toCodecJson / toCodecStringTree / toCodecIso / toCodec annotations` | standard | `{ schema: z.pipe(z.tuple([z.number(), z.number()]), z.transform(([x, y]) => new Point(x, y))), encode: (p) => [p.x, p.y] as const }` | the representation is declared where the type is |
| `Schema.link` | standard | `{ schema: z.pipe(z.string(), z.transform((name) => new File([], name))), encode: (f) => f.name }` | the validator pairs a representation with a type |
| `SchemaTransformation.transform` | standard | `{ schema: z.pipe(from, z.transform((a) =>)), encode: (b) => … }`; one way: `z.transform((a) =>)` |  |
| `Schema.URL` | standard | `{ schema: z.pipe(z.url(), z.transform((s) => new URL(s))), encode: (u) => u.href }` |  |
| `Schema.Date` | standard | `z.date()` | rejects invalid dates |
| `Schema.Class` | standard | `const Person = z.object({ … }); type Person = z.output<typeof Person>;` plus plain functions over `Person` | a schema-backed class is two declarations, not one base-class factory (C-07) |
| `Schema.instanceOf` | standard | `z.instanceof(MyData)` |  |
| `Schema.toJsonSchemaDocument` | standard | `toJsonSchema(Person)` (valibot: `toJsonSchema(Person)` from `@valibot/to-json-schema`) | the validator emits JSON Schema; `@better-effect/schema` only consumes Standard Schema |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.Array` | standard | `z.array(z.number())` | add `.readonly()` for a readonly output type |
| `Schema.Int` | standard | `z.int()` |  |
| `Schema.Boolean` | standard | `z.boolean()` |  |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.Number` | standard | `z.number()` |  |
| `Schema.Finite` | standard | `z.number()` | `z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too |
| `Schema.Tuple` | standard | `z.tuple([z.string(), z.number()])` |  |
| `Schema.encodeSync` | open | `PersonCodec.encode(value)` (validator-native today) | Q-C08-11: does `@better-effect/schema` offer an encode direction? |
| `Schema.decodeUnknownSync` | standard | `const user = z.parse(User, input)` | aligned to API ledger packages/effect/Schema#decodeUnknownSync (R-B) |

## You already have this

Three derived encodings per schema (JSON, string tree, iso). Deriving the wire format from the domain type is how wire formats change by accident.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Schema.Json` → `type Json = string | number | boolean | null | Json[] | { [k: string]: Json }`; schema: `jsonText`

Open standards:

- `Schema.toCodecJson` → write the wire schema with codecs: `{ schema: z.pipe(z.iso.datetime(), z.transform((s) => new Date(s))), encode: (d) => d.toISOString() }` (no derivation; the JSON shape is what you declare)
- `Schema.toCodecStringTree / Schema.StringTree` → `z.object({ page: z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), exact: z.pipe(z.enum(['true', 'false', '1', '0', 'yes', 'no', 'on', 'off']), z.transform((s) => ['true', '1', 'yes', 'on'].includes(s))), tags: z.array(z.string()) })` fed from `URLSearchParams` / `FormData` (coercing schemas instead of a derived string codec)
- `toCodecJson / toCodecStringTree / toCodecIso / toCodec annotations` → `{ schema: z.pipe(z.tuple([z.number(), z.number()]), z.transform(([x, y]) => new Point(x, y))), encode: (p) => [p.x, p.y] as const }` (the representation is declared where the type is)
- `Schema.link` → `{ schema: z.pipe(z.string(), z.transform((name) => new File([], name))), encode: (f) => f.name }` (the validator pairs a representation with a type)
- `SchemaTransformation.transform` → `{ schema: z.pipe(from, z.transform((a) =>)), encode: (b) => … }`; one way: `z.transform((a) =>)`
- `Schema.URL` → `{ schema: z.pipe(z.url(), z.transform((s) => new URL(s))), encode: (u) => u.href }`
- `Schema.Date` → `z.date()` (rejects invalid dates)
- `Schema.Class` → `const Person = z.object({ … }); type Person = z.output<typeof Person>;` plus plain functions over `Person` (a schema-backed class is two declarations, not one base-class factory (C-07))
- `Schema.instanceOf` → `z.instanceof(MyData)`
- `Schema.toJsonSchemaDocument` → `toJsonSchema(Person)` (valibot: `toJsonSchema(Person)` from `@valibot/to-json-schema`) (the validator emits JSON Schema; `@better-effect/schema` only consumes Standard Schema)
- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.Array` → `z.array(z.number())` (add `.readonly()` for a readonly output type)
- `Schema.Int` → `z.int()`
- `Schema.Boolean` → `z.boolean()`
- `Schema.String` → `z.string()`
- `Schema.Number` → `z.number()`
- `Schema.Finite` → `z.number()` (`z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too)
- `Schema.Tuple` → `z.tuple([z.string(), z.number()])`

Gone by design:

- `Schema.toCodecIso / Schema.toIso` → `{ ...person }` to get plain fields, `new Person(fields)` to go back; updates: `{ ...p, age: 37 }` (no optics module)


## Use these instead

Automatic wire formats, for teams who like discovering their API contract in a diff of generated JSON.

- Nothing to install: `JSON.stringify` / `JSON.parse`, `URLSearchParams`, `structuredClone`
- [zod](https://www.npmjs.com/package/zod) (MIT): schema validation with static types, codecs, JSON Schema output. Implements Standard Schema, so `decode(schema)(input)` accepts it unchanged; plain values in, plain values out.
- [superjson](https://www.npmjs.com/package/superjson) (MIT): JSON with Date, Map, Set, BigInt, URL preserved. When both ends are yours and you want rich types over JSON without writing codecs.
- [devalue](https://www.npmjs.com/package/devalue) (MIT): serialise rich and cyclic values safely. Small and safe for embedding server data in HTML.

## Notes and gaps

- OPEN: Q-C08-11 (reused): the encode half of every example on this page is validator-native today.

---
<!-- file: web/content/docs/v4/schema/classes.mdx.md -->

# Schema Class APIs → better-effect

Upstream page: content/docs/v4/schema/classes.mdx

What it teaches:
- Defining a class and its schema in one declaration; the class is usable wherever a schema is
- Constructors validate their input (with an opt-out); decoding yields instances, encoding yields plain objects
- Instances compare structurally; classes may add getters and methods
- Class-level filters, annotations, exposed fields
- Recursive classes and the explicit encoded types they need
- NamedError class and tagged error variants; extending a class with more fields

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Schema-backed classes (upstream: Schema.Class, TaggedClass, TaggedError, extend)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Schema-backed classes (upstream: Schema.Class, TaggedClass, TaggedError, extend)". Reason: Class-expression patterns are excluded by C-07 (JSR fast types). A domain type is a schema plus an inferred type plus plain functions; tagged errors are `NamedError` from core.

## better-effect page outline

- Schema + inferred type under one name: `const Person = z.object({ … }); type Person = z.output<typeof Person>`
- Behaviour as functions: `const upperName = (p: Person) => p.name.toUpperCase()`
- If you want instances: a small class whose constructor parses; decode with `z.transform((fields) => new Person(fields))`
- NamedError errors: `class HttpError extends NamedError("HttpError")<{ status: number }> {}`
- Extending: `Person.extend({ age: z.number() })`
- Recursion: getters
- Equality: compare ids or `isDeepStrictEqual`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const Person = z.object({ id: z.number(), name: z.string().check(z.minLength(1)) });
type Person = z.output<typeof Person>;
const upperName = (p: Person) => p.name.toUpperCase();

const john = z.parse(Person, { id: 1, name: "John" });            // validated construction
const PersonWithAge = Person.extend({ age: z.number() });
const isAdult = (p: z.output<typeof PersonWithAge>) => p.age >= 18;

class HttpError extends NamedError("HttpError")<{ status: number }> {}
new HttpError({ status: 404 }).name;                           // "HttpError"

// instances, if you want them
class PersonModel {
  readonly id: number; readonly name: string;
  constructor(input: unknown) { const p = z.parse(Person, input); this.id = p.id; this.name = p.name; }
  greet() { return "Hello, my name is " + this.name + "."; }
}
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.Class` | standard | `const Person = z.object({ … }); type Person = z.output<typeof Person>;` plus plain functions over `Person` | a schema-backed class is two declarations, not one base-class factory (C-07) |
| `new Person(fields) / Person.make (validated construction)` | standard | `z.parse(Person, { id: 1, name: "John" })`; in an op: `await use(decode(Person)(fields))` |  |
| `{ disableChecks: true }` | platform | `const john = { id: 1, name: "" } satisfies Person` | skipping validation is not calling the validator |
| `Class schemas as transformations (object ↔ instance)` | standard | `Person.transform((fields) => new PersonModel(fields))` | only if you want instances |
| `Custom getters and methods` | platform | `const upperName = (p: Person) => p.name.toUpperCase()` |  |
| `Person.fields / Person.identifier / annotations argument` | standard | `Person.shape`; `Person.meta({ id: "Person", title: "Person model" })` |  |
| `Schema.TaggedClass` | standard | `z.object({ name: z.prefault(z.literal("TaggedPerson"), "TaggedPerson"), name: z.string() })` |  |
| `Schema.TaggedError` | open | `class HttpError extends NamedError("HttpError")<{ status: number }> {}` | plain class, `name` literal, native `stack`; fields are not validated at construction |
| `Person.extend` | standard | `Person.extend({ age: z.number() })` |  |
| `Equal.equals` | not-needed | `a === b`; by value: `a.key === b.key`; deep: `isDeepStrictEqual(a, b)` from `node:util` or `isEqual(a, b)` from a utility library | parsed objects are plain data; aligned to API ledger packages/effect/Equal#equals (R-B) |
| `Schema.suspend` | standard | `z.object({ name: z.string(), subcategories: z.array(z.lazy((): z.ZodMiniType => Category)) })` | recursion goes through `z.lazy` with an explicit type annotation |
| `Schema.Codec` | standard | `StandardSchemaV1<Input, Output>` from `@standard-schema/spec` | two type parameters, no service parameters |
| `Schema.makeFilter` | standard | `z.refine((s) => s.length >= 10, "a string at least 10 characters long")` |  |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.Finite` | standard | `z.number()` | `z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too |
| `Schema.NonEmptyString` | standard | `z.string().check(z.minLength(1))` |  |
| `Schema.FiniteFromString` | standard | `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` | two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }` |
| `Schema.Array` | standard | `z.array(z.number())` | add `.readonly()` for a readonly output type |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.Literal` | standard | `z.literal("a")` |  |
| `Schema.Union` | standard | `z.union([z.string(), z.number()])` |  |
| `Schema.Literals` | standard | `z.enum(["a", "b", "c"])` |  |
| `Schema.decodeUnknownSync` | standard | `const user = z.parse(User, input)` | aligned to API ledger packages/effect/Schema#decodeUnknownSync (R-B) |
| `Schema.encodeUnknownSync` | open | `PersonCodec.encode(value)` (validator-native today) | Q-C08-11 |

## You already have this

`class Person extends Schema.Class<Person>("Person")({ … }) {}`: the class name three times, once as a string. C-07 exists because of this line.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `{ disableChecks: true }` → `const john = { id: 1, name: "" } satisfies Person` (skipping validation is not calling the validator)
- `Custom getters and methods` → `const upperName = (p: Person) => p.name.toUpperCase()`
- `Equal.equals` → `a.id === b.id`; deep: `isDeepStrictEqual(john1, john2)` from `node:util` (parsed objects are plain data)

Open standards:

- `Schema.Class` → `const Person = z.object({ … }); type Person = z.output<typeof Person>;` plus plain functions over `Person` (a schema-backed class is two declarations, not one base-class factory (C-07))
- `new Person(fields) / Person.make (validated construction)` → `z.parse(Person, { id: 1, name: "John" })`; in an op: `await use(decode(Person)(fields))`
- `Class schemas as transformations (object ↔ instance)` → `Person.transform((fields) => new PersonModel(fields))` (only if you want instances)
- `Person.fields / Person.identifier / annotations argument` → `Person.shape`; `Person.meta({ id: "Person", title: "Person model" })`
- `Schema.TaggedClass` → `z.object({ name: z.prefault(z.literal("TaggedPerson"), "TaggedPerson"), name: z.string() })`
- `Person.extend` → `Person.extend({ age: z.number() })`
- `Schema.suspend` → `z.object({ name: z.string(), subcategories: z.array(z.lazy((): z.ZodMiniType => Category)) })` (recursion goes through `z.lazy` with an explicit type annotation)
- `Schema.Codec` → `StandardSchemaV1<Input, Output>` from `@standard-schema/spec` (two type parameters, no service parameters)
- `Schema.makeFilter` → `z.refine((s) => s.length >= 10, "a string at least 10 characters long")`
- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.Finite` → `z.number()` (`z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too)
- `Schema.NonEmptyString` → `z.string().check(z.minLength(1))`
- `Schema.FiniteFromString` → `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` (two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }`)
- `Schema.Array` → `z.array(z.number())` (add `.readonly()` for a readonly output type)
- `Schema.String` → `z.string()`
- `Schema.Literal` → `z.literal("a")`
- `Schema.Union` → `z.union([z.string(), z.number()])`
- `Schema.Literals` → `z.enum(["a", "b", "c"])`


## Use these instead

A base-class factory so data can have methods. Functions that take the data also work, and they tree-shake.

- [zod](https://www.npmjs.com/package/zod) (MIT): schema validation with static types, codecs, JSON Schema output. Implements Standard Schema, so `decode(schema)(input)` accepts it unchanged; plain values in, plain values out.
- [valibot](https://www.npmjs.com/package/valibot) (MIT): modular, tree-shakeable schema validation. Implements Standard Schema; small per-check footprint for edge workers (C-02).

## Notes and gaps

- OPEN: `Schema.TaggedError` validates error fields on construction and makes errors serialisable through the same schema. `NamedError` in core does neither. Is a schema-described error (for errors that cross a process boundary, for example RPC) in scope for `@better-effect/schema`, or do recipes serialise `{ name, ...fields }` themselves?

---
<!-- file: web/content/docs/v4/schema/compilers.mdx.md -->

# Schema Compilers → better-effect

Upstream page: content/docs/v4/schema/compilers.mdx

What it teaches:
- Schemas are normally interpreted; experimental compilers generate JavaScript for supported parts and install it without changing the calling code
- A synchronous fast path runs first and falls back to the detailed parser on failure, so checks may run twice
- JIT generates at first use and needs dynamic function construction; AOT generates a module at build time for environments that forbid it
- Enabling globally, per schema, and per direction; how the generated module is loaded and when it must be regenerated
- What gets specialised, what stays interpreted, and the determinism the fast path assumes

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Validation performance (upstream: Schema JIT and AOT compilers)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Validation performance (upstream: Schema JIT and AOT compilers)". Reason: Not needed: `@better-effect/schema` interprets nothing. Validation speed is a property of the validator you choose; better-effect adds one `await` and a `Result`.

## better-effect page outline

- Where time goes: the validator; measure it with your schemas (ST-23)
- JIT-style validators and CSP: environments that block `new Function` (Workers) need an interpreter-mode or ahead-of-time validator
- zod: `z.config({ jitless: true })` where eval is blocked
- Ahead-of-time: Ajv standalone code generation
- better-effect has no registry, no startup ordering, no generated module to keep in sync (C-09: no build step)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `SchemaJITCompiler.enable (and the side-effect import)` | not-needed | `import { type } from "arktype"`: validators that compile do so on definition; zod: nothing to enable | no compiler switch |
| `SchemaAOTCompilerBuild.build` | not-needed | `writeFileSync("validate.js", standaloneCode(ajv, ajv.compile(schema)))` with `standaloneCode` from `ajv/dist/standalone`, when build-time validators are required | validator tooling, not better-effect |
| `SchemaAOTCompiler.compile / install` | not-needed | `import validate from "./validate.js"` and wrap it: `{ "~standard": { version: 1, vendor: "ajv", validate: (v) => (validate(v) ? { value: v } : { issues: validate.errors.map((e) => ({ message: e.message ?? "invalid" })) }) } }` |  |
| `SchemaCompiler.set / parser registry` | not-needed | `decode(schema)(input)`: nothing is registered |  |
| `SchemaAST.toType / SchemaAST.flip` | not-needed | `Quantity` and `QuantityWire`: the two halves are named schemas | see input and output halves |
| `JIT fallback under CSP` | standard | `z.config({ jitless: true })` | zod switches off its own codegen where `new Function` is blocked |
| `NodeFileSystem.layer / NodePath.layer` | platform | `import { writeFile } from "node:fs/promises"`; `import path from "node:path"` | P02 platform mapping; only the upstream build script needs them |
| `Schema.is` | standard | `z.safeParse(Person, x).success` |  |
| `Schema.make` | not-needed | `z.string()` (use the validator constructors) | aligned to API ledger packages/effect/Schema#make (R-B) |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.Number` | standard | `z.number()` |  |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.FiniteFromString` | standard | `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` | two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }` |
| `Schema.suspend` | standard | `z.object({ name: z.string(), subcategories: z.array(z.lazy((): z.ZodMiniType => Category)) })` | recursion goes through `z.lazy` with an explicit type annotation |
| `Schema.decodeUnknownSync` | standard | `const user = z.parse(User, input)` | aligned to API ledger packages/effect/Schema#decodeUnknownSync (R-B) |
| `Schema.encodeUnknownSync` | open | `PersonCodec.encode(value)` (validator-native today) | Q-C08-11 |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |

## You already have this

An experimental JIT and AOT compiler for a schema interpreter, with a registry, a replay contract and a build step. Or: pick a validator that is already fast.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `NodeFileSystem.layer / NodePath.layer` → `import { writeFile } from "node:fs/promises"`; `import path from "node:path"` (P02 platform mapping; only the upstream build script needs them)

Open standards:

- `JIT fallback under CSP` → `z.config({ jitless: true })` (zod switches off its own codegen where `new Function` is blocked)
- `Schema.is` → `z.safeParse(Person, x).success`
- `Schema.make` → `z.parse(Person, value)`
- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.Number` → `z.number()`
- `Schema.String` → `z.string()`
- `Schema.FiniteFromString` → `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` (two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }`)
- `Schema.suspend` → `z.object({ name: z.string(), subcategories: z.array(z.lazy((): z.ZodMiniType => Category)) })` (recursion goes through `z.lazy` with an explicit type annotation)

Gone by design:

- `SchemaJITCompiler.enable (and the side-effect import)` → `import { type } from "arktype"`: validators that compile do so on definition; zod: nothing to enable (no compiler switch)
- `SchemaAOTCompilerBuild.build` → `writeFileSync("validate.js", standaloneCode(ajv, ajv.compile(schema)))` with `standaloneCode` from `ajv/dist/standalone`, when build-time validators are required (validator tooling, not better-effect)
- `SchemaAOTCompiler.compile / install` → `import validate from "./validate.js"` and wrap it: `{ "~standard": { version: 1, vendor: "ajv", validate: (v) => (validate(v) ? { value: v } : { issues: validate.errors.map((e) => ({ message: e.message ?? "invalid" })) }) } }`
- `SchemaCompiler.set / parser registry` → `decode(schema)(input)`: nothing is registered
- `SchemaAST.toType / SchemaAST.flip` → `Quantity` and `QuantityWire`: the two halves are named schemas (see input and output halves)


## Use these instead

A compiler to make the interpreter fast enough. Choosing among validators that compile themselves is a smaller project.

- [arktype](https://www.npmjs.com/package/arktype) (MIT): validation from TypeScript-like type syntax, compiled at definition time. Implements Standard Schema; fast validators without a build step.
- [ajv](https://www.npmjs.com/package/ajv) (MIT): JSON Schema validator that compiles schemas to functions, with a standalone build-time mode. For CSP-restricted or cold-start-sensitive targets: generate validation code at build time, wrap it as a Standard Schema in a few lines.
- [valibot](https://www.npmjs.com/package/valibot) (MIT): modular, tree-shakeable schema validation. Implements Standard Schema; small per-check footprint for edge workers (C-02).

---
<!-- file: web/content/docs/v4/schema/default-constructors.mdx.md -->

# Schema Default Constructors → better-effect

Upstream page: content/docs/v4/schema/default-constructors.mdx

What it teaches:
- Every schema has constructors for values of its decoded type that apply defaults and decoded-side checks
- A throwing form, an Option form and an effect form; an opt-out of checks for trusted input
- Works for structs, records, filtered and branded schemas (branded constructors return the branded type)
- Constructor defaults make fields optional at construction; they are lazy, nest, and travel with the field into other schemas and classes

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Constructing validated values (upstream: default constructors: make, makeOption, makeEffect, withConstructorDefault)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Constructing validated values (upstream: default constructors: make, makeOption, makeEffect, withConstructorDefault)". Reason: Constructing a validated value is parsing a literal: validator `parse` outside ops, `decode` inside; defaults are validator `.default`.

## better-effect page outline

- Throwing: `z.parse(Person, { name: "John" })`
- Typed failure: `decode(Person)(value)`
- Optional result: `z.safeParse(Person, v).data`
- Trusted input: skip the call (`satisfies Person`)
- Defaults: `z.prefault(S, 0)`, lazy `z.prefault(S, () => Date.now())`; nested: `.prefault({})` on the outer object
- Branded: `z.parse(UserId, "123")` returns the branded type

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const Person = z.object({
  name: z.string().check(z.minLength(1)),
  age: z.prefault(z.number(), 0),
  timestamp: z.prefault(z.number(), () => Date.now()),      // evaluated per parse
});
z.parse(Person, { name: "John" });                          // { name: "John", age: 0, timestamp: … }

const Config = z.object({
  web: z.object({ application_url: z.prefault(z.string(), "http://localhost"), application_port: z.number() })
    .prefault({ application_port: 3000 }),                // default is parsed, so inner defaults apply
});
Config.parse({});                                        // { web: { application_url: "http://localhost", application_port: 3000 } }

const MyNumber = z.number().check(z.gte(1), z.lte(10)).brand<"MyNumber">();
const n = z.safeParse(MyNumber, 20).data;                   // undefined
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `schema.make / Schema.Class constructor` | standard | `z.parse(Person, { name: "John" })` | throws the validator error |
| `schema.makeOption` | standard | `z.safeParse(Person, value).data` → `Person \| undefined` |  |
| `schema.makeEffect` | package | `decode(Person)(value)` → `Op<Person, ParseError>` |  |
| `{ disableChecks: true }` | platform | `const p = { name: "" } satisfies z.input<typeof Person>` | not validating is not calling |
| `Schema.withConstructorDefault` | standard | `z.prefault(z.number(), 0)`; lazy: `z.prefault(S, () => Date.now())` |  |
| `Nested constructor defaults` | standard | `z.prefault(z.object({ … }), { application_port: 3000 })` | `.prefault` parses the default so inner defaults apply |
| `Config.make (the page example value)` | standard | `Config.parse({})` | a local schema named Config, not the Config module |
| `Schema.FiniteFromString` | standard | `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` | two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }` |
| `Schema.isBetween` | standard | `.min(1).max(10)` (`.gte(1).lte(10)`) |  |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.NonEmptyString` | standard | `z.string().check(z.minLength(1))` |  |
| `Schema.Record` | standard | `z.record(z.string(), z.number())` |  |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.Finite` | standard | `z.number()` | `z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too |
| `Schema.check` | standard | chained validator methods: `z.string().check(z.minLength(1), z.maxLength(2))` |  |
| `Schema.brand` | standard | `z.string().brand<"UserId">()` | see "Branded values" (P01) |
| `Schema.Class` | standard | `const Person = z.object({ … }); type Person = z.output<typeof Person>;` plus plain functions over `Person` | a schema-backed class is two declarations, not one base-class factory (C-07) |
| `Option.some` | platform | `x` (the value itself) | `T \| undefined` replaces Option |
| `Option.none` | platform | `undefined` |  |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.sync` | platform | the statement itself, inside the body | the body is already deferred; wrapping a statement in a thunk adds nothing; aligned to API ledger packages/effect/Effect#sync (R-B) |

## You already have this

`make`, `makeOption`, `makeEffect`: three constructors per schema. `parse` was taken.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `{ disableChecks: true }` → `const p = { name: "" } satisfies z.input<typeof Person>` (not validating is not calling)
- `Option.some` → `x` (the value itself) (`T | undefined` replaces Option)
- `Option.none` → `undefined`

Open standards:

- `schema.make / Schema.Class constructor` → `z.parse(Person, { name: "John" })` (throws the validator error)
- `schema.makeOption` → `z.safeParse(Person, value).data` → `Person | undefined`
- `Schema.withConstructorDefault` → `z.prefault(z.number(), 0)`; lazy: `z.prefault(S, () => Date.now())`
- `Nested constructor defaults` → `z.prefault(z.object({ … }), { application_port: 3000 })` (`.prefault` parses the default so inner defaults apply)
- `Config.make (the page example value)` → `Config.parse({})` (a local schema named Config, not the Config module)
- `Schema.FiniteFromString` → `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` (two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }`)
- `Schema.isBetween` → `.min(1).max(10)` (`.gte(1).lte(10)`)
- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.NonEmptyString` → `z.string().check(z.minLength(1))`
- `Schema.Record` → `z.record(z.string(), z.number())`
- `Schema.String` → `z.string()`
- `Schema.Finite` → `z.number()` (`z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too)
- `Schema.check` → chained validator methods: `z.string().check(z.minLength(1), z.maxLength(2))`
- `Schema.brand` → `z.string().brand<"UserId">()` (see "Branded values" (P01))
- `Schema.Class` → `const Person = z.object({ … }); type Person = z.output<typeof Person>;` plus plain functions over `Person` (a schema-backed class is two declarations, not one base-class factory (C-07))

Gone by design:

- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `Effect.sync` → `console.log(message)`: a statement in the op body (the body is already deferred; wrapping a statement in a thunk adds nothing)


## Use these instead

A constructor that validates its argument. So, a parser.

- [zod](https://www.npmjs.com/package/zod) (MIT): schema validation with static types, codecs, JSON Schema output. Implements Standard Schema, so `decode(schema)(input)` accepts it unchanged; plain values in, plain values out.
- [valibot](https://www.npmjs.com/package/valibot) (MIT): modular, tree-shakeable schema validation. Implements Standard Schema; small per-check footprint for edge workers (C-02).

---
<!-- file: web/content/docs/v4/schema/effect-data-types.mdx.md -->

# Schemas for Effect Data Types → better-effect

Upstream page: content/docs/v4/schema/effect-data-types.mdx

What it teaches:
- Schemas exist for the library runtime types; they expect the runtime value on both sides and transform the contents
- JSON forms come from the canonical JSON codec (tagged objects for Option, Result, Exit, Duration; arrays for sets and maps)
- Helpers convert nullable or optional inputs into Option
- Configuration can be read and decoded through a schema
- Redacted values can be decoded from raw values and barred from JSON encoding

Page disposition: platform-note: better-effect page "Plain data: use the platform", section "Wire formats for plain types (upstream: Schema.Option, Result, Exit, HashSet, HashMap, Duration, Redacted, Config.schema)"

Target: better-effect page "Plain data: use the platform", section "Wire formats for plain types (upstream: Schema.Option, Result, Exit, HashSet, HashMap, Duration, Redacted, Config.schema)". Reason: better-effect has none of these runtime types except `Result`: optional values are `T | undefined`, sets and maps are native, durations are milliseconds; config goes through `@better-effect/config`.

## better-effect page outline

- Optional and nullable fields: `z.optional(S)`, `.nullable()`, `.nullish()`
- `Result` on the wire: `z.discriminatedUnion("ok", [ … ])` over `{ ok: true, value } | { ok: false, error }`
- No Exit on the wire: send the `Result`; defects are not data
- Sets and maps: `z.set`, `z.map`; from JSON arrays with a transform
- Durations: milliseconds as `z.number()`, or ISO strings via `Temporal.Duration`
- Secrets: `@better-effect/config` `redacted` (P02 proposal)
- Config: `config(schema, source)` from `@better-effect/config`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const ResultOf = <A extends z.ZodType, E extends z.ZodType>(value: A, error: E) =>
  z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), value }),
    z.object({ ok: z.literal(false), error }),
  ]);

const Tags = z.pipe(z.array(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())), z.transform((xs) => new Set(xs)));        // ["1", "2"] → Set {1, 2}
const Scores = z.pipe(z.array(z.tuple([z.string(), z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())])), z.transform((es) => new Map(es)));

const DatabaseConfig = z.object({ host: z.string(), port: z.number() });
const db = await use(config(DatabaseConfig, { database: { host: "localhost", port: 5432 } }.database));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.Option` | not-needed | `z.optional(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()))` → `number \| undefined` | `T \| undefined` replaces Option (P01) |
| `Schema.OptionFromOptionalKey / OptionFromNullishOr (and OptionFromUndefinedOr, OptionFromNullOr, OptionFromOptional, OptionFromOptionalNullOr)` | not-needed | `z.optional(z.string())`, `z.pipe(z.nullable(z.string()), z.transform((v) => v ?? undefined))`, `z.pipe(z.nullish(z.string()), z.transform((v) => v ?? undefined))` |  |
| `Option.some` | platform | `x` (the value itself) | `T \| undefined` replaces Option |
| `Option.none` | platform | `undefined` |  |
| `Schema.Result` | not-needed | `z.discriminatedUnion("ok", [z.object({ ok: z.literal(true), value: V }), z.object({ ok: z.literal(false), error: E })])` | better-effect `Result` is already plain JSON; disposition aligned to API ledger (R-B) |
| `Result.succeed` | core | `ok(value)` |  |
| `Result.fail` | core | `err(error)` |  |
| `Schema.Exit / Schema.Defect` | not-needed | `JSON.stringify(await run(op, deps))`: send the `Result`; log defects with `error.stack` | no Exit, no Cause; defects are not wire data |
| `Exit.succeed` | core | `ok(value)` | `Result` replaces Exit for typed outcomes |
| `Exit.fail` | core | `err(error)` |  |
| `Schema.ReadonlySet / Schema.HashSet` | standard | `z.set(z.number())`; from JSON: `z.pipe(z.array(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())), z.transform((xs) => new Set(xs)))` | native `Set` |
| `Schema.ReadonlyMap / Schema.HashMap` | standard | `z.map(z.string(), z.number())`; from JSON entries: `z.pipe(z.array(z.tuple([z.string(), z.number()])), z.transform((es) => new Map(es)))` | native `Map` |
| `HashSet.fromIterable` | platform | `new Set(["1", "2"])` |  |
| `HashMap.make` | platform | `new Map([["a", 1]])` |  |
| `Schema.Duration / DurationFromMillis / DurationFromNanos` | platform | `z.number().check(z.gte(0))` (milliseconds) | Q-C08-06 |
| `Schema.DurationFromString` | platform | `z.pipe(z.string(), z.transform((s) => Temporal.Duration.from(s).total("milliseconds")))` for ISO strings such as `"PT2S"` | ISO 8601, not "2 seconds" |
| `Duration.seconds` | platform | `n * 1000` | milliseconds everywhere |
| `Duration.nanos` | platform | `2_000_000_000n` (a `bigint` of nanoseconds), or `ms * 1_000_000` |  |
| `Schema.Redacted / RedactedFromValue` | new-in-be | `z.pipe(z.string().check(z.trim()), z.transform((s) => redacted(s)))` with `redacted` from `@better-effect/config` | P02 proposal `redacted(value)` / `reveal(secret)`; reused |
| `Redacted.value / Redacted.make` | new-in-be | `reveal(secret)`, `redacted("password")` | same P02 proposal |
| `disallowJsonEncode` | new-in-be | `JSON.stringify({ secret })` gives `{"secret":"<redacted>"}`: the wrapper defines `toJSON` | part of the P02 proposal |
| `Config.schema` | package | `config(DatabaseConfig, source)` from `@better-effect/config` → `Op<Config, ConfigError>` | G2 |
| `ConfigProvider.fromUnknown` | platform | the object itself | P02 configuration page; aligned to API ledger packages/effect/ConfigProvider#fromUnknown (R-B) |
| `Schema.toCodecJson` | standard | write the wire schema with codecs: `{ schema: z.pipe(z.iso.datetime(), z.transform((s) => new Date(s))), encode: (d) => d.toISOString() }` | no derivation; the JSON shape is what you declare |
| `Schema.FiniteFromString` | standard | `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` | two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }` |
| `Schema.Trim` | standard | `z.string().check(z.trim())` |  |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.Finite` | standard | `z.number()` | `z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too |
| `Schema.decodeUnknownSync` | standard | `const user = z.parse(User, input)` | aligned to API ledger packages/effect/Schema#decodeUnknownSync (R-B) |
| `Schema.encodeSync` | open | `PersonCodec.encode(value)` (validator-native today) | Q-C08-11: does `@better-effect/schema` offer an encode direction? |
| `Effect.runSync` | not-needed | `const r = await run(op, deps)`; for pure code just call the function | every Op is async |

## You already have this

Schemas for Option, Exit, HashMap, Duration and Redacted: the cost of inventing data types is that each one then needs a wire format.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Option.some` → `x` (the value itself) (`T | undefined` replaces Option)
- `Option.none` → `undefined`
- `HashSet.fromIterable` → `new Set(["1", "2"])`
- `HashMap.make` → `new Map([["a", 1]])`
- `Schema.Duration / DurationFromMillis / DurationFromNanos` → `z.number().check(z.gte(0))` (milliseconds) (Q-C08-06)
- `Schema.DurationFromString` → `z.pipe(z.string(), z.transform((s) => Temporal.Duration.from(s).total("milliseconds")))` for ISO strings such as `"PT2S"` (ISO 8601, not "2 seconds")
- `Duration.seconds` → `n * 1000` (milliseconds everywhere)
- `Duration.nanos` → `2_000_000_000n` (a `bigint` of nanoseconds), or `ms * 1_000_000`

Open standards:

- `Schema.Result` → `z.discriminatedUnion("ok", [z.object({ ok: z.literal(true), value: V }), z.object({ ok: z.literal(false), error: E })])` (better-effect `Result` is already plain JSON)
- `Schema.ReadonlySet / Schema.HashSet` → `z.set(z.number())`; from JSON: `z.pipe(z.array(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())), z.transform((xs) => new Set(xs)))` (native `Set`)
- `Schema.ReadonlyMap / Schema.HashMap` → `z.map(z.string(), z.number())`; from JSON entries: `z.pipe(z.array(z.tuple([z.string(), z.number()])), z.transform((es) => new Map(es)))` (native `Map`)
- `Schema.toCodecJson` → write the wire schema with codecs: `{ schema: z.pipe(z.iso.datetime(), z.transform((s) => new Date(s))), encode: (d) => d.toISOString() }` (no derivation; the JSON shape is what you declare)
- `Schema.FiniteFromString` → `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` (two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }`)
- `Schema.Trim` → `z.string().check(z.trim())`
- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.String` → `z.string()`
- `Schema.Finite` → `z.number()` (`z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too)

Gone by design:

- `Schema.Option` → `z.optional(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()))` → `number | undefined` (`T | undefined` replaces Option (P01))
- `Schema.OptionFromOptionalKey / OptionFromNullishOr (and OptionFromUndefinedOr, OptionFromNullOr, OptionFromOptional, OptionFromOptionalNullOr)` → `z.optional(z.string())`, `z.pipe(z.nullable(z.string()), z.transform((v) => v ?? undefined))`, `z.pipe(z.nullish(z.string()), z.transform((v) => v ?? undefined))`
- `Schema.Exit / Schema.Defect` → `JSON.stringify(await run(op, deps))`: send the `Result`; log defects with `error.stack` (no Exit, no Cause; defects are not wire data)
- `Effect.runSync` → `const r = await run(op, deps)`; for pure code just call the function (every Op is async)


## Use these instead

Serialisers for types you no longer have.

- Nothing to install: `T | undefined`, `Set`, `Map`, `number` of milliseconds, `Temporal.Duration` where available
- [zod](https://www.npmjs.com/package/zod) (MIT): schema validation with static types, codecs, JSON Schema output. Implements Standard Schema, so `decode(schema)(input)` accepts it unchanged; plain values in, plain values out.
- [temporal-polyfill](https://www.npmjs.com/package/temporal-polyfill) (MIT): `Temporal` (including `Temporal.Duration.from("PT2S")`) for runtimes without it. ISO 8601 durations on the wire, standard objects in memory.
- [superjson](https://www.npmjs.com/package/superjson) (MIT): JSON that keeps Date, Map, Set, BigInt. When both ends are yours and you would rather not write codecs.

---
<!-- file: web/content/docs/v4/schema/equivalence.mdx.md -->

# Schema to Equivalence → better-effect

Upstream page: content/docs/v4/schema/equivalence.mdx

What it teaches:
- Deriving an equality function for values of a schema: structs field by field, arrays element by element
- Broad schemas fall back to deep structural equality
- Opaque declarations and specific schemas can supply or override their comparison

Page disposition: platform-note: better-effect page "Plain data: use the platform", section "Equality from a schema (upstream: Schema.toEquivalence, overrideToEquivalence)"

Target: better-effect page "Plain data: use the platform", section "Equality from a schema (upstream: Schema.toEquivalence, overrideToEquivalence)". Reason: No derivations (DL-03): values decoded by a validator are plain data, compared by key or with a deep-equal function.

## better-effect page outline

- Decoded values are plain: `isDeepStrictEqual(a, b)`
- Only some fields matter: `(a, b) => a.id === b.id`
- Unknown keys do not skew the comparison if the schema strips them (`z.object`)
- Class instances: compare their ids

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import { isDeepStrictEqual } from "node:util";

const a = z.parse(Person, { name: "John", age: 23, tags: ["admin"], extra: 1 });   // extra is stripped
const b = z.parse(Person, { name: "John", age: 23, tags: ["admin"] });
isDeepStrictEqual(a, b);                                   // true

const sameUser = (x: User, y: User) => x.id === y.id;
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.toEquivalence` | platform | `isDeepStrictEqual(a, b)` from `node:util` on decoded values | the schema already removed unknown keys |
| `Schema.overrideToEquivalence / toEquivalence annotation` | platform | `const sameUser = (a: User, b: User) => a.id === b.id` |  |
| `Equal.equals` | not-needed | `a === b`; by value: `a.key === b.key`; deep: `isDeepStrictEqual(a, b)` from `node:util` or `isEqual(a, b)` from a utility library | aligned to API ledger packages/effect/Equal#equals (R-B) |
| `Schema.Any / Unknown / ObjectKeyword` | standard | `z.any()`, `z.unknown()`, `z.custom<object>((v) => typeof v === "object" && v !== null)` |  |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.Finite` | standard | `z.number()` | `z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too |
| `Schema.Array` | standard | `z.array(z.number())` | add `.readonly()` for a readonly output type |
| `Schema.instanceOf` | standard | `z.instanceof(MyData)` |  |

## You already have this

An equality function derived from a schema, with annotations to override the derivation. Or write the comparison.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Schema.toEquivalence` → `isDeepStrictEqual(a, b)` from `node:util` on decoded values (the schema already removed unknown keys)
- `Schema.overrideToEquivalence / toEquivalence annotation` → `const sameUser = (a: User, b: User) => a.id === b.id`
- `Equal.equals` → `isDeepStrictEqual({ nested: [1, 2] }, { nested: [1, 2] })`

Open standards:

- `Schema.Any / Unknown / ObjectKeyword` → `z.any()`, `z.unknown()`, `z.custom<object>((v) => typeof v === "object" && v !== null)`
- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.String` → `z.string()`
- `Schema.Finite` → `z.number()` (`z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too)
- `Schema.Array` → `z.array(z.number())` (add `.readonly()` for a readonly output type)
- `Schema.instanceOf` → `z.instanceof(MyData)`


## Use these instead

`toEquivalence`: generating `a.id === b.id` from a description of `a`.

- Nothing to install: `===` on ids; `isDeepStrictEqual` from `node:util`
- [dequal](https://www.npmjs.com/package/dequal) (MIT): small deep-equality function. Runs where `node:util` does not (browsers, edge).
- [fast-deep-equal](https://www.npmjs.com/package/fast-deep-equal) (MIT): fast deep equality for JSON-like data. Decoded values are plain objects, which is its home ground.

---
<!-- file: web/content/docs/v4/schema/error-formatters.mdx.md -->

# Schema Error Formatters → better-effect

Upstream page: content/docs/v4/schema/error-formatters.mdx

What it teaches:
- A default formatter renders issues as a multi-line string with the path of each
- A second formatter renders a flat array of message + path objects (Standard Schema shape) for forms
- First error only by default; all errors on request
- Leaf messages can be customised with a hook
- A React Hook Form resolver exists

Page disposition: merge into better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "ParseError and issues (upstream: SchemaIssue formatters, makeFormatterDefault, makeFormatterStandardSchemaV1)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "ParseError and issues (upstream: SchemaIssue formatters, makeFormatterDefault, makeFormatterStandardSchemaV1)". Reason: `ParseError` carries Standard Schema issues as-is; only a one-line string rendering has a home in `@better-effect/schema`.

## better-effect page outline

- `ParseError.issues`: `ReadonlyArray<{ message: string; path?: ReadonlyArray<PropertyKey | { key: PropertyKey }> }>`
- `ParseError.message`: one line per issue, `path: message`
- First issue or all: validator option
- Custom wording: at the validator (`error` option), or `issues.map` at the edge
- Forms: pass the schema to `standardSchemaResolver`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import { getDotPath } from "@standard-schema/utils";

const r = await run(decode(Person)({}), {});
if (r.kind !== 'ok') {
  r.error.issues;                                          // [{ path: ["name"], message: "…" }, { path: ["age"], message: "…" }]
  const text = r.error.issues.map((i) => (getDotPath(i) ?? "(root)") + ": " + i.message).join("\n");
  const custom = r.error.issues.map((i) => ({ field: getDotPath(i), message: i.message.includes("required") ? "This field is required" : i.message }));
}
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `SchemaIssue.makeFormatterDefault` | platform | `issues.map((i) => (i.path?.length ? i.path.map((p) => (typeof p === "object" ? p.key : p)).join(".") + ": " : "") + i.message).join("\n")` | aligned to API ledger packages/effect/SchemaIssue#makeFormatterDefault (R-B) |
| `SchemaIssue.makeFormatterStandardSchemaV1` | not-needed | `error.issues` on the `ParseError`: already `{ message, path }[]` | the issues arrive in Standard Schema form |
| `SchemaIssue.defaultLeafHook / leafHook` | standard | `z.string((issue) => (issue.input === undefined ? "This field is required" : "Not a string"))` | wording is set where the schema is defined |
| `SchemaError.message` | package | `parseError.message`: issues joined as `path: message` lines | exact format: Q-RB-01 |
| `errors: "all"` | standard | valibot returns all issues by default; `{ abortEarly: true }` for the first only |  |
| `effectTsResolver (@hookform/resolvers)` | out-of-scope | `useForm({ resolver: standardSchemaResolver(Person) })` from `@hookform/resolvers/standard-schema` | validator-neutral resolver; recipe: airlocks/ (recipe name open; no row in recipes-plan §2) (Q-P3-18 open: disposition word) |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.Finite` | standard | `z.number()` | `z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too |
| `Schema.decodeUnknownResult` | standard | `const r = await User["~standard"].validate(input)` | aligned to API ledger packages/effect/Schema#decodeUnknownResult (R-B) |
| `Result.isFailure` | platform | `r.kind !== 'ok'` | aligned to API ledger packages/effect/Result#isFailure (R-B) |

## You already have this

A formatter that converts schema issues into Standard Schema issues. Ours arrive that way.

What the upstream page reaches for, and what you write instead:

Open standards:

- `SchemaIssue.makeFormatterDefault` → `z.prettifyError(issues)`, or `issues.map((i) => getDotPath(i) + ": " + i.message).join("\n")` with `@standard-schema/utils`
- `SchemaIssue.defaultLeafHook / leafHook` → `z.string((issue) => (issue.input === undefined ? "This field is required" : "Not a string"))` (wording is set where the schema is defined)
- `errors: "all"` → valibot returns all issues by default; `{ abortEarly: true }` for the first only
- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.String` → `z.string()`
- `Schema.Finite` → `z.number()` (`z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too)

Gone by design:

- `SchemaIssue.makeFormatterStandardSchemaV1` → `error.issues` on the `ParseError`: already `{ message, path }[]` (the issues arrive in Standard Schema form)


## Use these instead

Two formatters for one error. With flat issues, `map` and `join` are the formatter.

- [@standard-schema/utils](https://www.npmjs.com/package/@standard-schema/utils) (MIT): `getDotPath(issue)` and a `SchemaError` class. Validator-neutral path rendering for `ParseError.issues`.
- [@hookform/resolvers](https://www.npmjs.com/package/@hookform/resolvers) (MIT): form resolvers, including `standardSchemaResolver`. Feeds any Standard Schema validator into React Hook Form; no better-effect code in the form layer.
- [zod-validation-error](https://www.npmjs.com/package/zod-validation-error) (MIT): human-readable messages from zod errors. When the validator is zod and messages go to end users.

---
<!-- file: web/content/docs/v4/schema/error-messages.mdx.md -->

# Schema Error Messages → better-effect

Upstream page: content/docs/v4/schema/error-messages.mdx

What it teaches:
- Default messages say what was expected and where
- Identifiers and titles shorten messages for nested schemas
- Base-type failures and check failures are reported separately; transformation failures name the side that failed
- Custom messages per schema node, per check, per transformation step, per missing key
- In compound schemas each leaf keeps its own message

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Messages (upstream: message, messageMissingKey annotations)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Messages (upstream: message, messageMissingKey annotations)". Reason: Message text is produced by the validator; `@better-effect/schema` only carries it in `ParseError.issues`.

## better-effect page outline

- Per schema: `z.string("not a string")`
- Per check: `.min(1, { error: "required" })`
- Per step of a transform: push an issue with its own message
- Missing key: the `error` function sees `issue.input === undefined`
- Global defaults and i18n: `z.config(z.locales.en())` (Zod's built-in locales)
- Codes over prose: put a stable code in the message and translate at the edge

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const Text = z.string("error_invalid_outcome_type")
  .min(1, { error: "error_required_field" })
  .max(50, { error: "error_max_length_field" });

const Outcomes = z.object({
  outcomes: z.array(z.object({ id: z.string(), text: Text })).check(z.minLength(1, { error: "error_min_length_field" })),
});

const Person = z.object({
  name: z.string((issue) => (issue.input === undefined ? "Name is required" : "Name must be a string")),
});
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `message annotation` | standard | `z.string("not a string")`; on a check: `.max(2, { error: "my custom message" })` |  |
| `messageMissingKey annotation` | standard | `z.string((issue) => (issue.input === undefined ? "Name is required" : issue.message))` |  |
| `identifier / title in messages` | standard | `z.meta({ id: "Person" })` for tooling; messages name the path, not the schema |  |
| `Schema.annotateKey` | standard | `z.meta({ title: "Age" })` on the field schema |  |
| `Schema.isNonEmpty` | standard | `.min(1, { error: "required" })` |  |
| `Schema.isMinLength` | standard | `.min(3)` |  |
| `Schema.isMaxLength` | standard | `.max(20)` |  |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.Finite` | standard | `z.number()` | `z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too |
| `Schema.Int` | standard | `z.int()` |  |
| `Schema.Union` | standard | `z.union([z.string(), z.number()])` |  |
| `Schema.Array` | standard | `z.array(z.number())` | add `.readonly()` for a readonly output type |
| `Schema.Tuple` | standard | `z.tuple([z.string(), z.number()])` |  |
| `Schema.decodeTo` | standard | `z.transform(fn)` (one way), `z.pipe(S, next)` (chain), or `{ schema: z.pipe(from, z.transform(decode)), encode }` (two way) |  |
| `Schema.decodeUnknownSync` | standard | `const user = z.parse(User, input)` | aligned to API ledger packages/effect/Schema#decodeUnknownSync (R-B) |
| `SchemaGetter.transformEffect` | not-needed | `const n = await use(decode(Id)(input)); const row = await use(load(n));` | needs deps? decode first, then call an op; aligned to API ledger packages/effect/SchemaGetter#transformEffect (R-B) |
| `SchemaGetter.passthrough` | platform | `(x) => x` | aligned to API ledger packages/effect/SchemaGetter#passthrough (R-B) |
| `SchemaGetter.transform` | standard | `z.transform((value) =>)` |  |
| `SchemaIssue.InvalidValue` | standard | `ctx.issues.push({ code: "custom", message: "Unsupported color", input: ctx.value })` | surfaces as a Standard Schema issue |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |

## You already have this

Message annotations, with rules for which node of the AST a message attaches to. Validators take the message as an argument to the thing that fails.

What the upstream page reaches for, and what you write instead:

Open standards:

- `message annotation` → `z.string("not a string")`; on a check: `.max(2, { error: "my custom message" })`
- `messageMissingKey annotation` → `z.string((issue) => (issue.input === undefined ? "Name is required" : issue.message))`
- `identifier / title in messages` → `z.meta({ id: "Person" })` for tooling; messages name the path, not the schema
- `Schema.annotateKey` → `z.meta({ title: "Age" })` on the field schema
- `Schema.isNonEmpty` → `.min(1, { error: "required" })`
- `Schema.isMinLength` → `.min(3)`
- `Schema.isMaxLength` → `.max(20)`
- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.String` → `z.string()`
- `Schema.Finite` → `z.number()` (`z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too)
- `Schema.Int` → `z.int()`
- `Schema.Union` → `z.union([z.string(), z.number()])`
- `Schema.Array` → `z.array(z.number())` (add `.readonly()` for a readonly output type)
- `Schema.Tuple` → `z.tuple([z.string(), z.number()])`
- `Schema.decodeTo` → `z.transform(fn)` (one way), `z.pipe(S, next)` (chain), or `{ schema: z.pipe(from, z.transform(decode)), encode }` (two way)
- `SchemaGetter.transformEffect` → `z.transform(async (input, ctx) => { … ctx.issues.push({ code: "custom", message: "…", input }); return z.NEVER; })` with `z.safeParseAsync` (needs deps? decode first, then call an op)
- `SchemaGetter.transform` → `z.transform((value) =>)`
- `SchemaIssue.InvalidValue` → `ctx.issues.push({ code: "custom", message: "Unsupported color", input: ctx.value })` (surfaces as a Standard Schema issue)

Gone by design:

- `SchemaGetter.passthrough` → `encode: (x) => x` in `z.codec`, or nothing with a one-way `.transform`
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)


## Use these instead

An annotation system to answer "what should the error say".

- [zod](https://www.npmjs.com/package/zod) (MIT): schema validation with static types, codecs, JSON Schema output. Implements Standard Schema, so `decode(schema)(input)` accepts it unchanged; plain values in, plain values out.
- [valibot](https://www.npmjs.com/package/valibot) (MIT): modular, tree-shakeable schema validation. Implements Standard Schema; a few hundred bytes per used check, which suits edge workers (C-02).
- [zod-validation-error](https://www.npmjs.com/package/zod-validation-error) (MIT): readable messages from zod issues. Post-processing for user-facing text when the validator is zod.

---
<!-- file: web/content/docs/v4/schema/filters.mdx.md -->

# Schema: Filters → better-effect

Upstream page: content/docs/v4/schema/filters.mdx

What it teaches:
- A filter is a predicate attached to a schema; it adds a check without changing the type
- The predicate may return a boolean, a message, an issue, an issue with a path, or several
- Filters can carry annotations (identifier, JSON Schema fragment, description)
- Cross-field validation reports the issue on a chosen path; several issues at once for forms
- Built-in checks for strings, numbers, arrays, dates, bigints, big decimals and durations
- Effectful checks live in transformations, not filters

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Checks and refinements (upstream: Schema filters: makeFilter, check, is* filters)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Checks and refinements (upstream: Schema filters: makeFilter, check, is* filters)". Reason: Refinements are validator methods; `@better-effect/schema` passes their issues (message + path) through in `ParseError`.

## better-effect page outline

- Built-in checks: side-by-side table
- Custom check: `z.refine(predicate, { error })`
- Cross-field with a path: `z.refine(fn, { path: ["confirm_password"], error })`
- Several issues: `.superRefine((value, ctx) => { ctx.addIssue(…) })`
- Checks that need I/O or deps: run an op after `decode`, fail with your own tagged error or a `ParseError`
- Issues arrive as Standard Schema `{ message, path }`, ready for form libraries

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const Password = z.string().check(z.trim(), z.minLength(2));
const MyForm = z.object({ password: Password, confirm_password: Password, name: z.optional(z.string()), surname: z.optional(z.string()) })
  .superRefine((input, ctx) => {
    if (input.password !== input.confirm_password)
      ctx.addIssue({ code: "custom", path: ["confirm_password"], message: "Passwords do not match" });
    if (!input.name && !input.surname)
      ctx.addIssue({ code: "custom", path: ["surname"], message: "Surname must be present if name is not present" });
  });

const r = await run(decode(MyForm)({ password: "abc", confirm_password: "abd" }), {});
// r.error.issues: [{ path: ["confirm_password"], message: "Passwords do not match" }, { path: ["surname"], … }]
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.makeFilter` | standard | `z.refine((s) => s.length >= 10, "a string at least 10 characters long")` |  |
| `Schema.check` | standard | chained validator methods: `z.string().check(z.minLength(1), z.maxLength(2))` |  |
| `Predicate return: string / issue / { path, issue } / array (Schema.FilterIssue)` | standard | `z.refine(fn, { path: ["confirm_password"], error: "Passwords do not match" })`; many: `.superRefine((v, ctx) => ctx.addIssue({ code: "custom", path, message }))` |  |
| `SchemaAST.AST / SchemaAST.ParseOptions (predicate arguments)` | not-needed | `(value, ctx) => …`: the value and an issue sink | no AST handed to checks |
| `SchemaIssue.Issue` | standard | `StandardSchemaV1.Issue` (`{ message, path? }`) inside `ParseError.issues` |  |
| `SchemaIssue.makeFormatterStandardSchemaV1` | not-needed | `error.issues` on the `ParseError`: already `{ message, path }[]` | the issues arrive in Standard Schema form |
| `SchemaGetter.checkEffect` | not-needed | After decoding: `if (!(await use(isAllowed(dto.email)))) return fail(new Rejected())` | checks that need deps belong in the op, after `decode`; aligned to API ledger packages/effect/SchemaGetter#checkEffect (R-B) |
| `Filter annotations (identifier, toJsonSchema, description)` | standard | `z.meta({ id: "LongString", description: "…" })`; JSON Schema for custom checks: `toJsonSchema(s, { override: (ctx) => { ctx.jsonSchema.minLength = 10; } })` |  |
| `Schema.toJsonSchemaDocument` | standard | `toJsonSchema(Person)` (valibot: `toJsonSchema(Person)` from `@valibot/to-json-schema`) | the validator emits JSON Schema; `@better-effect/schema` only consumes Standard Schema |
| `Schema.isMaxLength` | standard | `.max(20)` |  |
| `Schema.isMinLength` | standard | `.min(3)` |  |
| `Schema.isNonEmpty` | standard | `.min(1, { error: "required" })` |  |
| `Schema.NonEmptyString` | standard | `z.string().check(z.minLength(1))` |  |
| `Schema.isBetweenLength` | standard | `.length(5)`, or `.min(2).max(4)` |  |
| `Schema.isPattern` | standard | `.regex(/^[a-z0-9_]+$/)` |  |
| `Schema.isStartingWith / isEndingWith / isIncluding` | standard | `.startsWith("prefix")`, `.endsWith("suffix")`, `.includes("substring")` |  |
| `Schema.isTrimmed / isLowercased / isUppercased` | standard | `z.refine((s) => s === s.trim())`, `.lowercase()`, `.uppercase()` |  |
| `Schema.isCapitalized / isUncapitalized` | standard | `.regex(/^[A-Z]/)`, `.regex(/^[^A-Z]/)` |  |
| `Schema.Trim` | standard | `z.string().check(z.trim())` |  |
| `Schema.Trimmed` | standard | `z.string().check(z.refine((s) => s === s.trim()))` |  |
| `Schema.isGreaterThan / isGreaterThanOrEqualTo / isLessThan / isLessThanOrEqualTo` | standard | `.gt(5)`, `.gte(5)`, `.lt(5)`, `.lte(5)` | also `.positive()`, `.nonnegative()`, `.negative()`, `.nonpositive()` |
| `Schema.isBetween` | standard | `.min(1).max(10)` (`.gte(1).lte(10)`) |  |
| `Schema.isInt / Schema.Int` | standard | `z.int()` |  |
| `Schema.isMultipleOf` | standard | `.multipleOf(5)` |  |
| `Schema.Finite` | standard | `z.number()` | `z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too |
| `Schema.Array` | standard | `z.array(z.number())` | add `.readonly()` for a readonly output type |
| `Schema.Date` | standard | `z.date()` | rejects invalid dates |
| `Schema.isGreaterThanDate / isGreaterThanOrEqualToDate / isLessThanDate / isLessThanOrEqualToDate / isBetweenDate` | standard | `z.date().check(z.gte(new Date(0)), z.lte(new Date()))` |  |
| `Schema.BigInt + isGreaterThanBigInt / isGreaterThanOrEqualToBigInt / isLessThanBigInt / isLessThanOrEqualToBigInt / isBetweenBigInt` | standard | `z.bigint().check(z.gt(5n))`, `.gte(5n)`, `.lt(5n)`, `.lte(5n)`, `.gte(-2n).lte(2n)` |  |
| `Schema.BigDecimal + isGreaterThanBigDecimal / isGreaterThanOrEqualToBigDecimal / isLessThanBigDecimal / isLessThanOrEqualToBigDecimal / isBetweenBigDecimal` | out-of-scope | `z.string().check(z.regex(/^-?\d+(\.\d+)?$/), z.refine((s) => new Big(s).gt(5)))` with a decimal library | no decimal type shipped (P01: BigDecimal → use a decimal library or integer minor units) |
| `BigDecimal.fromNumberUnsafe` | out-of-scope | `500n` (integer minor units as `bigint`), or the decimal library constructor | P01 mapping |
| `Schema.Duration + Duration.isGreaterThan / isGreaterThanOrEqualTo / isLessThan / isLessThanOrEqualTo / between` | standard | `z.number().check(z.gt(5_000))`, `.gte(5_000)`, `.lt(5_000)`, `.lte(5_000)`, `.gte(5_000).lte(10_000)` | durations are milliseconds (Q-C08-06) |
| `Duration.seconds` | platform | `n * 1000` | milliseconds everywhere |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.optional` | standard | `z.optional(z.string())` | key may be absent or `undefined` |
| `Schema.decodeUnknownSync` | standard | `const user = z.parse(User, input)` | aligned to API ledger packages/effect/Schema#decodeUnknownSync (R-B) |
| `Schema.decodeUnknownResult` | standard | `const r = await User["~standard"].validate(input)` | aligned to API ledger packages/effect/Schema#decodeUnknownResult (R-B) |
| `Result.isFailure` | platform | `r.kind !== 'ok'` | aligned to API ledger packages/effect/Result#isFailure (R-B) |

## You already have this

`Schema.isGreaterThanOrEqualToBigDecimal`. Somewhere, a method called `.gte` is feeling underdressed.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Duration.seconds` → `n * 1000` (milliseconds everywhere)

Open standards:

- `Schema.makeFilter` → `z.refine((s) => s.length >= 10, "a string at least 10 characters long")`
- `Schema.check` → chained validator methods: `z.string().check(z.minLength(1), z.maxLength(2))`
- `Predicate return: string / issue / { path, issue } / array (Schema.FilterIssue)` → `z.refine(fn, { path: ["confirm_password"], error: "Passwords do not match" })`; many: `.superRefine((v, ctx) => ctx.addIssue({ code: "custom", path, message }))`
- `SchemaIssue.Issue` → `StandardSchemaV1.Issue` (`{ message, path? }`) inside `ParseError.issues`
- `SchemaGetter.checkEffect` → `z.refine(async (username) => await isValid(username), "Invalid username")` (checks that need deps belong in the op, after `decode`)
- `Filter annotations (identifier, toJsonSchema, description)` → `z.meta({ id: "LongString", description: "…" })`; JSON Schema for custom checks: `toJsonSchema(s, { override: (ctx) => { ctx.jsonSchema.minLength = 10; } })`
- `Schema.toJsonSchemaDocument` → `toJsonSchema(Person)` (valibot: `toJsonSchema(Person)` from `@valibot/to-json-schema`) (the validator emits JSON Schema; `@better-effect/schema` only consumes Standard Schema)
- `Schema.isMaxLength` → `.max(20)`
- `Schema.isMinLength` → `.min(3)`
- `Schema.isNonEmpty` → `.min(1, { error: "required" })`
- `Schema.NonEmptyString` → `z.string().check(z.minLength(1))`
- `Schema.isBetweenLength` → `.length(5)`, or `.min(2).max(4)`
- `Schema.isPattern` → `.regex(/^[a-z0-9_]+$/)`
- `Schema.isStartingWith / isEndingWith / isIncluding` → `.startsWith("prefix")`, `.endsWith("suffix")`, `.includes("substring")`
- `Schema.isTrimmed / isLowercased / isUppercased` → `z.refine((s) => s === s.trim())`, `.lowercase()`, `.uppercase()`
- `Schema.isCapitalized / isUncapitalized` → `.regex(/^[A-Z]/)`, `.regex(/^[^A-Z]/)`
- `Schema.Trim` → `z.string().check(z.trim())`
- `Schema.Trimmed` → `z.string().check(z.refine((s) => s === s.trim()))`
- `Schema.isGreaterThan / isGreaterThanOrEqualTo / isLessThan / isLessThanOrEqualTo` → `.gt(5)`, `.gte(5)`, `.lt(5)`, `.lte(5)` (also `.positive()`, `.nonnegative()`, `.negative()`, `.nonpositive()`)
- `Schema.isBetween` → `.min(1).max(10)` (`.gte(1).lte(10)`)
- `Schema.isInt / Schema.Int` → `z.int()`
- `Schema.isMultipleOf` → `.multipleOf(5)`
- `Schema.Finite` → `z.number()` (`z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too)
- `Schema.Array` → `z.array(z.number())` (add `.readonly()` for a readonly output type)
- `Schema.Date` → `z.date()` (rejects invalid dates)
- `Schema.isGreaterThanDate / isGreaterThanOrEqualToDate / isLessThanDate / isLessThanOrEqualToDate / isBetweenDate` → `z.date().check(z.gte(new Date(0)), z.lte(new Date()))`
- `Schema.BigInt + isGreaterThanBigInt / isGreaterThanOrEqualToBigInt / isLessThanBigInt / isLessThanOrEqualToBigInt / isBetweenBigInt` → `z.bigint().check(z.gt(5n))`, `.gte(5n)`, `.lt(5n)`, `.lte(5n)`, `.gte(-2n).lte(2n)`
- `Schema.Duration + Duration.isGreaterThan / isGreaterThanOrEqualTo / isLessThan / isLessThanOrEqualTo / between` → `z.number().check(z.gt(5_000))`, `.gte(5_000)`, `.lt(5_000)`, `.lte(5_000)`, `.gte(5_000).lte(10_000)` (durations are milliseconds (Q-C08-06))
- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.String` → `z.string()`
- `Schema.optional` → `z.optional(z.string())` (key may be absent or `undefined`)

Gone by design:

- `SchemaAST.AST / SchemaAST.ParseOptions (predicate arguments)` → `(value, ctx) => …`: the value and an issue sink (no AST handed to checks)
- `SchemaIssue.makeFormatterStandardSchemaV1` → `error.issues` on the `ParseError`: already `{ message, path }[]` (the issues arrive in Standard Schema form)

Out of scope:

- `Schema.BigDecimal + isGreaterThanBigDecimal / isGreaterThanOrEqualToBigDecimal / isLessThanBigDecimal / isLessThanOrEqualToBigDecimal / isBetweenBigDecimal` → `z.string().check(z.regex(/^-?\d+(\.\d+)?$/), z.refine((s) => new Big(s).gt(5)))` with a decimal library (no decimal type shipped (P01: BigDecimal → use a decimal library or integer minor units))
- `BigDecimal.fromNumberUnsafe` → `500n` (integer minor units as `bigint`), or the decimal library constructor (P01 mapping)


## Use these instead

A filter vocabulary of sixty `is…` functions. Validators call them `.min`, `.max` and `.regex`.

- [zod](https://www.npmjs.com/package/zod) (MIT): schema validation with static types, codecs, JSON Schema output. Implements Standard Schema, so `decode(schema)(input)` accepts it unchanged; plain values in, plain values out.
- [valibot](https://www.npmjs.com/package/valibot) (MIT): modular, tree-shakeable schema validation. Implements Standard Schema; a few hundred bytes per used check, which suits edge workers (C-02).
- [arktype](https://www.npmjs.com/package/arktype) (MIT): validation from TypeScript-like type syntax, compiled at definition time. Implements Standard Schema; fast validators without a build step.

---
<!-- file: web/content/docs/v4/schema/formatter.mdx.md -->

# Schema to Formatter → better-effect

Upstream page: content/docs/v4/schema/formatter.mdx

What it teaches:
- Deriving a function that renders values of a schema as readable text, recursively
- Overriding the rendering for one schema, or intercepting kinds of nodes during derivation
- This is about values, not about formatting errors

Page disposition: platform-note: better-effect page "Plain data: use the platform", section "Printing values (upstream: Schema.toFormatter, overrideToFormatter)"

Target: better-effect page "Plain data: use the platform", section "Printing values (upstream: Schema.toFormatter, overrideToFormatter)". Reason: No derivations (DL-03); plain data prints with the platform.

## better-effect page outline

- Readable: `JSON.stringify(person)`
- Custom per kind of value: a `replacer` function
- Debugging: `util.inspect`
- Domain formatting is a function: `const label = (p: Person) => …`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
JSON.stringify({ name: "Alice", age: 30 });                               // {"name":"Alice","age":30}
JSON.stringify(person, (_key, v) => (typeof v === "string" ? "<" + v + ">" : v));   // every string wrapped
const formatCount = (n: number) => "my format: " + n;
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.toFormatter` | platform | `JSON.stringify(person)`; for debugging `util.inspect(person, { depth: null })` |  |
| `Schema.overrideToFormatter / toFormatter annotation` | platform | `const formatCount = (n: number) => "my format: " + n` | a function |
| `onBefore hook` | platform | `JSON.stringify(person, (_k, v) => (typeof v === "string" ? "<" + v + ">" : v))` | the `replacer` argument |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.Finite` | standard | `z.number()` | `z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too |

## You already have this

A derived pretty-printer per schema. `JSON.stringify` did not need to know the schema.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Schema.toFormatter` → `JSON.stringify(person)`; for debugging `util.inspect(person, { depth: null })`
- `Schema.overrideToFormatter / toFormatter annotation` → `const formatCount = (n: number) => "my format: " + n` (a function)
- `onBefore hook` → `JSON.stringify(person, (_k, v) => (typeof v === "string" ? "<" + v + ">" : v))` (the `replacer` argument)

Open standards:

- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.String` → `z.string()`
- `Schema.Finite` → `z.number()` (`z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too)


## Use these instead

`toFormatter`: schema-directed string concatenation.

- Nothing to install: `JSON.stringify(value, replacer, 2)`, `util.inspect(value, { depth: null })`, template literals
- [devalue](https://www.npmjs.com/package/devalue) (MIT): stringify values JSON cannot (Map, Set, Date, cycles). When the value to print is richer than JSON.

---
<!-- file: web/content/docs/v4/schema/getting-started.mdx.md -->

# Schema: Getting Started → better-effect

Upstream page: content/docs/v4/schema/getting-started.mdx

What it teaches:
- Defining an object schema and extracting its decoded and encoded types (as type alias or interface) and its service requirements
- Inferred types are readonly by default
- Decoding unknown input with variants that throw, return a result, or return an effect; async transformations need the async variants
- Encoding in the same variants
- The error type: a tagged error wrapping an issue tree; first error by default
- Parse options: excess properties ignored, rejected or preserved; collect all errors
- Type guards and assertions derived from a schema
- Naming convention TFromE for transforming schemas

Page disposition: merge into better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Decoding input (upstream: Schema getting started: Struct, Type / Encoded, decodeUnknown*, encode*, SchemaError, parse options, is, asserts)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Decoding input (upstream: Schema getting started: Struct, Type / Encoded, decodeUnknown*, encode*, SchemaError, parse options, is, asserts)". Reason: The decode half maps to `@better-effect/schema` `decode`; definitions, guards and options are the validator.

## better-effect page outline

- Define with your validator; infer the type: `z.output<typeof Person>` or `StandardSchemaV1.InferOutput<typeof Person>`
- `decode(Person)(input)` inside an op: value or `ParseError`
- As a `Result` at the edge: `await run(decode(Person)(input), {})`
- Throwing form outside ops: the validator `parse`
- Async validators are awaited; there is no sync/async split
- `ParseError.issues`: `{ message, path }[]`; all issues or first only is a validator option
- Unknown keys: `z.object` strips, `z.strictObject` rejects, `z.looseObject` keeps
- Guards and assertions: `safeParse(x).success`, `parse(x)`
- Naming: `stringToNumber`-style codec names are yours to choose

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const Person = z.object({ name: z.string(), age: z.number() });
type Person = z.output<typeof Person>;                 // { name: string; age: number }
type PersonWire = z.input<typeof Person>;

const r = await run(decode(Person)({ name: "Alice", age: "30" }), {});
if (r.kind !== 'ok') console.log(r.error.issues);               // [{ message: "…expected number…", path: ["age"] }]

const isPerson = (x: unknown): x is Person => z.safeParse(Person, x).success;
function assertsPerson(x: unknown): asserts x is Person { z.parse(Person, x); }

const Strict = z.strictObject({ name: z.string(), age: z.number() });   // unknown keys are an issue
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.Finite` | standard | `z.number()` | `z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too |
| `Schema.FiniteFromString` | standard | `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` | two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }` |
| `Schema.NonEmptyString` | standard | `z.string().check(z.minLength(1))` |  |
| `Schema.Unknown` | standard | `z.unknown()` |  |
| `Schema.Record` | standard | `z.record(z.string(), z.number())` |  |
| `Schema.Date` | standard | `z.date()` | rejects invalid dates |
| `Schema.Schema.Type / .Type` | standard | `type Person = z.output<typeof Person>`; validator-neutral: `StandardSchemaV1.InferOutput<typeof Person>` | `interface Person extends z.output<typeof Person> {}` works too |
| `Schema.Codec.Encoded / .Encoded` | standard | `z.input<typeof Person>`; neutral: `StandardSchemaV1.InferInput<typeof Person>` |  |
| `Schema.Codec.DecodingServices / EncodingServices` | not-needed | `op<{ deps: { validation: Validation } }>()`: deps are declared on the op that validates | validators have no requirements |
| `Readonly by default` | standard | `z.readonly(z.object({ … }))` when you want it | validator choice |
| `Schema.decodeUnknownSync` | standard | `const user = z.parse(User, input)` | aligned to API ledger packages/effect/Schema#decodeUnknownSync (R-B) |
| `Schema.decodeUnknownResult` | standard | `const r = await User["~standard"].validate(input)` | aligned to API ledger packages/effect/Schema#decodeUnknownResult (R-B) |
| `Schema.decodeUnknownEffect` | package | `decode(Person)(input)` → `Op<Person, ParseError>` | async validators are awaited |
| `Schema.decodeUnknownPromise` | package | `unwrap(await run(decode(Person)(input), {}))` | throws `ParseError` |
| `Schema.decodeUnknownExit / decodeUnknownOption` | package | `const r = await run(decode(Person)(input), {})`; `r.kind === 'ok' ? r.value : undefined` for the optional form | no Exit, no Option |
| `Schema.encodeSync` | open | `PersonCodec.encode(value)` (validator-native today) | Q-C08-11: does `@better-effect/schema` offer an encode direction? |
| `Schema.encodeResult / encodeExit / encodeOption / encodePromise / encodeEffect` | open | `Codec.encode(value)` / `await Codec.encode(value)` (validator-native) | Q-C08-11 |
| `Schema.decodeTo` | standard | `z.transform(fn)` (one way), `z.pipe(S, next)` (chain), or `{ schema: z.pipe(from, z.transform(decode)), encode }` (two way) |  |
| `SchemaGetter.transformEffect` | not-needed | `const n = await use(decode(Id)(input)); const row = await use(load(n));` | needs deps? decode first, then call an op; aligned to API ledger packages/effect/SchemaGetter#transformEffect (R-B) |
| `SchemaError` | package | `ParseError` from `@better-effect/schema`: `{ name: "ParseError", issues }` | handle with `recover(op, { ParseError: (e) => … })` |
| `SchemaIssue.Issue` | standard | `StandardSchemaV1.Issue` (`{ message, path? }`) inside `ParseError.issues` |  |
| `SchemaIssue.isIssue` | standard | `typeof x === "object" && x !== null && typeof (x as { message?: unknown }).message === "string"` | aligned to API ledger packages/effect/SchemaIssue#isIssue (R-B) |
| `SchemaIssue.makeFormatterDefault` | platform | `issues.map((i) => (i.path?.length ? i.path.map((p) => (typeof p === "object" ? p.key : p)).join(".") + ": " : "") + i.message).join("\n")` | aligned to API ledger packages/effect/SchemaIssue#makeFormatterDefault (R-B) |
| `onExcessProperty` | standard | `z.strictObject({ … })` (reject), `z.object({ … })` (strip), `z.looseObject({ … })` (keep) | a property of the schema, not a parse option |
| `Schema.StructWithRest` | standard | `z.catchall(z.object({ a: z.number() }), z.number())`, or `z.looseObject({ … })` to keep unknown keys |  |
| `errors: "all"` | standard | zod reports every issue by default; valibot: `{ abortEarly: true }` for first only |  |
| `Schema.is` | standard | `const isPerson = (x: unknown): x is Person => z.safeParse(Person, x).success` |  |
| `Schema.asserts` | standard | `function assertsPerson(x: unknown): asserts x is Person { z.parse(Person, x); }` | throws the validator error |
| `Schema.DateFromString` | standard | `{ schema: z.pipe(z.iso.datetime(), z.transform((s) => new Date(s))), encode: (d) => d.toISOString() }` |  |
| `Result.succeed` | core | `ok(value)` |  |
| `Result.isSuccess` | platform | `r.kind === 'ok'` | aligned to API ledger packages/effect/Result#isSuccess (R-B) |
| `Result.isFailure` | platform | `r.kind !== 'ok'` | aligned to API ledger packages/effect/Result#isFailure (R-B) |
| `Effect.catchTag` | core | `recover(op, { Tag: handler })` | removes the tag from `E` |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.delay` | core | `await sleep(ms); await use(op);` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

Six decode functions per direction (Sync, Exit, Option, Result, Promise, Effect), twice for "unknown". Here there is `decode`, and what you do with an Op.

What the upstream page reaches for, and what you write instead:

Open standards:

- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.String` → `z.string()`
- `Schema.Finite` → `z.number()` (`z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too)
- `Schema.FiniteFromString` → `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` (two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }`)
- `Schema.NonEmptyString` → `z.string().check(z.minLength(1))`
- `Schema.Unknown` → `z.unknown()`
- `Schema.Record` → `z.record(z.string(), z.number())`
- `Schema.Date` → `z.date()` (rejects invalid dates)
- `Schema.Schema.Type / .Type` → `type Person = z.output<typeof Person>`; validator-neutral: `StandardSchemaV1.InferOutput<typeof Person>` (`interface Person extends z.output<typeof Person> {}` works too)
- `Schema.Codec.Encoded / .Encoded` → `z.input<typeof Person>`; neutral: `StandardSchemaV1.InferInput<typeof Person>`
- `Readonly by default` → `z.readonly(z.object({ … }))` when you want it (validator choice)
- `Schema.decodeTo` → `z.transform(fn)` (one way), `z.pipe(S, next)` (chain), or `{ schema: z.pipe(from, z.transform(decode)), encode }` (two way)
- `SchemaGetter.transformEffect` → `z.transform(async (input, ctx) => { … ctx.issues.push({ code: "custom", message: "…", input }); return z.NEVER; })` with `z.safeParseAsync` (needs deps? decode first, then call an op)
- `SchemaIssue.Issue` → `StandardSchemaV1.Issue` (`{ message, path? }`) inside `ParseError.issues`
- `SchemaIssue.makeFormatterDefault` → `z.prettifyError(issues)`, or `issues.map((i) => getDotPath(i) + ": " + i.message).join("\n")` with `@standard-schema/utils`
- `onExcessProperty` → `z.strictObject({ … })` (reject), `z.object({ … })` (strip), `z.looseObject({ … })` (keep) (a property of the schema, not a parse option)
- `Schema.StructWithRest` → `z.catchall(z.object({ a: z.number() }), z.number())`, or `z.looseObject({ … })` to keep unknown keys
- `errors: "all"` → zod reports every issue by default; valibot: `{ abortEarly: true }` for first only
- `Schema.is` → `const isPerson = (x: unknown): x is Person => z.safeParse(Person, x).success`
- `Schema.asserts` → `function assertsPerson(x: unknown): asserts x is Person { z.parse(Person, x); }` (throws the validator error)
- `Schema.DateFromString` → `{ schema: z.pipe(z.iso.datetime(), z.transform((s) => new Date(s))), encode: (d) => d.toISOString() }`

Gone by design:

- `Schema.Codec.DecodingServices / EncodingServices` → `op<{ deps: { validation: Validation } }>()`: deps are declared on the op that validates (validators have no requirements)
- `SchemaIssue.isIssue` → `e instanceof ParseError` (or `e.name === "ParseError"`)
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)


## Use these instead

`decodeUnknownSync`, `decodeUnknownExit`, `decodeUnknownOption`, `decodeUnknownResult`, `decodeUnknownPromise`, `decodeUnknownEffect`. One of these was enough.

- [zod](https://www.npmjs.com/package/zod) (MIT): schema validation with static types, codecs, JSON Schema output. Implements Standard Schema, so `decode(schema)(input)` accepts it unchanged; plain values in, plain values out.
- [valibot](https://www.npmjs.com/package/valibot) (MIT): modular, tree-shakeable schema validation. Implements Standard Schema; a few hundred bytes per used check, which suits edge workers (C-02).
- [arktype](https://www.npmjs.com/package/arktype) (MIT): validation from TypeScript-like type syntax, compiled at definition time. Implements Standard Schema; fast validators without a build step.

## Notes and gaps

- Q-P03-03 applied in R-B (curried; user to confirm, H1 §6). `ParseError` name and shape: Q-RB-01.

---
<!-- file: web/content/docs/v4/schema/introduction.mdx.md -->

# Introduction to Effect Schema → better-effect

Upstream page: content/docs/v4/schema/introduction.mdx

What it teaches:
- A schema is an immutable description of data from which several operations are derived: decoding, encoding, asserting, Standard Schema, generators, JSON Schema, equivalence, formatting
- Compiler settings: strict mode, and what exact optional property types change
- One schema value seen through views that keep more or less type information: decoded type, encoded type, services needed for each direction
- Decoding goes from the encoded form to the type, encoding goes back; from unknown both first check then convert
- Encode-then-decode should round-trip, but transformations may normalise

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`). Reason: better-effect ships no schema language (DL-03): `@better-effect/schema` adapts any Standard Schema v1 validator into an `Op` with a typed `ParseError`. The page keeps the concepts and points the definitions at the validator.

## better-effect page outline

- What `@better-effect/schema` is: `decode(schema)(input)` → `Op<Output, ParseError>` for any Standard Schema validator
- What it is not: no schema definitions, no derivations; the validator owns those
- Input type and output type: `StandardSchemaV1.InferInput` / `InferOutput`
- Decoding at the edges: request bodies, env, queue messages, third-party responses
- Encoding (output → wire) is validator-specific today (open)
- TypeScript settings: `strict`; `exactOptionalPropertyTypes` behaviour depends on the validator
- No services in validators: checks that need deps run in the op after `decode`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import * as z from 'zod/mini';
import { decode } from "@better-effect/schema";

const Person = z.object({ name: z.string(), age: z.number() });
type Person = z.output<typeof Person>;

const createPerson = (body: unknown) =>
  op<{ errors: ParseError | Conflict; deps: { people: People } }>('createPerson')(async ({ use, deps, signal }) => {
    const person = await use(decode(Person)(body));     // ParseError is in E
    return deps.people.insert(person, signal);
  });
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `effect/Schema (the module)` | standard | `import * as z from "zod/mini"` (or valibot, arktype) + `import { decode } from "@better-effect/schema"` | no own schema language (DL-03) |
| `Schema<Type> / Decoder / Encoder / Codec<T, E, RD, RE> / Top (views)` | standard | `StandardSchemaV1<Input, Output>` from `@standard-schema/spec` | two parameters; nothing to "view" |
| `DecodingServices / EncodingServices (RD, RE)` | not-needed | `const id = await use(decode(PersonId)(raw)); await use(checkExists(id));` | validators take no deps; dep-using checks are ops with declared deps (DL-02) |
| `Decoding` | package | `await use(decode(Person)(input))` → `Person`, or `ParseError` in `E` |  |
| `Encoding` | open | `Codec.encode(value)` with a `{ schema, encode }` pair today (valibot has no encode side) | Q-C08-11 |
| `Asserting / type guards` | standard | `z.safeParse(Person, x).success`; `z.parse(Person, x)` throws | validator-native |
| `Arbitraries, JSON Schema, Equivalence, Formatter (derivations)` | out-of-scope | `fast-check` arbitraries, `toJsonSchema(Person)`, `isDeepStrictEqual`, `JSON.stringify` | each has its own page section below |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.optionalKey` | standard | `z.optional(z.string())`; exact form in valibot: `z.exactOptional(z.string())` | exact optionality depends on the validator |
| `Schema.decodeSync` | standard | `const user = z.parse(User, input)` | aligned to API ledger packages/effect/Schema#decodeSync (R-B) |
| `Schema.FiniteFromString` | standard | `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` | two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }` |
| `exactOptionalPropertyTypes` | tooling | `"exactOptionalPropertyTypes": true` in `tsconfig.json` if your validator models exact optional keys (valibot `z.exactOptional`) | not required by `@better-effect/*` |
| `TypeScript requirement (5.9+, TS 7 recommended)` | tooling | `"strict": true`; TypeScript ≥ 5.8 or TS 7 (C-01) |  |

## You already have this

A schema library whose codec type has four parameters, two of them for dependency injection during parsing.

What the upstream page reaches for, and what you write instead:

Open standards:

- `effect/Schema (the module)` → `import * as z from "zod/mini"` (or valibot, arktype) + `import { decode } from "@better-effect/schema"` (no own schema language (DL-03))
- `Schema<Type> / Decoder / Encoder / Codec<T, E, RD, RE> / Top (views)` → `StandardSchemaV1<Input, Output>` from `@standard-schema/spec` (two parameters; nothing to "view")
- `Asserting / type guards` → `z.safeParse(Person, x).success`; `z.parse(Person, x)` throws (validator-native)
- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.String` → `z.string()`
- `Schema.optionalKey` → `z.optional(z.string())`; exact form in valibot: `z.exactOptional(z.string())` (exact optionality depends on the validator)
- `Schema.FiniteFromString` → `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` (two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }`)

Tooling:

- `exactOptionalPropertyTypes` → `"exactOptionalPropertyTypes": true` in `tsconfig.json` if your validator models exact optional keys (valibot `z.exactOptional`) (not required by `@better-effect/*`)
- `TypeScript requirement (5.9+, TS 7 recommended)` → `"strict": true`; TypeScript ≥ 5.8 or TS 7 (C-01)

Gone by design:

- `DecodingServices / EncodingServices (RD, RE)` → `const id = await use(decode(PersonId)(raw)); await use(checkExists(id));` (validators take no deps; dep-using checks are ops with declared deps (DL-02))

Out of scope:

- `Arbitraries, JSON Schema, Equivalence, Formatter (derivations)` → `fast-check` arbitraries, `toJsonSchema(Person)`, `isDeepStrictEqual`, `JSON.stringify` (each has its own page section below)


## Use these instead

A validation library, an encoder, a JSON Schema emitter, a property-test generator and a class factory, in one import. Pick a validator; the rest are separate tools.

- [zod](https://www.npmjs.com/package/zod) (MIT): schema validation with static types, codecs, JSON Schema output. Implements Standard Schema, so `decode(schema)(input)` accepts it unchanged; plain values in, plain values out.
- [valibot](https://www.npmjs.com/package/valibot) (MIT): modular, tree-shakeable schema validation. Implements Standard Schema; a few hundred bytes per used check, which suits edge workers (C-02).
- [arktype](https://www.npmjs.com/package/arktype) (MIT): validation from TypeScript-like type syntax, compiled at definition time. Implements Standard Schema; fast validators without a build step.

## Notes and gaps

- APPLIED in R-B (user to confirm, H1 §6): Q-P03-03 call shape, curried `decode(schema)(input)` → `Op` everywhere (CONVENTIONS). The `ParseError` name and shape part is now Q-RB-01.
- OPEN: Q-C08-11 (reused): Standard Schema v1 validates one way. Does `@better-effect/schema` offer `encode`, or is encoding left to the validator (zod codecs: `z.encode`)?

---
<!-- file: web/content/docs/v4/schema/json-schema.mdx.md -->

# Schema to JSON Schema → better-effect

`jsonText` on this page is the shared JSON-text codec: `z.codec(z.string(), z.json(), { decode: (s, ctx) => { try { return JSON.parse(s) } catch { ctx.issues.push({ code: "invalid_format", format: "json", input: s }); return z.NEVER } }, encode: (v) => JSON.stringify(v) })`, kept in `domain/schemas.ts`. Bad JSON becomes a `ParseError` issue, never a throw (S-schema-09, DL-104).

Upstream page: content/docs/v4/schema/json-schema.mdx

What it teaches:
- Generating a Draft 2020-12 document (root schema plus definitions) that describes the encoded JSON shape
- Converting the document to older drafts
- Standard metadata annotations are emitted; encoded-side annotations; opting custom keys in
- Built-in checks become constraints; custom checks can describe themselves
- Optional keys, references through identifiers, recursion
- Options for references, additional properties and generated descriptions; JSON-in-a-string schemas

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "JSON Schema (upstream: Schema.toJsonSchemaDocument, JsonSchema draft conversion)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "JSON Schema (upstream: Schema.toJsonSchemaDocument, JsonSchema draft conversion)". Reason: Emitting JSON Schema is the validator job; `@better-effect/schema` consumes Standard Schema only (earlier batches recorded the same). OpenAPI and tool definitions take the validator output.

## better-effect page outline

- `toJsonSchema(Person)` → Draft 2020-12 by default
- Other drafts: `{ target: "draft-7" }`
- Input vs output side: `{ io: "input" }` for what a client sends
- Metadata from `.meta`; reusable definitions via `id` (emitted under `$defs` with `$ref`)
- Custom checks: `override` callback
- Unknown keys: strict and plain objects emit `additionalProperties: false` on the output side, `z.looseObject` leaves it open
- Recursive schemas work through getters
- What JSON Schema cannot express (transforms) and what the emitter does about it

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const Name = z.string().check(z.meta({ id: "Name", title: "Username", description: "A user name", examples: ["alice", "bob"] }));
const Person = z.object({ name: Name, nickname: z.optional(z.string()) });

toJsonSchema(Person);                               // { type: "object", properties: { name: { $ref: "#/$defs/Name" }, … }, required: ["name"], $defs: { Name: … } }
toJsonSchema(z.tuple([z.string(), z.number()]), { target: "draft-7" });
toJsonSchema(z.looseObject({ name: z.string() })).additionalProperties;    // {} (open); v.object and z.strictObject emit false for the output side
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.toJsonSchemaDocument` | standard | `toJsonSchema(Person)` (valibot: `toJsonSchema(Person)` from `@valibot/to-json-schema`) | the validator emits JSON Schema; `@better-effect/schema` only consumes Standard Schema |
| `Schema.toCodecJson` | standard | write the wire schema with codecs: `{ schema: z.pipe(z.iso.datetime(), z.transform((s) => new Date(s))), encode: (d) => d.toISOString() }` | no derivation; the JSON shape is what you declare |
| `JsonSchema.toDocumentDraft07 / toDocumentDraft04` | standard | `toJsonSchema(schema, { target: "draft-7" })` (also `"draft-4"`, `"openapi-3.0"`) |  |
| `Standard annotations (title, description, default, examples, format, …)` | standard | `z.meta({ title: "Username", description: "A user name", examples: ["alice", "bob"] })` |  |
| `Schema.annotateEncoded` | standard | `toJsonSchema(schema, { io: "input" })` with `.meta` on the input schema |  |
| `includeAnnotationKey` | standard | `z.meta({ "x-widget": "text" })`: extra keys in `.meta` are copied to the output |  |
| `toJsonSchema annotation on a filter` | standard | `toJsonSchema(s, { override: (ctx) => { ctx.jsonSchema.minLength = 3; } })` |  |
| `generateDescriptions` | standard | `z.describe("a string with at least three characters")` | descriptions are written, not generated |
| `identifier → $ref, definitions` | standard | `z.meta({ id: "Name" })` → `{ $ref: "#/$defs/Name" }` and a `$defs` entry |  |
| `referencePolicy` | standard | `toJsonSchema(schema, { reused: "ref" })` |  |
| `onExcessProperty: "error"` | standard | `z.strictObject({ name: z.string() })` → `additionalProperties: false`; `z.looseObject({ … })` leaves it open | zod also closes plain `z.object` on the output side; `{ io: "input" }` leaves it open |
| `Schema.isMinLength` | standard | `.min(3)` |  |
| `Schema.isMaxLength` | standard | `.max(20)` |  |
| `Schema.isPattern` | standard | `.regex(/^[a-z0-9_]+$/)` |  |
| `Schema.makeFilter` | standard | `z.refine((s) => s.length >= 10, "a string at least 10 characters long")` |  |
| `Schema.optionalKey` | standard | `z.optional(z.string())`; exact form in valibot: `z.exactOptional(z.string())` | exact optionality depends on the validator |
| `Schema.optional` | standard | `z.optional(z.string())` | key may be absent or `undefined` |
| `Schema.suspend` | standard | `z.object({ name: z.string(), subcategories: z.array(z.lazy((): z.ZodMiniType => Category)) })` | recursion goes through `z.lazy` with an explicit type annotation |
| `Schema.Codec` | standard | `StandardSchemaV1<Input, Output>` from `@standard-schema/spec` | two type parameters, no service parameters |
| `Schema.fromJsonString` | standard | `z.pipe(jsonText, z.object({ a: z.number() }))` | wrap `JSON.parse` in `try` and push an issue for bad JSON |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.Finite` | standard | `z.number()` | `z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too |
| `Schema.FiniteFromString` | standard | `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` | two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }` |
| `Schema.Tuple` | standard | `z.tuple([z.string(), z.number()])` |  |
| `Schema.Trim` | standard | `z.string().check(z.trim())` |  |
| `Schema.Array` | standard | `z.array(z.number())` | add `.readonly()` for a readonly output type |

## You already have this

JSON Schema, derived from a JSON codec, derived from a schema, with annotations to steer both derivations. Validators emit it in one call.

What the upstream page reaches for, and what you write instead:

Open standards:

- `Schema.toJsonSchemaDocument` → `toJsonSchema(Person)` (valibot: `toJsonSchema(Person)` from `@valibot/to-json-schema`) (the validator emits JSON Schema; `@better-effect/schema` only consumes Standard Schema)
- `Schema.toCodecJson` → write the wire schema with codecs: `{ schema: z.pipe(z.iso.datetime(), z.transform((s) => new Date(s))), encode: (d) => d.toISOString() }` (no derivation; the JSON shape is what you declare)
- `JsonSchema.toDocumentDraft07 / toDocumentDraft04` → `toJsonSchema(schema, { target: "draft-7" })` (also `"draft-4"`, `"openapi-3.0"`)
- `Standard annotations (title, description, default, examples, format, …)` → `z.meta({ title: "Username", description: "A user name", examples: ["alice", "bob"] })`
- `Schema.annotateEncoded` → `toJsonSchema(schema, { io: "input" })` with `.meta` on the input schema
- `includeAnnotationKey` → `z.meta({ "x-widget": "text" })`: extra keys in `.meta` are copied to the output
- `toJsonSchema annotation on a filter` → `toJsonSchema(s, { override: (ctx) => { ctx.jsonSchema.minLength = 3; } })`
- `generateDescriptions` → `z.describe("a string with at least three characters")` (descriptions are written, not generated)
- `identifier → $ref, definitions` → `z.meta({ id: "Name" })` → `{ $ref: "#/$defs/Name" }` and a `$defs` entry
- `referencePolicy` → `toJsonSchema(schema, { reused: "ref" })`
- `onExcessProperty: "error"` → `z.strictObject({ name: z.string() })` → `additionalProperties: false`; `z.looseObject({ … })` leaves it open (zod also closes plain `z.object` on the output side; `{ io: "input" }` leaves it open)
- `Schema.isMinLength` → `.min(3)`
- `Schema.isMaxLength` → `.max(20)`
- `Schema.isPattern` → `.regex(/^[a-z0-9_]+$/)`
- `Schema.makeFilter` → `z.refine((s) => s.length >= 10, "a string at least 10 characters long")`
- `Schema.optionalKey` → `z.optional(z.string())`; exact form in valibot: `z.exactOptional(z.string())` (exact optionality depends on the validator)
- `Schema.optional` → `z.optional(z.string())` (key may be absent or `undefined`)
- `Schema.suspend` → `z.object({ name: z.string(), subcategories: z.array(z.lazy((): z.ZodMiniType => Category)) })` (recursion goes through `z.lazy` with an explicit type annotation)
- `Schema.Codec` → `StandardSchemaV1<Input, Output>` from `@standard-schema/spec` (two type parameters, no service parameters)
- `Schema.fromJsonString` → `z.pipe(jsonText, z.object({ a: z.number() }))` (wrap `JSON.parse` in `try` and push an issue for bad JSON)
- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.String` → `z.string()`
- `Schema.Finite` → `z.number()` (`z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too)
- `Schema.FiniteFromString` → `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` (two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }`)
- `Schema.Tuple` → `z.tuple([z.string(), z.number()])`
- `Schema.Trim` → `z.string().check(z.trim())`
- `Schema.Array` → `z.array(z.number())` (add `.readonly()` for a readonly output type)


## Use these instead

A JSON Schema emitter with a "best-effort" note in its own docs. So is every other one; this one you do not have to wait for.

- [zod](https://www.npmjs.com/package/zod) (MIT): schema validation with static types, codecs, JSON Schema output. Implements Standard Schema, so `decode(schema)(input)` accepts it unchanged; plain values in, plain values out.
- [@valibot/to-json-schema](https://www.npmjs.com/package/@valibot/to-json-schema) (MIT): JSON Schema output for valibot schemas. Same job when the validator is valibot.
- [@standard-community/standard-json](https://www.npmjs.com/package/@standard-community/standard-json) (MIT): JSON Schema from any supported Standard Schema validator. Validator-neutral call for libraries that accept "any Standard Schema".

## Notes and gaps

- Standard Schema 1.1 adds a JSON Schema companion interface (`StandardJSONSchemaV1`). If validators converge on it, the `airlocks/` recipes (DL-05) packages that need JSON Schema (HTTP, AI tools) can accept it without naming a validator; recorded for those batches, as an earlier batch already noted.

---
<!-- file: web/content/docs/v4/schema/projections.mdx.md -->

# Schema Projections → better-effect

Upstream page: content/docs/v4/schema/projections.mdx

What it teaches:
- From a transforming schema, derive a schema for only its decoded side (keeping decoded-side checks, dropping the encoding path)
- Or derive a schema for only its encoded side (keeping encoded-side checks, dropping the transformation)

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Input and output halves (upstream: Schema.toType, Schema.toEncoded)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Input and output halves (upstream: Schema.toType, Schema.toEncoded)". Reason: With validator codecs the two halves are ordinary named schemas you pass in; the types are `z.input` / `z.output`.

## better-effect page outline

- Keep the wire schema and the domain schema as separate consts; build the codec from them
- Types of each half: `z.input<typeof Codec>`, `z.output<typeof Codec>`
- Validate an already-decoded value: use the domain schema directly

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const QuantityWire = z.string();
const Quantity = z.number().check(z.gte(2));
const QuantityCodec = { schema: z.pipe(QuantityWire, z.transform(Number)), encode: String };

const Wire = z.object({ quantity: QuantityWire });       // the "encoded" projection
const Domain = z.object({ quantity: Quantity });         // the "type" projection
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.toType` | standard | the output half of a codec kept as its own const: `const Quantity = z.number().check(z.gte(2))`; type: `z.output<typeof S>` | no projection function; name both halves |
| `Schema.toEncoded` | standard | the input half kept as its own const: `const QuantityWire = z.string().check(z.minLength(3))`; type: `z.input<typeof S>` |  |
| `Schema.Constraint` | standard | `S extends StandardSchemaV1` |  |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.FiniteFromString` | standard | `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` | two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }` |
| `Schema.Finite` | standard | `z.number()` | `z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.Trim` | standard | `z.string().check(z.trim())` |  |
| `Schema.isMinLength` | standard | `.min(3)` |  |
| `Schema.isGreaterThanOrEqualTo` | standard | `.gte(2)` |  |
| `Schema.decodeTo` | standard | `z.transform(fn)` (one way), `z.pipe(S, next)` (chain), or `{ schema: z.pipe(from, z.transform(decode)), encode }` (two way) |  |
| `Schema.decodeUnknownSync` | standard | `const user = z.parse(User, input)` | aligned to API ledger packages/effect/Schema#decodeUnknownSync (R-B) |

## You already have this

Functions that recover one half of a codec, for when the halves were defined together. Naming the halves does the same job earlier.

What the upstream page reaches for, and what you write instead:

Open standards:

- `Schema.toType` → the output half of a codec kept as its own const: `const Quantity = z.number().check(z.gte(2))`; type: `z.output<typeof S>` (no projection function; name both halves)
- `Schema.toEncoded` → the input half kept as its own const: `const QuantityWire = z.string().check(z.minLength(3))`; type: `z.input<typeof S>`
- `Schema.Constraint` → `S extends StandardSchemaV1`
- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.FiniteFromString` → `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` (two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }`)
- `Schema.Finite` → `z.number()` (`z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too)
- `Schema.String` → `z.string()`
- `Schema.Trim` → `z.string().check(z.trim())`
- `Schema.isMinLength` → `.min(3)`
- `Schema.isGreaterThanOrEqualTo` → `.gte(2)`
- `Schema.decodeTo` → `z.transform(fn)` (one way), `z.pipe(S, next)` (chain), or `{ schema: z.pipe(from, z.transform(decode)), encode }` (two way)


## Use these instead

`toType` and `toEncoded`: selectors for something you could have kept in two consts.

- [zod](https://www.npmjs.com/package/zod) (MIT): schema validation with static types, codecs, JSON Schema output. Implements Standard Schema, so `decode(schema)(input)` accepts it unchanged; plain values in, plain values out.
- [valibot](https://www.npmjs.com/package/valibot) (MIT): modular, tree-shakeable schema validation. Implements Standard Schema; a few hundred bytes per used check, which suits edge workers (C-02).

---
<!-- file: web/content/docs/v4/schema/standard-schema.mdx.md -->

# Schema to Standard Schema → better-effect

Upstream page: content/docs/v4/schema/standard-schema.mdx

What it teaches:
- An Effect schema can be wrapped as a Standard Schema v1 object for libraries that accept the standard
- Validation returns synchronously when it can and a promise when a transformation is async
- Unexpected defects during validation are reported as a path-less issue rather than thrown
- The issue output can be customised with hooks

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "The Standard Schema contract". Reason: Standard Schema v1 is the input contract of `@better-effect/schema` (G2 technical context: `~standard.validate`); the direction is reversed, the standard is the same.

## better-effect page outline

- The contract: `schema["~standard"].validate(input)` → `{ value }` or `{ issues }`, possibly a promise
- `decode(schema)(input)` awaits it and returns `Op<Output, ParseError>`
- Issues: `message` and optional `path`
- A validator that throws: a defect, not a `ParseError` (DL-27)
- Writing a Standard Schema by hand for a one-off check (ten lines)
- Which libraries accept and produce it

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import type { StandardSchemaV1 } from "@standard-schema/spec";

// what @better-effect/schema does, in essence
const decode = <S extends StandardSchemaV1>(schema: S, input: unknown) =>
  op<{ errors: ParseError }>('validateUser')(async ({ fail }) => {
    const result = await schema["~standard"].validate(input);      // sync or async, awaited either way
    if (result.issues) return fail(new ParseError({ issues: result.issues }));
    return result.value as StandardSchemaV1.InferOutput<S>;
  });

// a hand-written Standard Schema
const NonEmpty: StandardSchemaV1<unknown, string> = {
  "~standard": { version: 1, vendor: "app", validate: (v) =>
    typeof v === "string" && v.length > 0 ? { value: v } : { issues: [{ message: "Expected a non-empty string" }] } },
};
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.toStandardSchemaV1` | not-needed | `decode(z.object({ name: z.string() }))(input)`: the validator object is already a Standard Schema | no conversion |
| `"~standard".validate (sync or Promise)` | package | `await use(decode(schema)(input))` | always awaited; one code path |
| `"~standard".vendor` | standard | `schema["~standard"].vendor` (`"zod"`, `"valibot"`, …) |  |
| `Defects reported as issues` | platform | a `throw` inside a validator propagates as a native rejection (defect) | failures are values, defects are throws (DL-27) |
| `leafHook / checkHook / parseOptions` | standard | `z.string("Expected string")`; global: `z.config({ customError: (issue) => … })` | message customisation is the validator |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.NonEmptyString` | standard | `z.string().check(z.minLength(1))` |  |
| `Schema.decodeTo` | standard | `z.transform(fn)` (one way), `z.pipe(S, next)` (chain), or `{ schema: z.pipe(from, z.transform(decode)), encode }` (two way) |  |
| `SchemaGetter.transformEffect` | not-needed | `const n = await use(decode(Id)(input)); const row = await use(load(n));` | needs deps? decode first, then call an op; aligned to API ledger packages/effect/SchemaGetter#transformEffect (R-B) |
| `SchemaGetter.passthrough` | platform | `(x) => x` | aligned to API ledger packages/effect/SchemaGetter#passthrough (R-B) |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.as` | platform | `await use(sub); return value` | aligned to API ledger packages/effect/Effect#as (R-B) |
| `Effect.die` | platform | `throw new Error("Boom!")` | defects are native throws (DL-27) |

## You already have this

Upstream exports its schemas to Standard Schema. better-effect starts there and never leaves.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Defects reported as issues` → a `throw` inside a validator propagates as a native rejection (defect) (failures are values, defects are throws (DL-27))
- `Effect.die` → `throw new Error("Boom!")` (defects are native throws (DL-27))

Open standards:

- `"~standard".vendor` → `schema["~standard"].vendor` (`"zod"`, `"valibot"`, …)
- `leafHook / checkHook / parseOptions` → `z.string("Expected string")`; global: `z.config({ customError: (issue) => … })` (message customisation is the validator)
- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.String` → `z.string()`
- `Schema.NonEmptyString` → `z.string().check(z.minLength(1))`
- `Schema.decodeTo` → `z.transform(fn)` (one way), `z.pipe(S, next)` (chain), or `{ schema: z.pipe(from, z.transform(decode)), encode }` (two way)
- `SchemaGetter.transformEffect` → `z.transform(async (input, ctx) => { … ctx.issues.push({ code: "custom", message: "…", input }); return z.NEVER; })` with `z.safeParseAsync` (needs deps? decode first, then call an op)

Gone by design:

- `Schema.toStandardSchemaV1` → `decode(z.object({ name: z.string() }))(input)`: the validator object is already a Standard Schema (no conversion)
- `SchemaGetter.passthrough` → `encode: (x) => x` in `z.codec`, or nothing with a one-way `.transform`
- `Effect.as` → `await use(op); return "new value";`


## Use these instead

No conversion step: the validators below are Standard Schema objects as they come.

- [@standard-schema/spec](https://www.npmjs.com/package/@standard-schema/spec) (MIT): the TypeScript types of the standard (`StandardSchemaV1`, `InferInput`, `InferOutput`). Types only, zero runtime; what `@better-effect/schema` is typed against.
- [@standard-schema/utils](https://www.npmjs.com/package/@standard-schema/utils) (MIT): helpers such as `getDotPath(issue)` and a `SchemaError` class. Formatting issue paths without tying code to one validator.
- [zod](https://www.npmjs.com/package/zod) (MIT): schema validation with static types, codecs, JSON Schema output. Implements Standard Schema, so `decode(schema)(input)` accepts it unchanged; plain values in, plain values out.

## Notes and gaps

- OPEN: Should `decode` catch a throwing validator and report it as a `ParseError` issue (upstream behaviour: path-less issue), or let it propagate as a defect (a throw is a defect, DL-27)? These pages assume it propagates.

---
<!-- file: web/content/docs/v4/schema/transformations.mdx.md -->

# Schema Transformations → better-effect

`jsonText` on this page is the shared JSON-text codec: `z.codec(z.string(), z.json(), { decode: (s, ctx) => { try { return JSON.parse(s) } catch { ctx.issues.push({ code: "invalid_format", format: "json", input: s }); return z.NEVER } }, encode: (v) => JSON.stringify(v) })`, kept in `domain/schemas.ts`. Bad JSON becomes a `ParseError` issue, never a throw (S-schema-09, DL-104).

Upstream page: content/docs/v4/schema/transformations.mdx

What it teaches:
- Connecting a source schema to a target schema with a pair of conversion functions; what "input" and "output" mean per direction
- Composing transforming schemas; chaining without a custom function when types already line up
- Fallible and async transformations that return issues; transformations that require services
- One-way transformations that forbid encoding
- Effectful checks
- Built-in string, number, bigint, date and decimal transformations

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Transforming while decoding (upstream: Schema.decodeTo, SchemaTransformation.transform, SchemaGetter.transformEffect, built-in *From* codecs)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Transforming while decoding (upstream: Schema.decodeTo, SchemaTransformation.transform, SchemaGetter.transformEffect, built-in *From* codecs)". Reason: Decode-side transforms are validator `.transform` / `.pipe`; two-way pairs are validator codecs (encode through `@better-effect/schema` is Q-C08-11); anything needing deps is an op after `decode`.

## better-effect page outline

- One way: `z.transform(fn)`; chain: `z.pipe(S, next)`
- Two way: `{ schema: z.pipe(from, z.transform(decode)), encode }`, then `decode(Codec.schema)(input)` / `Codec.encode(value)`
- Failing inside a transform: push an issue
- Async transforms are awaited by `decode`
- Needs a service: decode first, then call an op with declared deps and typed errors
- One-way on purpose: `.transform` has no encode
- Common conversions: table (string → number, bigint, Date, JSON, base64, hex, URI component)

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
// two-way pair until Q-C08-11: the decode side is a schema, the encode side a plain function
const OnOff = {
  schema: z.pipe(z.enum(["on", "off"]), z.transform((s) => s === "on")),
  encode: (b: boolean) => (b ? "on" : "off"),
};

const CsvNumbers = z.pipe(z.pipe(z.string(), z.transform((s) => s.split(","))), z.array(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())));

// a check that needs a dependency: an op, not a schema
class UnknownPerson extends NamedError("UnknownPerson")<{ id: string }> {}
const personId = (raw: unknown) =>
  op<{ errors: ParseError | UnknownPerson; deps: { validation: Validation } }>('personId')(async ({ use, deps, fail, signal }) => {
    const id = await use(decode(z.string().brand<"PeopleId">())(raw));
    if (!(await deps.validation.exists(id, signal))) return fail(new UnknownPerson({ id }));
    return id;
  });
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.decodeTo` | standard | `z.transform(fn)` (one way), `z.pipe(S, next)` (chain), or `{ schema: z.pipe(from, z.transform(decode)), encode }` (two way) |  |
| `SchemaTransformation.transform` | standard | `{ schema: z.pipe(from, z.transform((a) =>)), encode: (b) => … }`; one way: `z.transform((a) =>)` |  |
| `Schema.decode (single-schema transformation)` | standard | `z.string().check(z.refine(async (u) => await isValid(u), { error: "Invalid username" }))` |  |
| `SchemaGetter.transform` | standard | `z.transform((value) =>)` |  |
| `SchemaGetter.transformEffect` | not-needed | `const n = await use(decode(Id)(input)); const row = await use(load(n));` | needs deps? decode first, then call an op; aligned to API ledger packages/effect/SchemaGetter#transformEffect (R-B) |
| `SchemaGetter.passthrough` | platform | `(x) => x` | aligned to API ledger packages/effect/SchemaGetter#passthrough (R-B) |
| `SchemaGetter.checkEffect` | not-needed | After decoding: `if (!(await use(isAllowed(dto.email)))) return fail(new Rejected())` | checks that need deps belong in the op, after `decode`; aligned to API ledger packages/effect/SchemaGetter#checkEffect (R-B) |
| `SchemaGetter.forbidden` | standard | `z.transform((content) => sha256(content))`: a one-way transform has no encode to forbid |  |
| `SchemaIssue.Issue` | standard | `StandardSchemaV1.Issue` (`{ message, path? }`) inside `ParseError.issues` |  |
| `SchemaIssue.InvalidValue` | standard | `ctx.issues.push({ code: "custom", message: "Unsupported color", input: ctx.value })` | surfaces as a Standard Schema issue |
| `DecodingServices via Context.Service + Layer.succeed` | core | `op<{ deps: { validation: Validation } }>()` then `run(op, { validation: fake })` | the dependency is on the op, not inside the schema |
| `Context.Service` | not-needed | `deps: { db: Db }` in the op spec, with `interface Db { … }` | no service tags (CC-03); disposition aligned to API ledger (R-B) |
| `Layer.succeed` | package | `wire({ name: () => value })` or the plain value in the deps object |  |
| `Schema.Literals` | standard | `z.enum(["a", "b", "c"])` |  |
| `Schema.Boolean` | standard | `z.boolean()` |  |
| `Schema.FiniteFromString` | standard | `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` | two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }` |
| `Schema.Constraint` | standard | `S extends StandardSchemaV1` |  |
| `Schema.Array` | standard | `z.array(z.number())` | add `.readonly()` for a readonly output type |
| `Schema.toType` | standard | the output half of a codec kept as its own const: `const Quantity = z.number().check(z.gte(2))`; type: `z.output<typeof S>` | no projection function; name both halves |
| `Schema.ReadonlySet` | standard | `z.pipe(z.array(item), z.transform((xs) => new Set(xs)))`; in-memory sets: `z.set(item)` |  |
| `Schema.String` | standard | `z.string()` |  |
| `Schema.brand` | standard | `z.string().brand<"UserId">()` | see "Branded values" (P01) |
| `Schema.Unknown` | standard | `z.unknown()` |  |
| `Schema.Struct` | standard | `z.object({ name: z.string(), age: z.number() })` | any Standard Schema validator; examples use zod |
| `Schema.Finite` | standard | `z.number()` | `z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too |
| `Schema.Trim` | standard | `z.string().check(z.trim())` |  |
| `Schema.Date` | standard | `z.date()` | rejects invalid dates |
| `Schema.fromJsonString` | standard | `z.pipe(jsonText, z.object({ a: z.number() }))` | wrap `JSON.parse` in `try` and push an issue for bad JSON |
| `SchemaTransformation.toLowerCase / toUpperCase` | standard | `z.string().check(z.toLowerCase())`, `z.string().check(z.toUpperCase())` |  |
| `SchemaTransformation.capitalize / uncapitalize` | platform | `z.transform((s) => s.charAt(0).toUpperCase() + s.slice(1))`, `z.transform((s) => s.charAt(0).toLowerCase() + s.slice(1))` |  |
| `Schema.isTrimmed / isLowercased / isUppercased / isCapitalized / isUncapitalized` | standard | `z.refine((s) => s === s.trim())`, `.lowercase()`, `.uppercase()`, `.regex(/^[A-Z]/)`, `.regex(/^[^A-Z]/)` |  |
| `split (string to array)` | platform | `z.pipe(z.string(), z.transform((s) => s.split(",")))` |  |
| `Schema.StringFromBase64 / StringFromBase64Url` | platform | `z.pipe(z.base64(), z.transform((s) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)))))`; Node: `Buffer.from(s, "base64url").toString()` |  |
| `Schema.StringFromHex` | platform | `z.pipe(z.hex(), z.transform((s) => Buffer.from(s, "hex").toString()))` |  |
| `Schema.StringFromUriComponent` | platform | `z.pipe(z.string(), z.transform((s) => decodeURIComponent(s)))` |  |
| `Schema.BigIntFromString` | standard | `z.pipe(z.pipe(z.unknown(), z.transform((x) => BigInt(x as string))), z.bigint())`, or `z.pipe(z.string().check(z.regex(/^-?\d+$/)), z.transform((s) => BigInt(s)))` |  |
| `Schema.DateFromString` | standard | `z.pipe(z.iso.datetime(), z.transform((s) => new Date(s)))`, or `z.pipe(z.pipe(z.unknown(), z.transform((x) => new Date(x as string | number))), z.date())` |  |
| `Schema.BigDecimalFromString` | out-of-scope | `z.pipe(z.string().check(z.regex(/^-?\d*\.?\d+$/)), z.transform((s) => new Big(s)))` with a decimal library | P01 mapping |
| `Schema.decodeUnknownSync` | standard | `const user = z.parse(User, input)` | aligned to API ledger packages/effect/Schema#decodeUnknownSync (R-B) |
| `Schema.decodeSync` | standard | `const user = z.parse(User, input)` | aligned to API ledger packages/effect/Schema#decodeSync (R-B) |
| `Schema.decodeUnknownEffect` | package | `decode(Person)(input)` → `Op<Person, ParseError>` | async validators are awaited |
| `Schema.encodeSync` | open | `PersonCodec.encode(value)` (validator-native today) | Q-C08-11: does `@better-effect/schema` offer an encode direction? |
| `Schema.encodeUnknownSync` | open | `PersonCodec.encode(value)` (validator-native today) | Q-C08-11 |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.tryPromise` | core | `airlock({ classify: mapError })((signal) => …)` | same shape (R3 §3) |
| `Effect.mapBoth` | core | `const r = await run(op, deps); r.kind === 'ok' ? onSuccess(r.value) : onFailure(r.error)`; inside an op: `map(mapError(op, f), g)` |  |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.mapError` | core | `mapError(op, f)` |  |
| `Effect.void` | platform | `return` | aligned to API ledger packages/effect/Effect#void (R-B) |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | rejections are defects unless `mapError` is given; aligned to API ledger packages/effect/Effect#promise (R-B) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `run(op, deps, { signal })` → `Result<A, E>`; `settle(op)` when defect/abort must be told apart |  |

## You already have this

A transformation DSL with getters, issues and service parameters. The async version of the example is `await fetch`, followed by an `if`.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `SchemaTransformation.capitalize / uncapitalize` → `z.transform((s) => s.charAt(0).toUpperCase() + s.slice(1))`, `z.transform((s) => s.charAt(0).toLowerCase() + s.slice(1))`
- `split (string to array)` → `z.pipe(z.string(), z.transform((s) => s.split(",")))`
- `Schema.StringFromBase64 / StringFromBase64Url` → `z.pipe(z.base64(), z.transform((s) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)))))`; Node: `Buffer.from(s, "base64url").toString()`
- `Schema.StringFromHex` → `z.pipe(z.hex(), z.transform((s) => Buffer.from(s, "hex").toString()))`
- `Schema.StringFromUriComponent` → `z.pipe(z.string(), z.transform((s) => decodeURIComponent(s)))`

Open standards:

- `Schema.decodeTo` → `z.transform(fn)` (one way), `z.pipe(S, next)` (chain), or `{ schema: z.pipe(from, z.transform(decode)), encode }` (two way)
- `SchemaTransformation.transform` → `{ schema: z.pipe(from, z.transform((a) =>)), encode: (b) => … }`; one way: `z.transform((a) =>)`
- `Schema.decode (single-schema transformation)` → `z.string().check(z.refine(async (u) => await isValid(u), { error: "Invalid username" }))`
- `SchemaGetter.transform` → `z.transform((value) =>)`
- `SchemaGetter.transformEffect` → `z.transform(async (input, ctx) => { … ctx.issues.push({ code: "custom", message: "…", input }); return z.NEVER; })` with `z.safeParseAsync` (needs deps? decode first, then call an op)
- `SchemaGetter.checkEffect` → `z.refine(async (username) => await isValid(username), "Invalid username")` (checks that need deps belong in the op, after `decode`)
- `SchemaGetter.forbidden` → `z.transform((content) => sha256(content))`: a one-way transform has no encode to forbid
- `SchemaIssue.Issue` → `StandardSchemaV1.Issue` (`{ message, path? }`) inside `ParseError.issues`
- `SchemaIssue.InvalidValue` → `ctx.issues.push({ code: "custom", message: "Unsupported color", input: ctx.value })` (surfaces as a Standard Schema issue)
- `Schema.Literals` → `z.enum(["a", "b", "c"])`
- `Schema.Boolean` → `z.boolean()`
- `Schema.FiniteFromString` → `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`, or strictly `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` (two-way form: `{ schema: z.pipe(z.string(), z.transform(Number)), encode: String }`)
- `Schema.Constraint` → `S extends StandardSchemaV1`
- `Schema.Array` → `z.array(z.number())` (add `.readonly()` for a readonly output type)
- `Schema.toType` → the output half of a codec kept as its own const: `const Quantity = z.number().check(z.gte(2))`; type: `z.output<typeof S>` (no projection function; name both halves)
- `Schema.ReadonlySet` → `z.pipe(z.array(item), z.transform((xs) => new Set(xs)))`; in-memory sets: `z.set(item)`
- `Schema.String` → `z.string()`
- `Schema.brand` → `z.string().brand<"UserId">()` (see "Branded values" (P01))
- `Schema.Unknown` → `z.unknown()`
- `Schema.Struct` → `z.object({ name: z.string(), age: z.number() })` (any Standard Schema validator; examples use zod)
- `Schema.Finite` → `z.number()` (`z.number()` rejects `NaN`; add `z.refine((n: number) => Number.isFinite(n))` to reject infinities too)
- `Schema.Trim` → `z.string().check(z.trim())`
- `Schema.Date` → `z.date()` (rejects invalid dates)
- `Schema.fromJsonString` → `z.pipe(jsonText, z.object({ a: z.number() }))` (wrap `JSON.parse` in `try` and push an issue for bad JSON)
- `SchemaTransformation.toLowerCase / toUpperCase` → `z.string().check(z.toLowerCase())`, `z.string().check(z.toUpperCase())`
- `Schema.isTrimmed / isLowercased / isUppercased / isCapitalized / isUncapitalized` → `z.refine((s) => s === s.trim())`, `.lowercase()`, `.uppercase()`, `.regex(/^[A-Z]/)`, `.regex(/^[^A-Z]/)`
- `Schema.BigIntFromString` → `z.pipe(z.pipe(z.unknown(), z.transform((x) => BigInt(x as string))), z.bigint())`, or `z.pipe(z.string().check(z.regex(/^-?\d+$/)), z.transform((s) => BigInt(s)))`
- `Schema.DateFromString` → `z.pipe(z.iso.datetime(), z.transform((s) => new Date(s)))`, or `z.pipe(z.pipe(z.unknown(), z.transform((x) => new Date(x as string | number))), z.date())`

Gone by design:

- `SchemaGetter.passthrough` → `encode: (x) => x` in `z.codec`, or nothing with a one-way `.transform`
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `Effect.void` → `return;`

Out of scope:

- `Schema.BigDecimalFromString` → `z.pipe(z.string().check(z.regex(/^-?\d*\.?\d+$/)), z.transform((s) => new Big(s)))` with a decimal library (P01 mapping)


## Use these instead

Bidirectional codecs with dependency-injected parsers. Most inputs only ever travel one way.

- [zod](https://www.npmjs.com/package/zod) (MIT): schema validation with static types, codecs, JSON Schema output. Implements Standard Schema, so `decode(schema)(input)` accepts it unchanged; plain values in, plain values out.
- [valibot](https://www.npmjs.com/package/valibot) (MIT): modular, tree-shakeable schema validation. Implements Standard Schema; a few hundred bytes per used check, which suits edge workers (C-02).

## Notes and gaps

- OPEN: Q-C08-11 (reused): encode direction in `@better-effect/schema`. If yes, it has to be defined over validator codecs, because Standard Schema v1 only specifies `validate`.

---
<!-- file: web/content/docs/v4/sink/creating.mdx.md -->

# Creating Sinks → better-effect

Upstream page: content/docs/v4/sink/creating.mdx

What it teaches:
- Ready-made consumers: first, last, count, sum, take n, discard all, time the run, run a callback per element
- Consumers that succeed or fail immediately without reading
- Collecting: all, n, while a predicate holds, into a Set or Map (optionally size-limited) by folding
- Folding: reduce, fold with a stop condition, fold up to n elements, and a custom weighted fold used to regroup a stream

Page disposition: platform-note: better-effect page "Streams" (`@better-effect/stream`), section "Common consumers (upstream: Sink constructors: head, last, count, sum, take, collect, reduce, fold, foldUntil, forEach, timed)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Common consumers (upstream: Sink constructors: head, last, count, sum, take, collect, reduce, fold, foldUntil, forEach, timed)". Reason: Each constructor is a `for await` loop with one variable; `collect`, `forEach` and `drain` exist in `@better-effect/stream` for the Op-returning form.

## better-effect page outline

- First / last / count / sum: one variable and a loop
- Collect: `Array.fromAsync`; into a `Set` or `Map`: `new Set(await Array.fromAsync(s))`, or add in the loop with a size check
- Stop conditions: `break`
- Timing: `now()` before and after
- Regrouping by weight: a generator that yields a group when the budget is reached; fixed size: `batch`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const s = () => [1, 2, 2, 3, 4, 4];

let count = 0, sum = 0, last: number | undefined;
for await (const n of s()) { count++; sum += n; last = n; }

const unique = new Set(await Array.fromAsync(s()));          // Set {1, 2, 3, 4}

const byMod = new Map<number, number>();
for await (const n of [1, 3, 2, 3, 1, 5, 1]) byMod.set(n % 3, (byMod.get(n % 3) ?? 0) + n);

// regroup by weight
async function* byWeight<T>(src: AsyncIterable<T>, cost: (x: T) => number, max: number) {
  let group: T[] = [], used = 0;
  for await (const x of src) { group.push(x); used += cost(x); if (used >= max) { yield group; group = []; used = 0; } }
  if (group.length) yield group;
}
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Sink.head` | platform | `let first: number \| undefined; for await (const x of s) { first = x; break; }` | `T \| undefined` replaces Option |
| `Sink.last` | platform | `let last: number \| undefined; for await (const x of s) last = x;` |  |
| `Sink.count` | platform | `let count = 0; for await (const _ of s) count++;` |  |
| `Sink.sum` | platform | `let sum = 0; for await (const n of s) sum += n;` |  |
| `Sink.take` | platform | `const out: number[] = []; for await (const x of s) { out.push(x); if (out.length === n) break; }` | Q-P03-01: operator scope of `@better-effect/stream`; aligned to API ledger (R-B) |
| `Sink.drain` | package | `await use(drain(stream))` from `@better-effect/stream`, or `for await (const _ of s) {}` | N-C08-05 |
| `Sink.timed` | platform | `const t0 = now(); await use(drain(stream)); const ms = now() - t0;` | ambient clock (CC-04); a number of milliseconds; aligned to API ledger packages/effect/Sink#timed (R-B) |
| `Sink.forEach` | package | `await use(forEach(stream, (n) => log(n)))` from `@better-effect/stream`, or `for await (const n of s) console.log(n)` | N-C08-05 |
| `Sink.succeed` | not-needed | `return 0` without reading the stream |  |
| `Sink.fail` | core | `return fail(new X())` without reading the stream |  |
| `Sink.collect` | package | `await Array.fromAsync(stream)` or `await use(collect(stream))` | N-C08-05 |
| `Sink.takeWhile` | platform | `const out = []; for await (const n of s) { if (n === 0) break; out.push(n); }` |  |
| `Sink.reduce` | platform | `let acc = 0; for await (const n of s) acc += n;`; into a Set: `new Set(await Array.fromAsync(s))` |  |
| `Sink.reduceWhile` | platform | `const set = new Set<number>(); for await (const n of s) { if (set.size >= 3) break; set.add(n); }` |  |
| `Sink.fold` | platform | `let sum = 0; for await (const n of s) { if (!(sum <= 10)) break; sum += n; }` |  |
| `Sink.foldUntil` | platform | `let sum = 0, i = 0; for await (const n of s) { sum += n; if (++i === 3) break; }` |  |
| `Sink.map` | platform | `String(await sum(stream))`: an expression on the result |  |
| `Stream.transduce` | platform | `async function* () { let acc = initial; for await (const x of src) { acc = step(acc, x); if (isComplete(acc)) { yield acc; acc = initial; } } yield acc; }` | N-C08-05; aligned to API ledger packages/effect/Stream#transduce (R-B) |
| `Stream.run` | package | `await use(consume(src))` where `const consume = (src: AsyncIterable<T>) => op<{…}>('consume')(async () => { … })` | no Sink type; a consumer is a loop; aligned to API ledger packages/effect/Stream#run (R-B) |
| `Stream.make` | platform | `[1, 2, 3]`: any iterable works with `for await`; `ReadableStream.from([1, 2, 3])` when a stream object is needed |  |
| `Stream.empty` | platform | `[]` |  |
| `Stream.tap` | package | `tap(stream, (x) => console.log(x))` from `@better-effect/stream` | N-C08-05 |
| `Stream.schedule` | core | `async function* () { for await (const x of src) { yield x; await sleep(100); } }` | N-C08-05: spacing comes from a `@better-effect/schedule` policy; aligned to API ledger packages/effect/Stream#schedule (R-B) |
| `Stream.iterate` | platform | `function* () { let n = 1; while (true) { yield n; n = n + 1; } }` | a generator is already lazy and infinite |
| `Stream.runCollect` | package | `await use(collect(stream))` from `@better-effect/stream`, or `await Array.fromAsync(stream)` | N-C08-05 |
| `Schedule.spaced` | package | `@better-effect/schedule` `delay: ms` |  |
| `Option.some` | platform | `x` (the value itself) | `T \| undefined` replaces Option |
| `Option.none` | platform | `undefined` |  |
| `Exit.fail` | core | `err(error)` |  |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Console.log` | platform | `console.log("Hello, World!")` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `run(op, deps, { signal })` → `Result<A, E>`; `settle(op)` when defect/abort must be told apart |  |

## You already have this

A catalogue of pre-written loops: first, last, count, sum. Each is shorter than its import line.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Sink.head` → `let first: number | undefined; for await (const x of s) { first = x; break; }` (`T | undefined` replaces Option)
- `Sink.last` → `let last: number | undefined; for await (const x of s) last = x;`
- `Sink.count` → `let count = 0; for await (const _ of s) count++;`
- `Sink.sum` → `let sum = 0; for await (const n of s) sum += n;`
- `Sink.takeWhile` → `const out = []; for await (const n of s) { if (n === 0) break; out.push(n); }`
- `Sink.reduce` → `let acc = 0; for await (const n of s) acc += n;`; into a Set: `new Set(await Array.fromAsync(s))`
- `Sink.reduceWhile` → `const set = new Set<number>(); for await (const n of s) { if (set.size >= 3) break; set.add(n); }`
- `Sink.fold` → `let sum = 0; for await (const n of s) { if (!(sum <= 10)) break; sum += n; }`
- `Sink.foldUntil` → `let sum = 0, i = 0; for await (const n of s) { sum += n; if (++i === 3) break; }`
- `Sink.map` → `String(await sum(stream))`: an expression on the result
- `Stream.make` → `[1, 2, 3]`: any iterable works with `for await`; `ReadableStream.from([1, 2, 3])` when a stream object is needed
- `Stream.empty` → `[]`
- `Stream.iterate` → `function* () { let n = 1; while (true) { yield n; n = n + 1; } }` (a generator is already lazy and infinite)
- `Option.some` → `x` (the value itself) (`T | undefined` replaces Option)
- `Option.none` → `undefined`
- `Console.log` → `console.log("Hello, World!")`

Gone by design:

- `Sink.succeed` → `return 0` without reading the stream
- `Stream.run` → `for await (const x of stream) { … }`, or a plain function `(src: AsyncIterable<T>) => Promise<A>` (no Sink type; a consumer is a loop)
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)


## Use these instead

Named loops, so you can import what you could have typed.

- Nothing to install: async iterables, generators, `for await`, `Array.fromAsync`, `ReadableStream` / `TransformStream` / `WritableStream`
- [streaming-iterables](https://www.npmjs.com/package/streaming-iterables) (MIT): small operator set over async iterables (`batch`, `buffer`, `parallelMap`, `merge`). Plain functions over `AsyncIterable`; usable today and until `@better-effect/stream` ships.

---
<!-- file: web/content/docs/v4/sink/introduction.mdx.md -->

# Sink: Introduction → better-effect

Upstream page: content/docs/v4/sink/introduction.mdx

What it teaches:
- A sink consumes some number of stream elements and produces one result
- It can fail, can require dependencies, and can leave unconsumed elements (leftovers)
- Running a stream through a sink yields an effect of the sink result

Page disposition: platform-note: better-effect page "Streams" (`@better-effect/stream`), section "Consumers are loops (upstream: Sink, Stream.run)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Consumers are loops (upstream: Sink, Stream.run)". Reason: No Sink type in better-effect: a consumer is `for await` or a function `(src: AsyncIterable<In>) => Promise<A>`; errors and deps belong to the op that contains the loop; byte sinks are `WritableStream`.

## better-effect page outline

- A consumer is a loop; a reusable consumer is a function taking an `AsyncIterable`
- Result, input, error, deps: the function return type, its parameter, and the enclosing op spec
- Leftovers: whatever remains in the iterator you stopped pulling from
- Writing somewhere: `stream.pipeTo(writable, { signal })`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const takeTwo = async (src: AsyncIterable<number>) => {
  const out: number[] = [];
  for await (const n of src) { out.push(n); if (out.length === 2) break; }
  return out;
};
await takeTwo([1, 2, 3]);   // [1, 2]
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Sink (the type)` | not-needed | `(src: AsyncIterable<In>) => Promise<A>` | errors and deps come from the enclosing op |
| `Stream.run` | package | `await use(consume(src))` where `const consume = (src: AsyncIterable<T>) => op<{…}>('consume')(async () => { … })` | no Sink type; a consumer is a loop; aligned to API ledger packages/effect/Stream#run (R-B) |
| `Sink.take` | platform | `const out: number[] = []; for await (const x of s) { out.push(x); if (out.length === n) break; }` | Q-P03-01: operator scope of `@better-effect/stream`; aligned to API ledger (R-B) |
| `Stream.make` | platform | `[1, 2, 3]`: any iterable works with `for await`; `ReadableStream.from([1, 2, 3])` when a stream object is needed |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

`Sink<A, In, L, E, R>`. Five type parameters to describe a `for` loop that returns something.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Stream.make` → `[1, 2, 3]`: any iterable works with `for await`; `ReadableStream.from([1, 2, 3])` when a stream object is needed

Gone by design:

- `Sink (the type)` → `(src: AsyncIterable<In>) => Promise<A>` (errors and deps come from the enclosing op)
- `Stream.run` → `for await (const x of stream) { … }`, or a plain function `(src: AsyncIterable<T>) => Promise<A>` (no Sink type; a consumer is a loop)


## Use these instead

A type for the receiving end of a loop.

- Nothing to install: async iterables, generators, `for await`, `Array.fromAsync`, `ReadableStream` / `TransformStream` / `WritableStream`
- [streaming-iterables](https://www.npmjs.com/package/streaming-iterables) (MIT): small operator set over async iterables (`batch`, `buffer`, `parallelMap`, `merge`). Plain functions over `AsyncIterable`; usable today and until `@better-effect/stream` ships.

---
<!-- file: web/content/docs/v4/sink/leftovers.mdx.md -->

# Sink leftovers → better-effect

Upstream page: content/docs/v4/sink/leftovers.mdx

What it teaches:
- A sink that stops early leaves unconsumed elements
- They can be surfaced in the result or explicitly discarded

Page disposition: platform-note: better-effect page "Streams" (`@better-effect/stream`), section "Stopping early and what remains (upstream: Sink leftovers, Sink.mapEnd, Sink.ignoreLeftover)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Stopping early and what remains (upstream: Sink leftovers, Sink.mapEnd, Sink.ignoreLeftover)". Reason: With the iterator protocol the remainder stays in the iterator: keep pulling to use it, or `break` / `return()` to discard it and release the source.

## better-effect page outline

- Take the iterator once: `const it = stream[Symbol.asyncIterator]()`
- Consume part with `it.next()`; the rest is still there for the next consumer
- Discard: `await it.return?.()` (what `break` does in `for await`)
- Note: `for await` closes the iterator on `break`; to continue later, pull manually

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const it = [1, 2, 3, 4, 5][Symbol.iterator]();
const head: number[] = [];
while (head.length < 3) { const r = it.next(); if (r.done) break; head.push(r.value); }
const rest = [...it];          // [4, 5]: the leftovers
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Sink.mapEnd` | platform | `const rest = await Array.fromAsync({ [Symbol.asyncIterator]: () => it });` after the partial read | the remainder is the same iterator |
| `Sink.ignoreLeftover` | not-needed | Nothing to write; there are no leftovers. `break` stops the source | also releases the source; aligned to API ledger packages/effect/Sink#ignoreLeftover (R-B) |
| `Sink.take` | platform | `const out: number[] = []; for await (const x of s) { out.push(x); if (out.length === n) break; }` | Q-P03-01: operator scope of `@better-effect/stream`; aligned to API ledger (R-B) |
| `Sink.head` | platform | `let first: number \| undefined; for await (const x of s) { first = x; break; }` | `T \| undefined` replaces Option |
| `Stream.run` | package | `await use(consume(src))` where `const consume = (src: AsyncIterable<T>) => op<{…}>('consume')(async () => { … })` | no Sink type; a consumer is a loop; aligned to API ledger packages/effect/Stream#run (R-B) |
| `Stream.make` | platform | `[1, 2, 3]`: any iterable works with `for await`; `ReadableStream.from([1, 2, 3])` when a stream object is needed |  |
| `Option.some` | platform | `x` (the value itself) | `T \| undefined` replaces Option |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

Leftovers need a type parameter when the loop is hidden. When you hold the iterator, they are just what is still in it.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Sink.mapEnd` → `const rest = await Array.fromAsync({ [Symbol.asyncIterator]: () => it });` after the partial read (the remainder is the same iterator)
- `Sink.ignoreLeftover` → `await it.return?.()`, or simply `break` in `for await` (also releases the source)
- `Sink.head` → `let first: number | undefined; for await (const x of s) { first = x; break; }` (`T | undefined` replaces Option)
- `Stream.make` → `[1, 2, 3]`: any iterable works with `for await`; `ReadableStream.from([1, 2, 3])` when a stream object is needed
- `Option.some` → `x` (the value itself) (`T | undefined` replaces Option)

Gone by design:

- `Stream.run` → `for await (const x of stream) { … }`, or a plain function `(src: AsyncIterable<T>) => Promise<A>` (no Sink type; a consumer is a loop)


## Use these instead

A fifth type parameter for "the rest".

- Nothing to install: async iterables, generators, `for await`, `Array.fromAsync`, `ReadableStream` / `TransformStream` / `WritableStream`
- [streaming-iterables](https://www.npmjs.com/package/streaming-iterables) (MIT): small operator set over async iterables (`batch`, `buffer`, `parallelMap`, `merge`). Plain functions over `AsyncIterable`; usable today and until `@better-effect/stream` ships.

---
<!-- file: web/content/docs/v4/sink/operations.mdx.md -->

# Sink Operations → better-effect

Upstream page: content/docs/v4/sink/operations.mdx

What it teaches:
- Adapting a sink to a different input type by transforming inputs before it sees them
- Transforming a sink result
- Filtering before a sink by filtering the stream, then regrouping with a sink applied repeatedly

Page disposition: platform-note: better-effect page "Streams" (`@better-effect/stream`), section "Adapting a consumer (upstream: Sink.mapInput, Sink.map, Stream.transduce)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Adapting a consumer (upstream: Sink.mapInput, Sink.map, Stream.transduce)". Reason: A consumer is a function over an async iterable: adapt its input with `map` / `filter` on the stream, its output with an expression on the result.

## better-effect page outline

- Input side: `sum(map(strings, Number.parseFloat))`
- Output side: `String(await sum(…))`
- Filter then group: `batch(filter(stream, (n) => n > 0), { size: 3 })`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const sum = async (src: AsyncIterable<number> | Iterable<number>) => { let t = 0; for await (const n of src) t += n; return t; };

const total = String(await sum(map(["1", "2", "3", "4", "5"], Number.parseFloat)));   // "15"
const groups = await Array.fromAsync(batch(filter(numbers, (n) => n > 0), { size: 3 }));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Sink.mapInput` | package | `sum(map(strings, (s) => Number.parseFloat(s)))`: `map` from `@better-effect/stream` on the input | N-C08-05 |
| `Sink.map` | platform | `String(await sum(stream))`: an expression on the result |  |
| `Sink.sum` | platform | `let sum = 0; for await (const n of s) sum += n;` |  |
| `Sink.take` | platform | `const out: number[] = []; for await (const x of s) { out.push(x); if (out.length === n) break; }` | Q-P03-01: operator scope of `@better-effect/stream`; aligned to API ledger (R-B) |
| `Stream.transduce` | platform | `async function* () { let acc = initial; for await (const x of src) { acc = step(acc, x); if (isComplete(acc)) { yield acc; acc = initial; } } yield acc; }` | N-C08-05; aligned to API ledger packages/effect/Stream#transduce (R-B) |
| `Stream.filter` | package | `filter(stream, (n) => n > 0)` from `@better-effect/stream` | N-C08-05 |
| `Stream.fromIterable` | platform | the iterable itself, or `ReadableStream.from(iterable)` |  |
| `Stream.make` | platform | `[1, 2, 3]`: any iterable works with `for await`; `ReadableStream.from([1, 2, 3])` when a stream object is needed |  |
| `Stream.run` | package | `await use(consume(src))` where `const consume = (src: AsyncIterable<T>) => op<{…}>('consume')(async () => { … })` | no Sink type; a consumer is a loop; aligned to API ledger packages/effect/Stream#run (R-B) |
| `Stream.runCollect` | package | `await use(collect(stream))` from `@better-effect/stream`, or `await Array.fromAsync(stream)` | N-C08-05 |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

`mapInput`: transform what goes into the loop. Also known as doing it before the loop.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Sink.map` → `String(await sum(stream))`: an expression on the result
- `Sink.sum` → `let sum = 0; for await (const n of s) sum += n;`
- `Stream.fromIterable` → the iterable itself, or `ReadableStream.from(iterable)`
- `Stream.make` → `[1, 2, 3]`: any iterable works with `for await`; `ReadableStream.from([1, 2, 3])` when a stream object is needed

Gone by design:

- `Stream.run` → `for await (const x of stream) { … }`, or a plain function `(src: AsyncIterable<T>) => Promise<A>` (no Sink type; a consumer is a loop)


## Use these instead

Contravariant mapping, for a loop.

- Nothing to install: async iterables, generators, `for await`, `Array.fromAsync`, `ReadableStream` / `TransformStream` / `WritableStream`
- [streaming-iterables](https://www.npmjs.com/package/streaming-iterables) (MIT): small operator set over async iterables (`batch`, `buffer`, `parallelMap`, `merge`). Plain functions over `AsyncIterable`; usable today and until `@better-effect/stream` ships.

---
<!-- file: web/content/docs/v4/state-management/ref.mdx.md -->

# Ref → better-effect

Upstream page: content/docs/v4/state-management/ref.mdx

What it teaches:
- A mutable cell with get, set and update, each an effect
- A counter object built on a cell
- Concurrent tasks updating one cell safely
- Passing the cell around as a service
- Two background tasks appending to the same list

Page disposition: platform-note: better-effect page "Coordination primitives" (`@better-effect/sync`), section "Shared state is a variable (upstream: Ref)"

Target: better-effect page "Coordination primitives" (`@better-effect/sync`), section "Shared state is a variable (upstream: Ref)". Reason: G1 parity table: no `Ref`, plain variables. Synchronous updates cannot interleave on a single-threaded event loop; updates that span an `await` use `semaphore(1)` (next section).

## better-effect page outline

- State is a variable in a closure, or a field on an object in deps
- Why this is safe: no preemption between awaits (DL-01)
- The rule: read-modify-write must not span an `await`; if it must, take `semaphore(1)`
- Sharing: put the state object in deps; tests pass a fresh one
- Concurrent appends from spawned ops into one array
- Across workers or processes this does not apply: use the store

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const makeCounter = () => {
  let value = 0;
  return { inc: () => { value += 1; }, dec: () => { value -= 1; }, get: () => value };
};

// shared through deps
const bump = op<{ deps: { state: { value: number } } }>('bump')(async ({ deps }) => { deps.state.value += 1; });
const state = { value: 0 };
await run(all([bump, bump, bump], { concurrency: "unbounded" }), { state });   // state.value === 3

// two concurrent writers, one array
const names: string[] = [];
await use(scope(async (group) => {
  group.spawn(readNamesFromInput(names));
  group.spawn(op()(async ({ sleep }) => { for (const n of ["John", "Jane"]) { names.push(n); await sleep(1000); } }));
}, { onExit: 'abort' }));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Ref.make` | platform | `let value = 0` (or `const state = { value: 0 }` when shared) | G1: no Ref |
| `Ref.get` | platform | `value` |  |
| `Ref.update` | platform | `value += 1` | atomic: nothing runs between the read and the write |
| `Ref.Ref` | platform | `{ value: number }` | a mutable box type, when one must be passed around |
| `Context.Service` | not-needed | `deps: { state: { value: number } }` in the op spec | no service tags (CC-03); disposition aligned to API ledger (R-B) |
| `Effect.provideServiceEffect` | core | `provide(program, { state: { value: 0 } })` | creating a variable is not an effect |
| `Effect.provideService` | core | `provide(op, { name: impl })` |  |
| `Chunk.empty / append` | platform | `const names: string[] = []`, `names.push(name)` |  |
| `Effect.zip` | core | `const [a, b] = await use(all([x, y], { concurrency: "unbounded" }))` |  |
| `Effect.map` | core | `map(op, f)` or an expression after `await use(op)` | single call shape, no dual form |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#log (R-B) |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | rejections are defects unless `mapError` is given; aligned to API ledger packages/effect/Effect#promise (R-B) |
| `Effect.forkChild` | core | `group.spawn(op)` inside `scope` | child signal linked to the scope |
| `Fiber.join` | core | `await` the handle returned by `group.spawn` | typed failure propagates to the scope |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `node:readline question` | platform | `const rl = readline.createInterface({ input, output }); const name = await rl.question("Name: ", { signal });` from `node:readline/promises` | promise API with `signal`; no wrapper |

## You already have this

A mutable reference whose every read and write is an effect, introduced because variables "can introduce bugs". JavaScript runs one thing at a time between awaits; the variable was fine.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Ref.make` → `let value = 0` (or `const state = { value: 0 }` when shared) (G1: no Ref)
- `Ref.get` → `value`
- `Ref.update` → `value += 1` (atomic: nothing runs between the read and the write)
- `Ref.Ref` → `{ value: number }` (a mutable box type, when one must be passed around)
- `Chunk.empty / append` → `const names: string[] = []`, `names.push(name)`
- `node:readline question` → `const rl = readline.createInterface({ input, output }); const name = await rl.question("Name: ", { signal });` from `node:readline/promises` (promise API with `signal`; no wrapper)

Open standards:

- `Effect.log` → `deps.log.info("msg", { key })` (your logger as a dep) or `logs.getLogger("app").emit({ body: "msg" })` from `@opentelemetry/api-logs` (no logger shipped (CC-07))


## Use these instead

A cell type for a language that already has `let`.

- Nothing to install: `let`, object fields, `Map`, arrays; a closure or a deps field to share them
- [immer](https://www.npmjs.com/package/immer) (MIT): immutable updates written as mutations. Optional: for state you hand out as snapshots; plain functions, no runtime.
- [@preact/signals-core](https://www.npmjs.com/package/@preact/signals-core) (MIT): observable values with computed derivations. Optional: when other code must react to changes (see the observable values section); framework-free.

---
<!-- file: web/content/docs/v4/state-management/subscriptionref.mdx.md -->

# SubscriptionRef → better-effect

Upstream page: content/docs/v4/state-management/subscriptionref.mdx

What it teaches:
- A cell that also exposes a stream of its current value followed by every later change
- A producer keeps updating the value while several consumers each take some number of changes
- Consumers only see a stream and the producer only sees a cell, so both stay unaware of each other

Page disposition: merge into better-effect page "Coordination primitives" (`@better-effect/sync`), section "Observable values (upstream: SubscriptionRef, SubscriptionRef.changes)"

Target: better-effect page "Coordination primitives" (`@better-effect/sync`), section "Observable values (upstream: SubscriptionRef, SubscriptionRef.changes)". Reason: Capability is real (current value plus change stream) but has no home in G2; C09 left `SubscriptionRef` open. Recorded as an open decision with what to write today.

## better-effect page outline

- What is wanted: read the current value, be told about each change
- Today: variable + `EventTarget`, wrapped in an `async function*` that yields the current value first
- Or a fan-out `channel` when every change must be delivered (P02 open question on fan-out)
- Consumers take an `AsyncIterable<T>`; producers get a setter
- UI code: use the framework signal or store instead

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const observable = <T>(initial: T) => {
  let value = initial;
  const events = new EventTarget();
  return {
    get: () => value,
    set(next: T) { value = next; events.dispatchEvent(new Event("change")); },
    async *changes(signal: AbortSignal): AsyncIterable<T> {
      yield value;                                       // current value first
      while (!signal.aborted) {
        await new Promise((resolve) => events.addEventListener("change", resolve, { once: true, signal }));
        yield value;                                     // latest value; intermediate ones may be skipped
      }
    },
  };
};

const counter = observable(0);
const client = (changes: AsyncIterable<number>, n: number) => op()(async () => {
  const seen: number[] = [];
  for await (const v of changes) { seen.push(v); if (seen.length === n) break; }
  return seen;
});
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `SubscriptionRef.make` | open | `let value = 0; const events = new EventTarget();` | C09: `@better-effect/sync` observable value? Decision pending |
| `SubscriptionRef.SubscriptionRef` | open | `{ get(): T; set(next: T): void; changes(signal: AbortSignal): AsyncIterable<T> }` | the shape an `observable<T>()` would have |
| `SubscriptionRef.get` | platform | `state.current` | observable helper itself is Q-C12-01 |
| `SubscriptionRef.update` | new-in-be | `const next = f(state.current); state.current = next; changes.tryPublish(next)` | synchronous, so atomic; Q-C12-01 |
| `SubscriptionRef.changes` | open | `counter.changes(signal)`: an async generator yielding the current value, then one value per change event | latest-value semantics; every-change delivery needs a fan-out channel |
| `Stream.Stream` | standard | `AsyncIterable<T>` (or `ReadableStream<T>`) | no `E` or `R` on the stream type; typed stream failure is Q-C08-10 |
| `Stream.runCollect` | package | `await use(collect(stream))` from `@better-effect/stream`, or `await Array.fromAsync(stream)` | N-C08-05 |
| `Stream.take` | new-in-be | `take(src, 10)` | Q-P03-01: operator scope of `@better-effect/stream`; N-C12-01 (settles Q-P03-01 for this operator) |
| `Stream.iterate` | platform | `function* () { let n = 1; while (true) { yield n; n = n + 1; } }` | a generator is already lazy and infinite |
| `Random.nextIntBetween` | platform | `min + Math.floor(Math.random() * (max - min))` |  |
| `Random.withSeed` | open | `deps: { random: () => number }` with a seeded generator passed in tests | randomness as a dep when it must be deterministic; Q-C10-05 |
| `Effect.forever` | platform | `while (!signal.aborted) { await use(op); }` | a loop, ended by the signal |
| `Effect.forkChild` | core | `group.spawn(op)` inside `scope` | child signal linked to the scope |
| `Fiber.interrupt` | open | `controller.abort()` on the `AbortController` whose signal the op was started with | Q-C09-01 (abort handle on spawn) |
| `Effect.all` | core | `all(ops, { concurrency })` | runs inside a scope; children get linked signals |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.map` | core | `map(op, f)` or an expression after `await use(op)` | single call shape, no dual form |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

A reference you can subscribe to, built on a reference you can synchronise, built on a reference. The DOM calls the first one `EventTarget`.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Stream.iterate` → `function* () { let n = 1; while (true) { yield n; n = n + 1; } }` (a generator is already lazy and infinite)
- `Random.nextIntBetween` → `min + Math.floor(Math.random() * (max - min))`
- `Random.withSeed` → `deps: { random: () => number }` with a seeded generator passed in tests (randomness as a dep when it must be deterministic)
- `Effect.forever` → `while (!signal.aborted) { await use(op); }` (a loop, ended by the signal)
- `Fiber.interrupt` → `controller.abort()` on the `AbortController` whose signal the op was started with

Open standards:

- `Stream.Stream` → `AsyncIterable<T>` (or `ReadableStream<T>`) (no `E` or `R` on the stream type; typed stream failure is Q-C08-10)


## Use these instead

Until `@better-effect/sync` decides, reactive values are a solved problem elsewhere.

- Nothing to install: a variable plus `EventTarget`, exposed as an async generator
- [@preact/signals-core](https://www.npmjs.com/package/@preact/signals-core) (MIT): signals: `signal(0)`, `effect`, `computed`. Framework-free and tiny; the value stays a plain property read.
- [nanostores](https://www.npmjs.com/package/nanostores) (MIT): small observable stores with `subscribe` / `listen`. No runtime to adopt; stores are plain objects.
- [rxjs](https://www.npmjs.com/package/rxjs) (Apache-2.0): `BehaviorSubject` and the full operator set. When you need the operators; observables are async-iterable through a small bridge.

## Notes and gaps

- OPEN: Reused from C09 (`index#SubscriptionRef`): does `@better-effect/sync` get an observable value (`observable<T>(initial)` with `get`, `set`, `changes(signal)`), or do docs point to `EventTarget` and framework signals? If added: latest-value (may skip) or every-change (buffered, needs a capacity and overflow mode like `channel`)?

---
<!-- file: web/content/docs/v4/state-management/synchronizedref.mdx.md -->

# SynchronizedRef → better-effect

Upstream page: content/docs/v4/state-management/synchronizedref.mdx

What it teaches:
- A cell whose update function may itself be an effect (for example a database read)
- Such updates run one at a time, so concurrent tasks cannot interleave inside the read-compute-write
- Example: four tasks fetch a value concurrently-limited and append to one shared list

Page disposition: merge into better-effect page "Coordination primitives" (`@better-effect/sync`), section "Serialised async updates (upstream: SynchronizedRef.updateEffect): semaphore(1) around a variable"

Target: better-effect page "Coordination primitives" (`@better-effect/sync`), section "Serialised async updates (upstream: SynchronizedRef.updateEffect): semaphore(1) around a variable". Reason: The only thing this type adds over a variable is mutual exclusion across an `await`; `@better-effect/sync` `semaphore(1)` provides exactly that.

## better-effect page outline

- The hazard: `state = f(state, await fetch())` from two tasks loses an update
- Critical section: `await using _ = await lock.acquire({ signal })`
- Shorter: `lock.with(op)`
- Prefer computing outside and assigning synchronously when the update does not depend on the previous value
- Fairness and cancellation of waiters

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
let ages: number[] = [];
const lock = semaphore(1);

const task = (id: number) => op<{ deps: { users: Users } }>('task')(async ({ use, signal }) => {
  await using _ = await lock.acquire({ signal });   // one updater at a time
  const age = await use(getUserAge(id));
  ages = ages.concat(age);
});

await use(all([task(1), task(2), task(3), task(4)], { concurrency: 2 }));
// ages holds all four values
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `SynchronizedRef.make` | package | `let ages: number[] = []; const lock = semaphore(1);` | `semaphore` from `@better-effect/sync` |
| `SynchronizedRef.get` | platform | `ages` |  |
| `SynchronizedRef.updateEffect` | package | `await using _ = await lock.acquire({ signal }); ages = ages.concat(await use(getUserAge(id)));` | or `lock.with(updateOp)` (P02 semaphore mapping) |
| `Effect.all` | core | `all(ops, { concurrency })` | runs inside a scope; children get linked signals |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.delay` | core | `await sleep(ms); await use(op);` |  |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#log (R-B) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

A second kind of reference, for when the first kind meets `await`.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `SynchronizedRef.get` → `ages`

Open standards:

- `Effect.log` → `deps.log.info("msg", { key })` (your logger as a dep) or `logs.getLogger("app").emit({ body: "msg" })` from `@opentelemetry/api-logs` (no logger shipped (CC-07))

Gone by design:

- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)


## Use these instead

A mutex with a value glued to it.

- Nothing to install: `semaphore(1)` from `@better-effect/sync` plus a variable
- [async-mutex](https://www.npmjs.com/package/async-mutex) (MIT): promise mutex and semaphore. For code outside ops; `runExclusive(fn)` is the same critical section.
- [p-queue](https://www.npmjs.com/package/p-queue) (MIT): promise queue with a concurrency limit. `new PQueue({ concurrency: 1 })` serialises updates and accepts `AbortSignal`.

---
<!-- file: web/content/docs/v4/stream/consuming-streams.mdx.md -->

# Consuming Streams → better-effect

Upstream page: content/docs/v4/stream/consuming-streams.mdx

What it teaches:
- Collect every element into an array
- Run a callback per element
- Reduce to one value; stop early with a per-element predicate and a local accumulator
- Hand the stream to a sink

Page disposition: merge into better-effect page "Streams" (`@better-effect/stream`), section "Consuming (upstream: Stream.runCollect, runForEach, runFold, runForEachWhile, Stream.run)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Consuming (upstream: Stream.runCollect, runForEach, runFold, runForEachWhile, Stream.run)". Reason: Consumption is `for await`; `@better-effect/stream` terminal helpers `collect`, `forEach`, `drain` exist for the Op-returning form (N-C08-05).

## better-effect page outline

- `for await (const x of stream)`: the default
- Collect: `Array.fromAsync(stream)` or `collect(stream)`
- Per element with an op: `forEach(stream, f)`
- Fold: a variable; early exit: `break` (the source is told to stop)
- Cancellation: the loop ends when `signal` aborts if the source honours it; `takeUntil(stream, signal)` forces it

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const total = op()(async () => {
  let acc = 0;
  for await (const n of [1, 2, 3, 4, 5]) {
    acc += n;
    if (acc > 3) break;        // early exit; acc === 6
  }
  return acc;
});

const all = await Array.fromAsync(source());
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Stream.runCollect` | package | `await use(collect(stream))` from `@better-effect/stream`, or `await Array.fromAsync(stream)` | N-C08-05 |
| `Stream.runForEach` | package | `await use(forEach(stream, f))` from `@better-effect/stream`, or `for await (const n of stream) console.log(n)` | N-C08-05 |
| `Stream.runFold` | platform | `let acc = 0; for await (const n of stream) acc += n;` | a fold is a variable and a loop |
| `Stream.runForEachWhile` | platform | `for await (const n of s) { acc += n; if (acc > 3) break; }` | `break` calls the iterator `return()`, so the source cleans up |
| `Stream.run` | package | `await use(consume(src))` where `const consume = (src: AsyncIterable<T>) => op<{…}>('consume')(async () => { … })` | no Sink type; a consumer is a loop; aligned to API ledger packages/effect/Stream#run (R-B) |
| `Sink.sum` | platform | `let sum = 0; for await (const n of s) sum += n;` |  |
| `Stream.make` | platform | `[1, 2, 3]`: any iterable works with `for await`; `ReadableStream.from([1, 2, 3])` when a stream object is needed |  |
| `Effect.suspend` | not-needed | `const good = op()(async () => i++)`: the body runs on every call | a function is already suspended |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.map` | core | `map(op, f)` or an expression after `await use(op)` | single call shape, no dual form |
| `Console.log` | platform | `console.log("Hello, World!")` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

Four ways to run a stream. `for await` was not on the list.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Stream.runFold` → `let acc = 0; for await (const n of stream) acc += n;` (a fold is a variable and a loop)
- `Stream.runForEachWhile` → `for await (const n of s) { acc += n; if (acc > 3) break; }` (`break` calls the iterator `return()`, so the source cleans up)
- `Sink.sum` → `let sum = 0; for await (const n of s) sum += n;`
- `Stream.make` → `[1, 2, 3]`: any iterable works with `for await`; `ReadableStream.from([1, 2, 3])` when a stream object is needed
- `Console.log` → `console.log("Hello, World!")`

Gone by design:

- `Stream.run` → `for await (const x of stream) { … }`, or a plain function `(src: AsyncIterable<T>) => Promise<A>` (no Sink type; a consumer is a loop)
- `Effect.suspend` → `const good = op()(async () => i++)`: the body runs on every call (a function is already suspended)
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)


## Use these instead

`runFold`, `runForEachWhile`, `run(sink)`: one loop, three passports.

- Nothing to install: async iterables, generators, `for await`, `Array.fromAsync`, `ReadableStream` / `TransformStream` / `WritableStream`
- [streaming-iterables](https://www.npmjs.com/package/streaming-iterables) (MIT): small operator set over async iterables (`batch`, `buffer`, `parallelMap`, `merge`). Plain functions over `AsyncIterable`; usable today and until `@better-effect/stream` ships.

---
<!-- file: web/content/docs/v4/stream/creating.mdx.md -->

# Creating Streams → better-effect

Upstream page: content/docs/v4/stream/creating.mdx

What it teaches:
- Constructors from literal values, ranges, iteration of a function, arrays and iterables
- Lifting one effect, an effect that returns an iterable, or an async iterable (with an error mapper)
- Adapting a callback API: the callback receives a queue to offer to, fail or end
- Repetition: a value forever, a stream on a schedule, an effect repeatedly, with a done signal to stop
- Ticks at an interval; unfolding from state; pagination where each step returns a batch plus the next cursor
- Streams from queues, pub/sub hubs and schedules; a scoped constructor tying a resource to the stream

Page disposition: merge into better-effect page "Streams" (`@better-effect/stream`), section "Sources (upstream: Stream constructors: make, range, iterate, fromEffect, callback, fromAsyncIterable, unfold, paginate, tick, fromQueue)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Sources (upstream: Stream constructors: make, range, iterate, fromEffect, callback, fromAsyncIterable, unfold, paginate, tick, fromQueue)". Reason: Sources are platform values: arrays, generators, async generators, `ReadableStream`; only op-lifting touches better-effect.

## better-effect page outline

- Literal and finite sources: arrays and iterables
- Infinite and stateful sources: generators (`iterate`, `unfold` are loops with a variable)
- From an op: `yield await use(op)`; from an op returning a list: `yield* await use(op)`
- Callback APIs: `new ReadableStream({ start(controller) { … }, cancel() { … } })`, or a `channel`
- Pagination: `do { page = await use(fetchPage(cursor)); yield* page.items; cursor = page.nextCursor; } while (cursor !== undefined)`
- Ticks: `setInterval` from `node:timers/promises` is async-iterable; portable form uses ambient `sleep`
- From a `channel`: it is already async-iterable
- Resources: `await using` inside the generator

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
// pagination: a batch per step, then the next cursor
const users = (start: number) => op<{ deps: { api: Api } }>('users')(async ({ use }) =>
  (async function* () {
    let cursor: number | undefined = start;
    while (cursor !== undefined) {
      const page = await use(fetchUsers(cursor));
      yield* page.items;
      cursor = page.nextCursor;
    }
  })());

// callback API to stream
const events = (source: Emitter) => new ReadableStream<number>({
  start(controller) {
    source.on("data", (n) => controller.enqueue(n));
    source.on("end", () => controller.close());
    source.on("error", (e) => controller.error(e));
  },
  cancel() { source.removeAllListeners(); },
});

// ticks
async function* tick(ms: number, sleep: (ms: number) => Promise<void>) { while (true) { yield; await sleep(ms); } }
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Stream.make` | platform | `[1, 2, 3]`: any iterable works with `for await`; `ReadableStream.from([1, 2, 3])` when a stream object is needed |  |
| `Stream.empty` | platform | `[]` |  |
| `Stream.succeed` | platform | `[value]` |  |
| `Stream.range` | platform | `Array.from({ length: max - min + 1 }, (_, i) => min + i)` | or a three-line generator for large ranges |
| `Stream.iterate` | platform | `function* () { let n = 1; while (true) { yield n; n = n + 1; } }` | a generator is already lazy and infinite |
| `Stream.scoped` | platform | `async function* () { await using file = await openFile(); yield* file.lines(); }` | the resource lives as long as the generator (CC-05) |
| `Stream.fail` | open | `throw new Error("Uh oh!")` inside the generator (today a defect) | Q-C08-10: how does a stream end with a typed failure? |
| `Stream.Stream` | standard | `AsyncIterable<T>` (or `ReadableStream<T>`) | no `E` or `R` on the stream type; typed stream failure is Q-C08-10 |
| `Stream.runCollect` | package | `await use(collect(stream))` from `@better-effect/stream`, or `await Array.fromAsync(stream)` | N-C08-05 |
| `Stream.take` | new-in-be | `take(src, 10)` | Q-P03-01: operator scope of `@better-effect/stream`; N-C12-01 (settles Q-P03-01 for this operator) |
| `Stream.fromArray / fromArrays` | platform | `[1, 2, 3]`, `[...a, ...b]` |  |
| `Stream.fromEffect` | core | `async function* () { yield await use(op); }` inside the op body |  |
| `Stream.fromIterable` | platform | the iterable itself, or `ReadableStream.from(iterable)` |  |
| `Stream.fromIterableEffect` | core | `async function* () { yield* await use(getUsers); }` |  |
| `Stream.callback` | standard | `new ReadableStream<T>({ start(c) { source.on("data", (x) => c.enqueue(x)); source.on("end", () => c.close()); }, cancel() { source.destroy(); } })` | backpressure via `highWaterMark`; or `channel` from `@better-effect/sync`; aligned to API ledger packages/effect/Stream#callback (R-B) |
| `Queue.offer / offerUnsafe` | platform | `controller.enqueue(n)` |  |
| `Queue.end / endUnsafe` | platform | `controller.close()` |  |
| `Queue.fail / failCause / failCauseUnsafe` | platform | `controller.error(new Error("…"))` | one error channel on a platform stream |
| `Stream.fromAsyncIterable` | platform | The async iterable itself | errors: `try { for await … } catch (e) { return fail(new SourceFailed({ cause: e })) }`; aligned to API ledger packages/effect/Stream#fromAsyncIterable (R-B) |
| `Stream.provideService` | not-needed | Nothing to write; the generator closes over `deps` of the enclosing op body | streams carry no requirements; aligned to API ledger packages/effect/Stream#provideService (R-B) |
| `Context.Service` | not-needed | `deps: { db: Db }` in the op spec, with `interface Db { … }` | no service tags (CC-03); disposition aligned to API ledger (R-B) |
| `Stream.forever` | platform | `function* () { while (true) yield 0; }` |  |
| `Stream.repeat` | package | `async function* () { for (let i = 0; ; i++) { yield* open(); const d = policy(i); if (d === undefined) return; await sleep(d); } }` | the source must be re-creatable: a function returning an iterable; aligned to API ledger packages/effect/Stream#repeat (R-B) |
| `Stream.fromEffectRepeat` | core | `async function* () { while (!signal.aborted) yield await use(op); }` |  |
| `Schedule.forever` | package | `repeat(poll, { delay: 5_000 })` (ends when the signal aborts) | aligned to API ledger packages/effect/Schedule#forever (R-B) |
| `Cause.done` | platform | `return` from the generator | ending a generator is the done signal |
| `Stream.tick` | core | `async function* () { for (;;) { yield; await sleep(1000); } }` | the `sleep` form follows `fakeClock`; aligned to API ledger packages/effect/Stream#tick (R-B) |
| `Stream.unfold` | platform | `async function* () { let n = 1; while (true) { yield n; n = n + 1; } }` | state is a local variable |
| `Stream.paginate` | core | `async function* () { let cursor: string \| undefined; do { const page = await use(fetchPage(cursor)); yield* page.items; cursor = page.next; } while (cursor !== undefined); }` | aligned to API ledger packages/effect/Stream#paginate (R-B) |
| `Option.fromUndefinedOr` | platform | `page.nextCursor` (already `number \| undefined`) |  |
| `Option.some` | platform | `x` (the value itself) | `T \| undefined` replaces Option |
| `Option.none` | platform | `undefined` |  |
| `Stream.fromQueue / fromPubSub` | package | `for await (const x of ch) { … }`: a `@better-effect/sync` `channel` is async-iterable | P02 queue mapping; fan-out open in P02 |
| `Stream.fromSchedule` | package | `async function* () { for (let i = 0; ; i++) { const d = policy(i); if (d === undefined) return; await sleep(d); yield i; } }` | aligned to API ledger packages/effect/Stream#fromSchedule (R-B) |
| `Schedule.spaced` | package | `@better-effect/schedule` `delay: ms` |  |
| `Schedule.upTo` | package | `{ times: 4 }`; for elapsed time `maxElapsed(30_000, policy)` | G2 `@better-effect/schedule` |
| `Random.nextInt` | platform | `crypto.getRandomValues(new Uint32Array(1))[0]` | Q-C10-05 only concerns ambient/seeded random |
| `Random.nextBoolean` | platform | `Math.random() < 0.5` | Q-C10-05 only concerns ambient/seeded random |
| `Effect.acquireUseRelease` | platform | `await using dir = await tempDir(); return work(dir.path)` | R3 §3; aligned to API ledger packages/effect/Effect#acquireUseRelease (R-B) |
| `Effect.sync` | platform | the statement itself, inside the body | the body is already deferred; wrapping a statement in a thunk adds nothing; aligned to API ledger packages/effect/Effect#sync (R-B) |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | two statements, in order, like the name says; aligned to API ledger packages/effect/Effect#andThen (R-B) |
| `Effect.map` | core | `map(op, f)` or an expression after `await use(op)` | single call shape, no dual form |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Console.log` | platform | `console.log("Hello, World!")` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

Twenty-odd constructors. Most of them are spelled `function*` here.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Stream.make` → `[1, 2, 3]`: any iterable works with `for await`; `ReadableStream.from([1, 2, 3])` when a stream object is needed
- `Stream.empty` → `[]`
- `Stream.succeed` → `[value]`
- `Stream.range` → `Array.from({ length: max - min + 1 }, (_, i) => min + i)` (or a three-line generator for large ranges)
- `Stream.iterate` → `function* () { let n = 1; while (true) { yield n; n = n + 1; } }` (a generator is already lazy and infinite)
- `Stream.scoped` → `async function* () { await using file = await openFile(); yield* file.lines(); }` (the resource lives as long as the generator (CC-05))
- `Stream.fromArray / fromArrays` → `[1, 2, 3]`, `[...a, ...b]`
- `Stream.fromIterable` → the iterable itself, or `ReadableStream.from(iterable)`
- `Stream.callback` → `new ReadableStream({ start(controller) { … }, cancel() { … } })` (backpressure via `highWaterMark`; or `channel` from `@better-effect/sync`)
- `Queue.offer / offerUnsafe` → `controller.enqueue(n)`
- `Queue.end / endUnsafe` → `controller.close()`
- `Queue.fail / failCause / failCauseUnsafe` → `controller.error(new Error("…"))` (one error channel on a platform stream)
- `Stream.forever` → `function* () { while (true) yield 0; }`
- `Stream.repeat` → `async function* () { while (true) { yield* source(); await sleep(1000); } }` (the source must be re-creatable: a function returning an iterable)
- `Schedule.forever` → `while (true) { … }`
- `Cause.done` → `return` from the generator (ending a generator is the done signal)
- `Stream.tick` → `for await (const _ of setInterval(100, undefined, { signal })) { … }` from `node:timers/promises`; portable: `while (true) { yield; await sleep(100); }` (the `sleep` form follows `fakeClock`)
- `Stream.unfold` → `async function* () { let n = 1; while (true) { yield n; n = n + 1; } }` (state is a local variable)
- `Stream.paginate` → `let cursor = 0; while (cursor !== undefined) { const page = await use(fetchUsers(cursor)); yield* page.items; cursor = page.nextCursor; }`
- `Option.fromUndefinedOr` → `page.nextCursor` (already `number | undefined`)
- `Option.some` → `x` (the value itself) (`T | undefined` replaces Option)
- `Option.none` → `undefined`
- `Stream.fromSchedule` → `async function* () { for (let i = 0; i < 10; i++) { await sleep(100); yield i; } }`
- `Random.nextInt` → `crypto.getRandomValues(new Uint32Array(1))[0]`, or `Math.floor(Math.random() * 2 ** 32)` (pass a `random` dep when tests need a seed)
- `Random.nextBoolean` → `Math.random() < 0.5`
- `Console.log` → `console.log("Hello, World!")`

Open standards:

- `Stream.Stream` → `AsyncIterable<T>` (or `ReadableStream<T>`) (no `E` or `R` on the stream type; typed stream failure is Q-C08-10)

Gone by design:

- `Stream.fromAsyncIterable` → `myAsyncIterable()`: it already is the stream (errors: `try { for await … } catch (e) { return fail(new SourceFailed({ cause: e })) }`)
- `Effect.sync` → `console.log(message)`: a statement in the op body (the body is already deferred; wrapping a statement in a thunk adds nothing)
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `Effect.andThen` → `const a = await use(x); const b = await use(f(a));` (two statements, in order, like the name says)


## Use these instead

`Stream.fromAsyncIterable`: a constructor whose input was already the thing you wanted.

- Nothing to install: async iterables, generators, `for await`, `Array.fromAsync`, `ReadableStream` / `TransformStream` / `WritableStream`
- [streaming-iterables](https://www.npmjs.com/package/streaming-iterables) (MIT): small operator set over async iterables (`batch`, `buffer`, `parallelMap`, `merge`). Plain functions over `AsyncIterable`; usable today and until `@better-effect/stream` ships.

## Notes and gaps

- OPEN: A generator needs `use`, `sleep` and `signal` from the op context, so stream sources are built inside an op body (as in the sketch). Should `@better-effect/stream` offer `source(async function* ({ use, sleep, signal }) { … })` that returns `Op<AsyncIterable<T>, E, R>` and carries the declared errors and deps? This is the constructor side of Q-C08-10.

---
<!-- file: web/content/docs/v4/stream/error-handling.mdx.md -->

# Error Handling in Streams → better-effect

Upstream page: content/docs/v4/stream/error-handling.mdx

What it teaches:
- Switch to a fallback stream when the source fails, optionally choosing by the error value
- Recover from defects as well as failures; recover only from selected errors or causes
- Run cleanup or diagnostics on failure without recovering
- Retry a failing stream on a schedule
- Keep some errors and turn the rest into defects
- Time limits between elements: end the stream, fail it, or switch to another stream

Page disposition: merge into better-effect page "Streams" (`@better-effect/stream`), section "Failures (upstream: Stream.catch, catchCause, catchFilter, onError, retry, timeout, timeoutOrElse)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Failures (upstream: Stream.catch, catchCause, catchFilter, onError, retry, timeout, timeoutOrElse)". Reason: A failing async iterable throws; recovery is `try/catch` around the loop or `recover` / `retry` on the consuming op. Typed stream failures remain the open question Q-C08-10.

## better-effect page outline

- A source that fails throws out of `for await`; convert at the boundary: `catch (e) { return fail(new SourceFailed({ cause: e })) }`
- Fallback source: `try { yield* primary(); } catch { yield* fallback(); }` inside a generator
- Choose by error: `catch (e) { if (e instanceof Timeout) yield* a(); else throw e; }`
- Cleanup on failure: `try { … } catch (e) { cleanup(); throw e; }` or `finally`
- Retry: wrap the consuming op in `retry(…)`; the source must be re-creatable
- Time limit per element: race `iterator.next()` against `sleep(ms)` (open: operator?)
- Whole-stream deadline: `timeout(consumeOp, ms)`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
// fallback source
async function* withFallback<A, B>(primary: () => AsyncIterable<A>, fallback: () => AsyncIterable<B>) {
  try { yield* primary(); } catch { yield* fallback(); }
}

// typed failure at the consuming op
class FeedFailed extends NamedError("FeedFailed")<{ cause: unknown }> {}
const readFeed = op<{ errors: FeedFailed; deps: { feed: Feed } }>('readFeed')(async ({ deps, fail, signal }) => {
  const items: Item[] = [];
  try { for await (const item of deps.feed.items(signal)) items.push(item); }
  catch (cause) { return fail(new FeedFailed({ cause })); }
  return items;
});
const resilient = retry(readFeed, { times: 3, retryOnError: "FeedFailed" });
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Stream.catch` | open | `async function* () { try { yield* s1; } catch { yield* s2; } }` | Q-C08-10: typed stream failures decide whether this is a `@better-effect/stream` operator or `recover` on the consuming op |
| `Stream.catchCause` | platform | `try { yield* s1; } catch { yield* s2; }`: `catch` sees failures and defects alike | no Cause (DL-27) |
| `Stream.catchFilter` | open | `catch (e) { if (e === "Oh! Error!") yield* s2; else throw e; }` | Q-C08-10 |
| `Stream.catchCauseFilter` | platform | `catch (e) { if (e instanceof Error) yield* s2; else throw e; }` |  |
| `Filter.fromPredicate` | not-needed | `const isUser = (x: unknown): x is User => typeof x === 'object' && x !== null && 'id' in x` | aligned to API ledger packages/effect/Filter#fromPredicate (R-B) |
| `Cause.findDie / Cause.die` | not-needed | `e instanceof Error` in the `catch`; `throw new Error("timeout")` to raise | no Cause value |
| `Stream.onError` | platform | `try { yield* s; } catch (e) { console.log("cleanup"); throw e; }` |  |
| `Stream.retry` | package | `retry(consumeOp, { times: 3, policy: exponential({ base: 1000 }) })` where the op re-creates its source | always bounded (CC-06) |
| `Stream.timeout` | open | `const r = await Promise.race([it.next(), sleep(2000).then(() => "idle" as const)]); if (r === "idle") return;` | Q-P03-02: idle-timeout operator in `@better-effect/stream`? |
| `Stream.timeoutOrElse` | open | same race, then `yield* fallback()` or `throw new IdleTimeout()` | Q-P03-02 |
| `Stream.failCause` | platform | `async function* () { throw defect; }` | no Cause; aligned to API ledger packages/effect/Stream#failCause (R-B) |
| `Stream.fail` | open | `throw new Error("Uh oh!")` inside the generator (today a defect) | Q-C08-10: how does a stream end with a typed failure? |
| `Stream.die` | platform | `throw new Error("Boom!")` inside the generator | defects are native throws (DL-27) |
| `Stream.concat` | platform | `async function* () { yield* a; yield* b; }` |  |
| `Stream.make` | platform | `[1, 2, 3]`: any iterable works with `for await`; `ReadableStream.from([1, 2, 3])` when a stream object is needed |  |
| `Stream.map` | package | `map(stream, (n) => n + 1)` from `@better-effect/stream` | N-C08-05 |
| `Stream.fromEffect` | core | `async function* () { yield await use(op); }` inside the op body |  |
| `Stream.runCollect` | package | `await use(collect(stream))` from `@better-effect/stream`, or `await Array.fromAsync(stream)` | N-C08-05 |
| `Stream.Stream` | standard | `AsyncIterable<T>` (or `ReadableStream<T>`) | no `E` or `R` on the stream type; typed stream failure is Q-C08-10 |
| `Result.succeed` | core | `ok(value)` |  |
| `Result.fail` | core | `err(error)` |  |
| `Schedule.exponential` | package | `@better-effect/schedule` `exponential({ base, factor, max })` |  |
| `Option.some` | platform | `x` (the value itself) | `T \| undefined` replaces Option |
| `Option.none` | platform | `undefined` |  |
| `Option.isSome` | platform | `x !== undefined` |  |
| `Exit.die` | platform | `throw new Error(…)` | aligned to API ledger packages/effect/Exit#die (R-B) |
| `Exit.fail` | core | `err(error)` |  |
| `Effect.orDie` | core | `orElse(sub, (e) => { throw new Error('unexpected', { cause: e }) })` | turning a failure into a defect is a visible `throw`; aligned to API ledger packages/effect/Effect#orDie (R-B) |
| `Effect.never` | platform | `await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)))` | only useful in tests and servers |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | rejections are defects unless `mapError` is given; aligned to API ledger packages/effect/Effect#promise (R-B) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `run(op, deps, { signal })` → `Result<A, E>`; `settle(op)` when defect/abort must be told apart |  |
| `Console.log` | platform | `console.log("Hello, World!")` |  |

## You already have this

Seven recovery operators for a sequence. A sequence that fails has, by then, stopped being a sequence.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Stream.catchCause` → `try { yield* s1; } catch { yield* s2; }`: `catch` sees failures and defects alike (no Cause (DL-27))
- `Stream.catchCauseFilter` → `catch (e) { if (e instanceof Error) yield* s2; else throw e; }`
- `Filter.fromPredicate` → `(error) => error === "Oh! Error!"`: a predicate is a function
- `Stream.onError` → `try { yield* s; } catch (e) { console.log("cleanup"); throw e; }`
- `Stream.die` → `throw new Error("Boom!")` inside the generator (defects are native throws (DL-27))
- `Stream.concat` → `async function* () { yield* a; yield* b; }`
- `Stream.make` → `[1, 2, 3]`: any iterable works with `for await`; `ReadableStream.from([1, 2, 3])` when a stream object is needed
- `Option.some` → `x` (the value itself) (`T | undefined` replaces Option)
- `Option.none` → `undefined`
- `Option.isSome` → `x !== undefined`
- `Effect.orDie` → `const r = await run(op, deps); if (r.kind !== 'ok') throw new Error(..., { cause: r.error })`, or the same kind check at the edge (turning a failure into a defect is a visible `throw`)
- `Effect.never` → `await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)))` (only useful in tests and servers)
- `Console.log` → `console.log("Hello, World!")`

Open standards:

- `Stream.Stream` → `AsyncIterable<T>` (or `ReadableStream<T>`) (no `E` or `R` on the stream type; typed stream failure is Q-C08-10)

Gone by design:

- `Cause.findDie / Cause.die` → `e instanceof Error` in the `catch`; `throw new Error("timeout")` to raise (no Cause value)
- `Stream.failCause` → `throw new Error("timeout")` inside the generator (no Cause)
- `Exit.die` → a thrown `Error`; `settle` reports it as `defect`


## Use these instead

`Stream.catchCauseFilter`. The words are all English; the sentence is not.

- Nothing to install: async iterables, generators, `for await`, `Array.fromAsync`, `ReadableStream` / `TransformStream` / `WritableStream`
- [streaming-iterables](https://www.npmjs.com/package/streaming-iterables) (MIT): small operator set over async iterables (`batch`, `buffer`, `parallelMap`, `merge`). Plain functions over `AsyncIterable`; usable today and until `@better-effect/stream` ships.

## Notes and gaps

- OPEN: Q-C08-10 (reused): typed stream failures. The fallback, filter and refine operators on this page all depend on it.
- OPEN: Q-P03-02: `Stream.timeout` limits the gap between elements (an idle timeout), which `timeout(op, ms)` on the consuming op does not express. Add `idleTimeout(stream, ms, { orElse })` to the N-C08-05 operator list, or document the `Promise.race` on `iterator.next()`?

---
<!-- file: web/content/docs/v4/stream/introduction.mdx.md -->

# Introduction to Streams → better-effect

Upstream page: content/docs/v4/stream/introduction.mdx

What it teaches:
- A stream is a description of a program that emits zero or more values, may fail with a typed error and may need dependencies
- An effect yields exactly one value (even if that value is a collection); a stream yields many over time
- Streams can be empty, single-valued, finite or infinite

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Streams" (`@better-effect/stream`). Reason: G1 parity: async iterables + Web Streams + a small operator set with backpressure and `signal` (DL-03); the stream type is the platform one.

## better-effect page outline

- A stream is an `AsyncIterable<T>`; an `Op` is one value, a stream is many
- Empty, one, finite, infinite: an array, a generator, an async generator
- Sources receive the op `signal`; `for await` + `break` gives backpressure and early exit for free
- Where `@better-effect/stream` adds value: concurrency-limited `mapOp`, `merge`, `batch`, `buffer`, `throttle`
- Byte streams and interop: `ReadableStream`, `pipeThrough(new TransformStream(…))`
- Failures: a throw ends the stream (typed stream failures: open)

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const empty: number[] = [];
const one = [3];
const finite = Array.from({ length: 10 }, (_, i) => i + 1);
function* naturals() { let n = 1; while (true) yield n++; }

const firstTen = op()(async () => {
  const out: number[] = [];
  for await (const n of naturals()) { out.push(n); if (out.length === 10) break; }
  return out;
});
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Stream.Stream` | standard | `AsyncIterable<T>` (or `ReadableStream<T>`) | no `E` or `R` on the stream type; typed stream failure is Q-C08-10 |
| `Stream.empty` | platform | `[]` |  |
| `Stream.succeed` | platform | `[value]` |  |
| `Stream.range` | platform | `Array.from({ length: max - min + 1 }, (_, i) => min + i)` | or a three-line generator for large ranges |
| `Stream.iterate` | platform | `function* () { let n = 1; while (true) { yield n; n = n + 1; } }` | a generator is already lazy and infinite |
| `Stream.runCollect` | package | `await use(collect(stream))` from `@better-effect/stream`, or `await Array.fromAsync(stream)` | N-C08-05 |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Option.some` | platform | `x` (the value itself) | `T \| undefined` replaces Option |
| `Exit.fail` | core | `err(error)` |  |
| `Effect.runPromiseExit` | core | `run(op, deps, { signal })` → `Result<A, E>`; `settle(op)` when defect/abort must be told apart |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

The page lists async iterables among the things a Stream replaces. We went the other way.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Stream.empty` → `[]`
- `Stream.succeed` → `[value]`
- `Stream.range` → `Array.from({ length: max - min + 1 }, (_, i) => min + i)` (or a three-line generator for large ranges)
- `Stream.iterate` → `function* () { let n = 1; while (true) { yield n; n = n + 1; } }` (a generator is already lazy and infinite)
- `Option.some` → `x` (the value itself) (`T | undefined` replaces Option)

Open standards:

- `Stream.Stream` → `AsyncIterable<T>` (or `ReadableStream<T>`) (no `E` or `R` on the stream type; typed stream failure is Q-C08-10)

Gone by design:

- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)


## Use these instead

A third lazy sequence type for a platform that ships two.

- Nothing to install: async iterables, generators, `for await`, `Array.fromAsync`, `ReadableStream` / `TransformStream` / `WritableStream`
- [streaming-iterables](https://www.npmjs.com/package/streaming-iterables) (MIT): small operator set over async iterables (`batch`, `buffer`, `parallelMap`, `merge`). Plain functions over `AsyncIterable`; usable today and until `@better-effect/stream` ships.
- [web-streams-polyfill](https://www.npmjs.com/package/web-streams-polyfill) (MIT): WHATWG Streams for runtimes missing parts of the API. Only where `ReadableStream.from` or async iteration of streams is absent.

## Notes and gaps

- OPEN: Q-C08-10 (reused): how does a stream end with a typed failure? `AsyncIterable<T>` has no error type parameter, so today a failing source throws and the consuming op converts it with `try/catch` + `fail`.

---
<!-- file: web/content/docs/v4/stream/operations.mdx.md -->

# Stream Operations → better-effect

Upstream page: content/docs/v4/stream/operations.mdx

What it teaches:
- Observing, mapping (pure, effectful with a concurrency limit, stateful), flattening and filtering elements
- Taking by count, predicate or from the end; pulling chunks manually
- Scanning, draining, deduplicating consecutive values
- Zipping (pairwise, latest, with neighbours, with index) and the cartesian product
- Partitioning and grouping (by key, into fixed-size groups, by size or time window)
- Concatenating, flat-mapping with concurrency or switch semantics, merging with a termination rule, interleaving, interspersing
- Broadcasting to several consumers, buffering with overflow strategies, debouncing, token-bucket throttling, spacing emissions

Page disposition: merge into better-effect page "Streams" (`@better-effect/stream`), section "Operators (upstream: Stream operations: map, mapEffect, filter, scan, take*, zip*, group*, merge, flatMap / switchMap, broadcast, buffer, debounce, throttle)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Operators (upstream: Stream operations: map, mapEffect, filter, scan, take*, zip*, group*, merge, flatMap / switchMap, broadcast, buffer, debounce, throttle)". Reason: G1: "smaller by design". The proposed set (N-C08-05: `map`, `filter`, `tap`, `scan`, `mapOp`, `merge`, `switchMap`, `batch`, `buffer`, `throttle`, `takeUntil`, `collect`, `forEach`, `drain`) covers what needs concurrency, time or backpressure; the rest are generators.

## better-effect page outline

- Shipped operators and what each needs from the library (concurrency, time, backpressure)
- `mapOp(stream, f, { concurrency })`: ordered results, linked signals
- `merge(streams, { until })`, `switchMap`
- `batch(stream, { size, within })`, `buffer(stream, { capacity, strategy })`, `throttle`
- Everything else as generators: take, takeWhile, zip with index, distinct-until-changed, intersperse, concat, flatten
- Collect-then-group for finite streams: `Map.groupBy(await Array.fromAsync(s), key)`
- Two consumers: `ReadableStream.prototype.tee()`
- Pulling by hand: `stream[Symbol.asyncIterator]().next()`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
// concurrency-limited op per element, results in order
const pages = mapOp(urls, (url) => fetchUrl(url), { concurrency: 2 });

// the generator-sized ones
async function* take<T>(src: AsyncIterable<T>, n: number) {
  if (n <= 0) return;
  let i = 0;
  for await (const x of src) { yield x; if (++i === n) return; }
}
async function* changes<T>(src: AsyncIterable<T>) {
  let first = true; let prev: T | undefined;
  for await (const x of src) { if (first || x !== prev) yield x; first = false; prev = x; }
}
async function* withIndex<T>(src: AsyncIterable<T>) { let i = 0; for await (const x of src) yield [x, i++] as const; }

// finite stream, group and count
const byTens = Map.groupBy(await Array.fromAsync(exams), (e) => Math.floor(e.score / 10) * 10);

// two consumers of one source
const [forMax, forLog] = ReadableStream.from(numbers).tee();
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Stream.tap` | package | `tap(stream, (x) => console.log(x))` from `@better-effect/stream` | N-C08-05 |
| `Stream.map` | package | `map(stream, (n) => n + 1)` from `@better-effect/stream` | N-C08-05 |
| `Stream.filter` | package | `filter(stream, (n) => n > 0)` from `@better-effect/stream` | N-C08-05 |
| `Stream.take` | new-in-be | `take(src, 10)` | Q-P03-01: operator scope of `@better-effect/stream`; N-C12-01 (settles Q-P03-01 for this operator) |
| `Stream.takeWhile` | new-in-be | `takeWhile(src, (x) => x.ts < cutoff)` | Q-P03-01; N-C12-01 |
| `Stream.takeUntil` | platform | `for await (const x of s) { yield x; if (x === 5) break; }` | Q-P03-01; N-C08-05 `takeUntil(stream, signal)` is the abort form, not the predicate form; aligned to API ledger (R-B) |
| `Stream.takeRight` | platform | `(await Array.fromAsync(s)).slice(-3)` | needs the whole stream anyway |
| `Stream.toPull` | not-needed | `const it = src[Symbol.asyncIterator](); const { value, done } = await it.next()` | the iterator protocol is the pull API; aligned to API ledger packages/effect/Stream#toPull (R-B) |
| `Cause.Done` | platform | `done === true` from `it.next()` |  |
| `Stream.rechunk / grouped` | package | `batch(stream, { size: 3 })` from `@better-effect/stream` | N-C08-05; no hidden chunking to tune |
| `Stream.groupedWithin` | package | `batch(stream, { size: 18, maxWait: 1500 })` | size-or-time window; option names to confirm with N-C08-05 |
| `Stream.mapEffect` | package | `mapOp(stream, (url) => fetchUrl(url), { concurrency: 2 })` | N-C08-05; results in source order |
| `Stream.mapAccum` | platform | `async function* () { let state = initial; for await (const x of src) { const [next, out] = step(state, x); state = next; yield* out; } }` | N-C08-05; aligned to API ledger packages/effect/Stream#mapAccum (R-B) |
| `Stream.scan` | package | `scan(stream, 0, (a, b) => a + b)` | N-C08-05 |
| `Stream.runFold` | platform | `let acc = 0; for await (const n of stream) acc += n;` | a fold is a variable and a loop |
| `Stream.flattenIterable` | platform | `for await (const parts of s) yield* parts;` |  |
| `Stream.drain` | package | `await use(drain(stream))` from `@better-effect/stream`, or `for await (const _ of s) {}` | N-C08-05 |
| `Stream.changes` | platform | `let prev; for await (const x of s) { if (x !== prev) yield x; prev = x; }` | Q-P03-01; aligned to API ledger (R-B) |
| `Stream.zip / zipWith` | open | `const [a, b] = await Promise.all([ia.next(), ib.next()]); if (a.done \|\| b.done) return; yield [a.value, b.value];` in a loop | Q-P03-01 |
| `Stream.zipLatest / zipLatestWith` | open | `merge([tag("a", s1), tag("b", s2)])` then keep the last value of each side in two variables and yield the pair | Q-P03-01 |
| `Stream.zipWithNext / zipWithPrevious / zipWithPreviousAndNext` | not-needed | `let prev; for await (const x of s) { if (prev !== undefined) yield [prev, x]; prev = x; }` | a one-variable generator; smaller by design |
| `Stream.zipWithIndex` | platform | `let i = 0; for await (const x of s) yield [x, i++];` |  |
| `Stream.cross` | platform | `const right = await Array.fromAsync(s2); for await (const a of s1) for (const b of right) yield [a, b];` | collecting the right side once avoids re-running it |
| `Stream.partition / partitionEffect` | platform | `const { true: evens = [], false: odds = [] } = Object.groupBy(await Array.fromAsync(s), (n) => String(n % 2 === 0));` | live split of an unbounded stream: `tee()` + two filters |
| `Filter.fromPredicate / makeEffect` | platform | `(n: number) => n % 2 === 0` | a predicate; async form via `mapOp` + `filter` |
| `Stream.groupByKey / groupBy` | platform | `Map.groupBy(await Array.fromAsync(s), (exam) => Math.floor(exam.score / 10) * 10)` | finite streams; unbounded keyed sub-streams are not offered (smaller by design) |
| `Stream.concat` | platform | `async function* () { yield* a; yield* b; }` |  |
| `Stream.flatten` | platform | `for (const s of [s1, s2, s3]) yield* s;` |  |
| `Stream.flatMap` | platform | `async function* () { for await (const a of src) yield* inner(a); }` | concurrent form: `mapOp(stream, f, { concurrency })` then flatten |
| `Stream.switchMap` | package | `switchMap(stream, (q) => search(q))` from `@better-effect/stream` | N-C08-05; the previous inner stream is aborted through its signal |
| `Stream.merge` | package | `merge([s1, s2])` from `@better-effect/stream` | N-C08-05 |
| `Stream.merge haltStrategy` | package | `merge([s1, s2], { until: "first" })` (`"all"` by default) | N-C08-05; "left" / "right" have no counterpart: wrap the driving side with `takeUntil(other, signal)` |
| `Stream.interleave / interleaveWith` | not-needed | `while (its.length) for (const it of [...its]) { const r = await it.next(); if (r.done) its.splice(its.indexOf(it), 1); else yield r.value; }` | round-robin over iterators; smaller by design |
| `Stream.intersperse / intersperseAffixes` | platform | `let first = true; for await (const x of s) { if (!first) yield 0; first = false; yield x; }` |  |
| `Stream.broadcastN` | new-in-be | `const t = topic<T>({ capacity: 16 }); group.spawn(forEach(src, (x) => t.publish(x, signal)));` then one `using sub = t.subscribe()` per consumer | the slower branch buffers; bound it with a queuing strategy; aligned to API ledger packages/effect/Stream#broadcastN (R-B) |
| `Stream.buffer` | package | `buffer(stream, { capacity: 4, strategy: "sliding" })` from `@better-effect/stream` | N-C08-05; Web Streams: `highWaterMark` |
| `Stream.debounce` | new-in-be | `debounce(src, 300)` | Q-P03-01; N-C12-01 |
| `Stream.throttle` | package | `throttle(stream, { every: 100 })` from `@better-effect/stream` | N-C08-05; per element, not per chunk. Burst and drop ("enforce") modes: Q-P03-01 |
| `Stream.schedule` | core | `async function* () { for await (const x of src) { yield x; await sleep(100); } }` | N-C08-05: spacing comes from a `@better-effect/schedule` policy; aligned to API ledger packages/effect/Stream#schedule (R-B) |
| `Stream.fromSchedule` | package | `async function* () { for (let i = 0; ; i++) { const d = policy(i); if (d === undefined) return; await sleep(d); yield i; } }` | aligned to API ledger packages/effect/Stream#fromSchedule (R-B) |
| `Stream.repeat` | package | `async function* () { for (let i = 0; ; i++) { yield* open(); const d = policy(i); if (d === undefined) return; await sleep(d); } }` | the source must be re-creatable: a function returning an iterable; aligned to API ledger packages/effect/Stream#repeat (R-B) |
| `Stream.forever` | platform | `function* () { while (true) yield 0; }` |  |
| `Stream.succeed` | platform | `[value]` |  |
| `Stream.fromEffect` | core | `async function* () { yield await use(op); }` inside the op body |  |
| `Stream.fromEffectRepeat` | core | `async function* () { while (!signal.aborted) yield await use(op); }` |  |
| `Stream.fromIterable` | platform | the iterable itself, or `ReadableStream.from(iterable)` |  |
| `Stream.make` | platform | `[1, 2, 3]`: any iterable works with `for await`; `ReadableStream.from([1, 2, 3])` when a stream object is needed |  |
| `Stream.iterate` | platform | `function* () { let n = 1; while (true) { yield n; n = n + 1; } }` | a generator is already lazy and infinite |
| `Stream.range` | platform | `Array.from({ length: max - min + 1 }, (_, i) => min + i)` | or a three-line generator for large ranges |
| `Stream.runCollect` | package | `await use(collect(stream))` from `@better-effect/stream`, or `await Array.fromAsync(stream)` | N-C08-05 |
| `Stream.runForEach` | package | `await use(forEach(stream, f))` from `@better-effect/stream`, or `for await (const n of stream) console.log(n)` | N-C08-05 |
| `Stream.Stream` | standard | `AsyncIterable<T>` (or `ReadableStream<T>`) | no `E` or `R` on the stream type; typed stream failure is Q-C08-10 |
| `Schedule.spaced` | package | `@better-effect/schedule` `delay: ms` |  |
| `Schedule.exponential` | package | `@better-effect/schedule` `exponential({ base, factor, max })` |  |
| `Random.nextInt` | platform | `crypto.getRandomValues(new Uint32Array(1))[0]` | Q-C10-05 only concerns ambient/seeded random |
| `Random.nextIntBetween` | platform | `min + Math.floor(Math.random() * (max - min))` |  |
| `Option.some` | platform | `x` (the value itself) | `T \| undefined` replaces Option |
| `Option.none` | platform | `undefined` |  |
| `Result.succeed` | core | `ok(value)` |  |
| `Result.fail` | core | `err(error)` |  |
| `Effect.scoped` | core | `scope(async (group) => …, { onExit: 'abort' })` | joins children, disposes LIFO |
| `Effect.zip` | core | `const [a, b] = await use(all([x, y], { concurrency: "unbounded" }))` |  |
| `Effect.onInterrupt` | platform | `signal.addEventListener("abort", cleanup, { once: true })` | CC-02 |
| `Effect.forkChild` | core | `group.spawn(op)` inside `scope` | child signal linked to the scope |
| `Fiber.join` | core | `await` the handle returned by `group.spawn` | typed failure propagates to the scope |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.delay` | core | `await sleep(ms); await use(op);` |  |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.map` | core | `map(op, f)` or an expression after `await use(op)` | single call shape, no dual form |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | two statements, in order, like the name says; aligned to API ledger packages/effect/Effect#andThen (R-B) |
| `Effect.sync` | platform | the statement itself, inside the body | the body is already deferred; wrapping a statement in a thunk adds nothing; aligned to API ledger packages/effect/Effect#sync (R-B) |
| `Effect.as` | platform | `await use(sub); return value` | aligned to API ledger packages/effect/Effect#as (R-B) |
| `Console.log` | platform | `console.log("Hello, World!")` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

Roughly fifty operators on this page. The ones without a counterpart below are four-line generators, shown as such.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Stream.takeRight` → `(await Array.fromAsync(s)).slice(-3)` (needs the whole stream anyway)
- `Stream.toPull` → `const it = stream[Symbol.asyncIterator](); const { done, value } = await it.next();` (the iterator protocol is the pull API)
- `Cause.Done` → `done === true` from `it.next()`
- `Stream.runFold` → `let acc = 0; for await (const n of stream) acc += n;` (a fold is a variable and a loop)
- `Stream.flattenIterable` → `for await (const parts of s) yield* parts;`
- `Stream.zipWithIndex` → `let i = 0; for await (const x of s) yield [x, i++];`
- `Stream.cross` → `const right = await Array.fromAsync(s2); for await (const a of s1) for (const b of right) yield [a, b];` (collecting the right side once avoids re-running it)
- `Stream.partition / partitionEffect` → `const { true: evens = [], false: odds = [] } = Object.groupBy(await Array.fromAsync(s), (n) => String(n % 2 === 0));` (live split of an unbounded stream: `tee()` + two filters)
- `Filter.fromPredicate / makeEffect` → `(n: number) => n % 2 === 0` (a predicate; async form via `mapOp` + `filter`)
- `Stream.groupByKey / groupBy` → `Map.groupBy(await Array.fromAsync(s), (exam) => Math.floor(exam.score / 10) * 10)` (finite streams; unbounded keyed sub-streams are not offered (smaller by design))
- `Stream.concat` → `async function* () { yield* a; yield* b; }`
- `Stream.flatten` → `for (const s of [s1, s2, s3]) yield* s;`
- `Stream.flatMap` → `async function* () { for await (const a of src) yield* inner(a); }` (concurrent form: `mapOp(stream, f, { concurrency })` then flatten)
- `Stream.intersperse / intersperseAffixes` → `let first = true; for await (const x of s) { if (!first) yield 0; first = false; yield x; }`
- `Stream.broadcastN` → `const [a, b] = ReadableStream.from(source).tee();` (the slower branch buffers; bound it with a queuing strategy)
- `Stream.fromSchedule` → `async function* () { for (let i = 0; i < 10; i++) { await sleep(100); yield i; } }`
- `Stream.repeat` → `async function* () { while (true) { yield* source(); await sleep(1000); } }` (the source must be re-creatable: a function returning an iterable)
- `Stream.forever` → `function* () { while (true) yield 0; }`
- `Stream.succeed` → `[value]`
- `Stream.fromIterable` → the iterable itself, or `ReadableStream.from(iterable)`
- `Stream.make` → `[1, 2, 3]`: any iterable works with `for await`; `ReadableStream.from([1, 2, 3])` when a stream object is needed
- `Stream.iterate` → `function* () { let n = 1; while (true) { yield n; n = n + 1; } }` (a generator is already lazy and infinite)
- `Stream.range` → `Array.from({ length: max - min + 1 }, (_, i) => min + i)` (or a three-line generator for large ranges)
- `Random.nextInt` → `crypto.getRandomValues(new Uint32Array(1))[0]`, or `Math.floor(Math.random() * 2 ** 32)` (pass a `random` dep when tests need a seed)
- `Random.nextIntBetween` → `min + Math.floor(Math.random() * (max - min))`
- `Option.some` → `x` (the value itself) (`T | undefined` replaces Option)
- `Option.none` → `undefined`
- `Effect.onInterrupt` → `signal.addEventListener("abort", cleanup, { once: true })` (CC-02)
- `Console.log` → `console.log("Hello, World!")`

Open standards:

- `Stream.Stream` → `AsyncIterable<T>` (or `ReadableStream<T>`) (no `E` or `R` on the stream type; typed stream failure is Q-C08-10)

Gone by design:

- `Stream.zipWithNext / zipWithPrevious / zipWithPreviousAndNext` → `let prev; for await (const x of s) { if (prev !== undefined) yield [prev, x]; prev = x; }` (a one-variable generator; smaller by design)
- `Stream.interleave / interleaveWith` → `while (its.length) for (const it of [...its]) { const r = await it.next(); if (r.done) its.splice(its.indexOf(it), 1); else yield r.value; }` (round-robin over iterators; smaller by design)
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `Effect.andThen` → `const a = await use(x); const b = await use(f(a));` (two statements, in order, like the name says)
- `Effect.sync` → `console.log(message)`: a statement in the op body (the body is already deferred; wrapping a statement in a thunk adds nothing)
- `Effect.as` → `await use(op); return "new value";`


## Use these instead

An operator per verb. Generators cover the verbs; a library is for the ones involving a clock or a second consumer.

- Nothing to install: async iterables, generators, `for await`, `Array.fromAsync`, `ReadableStream` / `TransformStream` / `WritableStream`
- [streaming-iterables](https://www.npmjs.com/package/streaming-iterables) (MIT): small operator set over async iterables (`batch`, `buffer`, `parallelMap`, `merge`). Plain functions over `AsyncIterable`; usable today and until `@better-effect/stream` ships.
- [p-throttle](https://www.npmjs.com/package/p-throttle) (MIT): rate-limit a promise-returning function. Token-bucket limiting at the call site when the stream is only a means to an end.
- [p-debounce](https://www.npmjs.com/package/p-debounce) (MIT): debounce a promise-returning function. Debounce belongs on the handler more often than on the stream.

## Notes and gaps

- Upstream throttling counts chunks; better-effect streams have no chunk layer, so every operator counts elements. Batching is explicit (`batch`).
- OPEN: Q-P03-01: operator scope of `@better-effect/stream`. N-C08-05 lists `map`, `filter`, `tap`, `scan`, `mapOp`, `merge`, `switchMap`, `batch`, `buffer`, `throttle`, `takeUntil(signal)`, `collect`, `forEach`, `drain`. This page also uses count/predicate `take*`, `changes`, `zip`, `zipLatest`, `debounce` and throttle burst/drop modes. Ship those too, or keep the set and document the generator for each until TC39 async iterator helpers land? (QG-01 caps the core at 60 exports; `@better-effect/stream` has no stated cap.)

---
<!-- file: web/content/docs/v4/stream/resourceful-streams.mdx.md -->

# Resourceful Streams → better-effect

Upstream page: content/docs/v4/stream/resourceful-streams.mdx

What it teaches:
- A resource a stream reads from must stay open for as long as the stream is consumed, then be released
- Composition of acquire/release, lifting to a stream and scoping ties the lifetime to consumption
- A finalizer can be attached to run after the stream ends, fails or is interrupted

Page disposition: merge into better-effect page "Streams" (`@better-effect/stream`), section "Resources in a stream (upstream: Stream.scoped, Effect.acquireRelease, Stream.ensuring)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Resources in a stream (upstream: Stream.scoped, Effect.acquireRelease, Stream.ensuring)". Reason: A generator body is a scope: `await using` and `try/finally` inside it run when the consumer finishes, breaks or aborts (CC-05).

## better-effect page outline

- `await using file = await open(path)` inside `async function*`
- Disposal runs on normal end, on `break` (iterator `return()`), on throw and on abort
- A bare finalizer: `try { yield* source; } finally { await cleanup(); }`
- With `resource(acquire, release)` from core when the acquire is an op
- Node: `fs.promises.open` returns an `AsyncDisposable` file handle; `readline` over it gives lines

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import { open } from "node:fs/promises";

async function* lines(path: string) {
  await using file = await open(path);          // closed when the consumer stops
  for await (const line of file.readLines()) yield line;
}

async function* withCleanup<T>(source: AsyncIterable<T>, dir: string) {
  try { yield* source; }
  finally { await rm(dir, { recursive: true }); console.log("Temporary directory was deleted."); }
}
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Stream.scoped` | platform | `async function* () { await using file = await openFile(); yield* file.lines(); }` | the resource lives as long as the generator (CC-05) |
| `Stream.fromEffect` | core | `async function* () { yield await use(op); }` inside the op body |  |
| `Effect.acquireRelease` | core | `resource(acquire, release)` used with `await using` | CC-05 |
| `Stream.ensuring` | platform | `async function* () { try { yield* source; } finally { await cleanup(); } }` | runs on end, failure, `break` and abort |
| `Stream.flatMap` | platform | `async function* () { for await (const a of src) yield* inner(a); }` | concurrent form: `mapOp(stream, f, { concurrency })` then flatten |
| `Stream.fromIterableEffect` | core | `async function* () { yield* await use(getUsers); }` |  |
| `Stream.runCollect` | package | `await use(collect(stream))` from `@better-effect/stream`, or `await Array.fromAsync(stream)` | N-C08-05 |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | two statements, in order, like the name says; aligned to API ledger packages/effect/Effect#andThen (R-B) |
| `Console.log` | platform | `console.log("Hello, World!")` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

`Stream.scoped(Stream.fromEffect(Effect.acquireRelease(…)))`: three wrappers to keep a file open while you read it.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Stream.scoped` → `async function* () { await using file = await openFile(); yield* file.lines(); }` (the resource lives as long as the generator (CC-05))
- `Stream.ensuring` → `async function* () { try { yield* source; } finally { await cleanup(); } }` (runs on end, failure, `break` and abort)
- `Stream.flatMap` → `async function* () { for await (const a of src) yield* inner(a); }` (concurrent form: `mapOp(stream, f, { concurrency })` then flatten)
- `Console.log` → `console.log("Hello, World!")`

Gone by design:

- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `Effect.andThen` → `const a = await use(x); const b = await use(f(a));` (two statements, in order, like the name says)


## Use these instead

Scopes for streams. A generator has had `finally` since 2015.

- Nothing to install: async iterables, generators, `for await`, `Array.fromAsync`, `ReadableStream` / `TransformStream` / `WritableStream`
- [streaming-iterables](https://www.npmjs.com/package/streaming-iterables) (MIT): small operator set over async iterables (`batch`, `buffer`, `parallelMap`, `merge`). Plain functions over `AsyncIterable`; usable today and until `@better-effect/stream` ships.

---
<!-- file: web/content/docs/v4/testing/testclock.mdx.md -->

# TestClock → better-effect

Upstream page: content/docs/v4/testing/testclock.mdx

What it teaches:
- A test clock only moves when the test moves it; sleeps due at or before the new time then run
- Pattern: start the code under test in the background, advance the clock, then assert on its result
- Recurring work: advancing by one period produces exactly one occurrence
- Reading the current time reflects adjustments
- Timeouts and deferred values driven by sleeps follow the test clock too

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Testing" (`@better-effect/test`), section "Controlling time with fakeClock". Reason: Direct equivalent: `fakeClock` from `@better-effect/test` passed as the `clock` run option (DL-08, CC-04, B-03); no forking needed because `run` returns a promise.

## better-effect page outline

- `const clock = fakeClock(0)`; `run(op, deps, { clock })`
- Start, advance, assert: keep the promise from `run`, `await clock.advance(ms)`, then `await` it
- Timeouts: `timeout(op, ms, { orElse })` under a fake clock (see open question)
- Recurring work: advance one period, assert one occurrence
- `now()` after `advance`; `clock.set(time)` for absolute jumps
- Code that sleeps inside `all` or `scope`
- Global timers in third-party code: the runner fake timers

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import { fakeClock } from "@better-effect/test";

const slow = op()(async ({ sleep }) => { await sleep(5 * 60_000); return "done" as const; });

const clock = fakeClock(0);
const pending = run(timeout(slow, 60_000, { orElse: () => undefined }), {}, { clock });
await clock.advance(60_000);
const r = await pending;            // { ok: true, value: undefined }: timed out

// recurring work
const ticks: number[] = [];
const hourly = op()(async ({ sleep, now, signal }) => {
  while (!signal.aborted) { await sleep(3_600_000); ticks.push(now()); }
});
const controller = new AbortController();
void run(hourly, {}, { clock, signal: controller.signal });
await clock.advance(3_600_000);     // ticks.length === 1
await clock.advance(3_600_000);     // ticks.length === 2
controller.abort();
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `TestClock.adjust` | package | `await clock.advance(60_000)` on a `fakeClock()` from `@better-effect/test` | advance API shape: Q-P03-05 |
| `TestClock.setTime` | package | `await clock.set(Date.UTC(2026, 0, 1))` | Q-P03-05 |
| `TestClock.layer` | package | `run(op, deps, { clock: fakeClock(0) })` | no layer; the clock is a run option (DL-08) |
| `Clock.currentTimeMillis` | core | `now()` from the op context | CC-04 |
| `Effect.forkChild + Fiber.join (around the code under test)` | not-needed | `const pending = run(op, deps, { clock }); await clock.advance(ms); await pending;` | a started promise is already in the background |
| `Effect.timeoutOrElse` | core | `timeout(op, ms, { orElse })` | R3 §3 |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.delay` | core | `await sleep(ms); await use(op);` |  |
| `Effect.forever` | platform | `while (!signal.aborted) { await use(op); }` | a loop, ended by the signal |
| `Effect.all` | core | `all(ops, { concurrency })` | runs inside a scope; children get linked signals |
| `Effect.map` | core | `map(op, f)` or an expression after `await use(op)` | single call shape, no dual form |
| `Effect.as` | platform | `await use(sub); return value` | aligned to API ledger packages/effect/Effect#as (R-B) |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Option.some` | platform | `x` (the value itself) | `T \| undefined` replaces Option |
| `Option.none` | platform | `undefined` |  |
| `Option.isNone` | platform | `x === undefined` | `T \| undefined` replaces Option |
| `Queue.unbounded` | open | `const ticks: number[] = []` is enough in this test; as a primitive: `channel({ capacity: Infinity })` | P02 open question: is an unbounded channel offered? |
| `Queue.offer / poll / take` | package | `ch.send(v)`, `ch.tryReceive()`, `ch.receive` from `@better-effect/sync` | P02 mapping |
| `Deferred.make / succeed / await` | platform | `Promise.withResolvers<number>()`, `d.resolve(ok(1))`, `await d.promise` | P02 mapping |
| `node:assert` | platform | `assert.ok(r.kind === 'ok')` from `node:assert`, or the test runner `expect` | unchanged |

## You already have this

A test clock provided as a layer, driven from a forked fiber. Here the clock is an argument to `run`.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Effect.forever` → `while (!signal.aborted) { await use(op); }` (a loop, ended by the signal)
- `Option.some` → `x` (the value itself) (`T | undefined` replaces Option)
- `Option.none` → `undefined`
- `Option.isNone` → `x === undefined` (`T | undefined` replaces Option)
- `node:assert` → `assert.ok(r.kind === 'ok')` from `node:assert`, or the test runner `expect` (unchanged)

Gone by design:

- `Effect.forkChild + Fiber.join (around the code under test)` → `const pending = run(op, deps, { clock }); await clock.advance(ms); await pending;` (a started promise is already in the background)
- `Effect.as` → `await use(op); return "new value";`
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)


## Use these instead

For code that reads `Date.now` or `setTimeout` directly instead of the ambient clock, the test runner already fakes those.

- Nothing to install: `fakeClock()` from `@better-effect/test` for ops; nothing else is needed when code uses `now()` and `sleep()` from the context
- [vitest](https://www.npmjs.com/package/vitest) (MIT): test runner with `vi.useFakeTimers()` and `vi.setSystemTime()`. Covers third-party code that calls global timers; an Op is a promise-returning function, so plain `await` and `expect` work.
- [@sinonjs/fake-timers](https://www.npmjs.com/package/@sinonjs/fake-timers) (BSD-3-Clause): standalone fake `setTimeout`, `Date` and `performance`. Runner-independent; useful under `node:test`.

## Notes and gaps

- OPEN: Q-P03-04: CC-02 builds `timeout` on `AbortSignal.timeout`, which runs on real time and ignores `fakeClock`. The first upstream example (a timeout under a test clock) needs `timeout` to wait on the ambient `sleep` instead. Change CC-02 to "timeouts use the context clock; `AbortSignal.timeout` only when no clock override is present"?
- OPEN: Q-P03-05: `fakeClock` control surface is not in G2. Proposed reading used above: `advance(ms)` and `set(time)` return promises that resolve after due sleepers and their microtasks have run; `clock.pending` for assertions. Confirm names and whether `advance` is async.

---
<!-- file: web/content/docs/v4/trait/equal.mdx.md -->

# Equal → better-effect

Upstream page: content/docs/v4/trait/equal.mdx

What it teaches:
- A deep-equality function that compares plain objects, arrays, Map, Set, Date and RegExp by content
- A protocol (an equality method plus a hash method) for types whose identity is only some of their fields
- Marking one object as compare-by-reference
- Native Set and Map compare objects by reference; hash collections that use the protocol deduplicate by value

Page disposition: platform-note: better-effect page "Plain data: use the platform", section "Equality (upstream: Equal trait, Equal.equals, HashSet / HashMap by value)"

Target: better-effect page "Plain data: use the platform", section "Equality (upstream: Equal trait, Equal.equals, HashSet / HashMap by value)". Reason: No structural-equality protocol in better-effect (C08: Equal not needed). Identity is `===` on keys; where the library compares it takes a key function (`memo` `key`); deep comparison is a test concern.

## better-effect page outline

- Compare by key: `a.id === b.id`
- Deep comparison when you mean it: `isDeepStrictEqual(a, b)`
- Identity over part of a value: a `key` getter or key function
- Deduplicate by value: `new Map(items.map((x) => [keyOf(x), x]))`
- Value-keyed maps: a string key built from the fields that matter
- Where better-effect compares: `memo(op, { key })`, `batch` keys

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import { isDeepStrictEqual } from "node:util";

isDeepStrictEqual({ name: "Alice", age: 30 }, { name: "Alice", age: 30 }); // true

interface Person { id: number; name: string; age: number; updatedAt: Date }
const samePerson = (a: Person, b: Person) => a.id === b.id && a.name === b.name && a.age === b.age;

// deduplicate by value: key on what identifies the thing
const keyOf = (p: { name: string; age: number }) => p.name + ":" + p.age;
const unique = new Map(people.map((p) => [keyOf(p), p]));   // unique.size === 1 for two Alices
const scores = new Map<string, number>().set(keyOf(alice), 1).set(keyOf(aliceCopy), 2); // size 1, value 2
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Equal.equals` | not-needed | `a === b`; by value: `a.key === b.key`; deep: `isDeepStrictEqual(a, b)` from `node:util` or `isEqual(a, b)` from a utility library | C08 mapping; aligned to API ledger packages/effect/Equal#equals (R-B) |
| `Equal.Equal` | not-needed | `interface Person { readonly id: number }` and compare `id` | no interface to implement |
| `Equal.symbol` | not-needed | `const samePerson = (a: Person, b: Person) => a.id === b.id && a.name === b.name` | a named function instead of a symbol method |
| `Equal.byReference / byReferenceUnsafe` | not-needed | `a === b` | objects compare by reference already |
| `Hash.symbol / Hash.hash` | not-needed | `const keyOf = (p: Person) => String(p.id)` | a key function; `Map` hashes its own keys |
| `HashSet.empty / add / size` | platform | `new Map(items.map((x) => [keyOf(x), x])).size` | a `Map` keyed by a derived string is a value-set |
| `HashMap.empty / set / size / get` | platform | `new Map<string, number>().set(keyOf(k), 1)`, `map.get(keyOf(k))` | `get` returns `V \| undefined` |
| `Option.some` | platform | `x` (the value itself) | `T \| undefined` replaces Option |
| `Data.Class / TaggedClass / taggedEnum` | platform | `type Shape = { kind: "Circle"; r: number } \| { kind: "Square"; side: number }` and object literals | P01 data page |
| `Data.TaggedError` | core | `class X extends NamedError("X")<{…}> {}` | plain class, `name` literal, erasable syntax |
| `Native Set (reference equality)` | platform | `new Set(items.map(keyOf))` | unchanged platform behaviour; key first |

## You already have this

The page advises: stop using `===`. We advise the opposite.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Equal.equals` → `a.id === b.id`; deep: `isDeepStrictEqual(a, b)` from `node:util` (C08 mapping)
- `HashSet.empty / add / size` → `new Map(items.map((x) => [keyOf(x), x])).size` (a `Map` keyed by a derived string is a value-set)
- `HashMap.empty / set / size / get` → `new Map<string, number>().set(keyOf(k), 1)`, `map.get(keyOf(k))` (`get` returns `V | undefined`)
- `Option.some` → `x` (the value itself) (`T | undefined` replaces Option)
- `Data.Class / TaggedClass / taggedEnum` → `type Shape = { kind: "Circle"; r: number } | { kind: "Square"; side: number }` and object literals (P01 data page)
- `Native Set (reference equality)` → `new Set(items.map(keyOf))` (unchanged platform behaviour; key first)

Gone by design:

- `Equal.Equal` → `interface Person { readonly id: number }` and compare `id` (no interface to implement)
- `Equal.symbol` → `const samePerson = (a: Person, b: Person) => a.id === b.id && a.name === b.name` (a named function instead of a symbol method)
- `Equal.byReference / byReferenceUnsafe` → `a === b` (objects compare by reference already)
- `Hash.symbol / Hash.hash` → `const keyOf = (p: Person) => String(p.id)` (a key function; `Map` hashes its own keys)


## Use these instead

`Equal.equals`: an equality protocol every value in the program has to join. A key function asks nothing of the values.

- Nothing to install: `===` on ids, `Map` / `Set` keyed by a string, and `isDeepStrictEqual` from `node:util` in tests
- [dequal](https://www.npmjs.com/package/dequal) (MIT): small deep-equality function (Map, Set, Date, RegExp, typed arrays). One pure function, works in browsers and edge runtimes where `node:util` is absent.
- [fast-deep-equal](https://www.npmjs.com/package/fast-deep-equal) (MIT): fast deep equality for JSON-like data. No protocol to implement; call it where you compare.

---
<!-- file: web/content/docs/v4/trait/hash.mdx.md -->

# Hash → better-effect

Upstream page: content/docs/v4/trait/hash.mdx

What it teaches:
- A hash is a cheap pre-check: different hashes mean different values, equal hashes mean "maybe"
- Types that define custom equality also define a hash, usually from their id
- Hash collections rely on it for fast lookup

Page disposition: platform-note: better-effect page "Plain data: use the platform", section "Hashing (upstream: Hash trait): keys, not hash codes"

Target: better-effect page "Plain data: use the platform", section "Hashing (upstream: Hash trait): keys, not hash codes". Reason: No structural hashing in better-effect (C08: Hash not needed): `Map` and `Set` with primitive keys or a key function cover lookup; content hashes use Web Crypto.

## better-effect page outline

- Lookup by id: `Map<string, Person>`
- Composite keys: a template string of the fields that matter
- Structured keys: a stable-hash function
- Content hashes: Web Crypto

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const byId = new Map<number, Person>([[alice.id, alice]]);
byId.has(1);                                    // true

const key = (tenant: string, id: number) => tenant + ":" + id;   // composite key

const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Hash.symbol` | not-needed | `class Person { readonly id: number }` and key by `person.id` | C08 mapping |
| `Hash.hash` | not-needed | `(p: Person) => p.id`: a key function, as in `memo(op, { key })` | C08 mapping |
| `Equal.Equal / Equal.symbol` | not-needed | `const samePerson = (a: Person, b: Person) => a.id === b.id` | see the Equality section |
| `Equal.equals` | not-needed | `a === b`; by value: `a.key === b.key`; deep: `isDeepStrictEqual(a, b)` from `node:util` or `isEqual(a, b)` from a utility library | aligned to API ledger packages/effect/Equal#equals (R-B) |

## You already have this

A hash method you write by hand so an equality method can skip work. `Map` has been hashing keys without help for a while.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Equal.equals` → `a.id === b.id`; deep: `isDeepStrictEqual(a, b)`

Gone by design:

- `Hash.symbol` → `class Person { readonly id: number }` and key by `person.id` (C08 mapping)
- `Hash.hash` → `(p: Person) => p.id`: a key function, as in `memo(op, { key })` (C08 mapping)
- `Equal.Equal / Equal.symbol` → `const samePerson = (a: Person, b: Person) => a.id === b.id` (see the Equality section)


## Use these instead

`Hash.symbol`: hand-written hash codes, for people who miss Java.

- Nothing to install: `Map` / `Set` with a string key; `crypto.subtle.digest("SHA-256", bytes)` for content hashes
- [ohash](https://www.npmjs.com/package/ohash) (MIT): stable string hash of any plain value. Turns a structured cache key into a `Map` key in one call; pure function, runs on edge runtimes.
- [stable-hash](https://www.npmjs.com/package/stable-hash) (MIT): stable serialisation of values to a key string. Tiny; handy for `memo(op, { key })` when the key is an object.
