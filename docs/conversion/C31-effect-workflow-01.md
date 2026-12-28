# Conversion bundle C31-effect-workflow-01 (effect/workflow (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/workflow/Activity.md -->

# packages/effect/workflow/Activity → better-effect

Upstream purpose: An activity is a named step of a workflow with schemas for its success and error. When a workflow runs it, the engine executes the step once per attempt, stores the encoded outcome, and on replay hands back the stored outcome instead of running the step again. The module also has a retry wrapper that tracks the attempt number, a deterministic idempotency key derived from the execution, and a journaled race between activities.

Module disposition: out-of-scope → an activity (Temporal), journaled step (`ctx.run` in Restate, `DBOS.runStep`, `step.run` in Inngest) of the durable platform; its body is `const r = await run(op, deps, { signal })`. Whether a wrapper ships is Q-C31-01

Package fate: see package summary (`workflow/index`)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Activity` | interface | `out-of-scope` | `export const charge = async (input: ChargeInput) => unwrap(await run(chargeCard(input), deps, { signal: cancellationSignal() }))` in `activities.ts`; in the workflow: `const { charge } = proxyActivities<typeof activities>({ startToCloseTimeout: '1 minute' })` | Upstream: name, success and error schemas, and two runners (typed and encoded). The platform records the result; the TypeScript signature of the function is the contract. Restate: `await ctx.run('charge', async () => unwrap(await run(chargeCard(input), deps)))` |
| `Any` | interface | `not-needed` | `(...args: never[]) => Promise<unknown>`, or the member type `(typeof activities)[keyof typeof activities]` | No type-erased activity value; activities are functions on an object |
| `AnyWithProps` | interface | `not-needed` | `typeof activities` gives every name, input and output | Schemas are not attached to the step. If the journaled value needs checking after a deploy, `decode(ChargeResult)(value)` at the call site |
| `make` | const | `open` | Q-C31-01. Today: `export const charge = async (input: ChargeInput) => unwrap(await run(chargeCard(input), deps, { signal: cancellationSignal() }))`; with typed failures mapped, the `activity(f)` wrapper in the recipe under `workflow/index` | Q-C31-01 (user-owned, H1 §6 package-or-recipe): does better-effect ship a durable-execution recipe, for example a user-owned temporal recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/temporal.ts`) with `activity(op, deps)`, or is the activity wrapper a documented recipe? G1's parity table sends Workflow to the `airlocks/` recipes (DL-05), G2 §5.1 lists no such recipe, and C15 `ClusterWorkflowEngine` left the point for this batch. A wrapper would (a) pass the platform's cancellation signal as the op's `signal`, (b) turn a typed failure into the platform's non-defect error with the `name` as its type so retry rules can name it (`nonRetryableErrorTypes: ['CardDeclined']`), (c) leave defects as throws. If yes: which platforms (Temporal, Restate, DBOS, Inngest), and does the failure payload cross the boundary through the schema-backed `NamedError` of Q-C11-09? Current assumption: recipe, no recipe |
| `retry` | const | `out-of-scope` | `proxyActivities<typeof activities>({ startToCloseTimeout: '1 minute', retry: { maximumAttempts: 5, initialInterval: '400ms', backoffCoefficient: 1.5, nonRetryableErrorTypes: ['CardDeclined'] } })` | Upstream: the ordinary retry (times, while, until; no schedule) that also bumps the attempt counter so each attempt is journaled separately. Across restarts the platform retries; inside one activity run, `retry(op, { times: 3, retryOnError: 'Transient' })` from `@better-effect/schedule` still applies. Retryability sits in the options, not on the error (C20 convention) |
| `CurrentAttempt` | const | `open` | Q-C31-02. Today, durable: `activityInfo().attempt` (Temporal, from 1), `DBOS.stepStatus?.currentAttempt`, `job.attemptsMade` (BullMQ). In-process: `let attempt = 0; const tried = op<{ errors: ChargeFailed; deps: Deps }>('tried')(async ({ use }) => use(charge(input, ++attempt)))` then `retry(tried, { times: 3 })` | Q-C31-02 (core / `@better-effect/schedule` semantics, user-owned): can the body of an op under `retry` learn which attempt it is on? The policy function receives `info.attempt`; the op does not. Upstream needs it to build per-attempt idempotency keys. Candidates: (a) `retry` also accepts a factory, `retry((attempt) => charge(input, attempt), opts)`; (b) an `attempt` field on the op context; (c) nothing, a closure counter. Related: attempt numbering starts at 1 (assumed in C20, still to confirm). Current assumption: (c) |
| `idempotencyKey` | const | `out-of-scope` | `const info = activityInfo(); const key = info.workflowExecution?.workflowId + '/' + info.activityId` (append `info.attempt` for a per-attempt key); Restate: `ctx.rand.uuidv4()`; DBOS: `DBOS.workflowID + '/' + DBOS.stepID` | Upstream: SHA-256 of execution id, optional attempt and a name, hex, first 32 characters. The platform ids are already stable across replays. If a fixed-width key is required: `new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))).toHex().slice(0, 32)` (`Buffer.from(bytes).toString('hex')` on Node 24, C20 runtime-floor note) |
| `raceAll` | const | `out-of-scope` | `const first = await Promise.race([viaEmail(input), viaSms(input)])` in a Temporal workflow; Restate: `await RestatePromise.race([ctx.run('email', sendEmail), ctx.run('sms', sendSms)])` | Upstream journals the winner under a name so a replay returns the same one. On the platforms the history fixes the order. Losers keep running unless cancelled (Temporal: run them in a `CancellationScope` and cancel it). In-process: `await use(any([a, b]))` from `@better-effect/core` (Effect's race = first success = `any`, DL-59) |

## You already have this

**The concept is gone; write this instead** (`not-needed`, 2)

- `Activity.Any` → `(...args: never[]) => Promise<unknown>`, or the member type `(typeof activities)[keyof typeof activities]`
- `Activity.AnyWithProps` → `typeof activities` gives every name, input and output

**Not our product area; write this instead** (`out-of-scope`, 4)

- `Activity.Activity` → `export const charge = async (input: ChargeInput) => unwrap(await run(chargeCard(input), deps, { signal: cancellationSignal() }))` in `activities.ts`; in the workflow: `const { charge } = proxyActivities<typeof activities>({ startToCloseTimeout: '1 minute' })`
- `Activity.retry` → `proxyActivities<typeof activities>({ startToCloseTimeout: '1 minute', retry: { maximumAttempts: 5, initialInterval: '400ms', backoffCoefficient: 1.5, nonRetryableErrorTypes: ['CardDeclined'] } })`
- `Activity.idempotencyKey` → `const info = activityInfo(); const key = info.workflowExecution?.workflowId + '/' + info.activityId` (append `info.attempt` for a per-attempt key); Restate: `ctx.rand.uuidv4()`; DBOS: `DBOS.workflowID + '/' + DBOS.stepID`
- `Activity.raceAll` → `const first = await Promise.race([viaEmail(input), viaSms(input)])` in a Temporal workflow; Restate: `await RestatePromise.race([ctx.run('email', sendEmail), ctx.run('sms', sendSms)])`

**Still open; what you write today** (`open`, 2)

- `Activity.make` → Q-C31-01. Today: `export const charge = async (input: ChargeInput) => unwrap(await run(chargeCard(input), deps, { signal: cancellationSignal() }))`; with typed failures mapped, the `activity(f)` wrapper in the recipe under `workflow/index`
- `Activity.CurrentAttempt` → Q-C31-02. Today, durable: `activityInfo().attempt` (Temporal, from 1), `DBOS.stepStatus?.currentAttempt`, `job.attemptsMade` (BullMQ). In-process: `let attempt = 0; const tried = op<{ errors: ChargeFailed; deps: Deps }>('tried')(async ({ use }) => use(charge(input, ++attempt)))` then `retry(tried, { times: 3 })`

## Use these instead

`Activity.make`: an effect wrapped in a name, two schemas and a journal lookup, so it can be an effect again.

- [@temporalio/activity](https://www.npmjs.com/package/@temporalio/activity): activity-side API: `activityInfo()`, `cancellationSignal()`, `heartbeat()`. Fits because: the cancellation signal is a real `AbortSignal`, which is exactly what `run` takes
- [@restatedev/restate-sdk](https://www.npmjs.com/package/@restatedev/restate-sdk): `ctx.run(name, fn, { maxRetryAttempts })` journals one step. Fits because: the step is any async function; no activity registry
- [@dbos-inc/dbos-sdk](https://www.npmjs.com/package/@dbos-inc/dbos-sdk): `DBOS.runStep(fn, { name, retriesAllowed, maxAttempts })`. Fits because: steps are checkpointed in Postgres; nothing else to operate

## Notes and gaps

- Fate: out of scope with two open rows. The rule of thumb for the docs: orchestration code belongs to the platform, side effects belong to ops, and the activity is the one line where they meet.
- Interrupted activities: upstream retries an activity that was interrupted (process shutdown) up to ten times with a short backoff before it gives up. On the platforms this is the activity timeout plus retry policy (`startToCloseTimeout`, `heartbeatTimeout`): a worker that dies simply stops heartbeating and the attempt is rescheduled.
- An activity that turns a non-ok result into a throw looks like an ordinary error to a platform, which retries it (DL-27: `run` itself never rejects). If some tags must not be retried, either map them as the recipe does or list the error type in the retry policy; how a failure names itself to a platform is part of Q-C31-01.
- Long activities should pass the platform signal (`cancellationSignal()`) as the op's `signal` (CC-02) and call `heartbeat()` in loops; an op has no heartbeat concept and does not need one.
- Open (`make`): Q-C31-01 (user-owned, H1 §6 package-or-recipe): does better-effect ship a durable-execution recipe, for example a user-owned temporal recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/temporal.ts`) with `activity(op, deps)`, or is the activity wrapper a documented recipe? G1's parity table sends Workflow to the `airlocks/` recipes (DL-05), G2 §5.1 lists no such recipe, and C15 `ClusterWorkflowEngine` left the point for this batch. A wrapper would (a) pass the platform's cancellation signal as the op's `signal`, (b) turn a typed failure into the platform's non-defect error with the `name` as its type so retry rules can name it (`nonRetryableErrorTypes: ['CardDeclined']`), (c) leave defects as throws. If yes: which platforms (Temporal, Restate, DBOS, Inngest), and does the failure payload cross the boundary through the schema-backed `NamedError` of Q-C11-09? Current assumption: recipe, no recipe
- Open (`CurrentAttempt`): Q-C31-02 (core / `@better-effect/schedule` semantics, user-owned): can the body of an op under `retry` learn which attempt it is on? The policy function receives `info.attempt`; the op does not. Upstream needs it to build per-attempt idempotency keys. Candidates: (a) `retry` also accepts a factory, `retry((attempt) => charge(input, attempt), opts)`; (b) an `attempt` field on the op context; (c) nothing, a closure counter. Related: attempt numbering starts at 1 (assumed in C20, still to confirm). Current assumption: (c)

---
<!-- file: api/packages/effect/workflow/DurableClock.md -->

# packages/effect/workflow/DurableClock → better-effect

Upstream purpose: A named timer that survives restarts. Sleeping for a short time (sixty seconds or less by default) runs as an ordinary in-memory activity; a longer sleep asks the engine to schedule a wake-up and suspends the workflow until a deferred tied to the timer is completed.

Module disposition: out-of-scope → the platform's durable timer: `sleep('7 days')` in a Temporal workflow, `ctx.sleep(ms)` in Restate, `DBOS.sleep(ms)`, `step.sleep` in Inngest. In-process waits stay `sleep(ms)` on the op context (DL-08)

Package fate: see package summary (`workflow/index`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DurableClock` | interface | `out-of-scope` | Nothing to define; the timer is the call: `await sleep('7 days')` | Upstream value: name, duration and the deferred that fires when the time is up |
| `make` | const | `out-of-scope` | `await sleep('7 days')` (`@temporalio/workflow`); `await ctx.sleep(7 * 86_400_000)` (Restate); `await DBOS.sleep(7 * 86_400_000)` | No separate construction step. Durations are milliseconds or the platform's duration string |
| `InMemoryThreshold` | const | `not-needed` | Nothing to write; the platform decides how a timer is stored | Upstream default is sixty seconds: shorter sleeps hold the workflow in memory, longer ones go to the engine. A tuning knob for an engine we do not ship |
| `sleep` | const | `out-of-scope` | `await sleep('7 days')` in the workflow function; inside an op: `await sleep(5_000)` from the op context | The op-level `sleep` honours the signal and `fakeClock` (DL-08) but is not durable; a wait that must survive a deploy belongs in the workflow, between activities |

## You already have this

**The concept is gone; write this instead** (`not-needed`, 1)

- `DurableClock.InMemoryThreshold` → Nothing to write; the platform decides how a timer is stored

**Not our product area; write this instead** (`out-of-scope`, 3)

- `DurableClock.DurableClock` → Nothing to define; the timer is the call: `await sleep('7 days')`
- `DurableClock.make` → `await sleep('7 days')` (`@temporalio/workflow`); `await ctx.sleep(7 * 86_400_000)` (Restate); `await DBOS.sleep(7 * 86_400_000)`
- `DurableClock.sleep` → `await sleep('7 days')` in the workflow function; inside an op: `await sleep(5_000)` from the op context

## Use these instead

`DurableClock.sleep`: a sleep that needs a name, an engine and a threshold to decide whether it is really a sleep.

- [@temporalio/workflow](https://www.npmjs.com/package/@temporalio/workflow): `sleep('7 days')` and `condition(fn, timeout)` as server-side timers. Fits because: one call, no timer object; cancelled through the workflow's cancellation scope
- [@restatedev/restate-sdk](https://www.npmjs.com/package/@restatedev/restate-sdk): `ctx.sleep(ms)` and `promise.orTimeout(ms)`. Fits because: the handler is suspended while waiting, so it also works on serverless
- [@dbos-inc/dbos-sdk](https://www.npmjs.com/package/@dbos-inc/dbos-sdk): `DBOS.sleep(ms)`: the wake-up time is checkpointed in Postgres. Fits because: no extra service

## Notes and gaps

- Fate: out of scope. There is deliberately no durable flag on the op-level `sleep`: an op lives inside one activity attempt.
- A deadline on waiting for a signal is the same timer: `await condition(() => ok !== undefined, '3 days')` returns `false` on timeout (Temporal); Restate: `promise.orTimeout(3 * 86_400_000)`.
- Recurring wake-ups are a schedule, not a loop of sleeps: see C15 `ClusterCron` (Temporal schedules, BullMQ job schedulers, `croner` in one process).

---
<!-- file: api/packages/effect/workflow/DurableDeferred.md -->

# packages/effect/workflow/DurableDeferred → better-effect

Upstream purpose: A named, write-once slot inside a workflow execution that something outside completes later. The workflow awaits it and is suspended until then; the completion (success, typed failure or cause) is stored by the engine and encoded with the slot's schemas. A token, which is a base64url string holding workflow name, execution id and slot name, lets an outside party complete the slot without being inside the workflow. The module can also record the outcome of an effect, or of a race, into a slot.

Module disposition: out-of-scope → the platform's external-completion primitive: a signal (Temporal `defineSignal` / `handle.signal`), an awakeable or durable promise (Restate), `DBOS.recv` / `DBOS.send`, `step.waitForEvent` (Inngest). In-process: `Promise.withResolvers<Result<A, E>>()`

Package fate: see package summary (`workflow/index`)

## Exports (19)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DurableDeferred` | interface | `out-of-scope` | `export const approved = defineSignal<[Approval]>('approved')` (Temporal); Restate: `const { id, promise } = ctx.awakeable<Approval>()` | Upstream value: name plus success and error schemas. The signal definition carries the name and the payload type |
| `Any` | interface | `not-needed` | `SignalDefinition` from `@temporalio/workflow` | No type-erased slot of our own |
| `AnyWithProps` | interface | `not-needed` | `SignalDefinition<[Approval]>` | The payload type is the type argument; no schemas hang off it |
| `make` | const | `out-of-scope` | `defineSignal<[Approval]>('approved')`; Restate workflow: `ctx.promise<Approval>('approved')`; DBOS: the topic name in `DBOS.recv<Approval>('approved')` | Success-or-failure in one slot becomes a payload union: `type Approval = { kind: 'approved'; by: string } \| { kind: 'rejected'; reason: string }` |
| `await` | re-export | `out-of-scope` | `let a: Approval \| undefined; setHandler(approved, (v) => void (a = v)); await condition(() => a !== undefined)`; Restate: `const a = await promise`; DBOS: `const a = await DBOS.recv<Approval>('approved', 3 * 86_400)` | The workflow is parked without holding memory or a connection. In-process: `await d.promise` on a `Promise.withResolvers()` handle (C09) |
| `into` | const | `out-of-scope` | `const receipt = await charge(input)` (a Temporal activity result is recorded once and replayed); Restate: `await ctx.run('charge', async () => unwrap(await run(chargeCard(input), deps)))` | Upstream: run an effect and store its outcome in the slot, so replays and other waiters read the stored outcome. That is what a journaled step already is |
| `raceAll` | const | `out-of-scope` | `await Promise.race([charge(input), sleep('1 hour').then(() => undefined)])` (Temporal); `await RestatePromise.race([a, b])` (Restate) | Upstream: race several effects and store the winner under a name; a replay returns the stored winner. Same mapping as `Activity.raceAll` |
| `TokenTypeId` | const | `not-needed` | Nothing to write; a workflow, signal or queue is the function or object you exported | No runtime brands (CC-08) |
| `TokenTypeId` | type | `not-needed` | Nothing to write; a workflow, signal or queue is the function or object you exported | No runtime brands (CC-08) |
| `Token` | type | `out-of-scope` | `string`: the awakeable `id` (Restate), or your own `type ResumeRef = { workflowId: string; signal: string }` (Temporal) | No branded string of ours. For Temporal async activities the token is `activityInfo().taskToken` (a `Uint8Array`) |
| `Token` | const | `out-of-scope` | `const Token = z.string().check(z.minLength(1))`, then `decode(Token)(url.searchParams.get('token'))` in the webhook op | Validate the token where it re-enters your system; it is untrusted input (C17 error-mapping convention) |
| `TokenParsed` | class | `not-needed` | Nothing to parse; treat the platform token as opaque. Home-made: `Buffer.from(JSON.stringify({ workflowId, signal })).toString('base64url')` | Upstream packs workflow name, execution id and slot name into base64url JSON. If you build your own, sign it (C17 `jose` picks); an unsigned token lets anyone complete any slot |
| `token` | const | `out-of-scope` | Restate: `const { id, promise } = ctx.awakeable<Approval>(); await ctx.run('mail', async () => unwrap(await run(sendApprovalMail({ token: id }), deps)))`; Temporal: `workflowInfo().workflowId` | The token for the current execution, read inside the workflow and handed to an activity that mails or posts it |
| `tokenFromExecutionId` | const | `out-of-scope` | `client.workflow.getHandle(workflowId)` | Outside the workflow the caller already knows the workflow id; with the signal definition that is the whole address |
| `tokenFromPayload` | const | `out-of-scope` | `const workflowId = 'order/' + input.orderId`, used both at start and at `getHandle(workflowId)` | Upstream hashes the workflow name and idempotency key into the execution id. Choosing a readable business id yourself gives the same property and is searchable in the platform UI |
| `done` | const | `out-of-scope` | `await client.workflow.getHandle(workflowId).signal(approved, r.kind === 'ok' ? { kind: 'approved', by: r.value } : { kind: 'rejected', reason: r.error.name })` | Takes an exit upstream; here a `Result` folded into the payload union. From an op: `airlock({ classify: (cause) => new WorkflowUnavailable({ cause }) })(() => handle.signal(approved, value))` |
| `succeed` | const | `out-of-scope` | `await client.workflow.getHandle(workflowId).signal(approved, { kind: 'approved', by })`; Restate: `await ingress.resolveAwakeable(id, value)`; DBOS: `await DBOS.send(workflowId, value, 'approved')` | `ingress` is `connect({ url })` from `@restatedev/restate-sdk-clients` |
| `fail` | const | `out-of-scope` | `await handle.signal(approved, { kind: 'rejected', reason })`; Restate: `await ingress.rejectAwakeable(id, 'rejected')` | A typed failure travels as data in the payload union; the workflow decides whether to throw |
| `failCause` | const | `not-needed` | `await ingress.rejectAwakeable(id, String(err))`, or let the completing side throw | No cause tree (DL-27): a defect on the completing side is that side's crash, not a value to ship into the workflow |

## You already have this

**The concept is gone; write this instead** (`not-needed`, 6)

- `DurableDeferred.Any` → `SignalDefinition` from `@temporalio/workflow`
- `DurableDeferred.AnyWithProps` → `SignalDefinition<[Approval]>`
- `DurableDeferred.TokenTypeId (const)` → Nothing to write; a workflow, signal or queue is the function or object you exported
- `DurableDeferred.TokenTypeId (type)` → Nothing to write; a workflow, signal or queue is the function or object you exported
- `DurableDeferred.TokenParsed` → Nothing to parse; treat the platform token as opaque. Home-made: `Buffer.from(JSON.stringify({ workflowId, signal })).toString('base64url')`
- `DurableDeferred.failCause` → `await ingress.rejectAwakeable(id, String(err))`, or let the completing side throw

**Not our product area; write this instead** (`out-of-scope`, 13)

- `DurableDeferred.DurableDeferred` → `export const approved = defineSignal<[Approval]>('approved')` (Temporal); Restate: `const { id, promise } = ctx.awakeable<Approval>()`
- `DurableDeferred.make` → `defineSignal<[Approval]>('approved')`; Restate workflow: `ctx.promise<Approval>('approved')`; DBOS: the topic name in `DBOS.recv<Approval>('approved')`
- `DurableDeferred.await` → `let a: Approval | undefined; setHandler(approved, (v) => void (a = v)); await condition(() => a !== undefined)`; Restate: `const a = await promise`; DBOS: `const a = await DBOS.recv<Approval>('approved', 3 * 86_400)`
- `DurableDeferred.into` → `const receipt = await charge(input)` (a Temporal activity result is recorded once and replayed); Restate: `await ctx.run('charge', async () => unwrap(await run(chargeCard(input), deps)))`
- `DurableDeferred.raceAll` → `await Promise.race([charge(input), sleep('1 hour').then(() => undefined)])` (Temporal); `await RestatePromise.race([a, b])` (Restate)
- `DurableDeferred.Token (type)` → `string`: the awakeable `id` (Restate), or your own `type ResumeRef = { workflowId: string; signal: string }` (Temporal)
- `DurableDeferred.Token (const)` → `const Token = z.string().check(z.minLength(1))`, then `decode(Token)(url.searchParams.get('token'))` in the webhook op
- `DurableDeferred.token` → Restate: `const { id, promise } = ctx.awakeable<Approval>(); await ctx.run('mail', async () => unwrap(await run(sendApprovalMail({ token: id }), deps)))`; Temporal: `workflowInfo().workflowId`
- `DurableDeferred.tokenFromExecutionId` → `client.workflow.getHandle(workflowId)`
- `DurableDeferred.tokenFromPayload` → `const workflowId = 'order/' + input.orderId`, used both at start and at `getHandle(workflowId)`
- `DurableDeferred.done` → `await client.workflow.getHandle(workflowId).signal(approved, r.kind === 'ok' ? { kind: 'approved', by: r.value } : { kind: 'rejected', reason: r.error.name })`
- `DurableDeferred.succeed` → `await client.workflow.getHandle(workflowId).signal(approved, { kind: 'approved', by })`; Restate: `await ingress.resolveAwakeable(id, value)`; DBOS: `await DBOS.send(workflowId, value, 'approved')`
- `DurableDeferred.fail` → `await handle.signal(approved, { kind: 'rejected', reason })`; Restate: `await ingress.rejectAwakeable(id, 'rejected')`

## Use these instead

A promise with a database behind it and a base64 token in front of it. The platforms call this a signal and gave it one function.

- [@temporalio/workflow](https://www.npmjs.com/package/@temporalio/workflow): `defineSignal`, `setHandler`, `condition` on the workflow side. Fits because: typed signal definitions shared by workflow and caller
- [@temporalio/client](https://www.npmjs.com/package/@temporalio/client): `client.workflow.getHandle(id).signal(def, value)` on the completing side; `client.activity.complete(taskToken, value)` for async activities. Fits because: promise API; lift it with `airlock` when it is called from an op
- [@restatedev/restate-sdk](https://www.npmjs.com/package/@restatedev/restate-sdk): `ctx.awakeable<T>()` returns `{ id, promise }`; `ctx.resolveAwakeable(id, value)`. Fits because: the awakeable id is the token, and completion is also a plain HTTP call

## Notes and gaps

- Fate: out of scope. Human-in-the-loop, webhooks and callbacks are the reason durable platforms have signals; none of it needs a better-effect type.
- The completing side usually is an op: an HTTP handler decodes the webhook, then calls the platform client through `airlock`. The client object lives in `deps` like any other port (R3 mapping style).
- In-process relative: `Promise.withResolvers<Result<A, E>>()` (C09 `Deferred`: `d.promise`, `d.resolve`, `d.reject`). It is not durable and is not meant to be.
- Data unions use `kind`; failures are told apart by the platform `name` field (DL-58) (C12 convention). If the failure itself must cross the boundary as a class, that is Q-C11-09.

---
<!-- file: api/packages/effect/workflow/DurableQueue.md -->

# packages/effect/workflow/DurableQueue → better-effect

Upstream purpose: A workflow step that hands an item to a persisted queue and suspends until a worker elsewhere has processed it. The item carries a deferred token and trace ids; the worker runs a handler with a concurrency limit and completes the deferred with the outcome. Enqueueing is idempotent through a key derived from the payload, and failed offers are retried with backoff.

Module disposition: out-of-scope → a queue the durable platform already has: an activity on its own task queue (Temporal), `WorkflowQueue` (DBOS), or a job queue awaited from a step (`bullmq` `job.waitUntilFinished`). The worker handler is `unwrap(await run(op, deps))`

Package fate: see package summary (`workflow/index`)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | Nothing to write; a workflow, signal or queue is the function or object you exported | No runtime brands (CC-08) |
| `TypeId` | const | `not-needed` | Nothing to write; a workflow, signal or queue is the function or object you exported | No runtime brands (CC-08) |
| `DurableQueue` | interface | `out-of-scope` | `const { render } = proxyActivities<typeof heavy>({ taskQueue: 'render', startToCloseTimeout: '10 minutes' })` | Upstream value: name, payload schema, idempotency-key function and the deferred used for the reply. On Temporal a queue is a task-queue name |
| `make` | const | `out-of-scope` | Temporal: nothing beyond the `taskQueue: 'render'` option; DBOS: `const renders = new WorkflowQueue('render', { concurrency: 4 })` | The payload schema becomes `decode(RenderJob)(input)` at the top of the worker op if the producer is not trusted |
| `process` | const | `out-of-scope` | `const out = await render(input)` in the workflow (Temporal); DBOS: `const h = await DBOS.startWorkflow(render, { queueName: renders.name })(input); const out = await h.getResult()` | Enqueue and wait for the reply. With BullMQ, inside a journaled step: `const job = await renders.add('render', input, { jobId }); return job.waitUntilFinished(events)` |
| `makeWorker` | const | `out-of-scope` | `const worker = await Worker.create({ taskQueue: 'render', activities: { render: async (input: RenderJob) => unwrap(await run(renderPdf(input), deps, { signal: cancellationSignal() })) }, maxConcurrentActivityTaskExecutions: 4 })` | Upstream: handler plus a concurrency number (default one), looping forever. The reply is the function's return value; no token to complete by hand |
| `worker` | const | `not-needed` | `await worker.run()` in `main`; `worker.shutdown()` from the `runMain` abort signal | No layers (CC-08); long-running workers are started in `main` and stopped from the `runMain` abort signal |

## You already have this

**The concept is gone; write this instead** (`not-needed`, 3)

- `DurableQueue.TypeId (type)` → Nothing to write; a workflow, signal or queue is the function or object you exported
- `DurableQueue.TypeId (const)` → Nothing to write; a workflow, signal or queue is the function or object you exported
- `DurableQueue.worker` → `await worker.run()` in `main`; `worker.shutdown()` from the `runMain` abort signal

**Not our product area; write this instead** (`out-of-scope`, 4)

- `DurableQueue.DurableQueue` → `const { render } = proxyActivities<typeof heavy>({ taskQueue: 'render', startToCloseTimeout: '10 minutes' })`
- `DurableQueue.make` → Temporal: nothing beyond the `taskQueue: 'render'` option; DBOS: `const renders = new WorkflowQueue('render', { concurrency: 4 })`
- `DurableQueue.process` → `const out = await render(input)` in the workflow (Temporal); DBOS: `const h = await DBOS.startWorkflow(render, { queueName: renders.name })(input); const out = await h.getResult()`
- `DurableQueue.makeWorker` → `const worker = await Worker.create({ taskQueue: 'render', activities: { render: async (input: RenderJob) => unwrap(await run(renderPdf(input), deps, { signal: cancellationSignal() })) }, maxConcurrentActivityTaskExecutions: 4 })`

## Use these instead

A queue on top of a persisted queue on top of a deferred on top of an engine. The platforms spell this "task queue".

- [@temporalio/worker](https://www.npmjs.com/package/@temporalio/worker): workers that poll a named task queue with `maxConcurrentActivityTaskExecutions`. Fits because: routing a step to a worker pool is one option on `proxyActivities`
- [@dbos-inc/dbos-sdk](https://www.npmjs.com/package/@dbos-inc/dbos-sdk): `WorkflowQueue` with concurrency and rate limits, in Postgres. Fits because: enqueue and await with `startWorkflow(…, { queueName })` and `handle.getResult()`
- [bullmq](https://www.npmjs.com/package/bullmq): Redis job queue; `job.waitUntilFinished(queueEvents)` awaits the result. Fits because: fits when the queue exists already (C25 `PersistedQueue` picks)

## Notes and gaps

- Fate: out of scope, following `PersistedQueue` (C25), which this module is built on.
- Trace context: upstream copies trace id, span id and the sampled flag into the queued item by hand. Temporal's OpenTelemetry interceptors and BullMQ's telemetry option propagate context themselves; inside the worker, `withSpan('render', op)` from `@better-effect/opentelemetry` continues the trace (C24: stock OTel SDK).
- In-process hand-off with back-pressure, not durable: `channel<RenderJob>({ capacity })` from `@better-effect/sync` with N consumers spawned in a `scope` (C10).

---
<!-- file: api/packages/effect/workflow/Workflow.md -->

# packages/effect/workflow/Workflow → better-effect

Upstream purpose: Defines a workflow: a tag, schemas for payload, success and error, and a function that derives an idempotency key from the payload (the execution id is a hash of tag and key, so starting twice with the same payload attaches to the same run). A definition can be executed (awaiting the result or just returning the id), polled, interrupted, resumed, and bound to its implementation as a layer. The module also models the outcome of a run (completed with an exit, or suspended), offers a workflow-wide scope with finalizers and compensation, and has two annotations: whether defects are captured into the result, and whether any failure suspends the run instead of finishing it.

Module disposition: out-of-scope → a workflow function on the durable platform (`export async function order(input)` in Temporal, `restate.workflow({ name, handlers: { run } })`, `DBOS.registerWorkflow(fn)`, `inngest.createFunction`), started through the platform client with a business id as workflow id

Package fate: see package summary (`workflow/index`)

## Exports (27)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Workflow` | interface | `out-of-scope` | `export async function order(input: OrderInput): Promise<string> { const hold = await reserve(input); await sleep('1 day'); return charge(input) }` in `workflows.ts` | Temporal shown; `reserve` and `charge` are proxied activities that run ops. Upstream methods map as: `execute` → `client.workflow.execute`, `execute({ discard: true })` → `client.workflow.start`, `poll` → `handle.describe()`, `interrupt` → `handle.cancel()`, `resume` → not needed (timers and signals wake the run), `toLayer` → `Worker.create({ workflowsPath })`, `executionId` → your own workflow id |
| `AnyStructSchema` | interface | `not-needed` | `const OrderInput = z.object({ orderId: z.uuid(), amount: z.number() })`; `type OrderInput = z.output<typeof OrderInput>` | The payload is the function's argument. Validate once where it enters: `decode(OrderInput)(body)` in the HTTP op |
| `Execution` | interface | `not-needed` | Nothing to write | A type-level marker for "inside workflow X". No service tags (CC-03, CC-08); being inside the workflow function is the scope |
| `Any` | interface | `not-needed` | `Workflow` from `@temporalio/workflow` (any async function) | No type-erased definition value |
| `AnyWithProps` | interface | `not-needed` | `typeof order` | The function type carries input and output |
| `PayloadSchema` | type | `platform` | `Parameters<typeof order>[0]` | TypeScript utility type |
| `RequirementsClient` | type | `not-needed` | Nothing to write | Standard Schema validators have no service requirements (C11 schema family) |
| `RequirementsHandler` | type | `not-needed` | Nothing to write | Same; an activity's needs are the `deps` it closes over |
| `make` | const | `out-of-scope` | `await client.workflow.start(order, { taskQueue: 'main', workflowId: 'order/' + input.orderId, workflowIdConflictPolicy: 'USE_EXISTING', args: [input] })` | Definition is the exported function; the idempotency key is the `workflowId` you pass. Upstream options: payload, success and error schemas, idempotency-key function, a schedule for re-driving suspended runs, annotations. Restate: `ingress.workflowClient<typeof orderWf>({ name: 'order' }, input.orderId).workflowSubmit(input)` |
| `isResult` | const | `not-needed` | `status.name === 'COMPLETED'` on `await handle.describe()` | No result wrapper to recognise |
| `Result` | type | `out-of-scope` | `const { status } = await handle.describe()` (`status.name` is `'RUNNING' \| 'COMPLETED' \| 'FAILED' \| 'CANCELLED' \| …`); the value: `await handle.result()` | Upstream: completed-with-exit or suspended. In-process the four outcomes are `settle(op)` kinds: ok, failure, defect, aborted |
| `ResultEncoded` | type | `not-needed` | `z.input<typeof OrderStatus>` if you publish a status endpoint | The platform stores results in its own format |
| `CompleteEncoded` | interface | `not-needed` | `{ kind: 'complete', value }` in your own status schema | Same |
| `CompleteSchema` | interface | `not-needed` | `z.object({ kind: z.literal('complete'), value: OrderResult })` | Same |
| `Complete` | class | `out-of-scope` | `const value = await handle.result()`; a failed run rejects with `WorkflowFailedError` whose `cause` is the `ApplicationFailure` | Lifted into an op: `airlock({ classify: toOrderFailure })(() => handle.result())` with an app-owned mapper that reads `cause.type` (the `name` set in the activity wrapper) |
| `Suspended` | class | `out-of-scope` | `status.name === 'RUNNING'`; what it waits for is visible through a query handler or the platform UI | Upstream: the run yielded while waiting for an activity, timer or deferred, optionally carrying the cause that made it suspend |
| `Result` | const | `out-of-scope` | `const OrderStatus = z.discriminatedUnion('kind', [z.object({ kind: z.literal('complete'), value: OrderResult }), z.object({ kind: z.literal('failed'), error: OrderFailure }), z.object({ kind: z.literal('running') })])` | Only if you expose status over your own API; `kind` discriminant per C12 convention |
| `ResultEncoded` | const | `not-needed` | `OrderStatus` above is already the wire form | JSON in, JSON out; encode direction is Q-C08-11 |
| `intoResult` | const | `not-needed` | Nothing to write in an application. In-process: `const o = await use(settle(sub))` and switch on `o.kind` | Engine plumbing: runs the workflow body and classifies the outcome as completed, suspended or interrupted, closing the workflow scope on completion. Only an engine author calls it |
| `wrapActivityResult` | const | `not-needed` | Nothing to write | Engine plumbing: delays a suspension until sibling activities that are still running have finished |
| `scope` | const | `out-of-scope` | The workflow function body: `try { … } finally { await CancellationScope.nonCancellable(() => cleanup(id)) }` | Upstream: a scope that stays open across suspensions and closes when the execution truly ends. A workflow function's `finally` has that lifetime |
| `provideScope` | const | `not-needed` | Nothing to write; cleanup that needs a resource takes it as an activity argument | No scope to provide |
| `addFinalizer` | const | `out-of-scope` | `try { return await body(input) } finally { await CancellationScope.nonCancellable(() => audit({ orderId: input.orderId })) }` | `nonCancellable` lets the cleanup activity run even when the workflow was cancelled. In-process: `await using stack = new AsyncDisposableStack()` (C08) |
| `withCompensation` | const | `out-of-scope` | `const undo: Array<() => Promise<void>> = []; try { const hold = await reserve(input); undo.push(() => release(hold.id)); return await charge(input) } catch (err) { await CancellationScope.nonCancellable(async () => { for (const u of undo.reverse()) await u() }); throw err }` | Upstream registers the compensation on the workflow scope; it runs if the whole workflow ends in failure. In-process saga (CC-01, PT-22): `const o = await use(settle(charge(input))); if (o.kind !== 'ok' && o.kind !== 'aborted') await use(release(hold.id))` (R3 B-04 mapping) |
| `suspend` | const | `not-needed` | Nothing to write; awaiting a timer, signal or activity is the suspension | Engine plumbing: marks the instance suspended and interrupts the running fiber |
| `CaptureDefects` | const | `out-of-scope` | Temporal: `Worker.create({ …, workflowFailureErrorTypes: { '*': ['Error'] } })` makes any thrown error fail the workflow; the default keeps the run open and retries the task | Upstream default: on (defects end up in the stored result). On Temporal a deliberate failure is an `ApplicationFailure`; an unexpected throw is a bug to fix and redeploy. Matches DL-27: a throw is a defect, which `run` reports as `kind: 'defect'` |
| `SuspendOnFailure` | const | `out-of-scope` | Temporal: the default for unexpected errors (the run stays open until fixed code is deployed). DBOS: `await DBOS.resumeWorkflow(workflowID)` after the fix | Upstream: with this annotation any failure parks the run instead of completing it, so it can be resumed later |

## You already have this

**The platform already does it** (`platform`, 1)

- `Workflow.PayloadSchema` → `Parameters<typeof order>[0]`

**The concept is gone; write this instead** (`not-needed`, 15)

- `Workflow.AnyStructSchema` → `const OrderInput = z.object({ orderId: z.uuid(), amount: z.number() })`; `type OrderInput = z.output<typeof OrderInput>`
- `Workflow.Execution` → Nothing to write
- `Workflow.Any` → `Workflow` from `@temporalio/workflow` (any async function)
- `Workflow.AnyWithProps` → `typeof order`
- `Workflow.RequirementsClient` → Nothing to write
- `Workflow.RequirementsHandler` → Nothing to write
- `Workflow.isResult` → `status.name === 'COMPLETED'` on `await handle.describe()`
- `Workflow.ResultEncoded (type)` → `z.input<typeof OrderStatus>` if you publish a status endpoint
- `Workflow.CompleteEncoded` → `{ kind: 'complete', value }` in your own status schema
- `Workflow.CompleteSchema` → `z.object({ kind: z.literal('complete'), value: OrderResult })`
- `Workflow.ResultEncoded (const)` → `OrderStatus` above is already the wire form
- `Workflow.intoResult` → Nothing to write in an application. In-process: `const o = await use(settle(sub))` and switch on `o.kind`
- `Workflow.wrapActivityResult` → Nothing to write
- `Workflow.provideScope` → Nothing to write; cleanup that needs a resource takes it as an activity argument
- `Workflow.suspend` → Nothing to write; awaiting a timer, signal or activity is the suspension

**Not our product area; write this instead** (`out-of-scope`, 11)

- `Workflow.Workflow` → `export async function order(input: OrderInput): Promise<string> { const hold = await reserve(input); await sleep('1 day'); return charge(input) }` in `workflows.ts`
- `Workflow.make` → `await client.workflow.start(order, { taskQueue: 'main', workflowId: 'order/' + input.orderId, workflowIdConflictPolicy: 'USE_EXISTING', args: [input] })`
- `Workflow.Result (type)` → `const { status } = await handle.describe()` (`status.name` is `'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | …`); the value: `await handle.result()`
- `Workflow.Complete` → `const value = await handle.result()`; a failed run rejects with `WorkflowFailedError` whose `cause` is the `ApplicationFailure`
- `Workflow.Suspended` → `status.name === 'RUNNING'`; what it waits for is visible through a query handler or the platform UI
- `Workflow.Result (const)` → `const OrderStatus = z.discriminatedUnion('kind', [z.object({ kind: z.literal('complete'), value: OrderResult }), z.object({ kind: z.literal('failed'), error: OrderFailure }), z.object({ kind: z.literal('running') })])`
- `Workflow.scope` → The workflow function body: `try { … } finally { await CancellationScope.nonCancellable(() => cleanup(id)) }`
- `Workflow.addFinalizer` → `try { return await body(input) } finally { await CancellationScope.nonCancellable(() => audit({ orderId: input.orderId })) }`
- `Workflow.withCompensation` → `const undo: Array<() => Promise<void>> = []; try { const hold = await reserve(input); undo.push(() => release(hold.id)); return await charge(input) } catch (err) { await CancellationScope.nonCancellable(async () => { for (const u of undo.reverse()) await u() }); throw err }`
- `Workflow.CaptureDefects` → Temporal: `Worker.create({ …, workflowFailureErrorTypes: { '*': ['Error'] } })` makes any thrown error fail the workflow; the default keeps the run open and retries the task
- `Workflow.SuspendOnFailure` → Temporal: the default for unexpected errors (the run stays open until fixed code is deployed). DBOS: `await DBOS.resumeWorkflow(workflowID)` after the fix

## Use these instead

`Workflow.make`: a class that cannot be constructed, carrying three schemas and a hash, to describe what the platforms call "an async function".

- [@temporalio/workflow](https://www.npmjs.com/package/@temporalio/workflow): workflow functions, child workflows, cancellation scopes, signals and queries. Fits because: compensation is ordinary `try` / `catch`; activities run ops
- [@temporalio/client](https://www.npmjs.com/package/@temporalio/client): `start`, `execute`, `getHandle(id)` with `result()`, `describe()`, `cancel()`, `terminate()`. Fits because: the client is a port in `deps`; calls are lifted with `airlock`
- [@restatedev/restate-sdk](https://www.npmjs.com/package/@restatedev/restate-sdk): `restate.workflow` with `run` and shared handlers; submit and attach from `@restatedev/restate-sdk-clients`. Fits because: one run per workflow key, built in
- [@dbos-inc/dbos-sdk](https://www.npmjs.com/package/@dbos-inc/dbos-sdk): `DBOS.registerWorkflow`, `startWorkflow`, `retrieveWorkflow`, `cancelWorkflow`, `resumeWorkflow`. Fits because: resume and fork of failed runs from your own database

## Notes and gaps

- Fate: out of scope. Workflow code is orchestration with platform-specific determinism rules (Temporal runs it in a sandbox); ops do not belong in it. Ops belong in activities, where I/O is allowed.
- Idempotent start: upstream derives the execution id from the payload. On the platforms pass a business id (`'order/' + orderId`) as workflow id and choose the conflict policy; starting again then attaches to the running execution.
- Detached child runs (`execute` with discard and detached upstream): Temporal `startChild(child, { args: [x], parentClosePolicy: 'ABANDON' })`. This is the platform's detached work; the in-process question stays Q-C08-04.
- Typed failures across the boundary: the activity wrapper sets the failure type to the `name`; the caller's mapper turns it back into a `NamedError` class. A schema-backed `NamedError` that could do both directions is Q-C11-09.
- Compensation in one process is already covered by `settle` (G1 parity row for `Cause`; R3 B-04). No saga helper is proposed: inside a durable platform the `try` / `catch` list above is the idiom, and in-process it is three lines.

---
<!-- file: api/packages/effect/workflow/WorkflowEngine.md -->

# packages/effect/workflow/WorkflowEngine → better-effect

Upstream purpose: The engine service behind the other workflow modules: register a workflow implementation, execute, poll, interrupt and resume executions, run an activity attempt, read or complete a deferred, schedule a durable clock. A second service holds the mutable state of the execution in progress. The module also has the low-level contract an engine backend must implement (working on encoded values), a helper that turns such a backend into the typed service, bookkeeping that wakes a waiting run when a deferred completes, and an in-memory engine.

Module disposition: out-of-scope → the durable platform itself: its server or database is the engine, `Worker` (or the SDK endpoint) hosts the code, the client object in `deps` is the handle. For tests: the platform's test environment, and `@better-effect/test` for the ops

Package fate: see package summary (`workflow/index`)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `WorkflowEngine` | class | `out-of-scope` | `const client = new Client({ connection: await Connection.connect({ address }) })`, held as `deps.temporal`; `wire({ temporal: async ({ config }: { config: Config }) => new Client({ connection: await Connection.connect({ address: config.temporalAddress }) }) })` | Upstream service methods: register, execute, poll, interrupt, resume, activityExecute, deferredResult, deferredDone, scheduleClock. The first five are client calls; the last four are what the platform does internally |
| `WorkflowInstance` | class | `out-of-scope` | `const { workflowId, runId, attempt } = workflowInfo()` inside a workflow; `activityInfo()` inside an activity | Upstream: a mutable record per run (execution id, scope, suspended, interrupted and abandoned flags, awaited deferreds, activity counter). Read-only info on the platforms; the flags are engine state |
| `DeferredState` | interface | `not-needed` | Nothing to write | Engine bookkeeping: a map of running executions so that completing a deferred interrupts and re-drives the run waiting for it |
| `makeDeferredState` | const | `not-needed` | Nothing to write | Same |
| `Encoded` | interface | `out-of-scope` | Nothing to implement; there is no engine backend interface in better-effect. App-side port for tests: `type Orders = { start(input: OrderInput): Op<{ workflowId: string }, WorkflowUnavailable, {}> }` | Upstream: the contract a custom engine implements (same operations as the service, on encoded payloads). The cluster-backed implementation was C15 `ClusterWorkflowEngine` |
| `makeUnsafe` | const | `out-of-scope` | Nothing to build; `new Client(…)` and `Worker.create(…)` are the constructors | Wraps a backend with schema encoding, retry-while-suspended and parent/child tracking |
| `layerMemory` | const | `out-of-scope` | `const env = await TestWorkflowEnvironment.createTimeSkipping(); const worker = await Worker.create({ connection: env.nativeConnection, taskQueue: 'test', workflowsPath, activities })`; the ops themselves: `run(chargeCard(input), fakeDeps({ … }), { clock: fakeClock() })` | Two layers of test: ops with `@better-effect/test` (no platform needed), orchestration with the platform's test server. An in-memory "durable" engine for production use is not offered |

## You already have this

**The concept is gone; write this instead** (`not-needed`, 2)

- `WorkflowEngine.DeferredState` → Nothing to write
- `WorkflowEngine.makeDeferredState` → Nothing to write

**Not our product area; write this instead** (`out-of-scope`, 5)

- `WorkflowEngine.WorkflowEngine` → `const client = new Client({ connection: await Connection.connect({ address }) })`, held as `deps.temporal`; `wire({ temporal: async ({ config }: { config: Config }) => new Client({ connection: await Connection.connect({ address: config.temporalAddress }) }) })`
- `WorkflowEngine.WorkflowInstance` → `const { workflowId, runId, attempt } = workflowInfo()` inside a workflow; `activityInfo()` inside an activity
- `WorkflowEngine.Encoded` → Nothing to implement; there is no engine backend interface in better-effect. App-side port for tests: `type Orders = { start(input: OrderInput): Op<{ workflowId: string }, WorkflowUnavailable, {}> }`
- `WorkflowEngine.makeUnsafe` → Nothing to build; `new Client(…)` and `Worker.create(…)` are the constructors
- `WorkflowEngine.layerMemory` → `const env = await TestWorkflowEnvironment.createTimeSkipping(); const worker = await Worker.create({ connection: env.nativeConnection, taskQueue: 'test', workflowsPath, activities })`; the ops themselves: `run(chargeCard(input), fakeDeps({ … }), { clock: fakeClock() })`

## Use these instead

An engine interface with one production implementation, and that one needs a cluster. The in-memory one forgets everything on restart, which is a bold reading of "durable".

- [@temporalio/worker](https://www.npmjs.com/package/@temporalio/worker): hosts workflow and activity code against a Temporal service. Fits because: activities are an object of async functions built from `deps`
- [@temporalio/client](https://www.npmjs.com/package/@temporalio/client): start, signal, query, cancel and describe executions. Fits because: a plain promise client to put in `deps`
- [@temporalio/testing](https://www.npmjs.com/package/@temporalio/testing): `TestWorkflowEnvironment.createTimeSkipping()` runs workflows locally with fast-forwarded timers. Fits because: the durable counterpart of `fakeClock`
- [@dbos-inc/dbos-sdk](https://www.npmjs.com/package/@dbos-inc/dbos-sdk): the engine as a library on Postgres (`DBOS.launch()`). Fits because: nothing to operate besides the database

## Notes and gaps

- Fate: out of scope. better-effect ships no engine and no backend interface for one (DL-05); this is the piece of the area that is a product, not a library.
- The client is a dependency like any other: declare `deps: { temporal: Client }` (or a narrow app-owned port such as `Orders`), build it in `wire({ … })`, lift calls with `airlock` and an app-defined `NamedError` such as `WorkflowUnavailable` (same spelling as C15 `ClusterError` and C25 `QueueUnavailable`).
- Local development: the platforms have their own dev servers (Temporal CLI dev server, Restate single binary, DBOS on a local Postgres). No in-memory substitute is needed for running the app.

---
<!-- file: api/packages/effect/workflow/WorkflowProxy.md -->

# packages/effect/workflow/WorkflowProxy → better-effect

Upstream purpose: Derives a remote API from a list of workflow definitions. For each workflow it generates three operations: run and wait for the result, start and return the execution id, and resume by execution id. One generator emits an RPC group (with an optional tag prefix), the other an HTTP API group with three POST routes per workflow.

Module disposition: out-of-scope (recipe: airlocks/orpc-client.ts; Q-P3-18 open: disposition word) → the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`): the operations are written out as an `@orpc/contract` contract (C21 for HTTP, C27 for RPC); the platform client stays behind it

Package fate: see package summary (`workflow/index`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `toRpcGroup` | const | `out-of-scope` | `const orderApi = { run: oc.input(OrderInput).output(OrderResult), start: oc.input(OrderInput).output(z.object({ workflowId: z.string() })), status: oc.input(z.object({ workflowId: z.string() })).output(OrderStatus) }` | Written by hand, per workflow, with only the operations you want public. Upstream generates `<Tag>`, `<Tag>Discard` and `<Tag>Resume`; resume has no counterpart on platforms that wake runs themselves, so a status read is shown instead; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `ConvertRpcs` | type | `not-needed` | `typeof orderApi`; client type `ContractRouterClient<typeof orderApi>` | A type-level map from workflows to generated procedures; the contract object is its own type |
| `toHttpApiGroup` | const | `out-of-scope` | `run: oc.route({ method: 'POST', path: '/orders' }).input(OrderInput).output(OrderResult)`, `start: oc.route({ method: 'POST', path: '/orders/start' })…` in the same contract | Upstream paths: `POST /<tag>`, `/<tag>/discard`, `/<tag>/resume` (tag lower-cased). Here the paths are yours. OpenAPI comes from the contract (C21); recipe: airlocks/workflow.ts (not in recipes-plan §2; name open) (Q-P3-18 open: disposition word) |
| `ConvertHttpApi` | type | `not-needed` | `typeof orderApi` | Same as `ConvertRpcs` |

## You already have this

**The concept is gone; write this instead** (`not-needed`, 2)

- `WorkflowProxy.ConvertRpcs` → `typeof orderApi`; client type `ContractRouterClient<typeof orderApi>`
- `WorkflowProxy.ConvertHttpApi` → `typeof orderApi`

**Through a recipe** (`out-of-scope`, recipe (Q-P3-18), 2)

- `WorkflowProxy.toRpcGroup` → `const orderApi = { run: oc.input(OrderInput).output(OrderResult), start: oc.input(OrderInput).output(z.object({ workflowId: z.string() })), status: oc.input(z.object({ workflowId: z.string() })).output(OrderStatus) }`
- `WorkflowProxy.toHttpApiGroup` → `run: oc.route({ method: 'POST', path: '/orders' }).input(OrderInput).output(OrderResult)`, `start: oc.route({ method: 'POST', path: '/orders/start' })…` in the same contract

## Use these instead

Three endpoints per workflow, generated, so that nobody has to decide which of the three the API should actually have.

- [@orpc/contract](https://www.npmjs.com/package/@orpc/contract): contract-first procedure and route definitions. Fits because: Standard Schema inputs and outputs; the same contract serves RPC and OpenAPI (C21, C27)
- [@orpc/server](https://www.npmjs.com/package/@orpc/server): implements and serves the contract. Fits because: handlers are async functions with an `AbortSignal`
- [valibot](https://www.npmjs.com/package/valibot): payload and result validators. Fits because: Standard Schema; any validator works

## Notes and gaps

- Fate: recipe, coherent with rpc → oRPC (C27) and http-api → oRPC / Hono (C21). No generator is proposed: the generated surface is three fixed operations, and the hand-written contract is shorter than the options needed to configure a generator.
- A synchronous "run and wait" endpoint holds an HTTP request open for as long as the workflow runs. Prefer start plus status (or a webhook) for anything that sleeps or waits for a signal.
- Recipe helper names (`opHandler`, `opRoute`) are assumed and tracked under Q-C21-01; the client-side lifting question is Q-C21-02.

---
<!-- file: api/packages/effect/workflow/WorkflowProxyServer.md -->

# packages/effect/workflow/WorkflowProxyServer → better-effect

Upstream purpose: The server half of the workflow proxy: given the same list of workflows it builds the handlers for the generated HTTP API group, or the handler set for the generated RPC group. Each handler calls execute, execute-and-discard or resume on the workflow and logs defects.

Module disposition: out-of-scope (recipe: airlocks/orpc-server.ts; Q-P3-18 open: disposition word) → the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`): `implement(contract)` with handlers that run an op which calls the platform client (`opHandler`, assumed name, Q-C21-01)

Package fate: see package summary (`workflow/index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerHttpApi` | const | `out-of-scope` | `const os = implement(orderApi); export const router = os.router({ run: os.run.handler(opHandler(({ input }) => runOrder(input), { deps: async () => unwrap(await run(app)), failures: { OrderRejected: 'CONFLICT' } })), start: os.start.handler(opHandler(({ input }) => startOrder(input), { deps: async () => unwrap(await run(app)) })) })` | `startOrder` is an op: `airlock({ classify: (cause) => new WorkflowUnavailable({ cause }) })(() => deps.temporal.workflow.start(order, { taskQueue: 'main', workflowId: 'order/' + input.orderId, args: [input] }))`. Without the recipe helper: `os.start.handler(async ({ input }) => unwrap(await run(startOrder(input), deps)))`; recipe: airlocks/workflow.ts (not in recipes-plan §2; name open) (Q-P3-18 open: disposition word) |
| `layerRpcHandlers` | const | `out-of-scope` | `new RPCHandler(router)` from `@orpc/server/fetch` over the same `router` | One router, two transports; the optional tag prefix upstream is a key in the contract object here; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `RpcHandlers` | type | `not-needed` | `typeof router` | A union of handler service types; no handler services (CC-08) |

## You already have this

**The concept is gone; write this instead** (`not-needed`, 1)

- `WorkflowProxyServer.RpcHandlers` → `typeof router`

**Through a recipe** (`out-of-scope`, recipe (Q-P3-18), 2)

- `WorkflowProxyServer.layerHttpApi` → `const os = implement(orderApi); export const router = os.router({ run: os.run.handler(opHandler(({ input }) => runOrder(input), { deps: async () => unwrap(await run(app)), failures: { OrderRejected: 'CONFLICT' } })), start: os.start.handler(opHandler(({ input }) => startOrder(input), { deps: async () => unwrap(await run(app)) })) })`
- `WorkflowProxyServer.layerRpcHandlers` → `new RPCHandler(router)` from `@orpc/server/fetch` over the same `router`

## Use these instead

Handlers generated for endpoints generated from definitions. Somewhere at the bottom there is a function call.

- [@orpc/server](https://www.npmjs.com/package/@orpc/server): `implement(contract)`, `RPCHandler`, and `OpenAPIHandler` from `@orpc/openapi`. Fits because: one router for both transports (C21, C27)
- [@temporalio/client](https://www.npmjs.com/package/@temporalio/client): `client.workflow.start` / `execute` / `getHandle`. Fits because: the call inside the handler; takes a workflow id for idempotent starts
- [@restatedev/restate-sdk-clients](https://www.npmjs.com/package/@restatedev/restate-sdk-clients): `workflowSubmit` / `workflowAttach` from any HTTP-capable runtime. Fits because: fetch-based, so it also runs on Workers

## Notes and gaps

- Fate: recipe. The handler bodies are ordinary ops over a client port, so everything from C21 applies: failures map to statuses in the `failures` record, the request's `AbortSignal` reaches the client call, spans come from `withSpan`.
- Aborting the HTTP request does not cancel the workflow, and should not: cancellation of a durable run is an explicit `handle.cancel()` behind its own endpoint.
- Upstream logs defects in each handler. Here a defect is a throw that the HTTP recipe turns into a 500 and the OTel SDK records (DL-27, C24).

---
<!-- file: api/packages/effect/workflow/index.md -->

# packages/effect/workflow/index → better-effect

Upstream purpose: Barrel of upstream's workflow package (`effect/workflow`, before v4 the separate `@effect/workflow`): eight modules re-exported as namespaces. Together they are a durable-execution toolkit: workflow definitions keyed by an idempotency key, activities whose results are journaled, durable timers, externally completed deferreds, a queue-backed step, an engine service with an in-memory implementation, and generators that expose workflows over RPC or HTTP.

Module disposition: out-of-scope → a durable-execution platform chosen by the application (Temporal, Restate, DBOS, Inngest); every step with side effects is an `Op` run by an activity with `unwrap(await run(op, deps))` (DL-05). No `@better-effect/workflow`

Package fate: out of scope. `effect/workflow` (formerly `@effect/workflow`) has no `@better-effect/*` counterpart: no engine, no journal, no durable timers or signals are shipped (DL-05 "recipes, not reimplementations"; G2 §3.1 a library, not a platform). Same stance as cluster (C15/C16) and `PersistedQueue` (C25). What stays in better-effect is the business logic: each activity body is an `Op` (`@better-effect/core`), in-process retry and timeouts are `@better-effect/schedule`, in-process compensation is `settle` (CC-01, PT-22), spans are `withSpan` (`@better-effect/opentelemetry`), tests of the steps use `@better-effect/test`. The two proxy modules become an oRPC contract behind the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) (C21, C27). Whether a thin activity recipe such as a user-owned temporal recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/temporal.ts`) exists is open (Q-C31-01; assumption: recipe)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Activity` | namespace-re-export | `out-of-scope` | `export const charge = (input: ChargeInput) => run(chargeCard(input), deps, { signal: cancellationSignal() }).then(expectOk)` in `activities.ts` | See `workflow/Activity`. A step with side effects is an activity function whose body runs one `Op`; the wrapper question is Q-C31-01 |
| `DurableClock` | namespace-re-export | `out-of-scope` | `await sleep('7 days')` from `@temporalio/workflow`; `await ctx.sleep(7 * 86_400_000)` (Restate); `await DBOS.sleep(7 * 86_400_000)` | See `workflow/DurableClock`. Inside an op, `await sleep(ms)` stays the in-process wait (DL-08) |
| `DurableDeferred` | namespace-re-export | `out-of-scope` | `export const approved = defineSignal<[boolean]>('approved')` plus `await handle.signal(approved, true)`; Restate: `ctx.awakeable<boolean>()` and `resolveAwakeable(id, true)` | See `workflow/DurableDeferred`. In-process the same idea is `Promise.withResolvers<Result<A, E>>()` (C09) |
| `DurableQueue` | namespace-re-export | `out-of-scope` | `proxyActivities<typeof heavy>({ taskQueue: 'render', startToCloseTimeout: '10 minutes' })`; DBOS: `new WorkflowQueue('render', { concurrency: 4 })` | See `workflow/DurableQueue`. Same fate as `PersistedQueue` (C25), which it is built on |
| `Workflow` | namespace-re-export | `out-of-scope` | `export async function order(input: OrderInput): Promise<string> { … }` in `workflows.ts`, started with `client.workflow.start(order, { taskQueue: 'main', workflowId, args: [input] })` | See `workflow/Workflow` |
| `WorkflowEngine` | namespace-re-export | `out-of-scope` | `const client = new Client({ connection: await Connection.connect() })` in `deps`, and `Worker.create({ … })` in `main` | See `workflow/WorkflowEngine`. The engine is the platform; we ship neither an engine nor a backend interface for one |
| `WorkflowProxy` | namespace-re-export | `out-of-scope` | `const orderApi = { run: oc.input(OrderInput).output(z.string()), start: oc.input(OrderInput).output(z.object({ workflowId: z.string() })) }` with `@orpc/contract` | See `workflow/WorkflowProxy`. Contract through the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) (C21, C27); recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `WorkflowProxyServer` | namespace-re-export | `out-of-scope` | `const os = implement(orderApi); const router = os.router({ run: os.run.handler(({ input }) => client.workflow.execute(order, opts(input))), start: os.start.handler(…) })` | See `workflow/WorkflowProxyServer`; recipe: airlocks/workflow.ts (not in recipes-plan §2; name open) (Q-P3-18 open: disposition word) |

## You already have this

**Not our product area; write this instead** (`out-of-scope`, 6)

- `workflow.Activity` → `export const charge = async (input: ChargeInput) => unwrap(await run(chargeCard(input), deps, { signal: cancellationSignal() }))` in `activities.ts`
- `workflow.DurableClock` → `await sleep('7 days')` from `@temporalio/workflow`; `await ctx.sleep(7 * 86_400_000)` (Restate); `await DBOS.sleep(7 * 86_400_000)`
- `workflow.DurableDeferred` → `export const approved = defineSignal<[boolean]>('approved')` plus `await handle.signal(approved, true)`; Restate: `ctx.awakeable<boolean>()` and `resolveAwakeable(id, true)`
- `workflow.DurableQueue` → `proxyActivities<typeof heavy>({ taskQueue: 'render', startToCloseTimeout: '10 minutes' })`; DBOS: `new WorkflowQueue('render', { concurrency: 4 })`
- `workflow.Workflow` → `export async function order(input: OrderInput): Promise<string> { … }` in `workflows.ts`, started with `client.workflow.start(order, { taskQueue: 'main', workflowId, args: [input] })`
- `workflow.WorkflowEngine` → `const client = new Client({ connection: await Connection.connect() })` in `deps`, and `Worker.create({ … })` in `main`

**Through a recipe** (`out-of-scope`, recipe (Q-P3-18), 2)

- `workflow.WorkflowProxy` → `const orderApi = { run: oc.input(OrderInput).output(z.string()), start: oc.input(OrderInput).output(z.object({ workflowId: z.string() })) }` with `@orpc/contract`
- `workflow.WorkflowProxyServer` → `const os = implement(orderApi); const router = os.router({ run: os.run.handler(({ input }) => client.workflow.execute(order, opts(input))), start: os.start.handler(…) })`

## Use these instead

A durable-execution engine as a subfolder of a utility library. Durable execution is a product category with on-call rotations; pick one of those.

- [@temporalio/workflow](https://www.npmjs.com/package/@temporalio/workflow): workflow functions with durable timers, signals, child workflows and replay (with `@temporalio/worker`, `@temporalio/client`, `@temporalio/activity`). Fits because: activities are plain async functions with an `AbortSignal`: the natural place for `const r = await run(op, deps, { signal })`
- [@restatedev/restate-sdk](https://www.npmjs.com/package/@restatedev/restate-sdk): durable handlers, workflows, awakeables and timers over HTTP. Fits because: handlers are async functions; `ctx.run(name, fn)` journals any promise, including a run `Op`
- [@dbos-inc/dbos-sdk](https://www.npmjs.com/package/@dbos-inc/dbos-sdk): durable workflows, steps and queues stored in your own Postgres. Fits because: a library, not a service; steps are async functions
- [inngest](https://www.npmjs.com/package/inngest): event-driven durable functions with `step.run`, sleeps and wait-for-event. Fits because: works on serverless and fetch-only runtimes; steps wrap promises

Recipe (Temporal shown; the shape is the same on the other platforms). The activity file is the only place where ops meet the platform:

```ts reference
// activities.ts
import { ApplicationFailure, cancellationSignal } from '@temporalio/activity';
import { run } from '@better-effect/core';
import { chargeCard, releaseHold, reserveStock, type OrderInput } from './ops.ts';
import type { Deps } from './deps.ts';

const NON_RETRYABLE = new Set<string>(['CardDeclined', 'OutOfStock']);

export const makeActivities = (deps: Deps) => {
  const activity = <I, A, E extends { name: string }>(f: (input: I) => Op<A, E, Deps>) =>
    async (input: I): Promise<A> => {
      const r = await run(f(input), deps, { signal: cancellationSignal() });
      if (r.kind === 'ok') return r.value;
      throw ApplicationFailure.create({
        type: r.error.name,
        message: r.error.name,
        details: [r.error],
        nonRetryable: NON_RETRYABLE.has(r.error.name),
      });
    };
  return { reserve: activity(reserveStock), charge: activity(chargeCard), release: activity(releaseHold) };
};
```

```ts reference
// workflows.ts: deterministic orchestration only, no ops and no I/O in here
import { ApplicationFailure, CancellationScope, condition, defineSignal, proxyActivities, setHandler } from '@temporalio/workflow';
import type { makeActivities } from './activities.ts';
import type { OrderInput } from './ops.ts';

const { reserve, charge, release } = proxyActivities<ReturnType<typeof makeActivities>>({
  startToCloseTimeout: '1 minute',
  retry: { maximumAttempts: 5, initialInterval: '400ms', backoffCoefficient: 1.5 },
});
export const approved = defineSignal<[boolean]>('approved');

export async function order(input: OrderInput): Promise<string> {
  let ok: boolean | undefined;
  setHandler(approved, (v) => void (ok = v));
  const hold = await reserve(input);
  try {
    const answered = await condition(() => ok !== undefined, '3 days');
    if (!answered || !ok) throw ApplicationFailure.nonRetryable('not approved', 'NotApproved');
    return await charge(input);
  } catch (err) {
    await CancellationScope.nonCancellable(() => release(hold.id));
    throw err;
  }
}
```

```ts reference
// main.ts
import { Worker } from '@temporalio/worker';
import { makeActivities } from './activities.ts';

const worker = await Worker.create({
  taskQueue: 'main',
  workflowsPath: new URL('./workflows.ts', import.meta.url).pathname,
  activities: makeActivities(deps),
});
await worker.run();
```

(`Op` is the type from `@better-effect/core`; its import is omitted above. `makeActivities` is the 12-line wrapper that Q-C31-01 asks about.)

## Notes and gaps

- Package fate: out of scope (see above). This closes the note left in C15 `ClusterWorkflowEngine`: G2 §5.1 lists no workflow recipe, the working answer is a recipe, and the recipe question is recorded as Q-C31-01 for the user (package-or-recipe is a user-owned decision).
- Why not rebuild it: upstream's default engine is in-memory, and the durable one is the cluster-backed engine (C15), which needs the cluster runtime, its SQL message store and shard management. Without those three floors there is nothing durable left to ship.
- What does carry over, by package: step bodies → `Op` (`@better-effect/core`); in-process retry, backoff and timeouts → `@better-effect/schedule`; in-process compensation → `settle` (CC-01, PT-22 Saga with compensation); cancellation → the platform's `AbortSignal` passed as the op's `signal` (CC-02); spans → `withSpan('chargeCard', op)` from `@better-effect/opentelemetry` inside the activity, plus the platform's own OpenTelemetry interceptors (C24: stock OTel SDK); tests of the steps → `@better-effect/test` (`fakeDeps`, `fakeClock`).
- Validator snippets use valibot spelling (`v.`); any Standard Schema validator works.
- Snippets for third-party SDKs were checked against the type declarations of the listed versions (identifiers and option names), not compiled as a whole; compile them at reconciliation.
- Target docs: a new page "Durable workflows: bring a durable-execution platform" (same naming as the other out-of-scope areas, C13/C14), with sections named after the upstream concepts: "Activities (upstream `Activity`)", "Durable timers (upstream `DurableClock`)", "Signals and external completion (upstream `DurableDeferred`)", "Queued steps (upstream `DurableQueue`)", "Compensation (upstream `Workflow.withCompensation`)", "Exposing workflows over HTTP or RPC (upstream `WorkflowProxy`)".
