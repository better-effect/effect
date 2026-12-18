# Conversion bundle C15-effect-cluster-01 (C15-effect-cluster-01 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/cluster/ClusterCron.md -->

# packages/effect/cluster/ClusterCron → better-effect

Upstream purpose: Runs a cron job exactly once per tick across a cluster: a singleton seeds the first run, a persisted entity message delivered at the tick time executes the job, and each run schedules the next one. Options cover the shard group, whether the next tick is computed from the previous one, and how old a missed run may be before it is skipped.

Module disposition: out-of-scope → the scheduler of the durable platform you already run (Temporal schedule, BullMQ job scheduler, pg-boss `schedule`, Workers Cron Trigger); the job body is an `Op` run with `run`

Package fate: see package summary (`cluster/index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `CurrentScheduledTime` | class | `not-needed` | a parameter: `const report = (scheduledAt: Date) => op<{ deps: ReportDeps }>('report')(async ({ deps }) => { … })`; on Workers it arrives as `controller.scheduledTime` | No service tag for one value (CC-03). The scheduler hands you the tick time; pass it on |
| `CronSchedule` | class | `not-needed` | `const schedule = { cron: '0 3 * * *', catchupWindow: '1 day' } as const` imported where it is needed | A constant does not need dependency injection |
| `make` | const | `out-of-scope` | `await client.schedule.create({ scheduleId: 'report', spec: { cronExpressions: ['0 3 * * *'] }, action: { type: 'startWorkflow', workflowType: 'report', taskQueue: 'main' }, policies: { catchupWindow: '1 day' } })` (Temporal); or `await queue.upsertJobScheduler('report', { pattern: '0 3 * * *' }, { name: 'report' })` (BullMQ) | Once-per-tick across machines needs a shared store, which the scheduler owns. `skipIfOlderThan` is the catch-up window; one process only: `new Cron('0 3 * * *', { protect: true }, async () => unwrap(await run(report(new Date()), deps)))` with croner |

## You already have this

Cron, rebuilt from a singleton, an entity, two RPCs and a self-rescheduling message. Your queue has had a `schedule` method for years.

**The concept is gone; write this instead** (`not-needed`, 2)

- `ClusterCron.CurrentScheduledTime` → a parameter: `const report = (scheduledAt: Date) => op<{ deps: ReportDeps }>('report')(async ({ deps }) => { … })`; on Workers it arrives as `controller.scheduledTime`
- `ClusterCron.CronSchedule` → `const schedule = { cron: '0 3 * * *', catchupWindow: '1 day' } as const` imported where it is needed

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `ClusterCron.make` → `await client.schedule.create({ scheduleId: 'report', spec: { cronExpressions: ['0 3 * * *'] }, action: { type: 'startWorkflow', workflowType: 'report', taskQueue: 'main' }, policies: { catchupWindow: '1 day' } })` (Temporal); or `await queue.upsertJobScheduler('report', { pattern: '0 3 * * *' }, { name: 'report' })` (BullMQ)

## Use these instead

`ClusterCron`: a cluster so that a timer can fire once. Schedulers that share a database already do that.

- Nothing to install: on Cloudflare Workers, a Cron Trigger and `scheduled(controller, env, ctx)`; on AWS, an EventBridge Scheduler rule that invokes the Lambda
- [bullmq](https://www.npmjs.com/package/bullmq): Redis-backed queue with cron job schedulers. Fits because: the worker callback is plain async, so it is `async (job) => unwrap(await run(report(new Date(job.timestamp)), deps))`.
- [pg-boss](https://www.npmjs.com/package/pg-boss): Postgres-backed queue with `schedule(name, cron)`. Fits because: no new infrastructure if you have Postgres; handlers are async functions.
- [croner](https://www.npmjs.com/package/croner): in-process cron with overrun protection. Fits because: zero dependencies, runs on Node, Bun, Deno and Workers; right when there is exactly one process.

## Notes and gaps

- Upstream cron expressions come from `effect/Cron`; the replacement schedulers take the cron string directly.
- The job body stays an `Op`. Retry inside it with `retry(…)` from `@better-effect/schedule` (CC-06); let the scheduler handle missed ticks.
- `calculateNextRunFromPrevious` (next tick from the previous tick, not from now) is the default behaviour of schedule-based systems; overlap is a policy option there (`overlap: 'SKIP'` in Temporal).

---
<!-- file: api/packages/effect/cluster/ClusterError.md -->

# packages/effect/cluster/ClusterError → better-effect

Upstream purpose: The tagged errors of the cluster runtime: a message reached a runner that does not own the entity, a message failed schema encoding or decoding, storage failed, a runner is not registered or not responding, an entity mailbox is full, or the same request is already being processed.

Module disposition: out-of-scope → the errors of the durable platform's client, mapped at the port to app-defined `NamedError` classes (`@better-effect/core`)

Package fate: see package summary (`cluster/index`)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `EntityNotAssignedToRunner` | class | `out-of-scope` | nothing to catch: routing to the owner is the platform's job. If you route yourself: `class NotOwner extends NamedError('NotOwner')<{ key: string }> {}` | With Durable Objects, Temporal or a queue the caller never sees a wrong-node error |
| `MalformedMessage` | class | `standard` | `ParseError` from `decode(MessageSchema)(input)` (`@better-effect/schema`) | A Standard Schema validation failure; no second error type for the same thing |
| `PersistenceError` | class | `out-of-scope` | `airlock({ classify: (cause) => new QueueUnavailable({ cause }) })(() => queue.add('send', data))` with `class QueueUnavailable extends NamedError('QueueUnavailable')<{ cause: unknown }> {}` | App-defined, one per port (R3 mapping style) |
| `RunnerNotRegistered` | class | `out-of-scope` | nothing to catch: worker membership is tracked by the platform (Temporal task queue pollers, BullMQ workers, Kubernetes endpoints) | Only exists inside a hand-built shard manager |
| `RunnerUnavailable` | class | `out-of-scope` | `class Unavailable extends NamedError('Unavailable')<{ target: string; cause: unknown }> {}` from the HTTP port; then `retry(call, { retryOnError: 'Unavailable', times: 3 })` | An unreachable peer is an ordinary transport failure |
| `MailboxFull` | class | `out-of-scope` | `if (!inbox.trySend(msg)) return fail(new Busy({ key }))` with a bounded `channel` (`@better-effect/sync`); across machines the queue's own limit (`limiter` in BullMQ) | Back-pressure as a typed failure; see Q-C10-03 for the channel's own failure type |
| `AlreadyProcessingMessage` | class | `out-of-scope` | an idempotency key on the job: `queue.add('charge', data, { jobId: orderId })`; a duplicate add is ignored | Deduplication belongs to the store that holds the messages |

## You already have this

Seven ways a homemade cluster can fail to deliver a message. Use someone else's cluster and five of them become their problem.

**Covered by an open standard** (`standard`, 1)

- `ClusterError.MalformedMessage` → `ParseError` from `decode(MessageSchema)(input)` (`@better-effect/schema`)

**Not ours to ship; write or use this instead** (`out-of-scope`, 6)

- `ClusterError.EntityNotAssignedToRunner` → nothing to catch: routing to the owner is the platform's job. If you route yourself: `class NotOwner extends NamedError('NotOwner')<{ key: string }> {}`
- `ClusterError.PersistenceError` → `airlock({ classify: (cause) => new QueueUnavailable({ cause }) })(() => queue.add('send', data))` with `class QueueUnavailable extends NamedError('QueueUnavailable')<{ cause: unknown }> {}`
- `ClusterError.RunnerNotRegistered` → nothing to catch: worker membership is tracked by the platform (Temporal task queue pollers, BullMQ workers, Kubernetes endpoints)
- `ClusterError.RunnerUnavailable` → `class Unavailable extends NamedError('Unavailable')<{ target: string; cause: unknown }> {}` from the HTTP port; then `retry(call, { retryOnError: 'Unavailable', times: 3 })`
- `ClusterError.MailboxFull` → `if (!inbox.trySend(msg)) return fail(new Busy({ key }))` with a bounded `channel` (`@better-effect/sync`); across machines the queue's own limit (`limiter` in BullMQ)
- `ClusterError.AlreadyProcessingMessage` → an idempotency key on the job: `queue.add('charge', data, { jobId: orderId })`; a duplicate add is ignored

## Use these instead

`ClusterError`: the error catalogue of a system you no longer have to operate.

- Nothing to install: `NamedError` from `@better-effect/core` for the two or three failures your port really exposes
- [@temporalio/client](https://www.npmjs.com/package/@temporalio/client): client whose failures are typed classes (`WorkflowFailedError`, `ServiceError`). Fits because: map them once in the port with `airlock({ classify: mapError })(…)`.
- [bullmq](https://www.npmjs.com/package/bullmq): queue with `UnrecoverableError` and per-job attempts. Fits because: retries and dead-lettering are job options, your handler stays plain async.
- [valibot](https://www.npmjs.com/package/valibot): Standard Schema validator for message payloads. Fits because: gives the `ParseError` path through `@better-effect/schema` `decode`.

## Notes and gaps

- Cross-process errors that must be decoded on the other side: see Q-C11-09 (schema-backed `NamedError`).
- CC-01: expected failures are tagged values in `E`; a broken connection inside a driver that nobody maps is a defect and throws natively.

---
<!-- file: api/packages/effect/cluster/ClusterMetrics.md -->

# packages/effect/cluster/ClusterMetrics → better-effect

Upstream purpose: Predefined metrics of the cluster runtime: gauges for active entities, mailbox sizes, singletons, registered and healthy runners, owned and releasing shards, and a timer for how long releasing a shard takes.

Module disposition: standard → OpenTelemetry Metrics API (`@opentelemetry/api`), or the metrics the durable platform already exports

Package fate: see package summary (`cluster/index`)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `entities` | const | `standard` | `meter.createObservableGauge('app.entities.active').addCallback((r) => r.observe(active.size, { type: 'Counter' }))` | CC-07: OTel only. Durable Objects, Temporal and Restate report instance counts themselves |
| `entityMailboxSize` | const | `standard` | `meter.createObservableGauge('app.inbox.size').addCallback((r) => r.observe(inbox.size, { key }))` | `channel.size` is in the assumed `@better-effect/sync` shape |
| `entityMailboxSizeMax` | const | `standard` | `r.observe(Math.max(0, ...inboxes.values().map((c) => c.size)))` inside the same callback | Iterator helpers; one line more |
| `singletons` | const | `standard` | `meter.createObservableGauge('app.singletons.running').addCallback((r) => r.observe(running.size))` |  |
| `runners` | const | `standard` | nothing to write: `kube_deployment_status_replicas` (kube-state-metrics) or the platform's worker count | The orchestrator already knows how many pods exist |
| `runnersHealthy` | const | `standard` | nothing to write: `kube_deployment_status_replicas_ready` |  |
| `shards` | const | `standard` | nothing to write with a managed platform; with Kafka-style partitions: `r.observe(consumer.assignment().length)` | Shard ownership only exists if you build sharding (DL-05) |
| `shardsReleasing` | const | `standard` | `meter.createUpDownCounter('app.partitions.releasing')`; `.add(1)` on revoke start, `.add(-1)` when drained |  |
| `shardReleaseDuration` | const | `standard` | `const h = meter.createHistogram('app.partition.release', { unit: 'ms' }); const t0 = now(); await drain(); h.record(now() - t0)` | Or wrap the drain in `withSpan('partition.release', op)` and derive the histogram in the collector |

## You already have this

Nine gauges describing the internals of a shard manager. If you don't run a shard manager, you have zero gauges to maintain, which is the better number.

**Covered by an open standard** (`standard`, 9)

- `ClusterMetrics.entities` → `meter.createObservableGauge('app.entities.active').addCallback((r) => r.observe(active.size, { type: 'Counter' }))`
- `ClusterMetrics.entityMailboxSize` → `meter.createObservableGauge('app.inbox.size').addCallback((r) => r.observe(inbox.size, { key }))`
- `ClusterMetrics.entityMailboxSizeMax` → `r.observe(Math.max(0, ...inboxes.values().map((c) => c.size)))` inside the same callback
- `ClusterMetrics.singletons` → `meter.createObservableGauge('app.singletons.running').addCallback((r) => r.observe(running.size))`
- `ClusterMetrics.runners` → nothing to write: `kube_deployment_status_replicas` (kube-state-metrics) or the platform's worker count
- `ClusterMetrics.runnersHealthy` → nothing to write: `kube_deployment_status_replicas_ready`
- `ClusterMetrics.shards` → nothing to write with a managed platform; with Kafka-style partitions: `r.observe(consumer.assignment().length)`
- `ClusterMetrics.shardsReleasing` → `meter.createUpDownCounter('app.partitions.releasing')`; `.add(1)` on revoke start, `.add(-1)` when drained
- `ClusterMetrics.shardReleaseDuration` → `const h = meter.createHistogram('app.partition.release', { unit: 'ms' }); const t0 = now(); await drain(); h.record(now() - t0)`

## Use these instead

`ClusterMetrics`: instruments for an orchestra you are not conducting. `@opentelemetry/api` covers whatever you do want to count.

- Nothing to install: nothing beyond the OTel API you already use with `@better-effect/opentelemetry`
- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): vendor-neutral metrics, traces and logs API. Fits because: CC-07: better-effect emits through it directly, no metric wrapper type.
- [@opentelemetry/sdk-metrics](https://www.npmjs.com/package/@opentelemetry/sdk-metrics): the SDK that exports those instruments. Fits because: configured once at the composition root, invisible to ops.
- [bullmq](https://www.npmjs.com/package/bullmq): queue with built-in counts (`getJobCounts`) and per-queue metrics. Fits because: mailbox depth is one call, observed from an OTel gauge callback.

## Notes and gaps

- Automatic per-op metrics from `@better-effect/opentelemetry` are still Q-C10-01.
- Metric names above are examples; follow OTel semantic conventions (`messaging.*`) where one exists.

---
<!-- file: api/packages/effect/cluster/ClusterSchema.md -->

# packages/effect/cluster/ClusterSchema → better-effect

Upstream purpose: Annotations attached to entity RPCs that steer the cluster runtime: persist the message or not, wrap handling in the storage transaction, make the request uninterruptible on client or server, interrupt on entity termination, choose the shard group, switch client tracing off, and derive annotations per request. One marker tells an interrupted persisted request to be abandoned.

Module disposition: not-needed → explicit options at the call site (enqueue vs call, `shield`, `db.transaction`, queue name) instead of metadata read by a runtime

Package fate: see package summary (`cluster/index`)

## Exports (10)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Abandon` | class | `out-of-scope` | `throw new UnrecoverableError('abandoned')` in a BullMQ worker, or `ApplicationFailure.nonRetryable('abandoned')` in Temporal | The durable platform decides whether a stopped job is replayed; you tell it in its own words |
| `Persisted` | const | `not-needed` | persisted: `await queue.add('send', msg)`; not persisted: `await use(send(msg))` | Whether a call survives a crash is which function you call, not a flag on a schema |
| `WithTransaction` | const | `not-needed` | `await db.transaction(async (tx) => unwrap(await run(handle(msg), { ...deps, db: tx })))` | The transaction is a dep you pass (CC-03); Drizzle and Kysely recipes are in G2 |
| `Uninterruptible` | const | `not-needed` | `await use(shield(commit(order)))` | N-C08-02 `shield(op)`: the op ignores the caller's abort |
| `InterruptOnTermination` | const | `not-needed` | default behaviour: the handler receives `signal`, and shutdown aborts it (`runMain` from the process-main recipe (`airlocks/main.ts`)) | CC-02: cancellation is always passed down; opting out is `shield` |
| `isUninterruptibleForServer` | const | `not-needed` | `const shielded = mode === true \|\| mode === 'server'` | A boolean expression over your own option |
| `isUninterruptibleForClient` | const | `not-needed` | `const shielded = mode === true \|\| mode === 'client'` |  |
| `ShardGroup` | const | `out-of-scope` | the queue or namespace name: `new Queue('billing')`, `taskQueue: 'billing'`, or a second Durable Object binding | Partitioning workloads across machine pools is a deployment setting of the platform |
| `ClientTracingEnabled` | const | `not-needed` | tracing on: `withSpan('counter.add', call)`; off: `call` | Spans are opt-in per call (`@better-effect/opentelemetry`), so there is nothing to disable |
| `Dynamic` | const | `not-needed` | `const opts = (msg: Msg) => ({ delay: msg.urgent ? 0 : 5_000 })` then `queue.add('send', msg, opts(msg))` | Per-request options are a function of the request |

## You already have this

Ten context keys that configure behaviour at a distance. Here the behaviour is the function you call, which makes it easier to find.

**The concept is gone; write this instead** (`not-needed`, 8)

- `ClusterSchema.Persisted` → persisted: `await queue.add('send', msg)`; not persisted: `await use(send(msg))`
- `ClusterSchema.WithTransaction` → `await db.transaction(async (tx) => unwrap(await run(handle(msg), { ...deps, db: tx })))`
- `ClusterSchema.Uninterruptible` → `await use(shield(commit(order)))`
- `ClusterSchema.InterruptOnTermination` → default behaviour: the handler receives `signal`, and shutdown aborts it (`runMain` from the process-main recipe (`airlocks/main.ts`))
- `ClusterSchema.isUninterruptibleForServer` → `const shielded = mode === true || mode === 'server'`
- `ClusterSchema.isUninterruptibleForClient` → `const shielded = mode === true || mode === 'client'`
- `ClusterSchema.ClientTracingEnabled` → tracing on: `withSpan('counter.add', call)`; off: `call`
- `ClusterSchema.Dynamic` → `const opts = (msg: Msg) => ({ delay: msg.urgent ? 0 : 5_000 })` then `queue.add('send', msg, opts(msg))`

**Not ours to ship; write or use this instead** (`out-of-scope`, 2)

- `ClusterSchema.Abandon` → `throw new UnrecoverableError('abandoned')` in a BullMQ worker, or `ApplicationFailure.nonRetryable('abandoned')` in Temporal
- `ClusterSchema.ShardGroup` → the queue or namespace name: `new Queue('billing')`, `taskQueue: 'billing'`, or a second Durable Object binding

## Use these instead

`ClusterSchema`: annotations, for when passing an options object felt too direct.

- Nothing to install: `shield(op)` (N-C08-02), `signal` on every op, and the transaction API of your SQL client
- [bullmq](https://www.npmjs.com/package/bullmq): per-job options: `delay`, `attempts`, `jobId`, `removeOnComplete`. Fits because: every upstream annotation that survives is a plain option here.
- [@temporalio/workflow](https://www.npmjs.com/package/@temporalio/workflow): workflow-side cancellation scopes (`CancellationScope.nonCancellable`). Fits because: the durable version of `shield`, when the work must outlive a process.
- [drizzle-orm](https://www.npmjs.com/package/drizzle-orm): SQL with `db.transaction(async (tx) => …)`. Fits because: the SQL recipe (`airlocks/sql.ts`) passes `tx` as a dep; no ambient transaction.

## Notes and gaps

- Annotations on schemas in general are discussed with the Schema family (C11): metadata that a runtime reads has no place in `Op`; options are arguments.
- `Uninterruptible: 'client' | 'server'` splits one flag by side. With `shield` you wrap the op on the side that needs it.

---
<!-- file: api/packages/effect/cluster/ClusterWorkflowEngine.md -->

# packages/effect/cluster/ClusterWorkflowEngine → better-effect

Upstream purpose: Implements the workflow engine service on top of cluster entities: each workflow execution, activity and durable clock becomes a persisted entity message, so workflows survive restarts and move with their shard.

Module disposition: out-of-scope → a durable-execution platform (Temporal, Restate, DBOS, Inngest); activities call `unwrap(await run(op, deps))` (DL-05)

Package fate: see package summary (`cluster/index`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `out-of-scope` | `const worker = await Worker.create({ taskQueue: 'main', workflowsPath: new URL('./workflows.ts', import.meta.url).pathname, activities })` | Temporal shown. `activities` is an object of async functions, each `async (input) => unwrap(await run(charge(input), deps))` |
| `layer` | const | `not-needed` | `await worker.run()` in `main`; stop with `worker.shutdown()` from the `runMain` abort signal | No layers (CC-08): the worker is a value built at the composition root |

## You already have this

A workflow engine built from a cluster built from a message store built from SQL. Three floors of someone else's product roadmap.

**The concept is gone; write this instead** (`not-needed`, 1)

- `ClusterWorkflowEngine.layer` → `await worker.run()` in `main`; stop with `worker.shutdown()` from the `runMain` abort signal

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `ClusterWorkflowEngine.make` → `const worker = await Worker.create({ taskQueue: 'main', workflowsPath: new URL('./workflows.ts', import.meta.url).pathname, activities })`

## Use these instead

`ClusterWorkflowEngine`: durable execution as a side quest of a utility library. The dedicated products are better at it.

- [@temporalio/worker](https://www.npmjs.com/package/@temporalio/worker): runs workflows and activities against a Temporal service. Fits because: activities are plain async functions with a cancellation signal: the natural place for `unwrap(await run(op, deps))`.
- [@restatedev/restate-sdk](https://www.npmjs.com/package/@restatedev/restate-sdk): durable handlers and virtual objects over HTTP. Fits because: handlers are async functions; journaled steps wrap any promise, including a run `Op`.
- [@dbos-inc/dbos-sdk](https://www.npmjs.com/package/@dbos-inc/dbos-sdk): durable workflows stored in your own Postgres. Fits because: library-only, no extra service; steps are async functions.

## Notes and gaps

- The workflow modules themselves (`effect/workflow/*`) are converted in their own batch; this row only covers the cluster-backed engine.
- Decision for the workflow batch to confirm: no a user-owned temporal recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/temporal.ts`) is listed in G2 §5.1; today an activity calls `run` and checks `r.kind` by hand, which is a few lines.

---
<!-- file: api/packages/effect/cluster/DeliverAt.md -->

# packages/effect/cluster/DeliverAt → better-effect

Upstream purpose: A small protocol: a message payload implements a well-known method that returns the time at which the cluster should deliver it. Includes the guard and a helper that reads the time as epoch milliseconds.

Module disposition: not-needed → a delay or timestamp option on the enqueue call

Package fate: see package summary (`cluster/index`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `symbol` | const | `not-needed` | a plain field: `{ deliverAt: Date }` | No well-known string key; a property with a name |
| `DeliverAt` | interface | `not-needed` | `type Scheduled<T> = T & { deliverAt: Date }` | Or keep it out of the payload and pass it as an option |
| `isDeliverAt` | const | `platform` | `'deliverAt' in msg && msg.deliverAt instanceof Date` | Or validate with the message schema |
| `toMillis` | const | `platform` | `msg.deliverAt?.getTime() ?? null`; the delay is `Math.max(0, msg.deliverAt.getTime() - now())` | `now()` from the op context (CC-04) |

## You already have this

`DeliverAt`: a symbol-keyed method that returns a date. Or, as it is known elsewhere, a date.

**Already in the language or runtime** (`platform`, 2)

- `DeliverAt.isDeliverAt` → `'deliverAt' in msg && msg.deliverAt instanceof Date`
- `DeliverAt.toMillis` → `msg.deliverAt?.getTime() ?? null`; the delay is `Math.max(0, msg.deliverAt.getTime() - now())`

**The concept is gone; write this instead** (`not-needed`, 2)

- `DeliverAt.symbol` → a plain field: `{ deliverAt: Date }`
- `DeliverAt.DeliverAt` (interface) → `type Scheduled<T> = T & { deliverAt: Date }`

## Use these instead

Delayed delivery is an option on every queue worth using.

- Nothing to install: in one process, `await sleep(ms)` from the op context; in a Durable Object, `await this.ctx.storage.setAlarm(msg.deliverAt.getTime())`
- [bullmq](https://www.npmjs.com/package/bullmq): delayed jobs: `queue.add('remind', data, { delay })`. Fits because: the delay is a number of milliseconds, computed with the ambient `now()`.
- [pg-boss](https://www.npmjs.com/package/pg-boss): `boss.send('remind', data, { startAfter: date })`. Fits because: takes a `Date` directly; Postgres only.
- [@upstash/qstash](https://www.npmjs.com/package/@upstash/qstash): HTTP message queue with `notBefore` and `delay`. Fits because: serverless-friendly: it calls your fetch handler, which runs the op.

## Notes and gaps

- Temporal (`Temporal.Instant`) is not a runtime dependency of any `@better-effect/*` package (C-03); `Date` and epoch milliseconds are shown.

---
<!-- file: api/packages/effect/cluster/Entity.md -->

# packages/effect/cluster/Entity → better-effect

Upstream purpose: Defines an entity: a named, addressable, single-instance-per-id handler of a set of RPCs. From the definition you get a typed client (`client(entityId).method(…)`), a layer that registers handlers with the sharding runtime (idle timeout, mailbox capacity, concurrency, defect retry), a queue-based handler variant, a test client, and a keep-alive switch that stops an idle entity from being shut down.

Module disposition: out-of-scope → the platform's addressable-instance primitive (Durable Object, Restate virtual object, Temporal workflow id, Dapr actor); each handler body runs an `Op`

Package fate: see package summary (`cluster/index`)

## Exports (16)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Entity` | interface | `out-of-scope` | `export class Counter extends DurableObject<Env> { async add(n: number) { return unwrap(await run(add(n), depsFor(this.ctx, this.env))); } }` | Durable Object shown: one instance per id, single-threaded, evicted when idle. The class is the protocol and the handler in one |
| `Any` | type | `not-needed` | `DurableObject` (the base class), or your own `type AnyActor = { fetch(req: Request): Promise<Response> }` | No type-erased entity value to pass around |
| `HandlersFrom` | type | `not-needed` | the class's own methods; a client type is `DurableObjectStub<Counter>` | TypeScript derives the client from the class, no mapped handler type |
| `isEntity` | const | `not-needed` | `x instanceof DurableObject` |  |
| `fromRpcGroup` | const | `out-of-scope` | with oRPC: `export class Counter extends DurableObject { fetch = (req: Request) => handler.handle(req) }` where `handler` serves your oRPC router | An existing RPC contract is served from inside the instance; the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) is in G2 |
| `make` | const | `open` | Today: `export class Counter extends DurableObject<Env> { … }` plus `const stub = env.COUNTER.get(env.COUNTER.idFromName(id)); await stub.add(1)`. Q-C15-01 | Does the Workers recipe (`airlocks/workers.ts`) cover Durable Object classes (methods and `alarm()` that run an `Op` with deps built from `ctx`/`env`), or is that left to user code? |
| `CurrentAddress` | class | `not-needed` | `this.ctx.id` (Durable Object), `ctx.key` (Restate object), `workflowInfo().workflowId` (Temporal); pass it into the op as an argument | No ambient service tag (CC-03) |
| `CurrentRunnerAddress` | class | `not-needed` | `os.hostname()` or `process.env.POD_IP` if a log line needs it | Which machine you are on is not something handlers should branch on |
| `Replier` | interface | `not-needed` | `return value` from the method; for streams, return a `ReadableStream` | A reply is a return value. Streaming replies are Web Streams (DL-03) |
| `Replier` | namespace | `not-needed` | `Awaited<ReturnType<Counter['add']>>` | Built-in utility types |
| `Request` | class | `not-needed` | method arguments: `async add(n: number)`; metadata such as a request id is another parameter | No envelope object in user code |
| `makeTestClient` | const | `out-of-scope` | `const stub = env.COUNTER.get(env.COUNTER.idFromName('t1')); expect(await stub.add(1)).toBe(1)` under `@cloudflare/vitest-plugin`/miniflare; the logic itself: `await run(add(1), fakeDeps)` | Test the `Op` with fakes (`@better-effect/test`); test the instance wiring with the platform's local runtime |
| `keepAlive` | const | `out-of-scope` | `await this.ctx.storage.setAlarm(Date.now() + 30_000)` and re-arm in `alarm()` while work is pending | Idle eviction is the platform's policy; an alarm is how you say "not yet" |
| `KeepAliveRpc` | const | `not-needed` | the `alarm()` method | Internal plumbing of the above |
| `KeepAliveLatch` | class | `not-needed` | `const idle = gate()` from `@better-effect/sync` if in-process code must wait for it (N-C09-03) | Internal plumbing upstream |
| `KeepAliveHandler` | class | `not-needed` | nothing: there is no hook to provide | Internal plumbing upstream |

## You already have this

An actor model assembled from schemas, layers, mailboxes and a shard table. Or one class with methods, on a platform that already does the placement.

**The concept is gone; write this instead** (`not-needed`, 11)

- `Entity.Any` (type) → `DurableObject` (the base class), or your own `type AnyActor = { fetch(req: Request): Promise<Response> }`
- `Entity.HandlersFrom` (type) → the class's own methods; a client type is `DurableObjectStub<Counter>`
- `Entity.isEntity` → `x instanceof DurableObject`
- `Entity.CurrentAddress` → `this.ctx.id` (Durable Object), `ctx.key` (Restate object), `workflowInfo().workflowId` (Temporal); pass it into the op as an argument
- `Entity.CurrentRunnerAddress` → `os.hostname()` or `process.env.POD_IP` if a log line needs it
- `Entity.Replier` (interface) → `return value` from the method; for streams, return a `ReadableStream`
- `Entity.Replier` (namespace) → `Awaited<ReturnType<Counter['add']>>`
- `Entity.Request` → method arguments: `async add(n: number)`; metadata such as a request id is another parameter
- `Entity.KeepAliveRpc` → the `alarm()` method
- `Entity.KeepAliveLatch` → `const idle = gate()` from `@better-effect/sync` if in-process code must wait for it (N-C09-03)
- `Entity.KeepAliveHandler` → nothing: there is no hook to provide

**Not ours to ship; write or use this instead** (`out-of-scope`, 4)

- `Entity.Entity` (interface) → `export class Counter extends DurableObject<Env> { async add(n: number) { return run(add(n), depsFor(this.ctx, this.env)).then(assertOk); } }`
- `Entity.fromRpcGroup` → with oRPC: `export class Counter extends DurableObject { fetch = (req: Request) => handler.handle(req) }` where `handler` serves your oRPC router
- `Entity.makeTestClient` → `const stub = env.COUNTER.get(env.COUNTER.idFromName('t1')); expect(await stub.add(1)).toBe(1)` under `@cloudflare/vitest-plugin`/miniflare; the logic itself: `await run(add(1), fakeDeps)`
- `Entity.keepAlive` → `await this.ctx.storage.setAlarm(Date.now() + 30_000)` and re-arm in `alarm()` while work is pending

**Undecided; what you write today** (`open`, 1)

- `Entity.make` → Today: `export class Counter extends DurableObject<Env> { … }` plus `const stub = env.COUNTER.get(env.COUNTER.idFromName(id)); await stub.add(1)`. Q-C15-01

## Use these instead

`Entity`: virtual actors as a library feature. Several platforms sell exactly this, with the on-call rotation included.

- Nothing to install: on Cloudflare Workers, Durable Objects (`import { DurableObject } from 'cloudflare:workers'`) are part of the runtime
- [@restatedev/restate-sdk](https://www.npmjs.com/package/@restatedev/restate-sdk): virtual objects: keyed, single-writer handlers with durable state. Fits because: handlers are async functions; runs on Node, Bun, Deno, Lambda and Workers (C-02).
- [@dapr/dapr](https://www.npmjs.com/package/@dapr/dapr): Dapr actors from TypeScript, on Kubernetes. Fits because: the sidecar does placement and reminders; actor methods are plain async.
- [rivetkit](https://www.npmjs.com/package/rivetkit): open-source stateful actors with RPC and scheduling. Fits because: actor actions are async functions; self-hostable.

## Notes and gaps

- **Open, Q-C15-01**: G1's parity table says cluster becomes recipes (DL-05), and G2 §5.1 lists the Workers recipe (`airlocks/workers.ts`) (Cloudflare Workers) but no actor or durable recipe. Should the Workers recipe include a Durable Object helper (deps from `ctx`/`env`, `alarm()` running an `Op`, abort on eviction), or does the doc only show the three-line hand-written class?
- Upstream options and where they went: `maxIdleTime` → platform eviction policy; `mailboxCapacity` → platform input queue, or a bounded `channel` in-process; `concurrency` → Durable Objects are single-threaded by design, elsewhere a `semaphore`; `defectRetryPolicy` → the platform's retry policy plus `retry(…)` inside the op.
- In one process, without any platform: `keyed(...)` from `@better-effect/wire` (N-C09-04) gives one lazily built instance per key with idle eviction, and `taskMap` (N-C09-02) gives one running task per key. That is an in-memory actor table, not a cluster.

---
<!-- file: api/packages/effect/cluster/EntityAddress.md -->

# packages/effect/cluster/EntityAddress → better-effect

Upstream purpose: The full address of an entity instance: shard id, entity type and entity id, as a schema-backed class with equality, hashing and a string form.

Module disposition: out-of-scope → the platform's own id (`DurableObjectId`, workflow id, object key); if you need your own, a plain object type

Package fate: see package summary (`cluster/index`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `EntityAddress` | class | `out-of-scope` | `type EntityAddress = { readonly type: string; readonly id: string }`; on Durable Objects `env.COUNTER.idFromName(id)` | The shard id is the platform's concern and not part of what callers hold |
| `make` | const | `platform` | `const address = { type: 'Counter', id } satisfies EntityAddress`; as a map key: `` `${type}/${id}` `` | Object literal; string keys instead of `Equal`/`Hash` |

## You already have this

A three-field record with a constructor function. Object literals remain undefeated.

**Already in the language or runtime** (`platform`, 1)

- `EntityAddress.make` → `const address = { type: 'Counter', id } satisfies EntityAddress`; as a map key: `` `${type}/${id}` ``

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `EntityAddress.EntityAddress` → `type EntityAddress = { readonly type: string; readonly id: string }`; on Durable Objects `env.COUNTER.idFromName(id)`

## Use these instead

Addresses come from whichever platform does the addressing.

- Nothing to install: an object literal and a template string
- [@cloudflare/workers-types](https://www.npmjs.com/package/@cloudflare/workers-types): types for `DurableObjectId`, `DurableObjectNamespace` and stubs. Fits because: the address is `idFromName(name)`; nothing to model yourself.
- [@temporalio/client](https://www.npmjs.com/package/@temporalio/client): workflow handles addressed by `workflowId`. Fits because: `client.workflow.getHandle(id)` is the address and the client in one.

## Notes and gaps

- Structural equality protocols (`Equal`, `Hash`) are `not-needed` in better-effect (C09); compare fields or use a string key.

---
<!-- file: api/packages/effect/cluster/EntityId.md -->

# packages/effect/cluster/EntityId → better-effect

Upstream purpose: A branded string type for entity ids, with its schema and a brand constructor.

Module disposition: standard → a branded string from any Standard Schema validator, or just `string`

Package fate: see package summary (`cluster/index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `EntityId` | const | `standard` | `const EntityId = z.string().check(z.minLength(1)).brand<'EntityId'>()` | Any Standard Schema validator; shown with valibot |
| `EntityId` | type | `standard` | `type EntityId = z.output<typeof EntityId>`, or by hand: `type EntityId = string & { readonly __brand: 'EntityId' }` | The hand-written form needs no library |
| `make` | const | `platform` | `const id = raw as EntityId`; validated: `z.parse(EntityId, raw)` | A cast is what an unchecked brand constructor is |

## You already have this

A string that knows it is special. One intersection type does it.

**Already in the language or runtime** (`platform`, 1)

- `EntityId.make` → `const id = raw as EntityId`; validated: `z.parse(EntityId, raw)`

**Covered by an open standard** (`standard`, 2)

- `EntityId.EntityId` → `const EntityId = z.string().check(z.minLength(1)).brand<'EntityId'>()`
- `EntityId.EntityId` (type) → `type EntityId = z.output<typeof EntityId>`, or by hand: `type EntityId = string & { readonly __brand: 'EntityId' }`

## Use these instead

Branding is a type-level trick; no package is required to perform it.

- Nothing to install: `type EntityId = string & { readonly __brand: 'EntityId' }`
- [valibot](https://www.npmjs.com/package/valibot): small Standard Schema validator with `z.brand`. Fits because: works with `@better-effect/schema` `decode` unchanged.
- [zod](https://www.npmjs.com/package/zod): validator with `.brand<'EntityId'>()`. Fits because: Standard Schema v1 compliant, so equally usable.

## Notes and gaps

- Schema convention (C11): upstream schema constants are shown next to a Standard Schema spelling; `decode(schema)(input)` returns an `Op` (Q-P03-03 (applied in R-B: curried; user to confirm, H1 §6) for the final shape).

---
<!-- file: api/packages/effect/cluster/EntityProxy.md -->

# packages/effect/cluster/EntityProxy → better-effect

Upstream purpose: Derives a client-facing API from an entity definition: an RPC group or an HTTP API group in which every entity RPC gains an entity-id parameter (and a fire-and-forget variant), so outside callers can reach entities through a gateway.

Module disposition: out-of-scope → a few routes in the HTTP framework you already use, forwarding to the instance stub

Package fate: see package summary (`cluster/index`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `toRpcGroup` | const | `out-of-scope` | `const router = { counter: { add: os.input(z.object({ id: z.string(), n: z.number() })).handler(({ input, context }) => stubFor(context.env, input.id).add(input.n)) } }` (oRPC) | The gateway contract is written once by hand; the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) runs ops as handlers |
| `ConvertRpcs` | type | `not-needed` | `type Api = RouterClient<typeof router>` (oRPC) for the caller's type | The RPC library infers the client; no conversion type of ours |
| `toHttpApiGroup` | const | `out-of-scope` | `app.post('/counter/:id/add', async (c) => c.json(await stubFor(c.env, c.req.param('id')).add(await c.req.json())))` (Hono) | One route per method you choose to expose; most entities should not expose all of them |
| `ConvertHttpApi` | type | `not-needed` | `hc<typeof app>(baseUrl)` gives a typed client from the Hono app | Same: inferred by the framework |

## You already have this

Generates a public API from your internal actor protocol, automatically. Security reviewers love surprises.

**The concept is gone; write this instead** (`not-needed`, 2)

- `EntityProxy.ConvertRpcs` (type) → `type Api = RouterClient<typeof router>` (oRPC) for the caller's type
- `EntityProxy.ConvertHttpApi` (type) → `hc<typeof app>(baseUrl)` gives a typed client from the Hono app

**Not ours to ship; write or use this instead** (`out-of-scope`, 2)

- `EntityProxy.toRpcGroup` → `const router = { counter: { add: os.input(z.object({ id: z.string(), n: z.number() })).handler(({ input, context }) => stubFor(context.env, input.id).add(input.n)) } }` (oRPC)
- `EntityProxy.toHttpApiGroup` → `app.post('/counter/:id/add', async (c) => c.json(await stubFor(c.env, c.req.param('id')).add(await c.req.json())))` (Hono)

## Use these instead

`EntityProxy`: code generation for the four lines of a forwarding route.

- [hono](https://www.npmjs.com/package/hono): small Web-standard HTTP router. Fits because: the Hono recipe (`airlocks/hono.ts`) is in G2; runs on Node, Bun, Deno, Lambda and Workers.
- [@orpc/server](https://www.npmjs.com/package/@orpc/server): typed RPC with Standard Schema inputs. Fits because: the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) is in G2; the contract uses the same validators as `@better-effect/schema`.
- [capnweb](https://www.npmjs.com/package/capnweb): object-capability RPC over HTTP and WebSocket. Fits because: passes stubs by reference, a natural fit in front of Durable Objects.

## Notes and gaps

- The `discard` variant (send, don't wait) is `queue.add(…)` or `c.executionCtx.waitUntil(stub.add(n))`; say so in the route, not in a generated twin endpoint.
- `stubFor` above is yours: `(env, id) => env.COUNTER.get(env.COUNTER.idFromName(id))`.

---
<!-- file: api/packages/effect/cluster/EntityProxyServer.md -->

# packages/effect/cluster/EntityProxyServer → better-effect

Upstream purpose: The server half of the proxy: layers that implement the derived HTTP API group or RPC group by forwarding each call to the entity client.

Module disposition: out-of-scope → the route handlers themselves (see `cluster/EntityProxy`)

Package fate: see package summary (`cluster/index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerHttpApi` | const | `out-of-scope` | `app.post('/counter/:id/add', async (c) => c.json(await stubFor(c.env, c.req.param('id')).add(await c.req.json())))` | The handler is the implementation; nothing to derive |
| `layerRpcHandlers` | const | `out-of-scope` | `new RPCHandler(router).handle(request, { prefix: '/rpc', context: { env } })` (oRPC fetch recipe) | No layers (CC-08) |
| `RpcHandlers` | type | `not-needed` | `typeof router` | No per-handler service types (CC-03) |

## You already have this

The other half of the generated gateway. It forwards.

**The concept is gone; write this instead** (`not-needed`, 1)

- `EntityProxyServer.RpcHandlers` (type) → `typeof router`

**Not ours to ship; write or use this instead** (`out-of-scope`, 2)

- `EntityProxyServer.layerHttpApi` → `app.post('/counter/:id/add', async (c) => c.json(await stubFor(c.env, c.req.param('id')).add(await c.req.json())))`
- `EntityProxyServer.layerRpcHandlers` → `new RPCHandler(router).handle(request, { prefix: '/rpc', context: { env } })` (oRPC fetch recipe)

## Use these instead

Forwarding a request is a function call in every framework below.

- [hono](https://www.npmjs.com/package/hono): HTTP router on Web standards. Fits because: handlers are `(c) => Response`; the Hono recipe (`airlocks/hono.ts`) maps `Result` to a response.
- [@orpc/server](https://www.npmjs.com/package/@orpc/server): typed RPC server and client. Fits because: handlers are plain async functions.
- [@trpc/server](https://www.npmjs.com/package/@trpc/server): typed RPC for TypeScript-only stacks. Fits because: procedures are async functions; accepts Standard Schema validators.

## Notes and gaps

- Failures from the instance (busy, unavailable) are mapped to HTTP status with `recover(op, { Busy: () => c.json(…, 429) })`, in one place (R3 §3.1).

---
<!-- file: api/packages/effect/cluster/EntityResource.md -->

# packages/effect/cluster/EntityResource → better-effect

Upstream purpose: A resource owned by an entity that should outlive the entity's own restarts: acquired on first use, reference-counted, released after an idle period or on explicit close, and it keeps the entity alive while it is held. A Kubernetes Pod variant creates a pod and deletes it on close.

Module disposition: package → `@better-effect/wire` `lazy()` handle with `lease` and `idleTtl` (N-C09-05, N-C10-04); keeping the host instance alive stays with the platform

Package fate: see package summary (`cluster/index`)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | const | `not-needed` | Nothing to write: no type-id brand exists; the resource is the `lazy()` handle from `@better-effect/wire` (`const res = lazy(() => openClient())`) | No runtime brand R-B: concrete replacement added (thin target). |
| `TypeId` | type | `not-needed` | Nothing to write: no type-id brand exists; the resource is the `lazy()` handle from `@better-effect/wire` (`const res = lazy(() => openClient())`) | R-B: concrete replacement added (thin target). |
| `EntityResource` | interface | `package` | `const browser = lazy(() => launchBrowser(), { idleTtl: 60_000 })` then `await using lease = scope(); const b = await use(lease.adopt(browser.lease)); b.newPage()` | `@better-effect/wire`, N-C09-05 with N-C10-04 idle TTL; `close` is `browser.invalidate()` |
| `CloseScope` | class | `not-needed` | release logic lives in the resource: `resource(acquire, release)`; the lazy handle calls it on idle or `invalidate()` | No second scope to thread through (CC-05) |
| `make` | const | `package` | `lazy(() => use(resource(acquire, release)), { idleTtl })` at module level of the instance; `acquireEagerly` is `void handle.get()` | Survives handler restarts because it lives outside the handler. On a platform that evicts idle instances, add the keep-alive from `cluster/Entity` |
| `makeK8sPod` | const | `out-of-scope` | `resource(async () => core.createNamespacedPod({ namespace, body: spec }), (pod) => core.deleteNamespacedPod({ name: pod.metadata!.name!, namespace }))` inside `lazy(…, { idleTtl })` | `core` is `CoreV1Api` from the official Kubernetes client; wait for readiness with `retry(readPod, { retryIf: (p) => !isReady(p), delay: 3_000, times: 100 })` |

## You already have this

A reference-counted, idle-expiring, keep-alive-aware resource holder for actors. The parts that are not about actors already had a name here: `lazy`.

**The concept is gone; write this instead** (`not-needed`, 3)

- `EntityResource.TypeId` → Nothing to write: no type-id brand exists; the resource is the `lazy()` handle from `@better-effect/wire` (`const res = lazy(() => openClient())`)
- `EntityResource.TypeId` (type) → nothing
- `EntityResource.CloseScope` → release logic lives in the resource: `resource(acquire, release)`; the lazy handle calls it on idle or `invalidate()`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `EntityResource.makeK8sPod` → `resource(async () => core.createNamespacedPod({ namespace, body: spec }), (pod) => core.deleteNamespacedPod({ name: pod.metadata!.name!, namespace }))` inside `lazy(…, { idleTtl })`

**Provided by better-effect** (2)

- `EntityResource.EntityResource` (interface) → `const browser = lazy(() => launchBrowser(), { idleTtl: 60_000 })` then `await using lease = scope(); const b = await use(lease.adopt(browser.lease)); b.newPage()` (`package`)
- `EntityResource.make` → `lazy(() => use(resource(acquire, release)), { idleTtl })` at module level of the instance; `acquireEagerly` is `void handle.get()` (`package`)

## Use these instead

`EntityResource`: a lazy handle wearing a cluster badge.

- Nothing to install: `await using` and `Symbol.asyncDispose` (CC-05)
- [@kubernetes/client-node](https://www.npmjs.com/package/@kubernetes/client-node): official Kubernetes client for JavaScript. Fits because: typed create, read and delete of pods; promise-based, so `airlock` lifts it.
- [@restatedev/restate-sdk](https://www.npmjs.com/package/@restatedev/restate-sdk): virtual objects with durable state. Fits because: if the resource must survive a machine, the state belongs in a durable object, not in memory.

## Notes and gaps

- Honest limit: a `lazy` handle is per process. Upstream's version survives the entity being restarted on the same runner, not the runner dying, so this is equivalent; neither moves a live resource to another machine.
- Reference counting is the lease count of the lazy handle (same mechanism as `ScopedCache` → `keyed`, C11).

---
<!-- file: api/packages/effect/cluster/EntityType.md -->

# packages/effect/cluster/EntityType → better-effect

Upstream purpose: A branded string type for entity type names, with its schema and a brand constructor.

Module disposition: standard → a string literal union of your instance kinds, or a branded string from a Standard Schema validator

Package fate: see package summary (`cluster/index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `EntityType` | const | `standard` | `const EntityType = z.enum(['Counter', 'Cart'])` | Any Standard Schema validator; shown with valibot. A closed list is stricter than a brand |
| `EntityType` | type | `standard` | `type EntityType = 'Counter' \| 'Cart'` | A literal union; the compiler checks spelling for free |
| `make` | const | `platform` | `'Counter' satisfies EntityType` | A literal needs no constructor |

## You already have this

A branded string for names you wrote yourself, in your own code. A union type also remembers them.

**Already in the language or runtime** (`platform`, 1)

- `EntityType.make` → `'Counter' satisfies EntityType`

**Covered by an open standard** (`standard`, 2)

- `EntityType.EntityType` → `const EntityType = z.enum(['Counter', 'Cart'])`
- `EntityType.EntityType` (type) → `type EntityType = 'Counter' | 'Cart'`

## Use these instead

Nothing to install for a list of names.

- Nothing to install: `type EntityType = 'Counter' | 'Cart'`
- [valibot](https://www.npmjs.com/package/valibot): validator with `picklist` and `brand`. Fits because: only when the name arrives from outside and must be checked.
- [zod](https://www.npmjs.com/package/zod): validator with `z.enum([...])`. Fits because: same role, Standard Schema v1.

## Notes and gaps

- On Durable Objects the type name is the binding (`env.COUNTER`), checked by the generated `Env` type.

---
<!-- file: api/packages/effect/cluster/Envelope.md -->

# packages/effect/cluster/Envelope → better-effect

Upstream purpose: The wire and storage format of cluster messages: a request envelope (request id, entity address, RPC tag, payload, headers, trace ids), an acknowledgement of a streamed reply chunk, and an interrupt. Provides schemas for the decoded, partially decoded and JSON forms, guards, a constructor and the primary key used to deduplicate persisted requests.

Module disposition: out-of-scope → the message format of the queue or durable platform; your part is the payload type and an idempotency key

Package fate: see package summary (`cluster/index`)

## Exports (24)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | const | `not-needed` | a `kind` field on a plain object: `{ kind: 'request', … }` | Discriminated unions instead of runtime brands |
| `OpaqueHole` | const | `not-needed` | `z.unknown()` for the part another layer has already encoded | A schema for "don't look in here" |
| `Envelope` | type | `out-of-scope` | `type Envelope<P> = { kind: 'request'; id: string; key: string; method: string; payload: P } \| { kind: 'ack'; id: string; requestId: string } \| { kind: 'cancel'; requestId: string }` | Only if you build transport yourself. With a queue: `Job<P>`; with Durable Objects: method arguments |
| `Encoded` | type | `out-of-scope` | `type EnvelopeJson = z.input<typeof Envelope>`; the queue stores `job.data` as JSON for you |  |
| `Envelope` | namespace | `not-needed` | `Extract<Envelope<P>, { kind: 'request' }>` | Built-in utility types |
| `Request` | interface | `out-of-scope` | `type Request<P> = { kind: 'request'; id: string; key: string; method: string; payload: P; traceparent?: string }` | Trace context travels as the W3C `traceparent` header (ST-17), injected by `propagation.inject` |
| `PartialRequest` | class | `out-of-scope` | `const RequestHead = z.object({ id: z.string(), key: z.string(), method: z.string(), payload: z.unknown() })` | Decode the head first, then the payload with the method's own schema |
| `PartialRequestEncoded` | interface | `out-of-scope` | `z.input<typeof RequestHead>` |  |
| `AckChunk` | class | `out-of-scope` | nothing with Web Streams: `ReadableStream` back-pressure is the acknowledgement; hand-built: `{ kind: 'ack', id, requestId }` | DL-03: streams are Web Streams with built-in back-pressure |
| `AckChunkEncoded` | interface | `out-of-scope` | `JSON.stringify(value)` is the encoding: the same object; it is already JSON |  |
| `Interrupt` | class | `out-of-scope` | `controller.abort()` on the caller; across the wire the closed connection aborts `request.signal`; durable: `await handle.cancel()` (Temporal), `await job.remove()` (BullMQ) | CC-02: cancellation is an `AbortSignal`, not a message type you define |
| `InterruptEncoded` | interface | `out-of-scope` | nothing to encode |  |
| `Partial` | const | `out-of-scope` | `const Head = z.discriminatedUnion('kind', [RequestHead, Ack, Cancel])` | Any Standard Schema validator; shown with valibot |
| `Partial` | type | `out-of-scope` | `z.output<typeof Head>` |  |
| `PartialJson` | const | `platform` | `JSON.parse(text)` then `decode(Head)(value)`; back: `JSON.stringify(value)` | `decode` from `@better-effect/schema` returns an `Op` with `ParseError` |
| `PartialArray` | const | `out-of-scope` | `z.array(Head)` |  |
| `Request` | namespace | `not-needed` | `Request<unknown>` | No helper namespace |
| `isEnvelope` | const | `platform` | `typeof x === 'object' && x !== null && 'kind' in x`, or `Head['~standard'].validate(x)` |  |
| `makeRequest` | const | `platform` | `const req = { kind: 'request', id: crypto.randomUUID(), key, method: 'add', payload } satisfies Request<number>` | Object literal |
| `Envelope` | const | `out-of-scope` | `const Envelope = z.discriminatedUnion('kind', [Request, Ack, Cancel])` |  |
| `Request` | const | `out-of-scope` | `const Request = z.object({ kind: z.literal('request'), id: z.string(), key: z.string(), method: z.string(), payload: z.unknown() })` |  |
| `RequestTransform` | const | `not-needed` | `z.parse(Request, raw)` | Parsing already returns the plain object; nothing to transform into |
| `primaryKey` | const | `out-of-scope` | `queue.add('charge', data, { jobId: `charge/${orderId}` })`; Temporal: `workflowId: `charge/${orderId}`` | The idempotency key is an option you pass, not a method the payload implements (`PrimaryKey` is not-needed, C10) |
| `primaryKeyByAddress` | const | `platform` | `` `${type}/${id}/${method}/${requestKey}` `` | A template string |

## You already have this

Twenty-four exports describing an envelope. The queue you were going to use anyway ships its own stationery.

**Already in the language or runtime** (`platform`, 4)

- `Envelope.PartialJson` → `JSON.parse(text)` then `decode(Head)(value)`; back: `JSON.stringify(value)`
- `Envelope.isEnvelope` → `typeof x === 'object' && x !== null && 'kind' in x`, or `Head['~standard'].validate(x)`
- `Envelope.makeRequest` → `const req = { kind: 'request', id: crypto.randomUUID(), key, method: 'add', payload } satisfies Request<number>`
- `Envelope.primaryKeyByAddress` → `` `${type}/${id}/${method}/${requestKey}` ``

**The concept is gone; write this instead** (`not-needed`, 5)

- `Envelope.TypeId` → a `kind` field on a plain object: `{ kind: 'request', … }`
- `Envelope.OpaqueHole` → `z.unknown()` for the part another layer has already encoded
- `Envelope.Envelope` (namespace) → `Extract<Envelope<P>, { kind: 'request' }>`
- `Envelope.Request` (namespace) → `Request<unknown>`
- `Envelope.RequestTransform` → `z.parse(Request, raw)`

**Not ours to ship; write or use this instead** (`out-of-scope`, 15)

- `Envelope.Envelope` (type) → `type Envelope<P> = { kind: 'request'; id: string; key: string; method: string; payload: P } | { kind: 'ack'; id: string; requestId: string } | { kind: 'cancel'; requestId: string }`
- `Envelope.Encoded` (type) → `type EnvelopeJson = z.input<typeof Envelope>`; the queue stores `job.data` as JSON for you
- `Envelope.Request` (interface) → `type Request<P> = { kind: 'request'; id: string; key: string; method: string; payload: P; traceparent?: string }`
- `Envelope.PartialRequest` → `const RequestHead = z.object({ id: z.string(), key: z.string(), method: z.string(), payload: z.unknown() })`
- `Envelope.PartialRequestEncoded` (interface) → `z.input<typeof RequestHead>`
- `Envelope.AckChunk` → nothing with Web Streams: `ReadableStream` back-pressure is the acknowledgement; hand-built: `{ kind: 'ack', id, requestId }`
- `Envelope.AckChunkEncoded` (interface) → the same object; it is already JSON
- `Envelope.Interrupt` → `controller.abort()` on the caller; across the wire the closed connection aborts `request.signal`; durable: `await handle.cancel()` (Temporal), `await job.remove()` (BullMQ)
- `Envelope.InterruptEncoded` (interface) → nothing to encode
- `Envelope.Partial` → `const Head = z.discriminatedUnion('kind', [RequestHead, Ack, Cancel])`
- `Envelope.Partial` (type) → `z.output<typeof Head>`
- `Envelope.PartialArray` → `z.array(Head)`
- `Envelope.Envelope` → `const Envelope = z.discriminatedUnion('kind', [Request, Ack, Cancel])`
- `Envelope.Request` → `const Request = z.object({ kind: z.literal('request'), id: z.string(), key: z.string(), method: z.string(), payload: z.unknown() })`
- `Envelope.primaryKey` → `queue.add('charge', data, { jobId: `charge/${orderId}` })`; Temporal: `workflowId: `charge/${orderId}``

## Use these instead

`Envelope`: a private wire protocol. Public ones exist, with documentation.

- Nothing to install: `JSON.stringify`/`JSON.parse`, `structuredClone`, `crypto.randomUUID()`
- [bullmq](https://www.npmjs.com/package/bullmq): jobs with `id`, `name`, `data` and options, stored in Redis. Fits because: the envelope is `Job`; your payload type is the generic parameter.
- [valibot](https://www.npmjs.com/package/valibot): Standard Schema validator for payloads. Fits because: `decode(schema)(job.data)` in the worker gives a typed payload or a `ParseError`.
- [devalue](https://www.npmjs.com/package/devalue): serialises `Date`, `Map`, `Set`, `BigInt` and cycles. Fits because: when JSON is too small for the payload; plain functions, no classes to register.

## Notes and gaps

- CloudEvents is the open standard for an event envelope if you need one that other systems read; it was not picked as a row target because upstream's envelope is RPC-shaped (request, ack, interrupt), not event-shaped.
- Request ids upstream are snowflakes (`cluster/Snowflake`, next batch). `crypto.randomUUID()` is shown; UUID v7 if ids must sort by time.

---
<!-- file: api/packages/effect/cluster/HttpRunner.md -->

# packages/effect/cluster/HttpRunner → better-effect

Upstream purpose: Transport between cluster runners over HTTP or WebSocket: client protocol layers that connect to another runner's address, functions that turn the runner RPC server into an HTTP handler, and ready-made layers that mount it on a router, with client-only variants for processes that send but do not host entities.

Module disposition: out-of-scope → the platform's own transport (you do not write node-to-node RPC); what remains is exposing one HTTP endpoint or polling a queue

Package fate: see package summary (`cluster/index`)

## Exports (13)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerClientProtocolHttp` | const | `out-of-scope` | `airlock({ classify: (cause) => new Unavailable({ target: peer, cause }) })((signal) => fetch(`${peer}/rpc/add`, { method: 'POST', body: JSON.stringify(msg), signal }))` | If you really call a peer yourself. Usually the client is `env.COUNTER.get(id)` or `queue.add(…)` |
| `layerClientProtocolHttpDefault` | const | `not-needed` | the same call with path `/` | A default argument |
| `layerClientProtocolWebsocket` | const | `out-of-scope` | `const ws = new WebSocket(`wss://${peer}/rpc`)`; close it from `signal.addEventListener('abort', () => ws.close())` | `WebSocket` is a platform global on Node 24+, Bun, Deno, Workers and browsers |
| `layerClientProtocolWebsocketDefault` | const | `not-needed` | the same with path `/` |  |
| `toHttpEffect` | const | `out-of-scope` | `export default { fetch: app.fetch }` where a Hono route does `c.json(await handle(await c.req.json()))` | A fetch handler is the universal server shape (C-02) |
| `toHttpEffectWebsocket` | const | `out-of-scope` | `app.get('/rpc', upgradeWebSocket(() => ({ onMessage: (e, ws) => void handle(e.data).then((r) => ws.send(r)) })))` (Hono) |  |
| `layerClient` | const | `out-of-scope` | `const client = new Client({ connection: await Connection.connect({ address }) })` (Temporal), or `new Queue('main', { connection })` (BullMQ) | A client object built in `wire({...})`; no sharding service in your process |
| `layerHttpOptions` | const | `out-of-scope` | `app.route('/cluster', rpcRoutes)` | Mounting a sub-router at a path |
| `layerWebsocketOptions` | const | `out-of-scope` | `app.get('/cluster', upgradeWebSocket(handlers))` |  |
| `layerHttp` | const | `out-of-scope` | `serve({ fetch: app.fetch, port: 8080 })` (`@hono/node-server`) plus the client above, both in `wire({...})` | Server and client are two values; nothing bundles them |
| `layerHttpClientOnly` | const | `out-of-scope` | only the client: `wire({ queue: () => new Queue('main', { connection }) })` | A process that only sends simply does not start a worker |
| `layerWebsocket` | const | `out-of-scope` | as `layerHttp`, with the WebSocket route |  |
| `layerWebsocketClientOnly` | const | `out-of-scope` | only `new WebSocket(url)` |  |

## You already have this

Thirteen layers for one question: HTTP or WebSocket, and do you also listen. That is two booleans.

**The concept is gone; write this instead** (`not-needed`, 2)

- `HttpRunner.layerClientProtocolHttpDefault` → the same call with path `/`
- `HttpRunner.layerClientProtocolWebsocketDefault` → the same with path `/`

**Not ours to ship; write or use this instead** (`out-of-scope`, 11)

- `HttpRunner.layerClientProtocolHttp` → `airlock({ classify: (cause) => new Unavailable({ target: peer, cause }) })((signal) => fetch(`${peer}/rpc/add`, { method: 'POST', body: JSON.stringify(msg), signal }))`
- `HttpRunner.layerClientProtocolWebsocket` → `const ws = new WebSocket(`wss://${peer}/rpc`)`; close it from `signal.addEventListener('abort', () => ws.close())`
- `HttpRunner.toHttpEffect` → `export default { fetch: app.fetch }` where a Hono route does `c.json(await handle(await c.req.json()))`
- `HttpRunner.toHttpEffectWebsocket` → `app.get('/rpc', upgradeWebSocket(() => ({ onMessage: (e, ws) => void handle(e.data).then((r) => ws.send(r)) })))` (Hono)
- `HttpRunner.layerClient` → `const client = new Client({ connection: await Connection.connect({ address }) })` (Temporal), or `new Queue('main', { connection })` (BullMQ)
- `HttpRunner.layerHttpOptions` → `app.route('/cluster', rpcRoutes)`
- `HttpRunner.layerWebsocketOptions` → `app.get('/cluster', upgradeWebSocket(handlers))`
- `HttpRunner.layerHttp` → `serve({ fetch: app.fetch, port: 8080 })` (`@hono/node-server`) plus the client above, both in `wire({...})`
- `HttpRunner.layerHttpClientOnly` → only the client: `wire({ queue: () => new Queue('main', { connection }) })`
- `HttpRunner.layerWebsocket` → as `layerHttp`, with the WebSocket route
- `HttpRunner.layerWebsocketClientOnly` → only `new WebSocket(url)`

## Use these instead

`HttpRunner`: inter-node plumbing. Platforms with nodes bring their own pipes.

- Nothing to install: `fetch`, `WebSocket`, `Request`/`Response`, `AbortSignal`
- [hono](https://www.npmjs.com/package/hono): Web-standard HTTP router with WebSocket helpers. Fits because: the Hono recipe (`airlocks/hono.ts`) is in G2; one `fetch` handler runs everywhere.
- [crossws](https://www.npmjs.com/package/crossws): one WebSocket server API for Node, Bun, Deno and Workers. Fits because: hooks are plain functions; no framework to adopt.
- [@connectrpc/connect](https://www.npmjs.com/package/@connectrpc/connect): typed RPC over HTTP/1.1 and HTTP/2 (Connect, gRPC, gRPC-Web). Fits because: when services must call each other with a schema and deadlines; handlers get an `AbortSignal`.

## Notes and gaps

- Upstream's HTTP modules (`effect/http/*`) and RPC modules are separate batches; here only the cluster transport is covered.
- `serve` in the `layerHttp` row is from `@hono/node-server`; on Bun, Deno and Workers the runtime serves `app.fetch` directly.

---
<!-- file: api/packages/effect/cluster/K8sHttpClient.md -->

# packages/effect/cluster/K8sHttpClient → better-effect

Upstream purpose: A minimal Kubernetes API client for use inside a pod: reads the service-account token, lists running pods (cached for a few seconds), and creates a pod, waits until it is ready and deletes it when the scope closes. Includes schemas for the pod fields it reads.

Module disposition: out-of-scope → `@kubernetes/client-node`, lifted with `airlock`; caching with `memo`, waiting with `retry`

Package fate: see package summary (`cluster/index`)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `K8sHttpClient` | class | `out-of-scope` | `const kc = new KubeConfig(); kc.loadFromCluster(); const core = kc.makeApiClient(CoreV1Api)`; then `deps: { core: CoreV1Api }` | A dep in the deps object (CC-03); the client reads the in-cluster token and CA itself |
| `layer` | const | `not-needed` | `wire({ core: () => { const kc = new KubeConfig(); kc.loadFromCluster(); return kc.makeApiClient(CoreV1Api); } })` | No layers (CC-08) |
| `makeGetPods` | const | `out-of-scope` | `const getPods = memo(airlock({ classify: toK8sError })(() => core.listNamespacedPod({ namespace, fieldSelector: 'status.phase=Running' })), { ttl: () => 10_000, inFlight: 'share' })` | `@better-effect/cache` `memo` gives the short TTL and shared in-flight request |
| `makeCreatePod` | const | `out-of-scope` | `resource(() => core.createNamespacedPod({ namespace, body: spec }), (pod) => core.deleteNamespacedPod({ name: pod.metadata!.name!, namespace }))`, then `retry(readPod(name), { retryIf: (p) => !isReady(p), delay: 3_000, times: 100 })` | `await using` deletes the pod on success, failure and abort (CC-05) |
| `PodStatus` | class | `out-of-scope` | `import type { V1PodStatus } from '@kubernetes/client-node'` | Typed by the client; validate only if you distrust your own API server |
| `Pod` | class | `out-of-scope` | `import type { V1Pod } from '@kubernetes/client-node'`; `const isReady = (p: V1Pod) => p.status?.conditions?.some((c) => c.type === 'Ready' && c.status === 'True') ?? false` |  |

## You already have this

A Kubernetes client inside a standard library. Kubernetes publishes one too, and theirs covers more than pods.

**The concept is gone; write this instead** (`not-needed`, 1)

- `K8sHttpClient.layer` → `wire({ core: () => { const kc = new KubeConfig(); kc.loadFromCluster(); return kc.makeApiClient(CoreV1Api); } })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 5)

- `K8sHttpClient.K8sHttpClient` → `const kc = new KubeConfig(); kc.loadFromCluster(); const core = kc.makeApiClient(CoreV1Api)`; then `deps: { core: CoreV1Api }`
- `K8sHttpClient.makeGetPods` → `const getPods = memo(airlock({ classify: toK8sError })(() => core.listNamespacedPod({ namespace, fieldSelector: 'status.phase=Running' })), { ttl: () => 10_000, inFlight: 'share' })`
- `K8sHttpClient.makeCreatePod` → `resource(() => core.createNamespacedPod({ namespace, body: spec }), (pod) => core.deleteNamespacedPod({ name: pod.metadata!.name!, namespace }))`, then `retry(readPod(name), { retryIf: (p) => !isReady(p), delay: 3_000, times: 100 })`
- `K8sHttpClient.PodStatus` → `import type { V1PodStatus } from '@kubernetes/client-node'`
- `K8sHttpClient.Pod` → `import type { V1Pod } from '@kubernetes/client-node'`; `const isReady = (p: V1Pod) => p.status?.conditions?.some((c) => c.type === 'Ready' && c.status === 'True') ?? false`

## Use these instead

`K8sHttpClient`: three endpoints of an API that has an official client.

- [@kubernetes/client-node](https://www.npmjs.com/package/@kubernetes/client-node): official Kubernetes client: config loading, typed API groups, watch. Fits because: promise-based, so one `airlock` per call; a peer dependency, not ours.
- [kubernetes-models](https://www.npmjs.com/package/kubernetes-models): typed Kubernetes resource models with validation. Fits because: build pod specs as checked objects.
- [undici](https://www.npmjs.com/package/undici): HTTP client with custom CA and connection pooling. Fits because: if you prefer three raw calls to `https://kubernetes.default.svc` over a full client.

## Notes and gaps

- `toK8sError` is yours: `(cause) => new K8sError({ cause })` with `class K8sError extends NamedError('K8sError')<{ cause: unknown }> {}`.
- The retry above is bounded (CC-06); upstream polls until ready without a limit.

---
<!-- file: api/packages/effect/cluster/K8sTypes.md -->

# packages/effect/cluster/K8sTypes → better-effect

Upstream purpose: TypeScript interfaces for the Kubernetes Pod resource and everything it references (containers, volumes, probes, affinity, security context, metadata), vendored from the community `kubernetes-types` package so the pod helpers can be typed.

Module disposition: out-of-scope → the types exported by `@kubernetes/client-node` (`V1Pod`, `V1PodSpec`, `V1Container`, …)

Package fate: see package summary (`cluster/index`)

## Exports (119)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| * (all 119 exports, vendored Kubernetes Pod resource types) | interface | `out-of-scope` | `import type { V1Pod, V1PodSpec, V1Container, V1Volume, V1ObjectMeta } from '@kubernetes/client-node'`; the upstream name `X` is `V1X` there (`Pod` → `V1Pod`, `EnvVar` → `V1EnvVar`, `ObjectMeta` → `V1ObjectMeta`) | 117 interfaces and 2 type aliases copied from the Kubernetes OpenAPI definitions. Types for someone else's API belong to that API's client; `Time` is `Date`, `Quantity` is `string` |

## You already have this

One hundred and nineteen Kubernetes types, checked into a general-purpose library, to describe one pod. They were already on npm, generated from the same source.

**Not ours to ship; write or use this instead** (`out-of-scope`, 119)

- every `K8sTypes.*` export → `import type { V1Pod, V1PodSpec, V1Container, V1Volume, V1ObjectMeta } from '@kubernetes/client-node'`; the upstream name `X` is `V1X` there (`Pod` → `V1Pod`, `EnvVar` → `V1EnvVar`, `ObjectMeta` → `V1ObjectMeta`)
- `K8sTypes.Pod` → `V1Pod`
- `K8sTypes.PodSpec` → `V1PodSpec`
- `K8sTypes.Container` → `V1Container`
- `K8sTypes.Time` (type) → `Date`; `K8sTypes.Quantity` (type) → `string`

## Use these instead

`K8sTypes`: a photocopy of the Kubernetes API reference. The original is still in print.

- [@kubernetes/client-node](https://www.npmjs.com/package/@kubernetes/client-node): official client; exports every `V1*` model type. Fits because: types and calls come from one package that tracks the Kubernetes release.
- [kubernetes-models](https://www.npmjs.com/package/kubernetes-models): Kubernetes models as classes with runtime validation. Fits because: when a pod spec is built from user input and must be checked.

## Notes and gaps

- Rule-covered: one ledger row `#*` with count 119.
- better-effect will not vendor third-party API types (C-04: recipes use peer dependencies).

---
<!-- file: api/packages/effect/cluster/MachineId.md -->

# packages/effect/cluster/MachineId → better-effect

Upstream purpose: A branded integer identifying a runner; it is the machine part of generated snowflake ids. Schema, type and brand constructor.

Module disposition: standard → an integer from configuration, validated by a Standard Schema validator; or no machine id at all with UUIDs

Package fate: see package summary (`cluster/index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `MachineId` | const | `standard` | `const MachineId = z.int().check(z.gte(0), z.lte(1023)).brand<'MachineId'>()` | Any Standard Schema validator; shown with valibot. 10 bits is the usual snowflake layout |
| `MachineId` | type | `standard` | `type MachineId = z.output<typeof MachineId>` | Or `number` |
| `make` | const | `platform` | `const machineId = Number(process.env.MACHINE_ID) as MachineId`; better: read it through `config(schema, source)` (`@better-effect/config`) | A cast; the checked route is configuration |

## You already have this

An integer with a brand, so that one number is not mistaken for another number.

**Already in the language or runtime** (`platform`, 1)

- `MachineId.make` → `const machineId = Number(process.env.MACHINE_ID) as MachineId`; better: read it through `config(schema, source)` (`@better-effect/config`)

**Covered by an open standard** (`standard`, 2)

- `MachineId.MachineId` → `const MachineId = z.int().check(z.gte(0), z.lte(1023)).brand<'MachineId'>()`
- `MachineId.MachineId` (type) → `type MachineId = z.output<typeof MachineId>`

## Use these instead

Machine ids exist to make snowflakes unique. `crypto.randomUUID()` is unique without asking which machine it is on.

- Nothing to install: `crypto.randomUUID()` when you only need unique ids
- [uuid](https://www.npmjs.com/package/uuid): UUID v7: time-ordered ids with no machine coordination. Fits because: plain function, works in every runtime (C-02).
- [@sapphire/snowflake](https://www.npmjs.com/package/@sapphire/snowflake): snowflake id generator with a worker id. Fits because: when 64-bit sortable ids are required by a schema you do not control.

## Notes and gaps

- Upstream assigns machine ids through runner storage at registration; without a cluster you set one per replica (StatefulSet ordinal) or avoid needing one.

---
<!-- file: api/packages/effect/cluster/Message.md -->

# packages/effect/cluster/Message → better-effect

Upstream purpose: Runtime representations of messages as they move through a runner: incoming (still encoded, from storage or the network; or already decoded, for local delivery), outgoing (with the RPC definition and encoding context attached), and functions that convert between them and the envelope format.

Module disposition: out-of-scope → the job or call object of the platform; (de)serialisation is `JSON` plus a Standard Schema validator

Package fate: see package summary (`cluster/index`)

## Exports (13)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Incoming` | type | `out-of-scope` | `Job<Payload>` in a BullMQ worker; method arguments in a Durable Object | The platform hands you the decoded message |
| `IncomingLocal` | type | `not-needed` | a function call: `await use(handle(msg))` | Local delivery without serialisation is calling the function |
| `incomingLocalFromOutgoing` | const | `not-needed` | pass the same object; `structuredClone(msg)` if the receiver must not share references | Nothing to convert |
| `IncomingRequest` | class | `out-of-scope` | `job.data` before validation: `unknown` |  |
| `IncomingRequestLocal` | class | `out-of-scope` | `const payload = await use(decode(Payload)(job.data))` | `@better-effect/schema` |
| `IncomingEnvelope` | class | `out-of-scope` | nothing: acks and cancellation are stream back-pressure and `AbortSignal` | See `cluster/Envelope` |
| `Outgoing` | type | `out-of-scope` | the arguments of `queue.add(name, data, opts)` |  |
| `OutgoingRequest` | class | `out-of-scope` | `{ name: 'charge', data, opts: { jobId } }` | A plain object if you need to hold one before sending |
| `OutgoingEnvelope` | class | `out-of-scope` | nothing; see `IncomingEnvelope` |  |
| `serialize` | const | `platform` | `JSON.stringify(msg)`; the queue client does this for `data` |  |
| `serializeEnvelope` | const | `platform` | `JSON.stringify({ kind: 'request', id, key, method, payload })` |  |
| `serializeRequest` | const | `standard` | `const wire = z.parse(PayloadWire, payload)` | Encoding direction of Standard Schema validators is Q-C08-11 |
| `deserializeLocal` | const | `standard` | `await use(decode(Payload)(JSON.parse(text)))` | Returns the value or fails with `ParseError` |

## You already have this

Incoming, outgoing, local, partial, encoded: a type for every stage of a message's commute. A queue job covers the trip.

**Already in the language or runtime** (`platform`, 2)

- `Message.serialize` → `JSON.stringify(msg)`; the queue client does this for `data`
- `Message.serializeEnvelope` → `JSON.stringify({ kind: 'request', id, key, method, payload })`

**Covered by an open standard** (`standard`, 2)

- `Message.serializeRequest` → `const wire = z.parse(PayloadWire, payload)`
- `Message.deserializeLocal` → `await use(decode(Payload)(JSON.parse(text)))`

**The concept is gone; write this instead** (`not-needed`, 2)

- `Message.IncomingLocal` (type) → a function call: `await use(handle(msg))`
- `Message.incomingLocalFromOutgoing` → pass the same object; `structuredClone(msg)` if the receiver must not share references

**Not ours to ship; write or use this instead** (`out-of-scope`, 7)

- `Message.Incoming` (type) → `Job<Payload>` in a BullMQ worker; method arguments in a Durable Object
- `Message.IncomingRequest` → `job.data` before validation: `unknown`
- `Message.IncomingRequestLocal` → `const payload = await use(decode(Payload)(job.data))`
- `Message.IncomingEnvelope` → nothing: acks and cancellation are stream back-pressure and `AbortSignal`
- `Message.Outgoing` (type) → the arguments of `queue.add(name, data, opts)`
- `Message.OutgoingRequest` → `{ name: 'charge', data, opts: { jobId } }`
- `Message.OutgoingEnvelope` → nothing; see `IncomingEnvelope`

## Use these instead

`Message`: internal carrier types of a runtime that is not coming along.

- Nothing to install: `JSON`, `structuredClone`
- [bullmq](https://www.npmjs.com/package/bullmq): typed jobs: `Queue<Data, Result>` and `Worker<Data, Result>`. Fits because: incoming and outgoing are the same generic, checked by the compiler.
- [valibot](https://www.npmjs.com/package/valibot): validator for the payload at the boundary. Fits because: one `decode` in the worker replaces the partial/decoded split.
- [superjson](https://www.npmjs.com/package/superjson): JSON with `Date`, `Map`, `Set`, `BigInt`. Fits because: when the payload has types JSON drops; plain functions.

## Notes and gaps

- Local-versus-remote delivery is an optimisation of a shard router. With a platform client the distinction is not visible to user code.

---
<!-- file: api/packages/effect/cluster/MessageRetention.md -->

# packages/effect/cluster/MessageRetention → better-effect

Upstream purpose: Registers a cluster singleton that periodically deletes an entity type's completed messages (and their replies) from storage once they are older than a configured age.

Module disposition: out-of-scope → the retention setting of the queue or platform

Package fate: see package summary (`cluster/index`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `out-of-scope` | `queue.add('send', data, { removeOnComplete: { age: 86_400 }, removeOnFail: { age: 7 * 86_400 } })` (BullMQ, seconds); Temporal: the namespace retention period | Hand-built table: a scheduled `delete from messages where completed_at < $1 limit 1000`, run by the scheduler from `cluster/ClusterCron` |

## You already have this

A distributed singleton whose whole job is `DELETE … WHERE old`. Queues call this a setting.

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `MessageRetention.make` → `queue.add('send', data, { removeOnComplete: { age: 86_400 }, removeOnFail: { age: 7 * 86_400 } })` (BullMQ, seconds); Temporal: the namespace retention period

## Use these instead

Retention is a configuration key wherever messages are stored by a product.

- [bullmq](https://www.npmjs.com/package/bullmq): `removeOnComplete` / `removeOnFail` by age or count. Fits because: set once in `defaultJobOptions`.
- [pg-boss](https://www.npmjs.com/package/pg-boss): Postgres queue with built-in archival and deletion intervals. Fits because: maintenance runs inside the library; nothing to schedule.
- [graphile-worker](https://www.npmjs.com/package/graphile-worker): Postgres job queue that deletes jobs on completion. Fits because: no retention problem if completed jobs are not kept.

## Notes and gaps

- If completed messages are your audit trail, keep them in your own table and let the queue forget.

---
<!-- file: api/packages/effect/cluster/MessageStorage.md -->

# packages/effect/cluster/MessageStorage → better-effect

Upstream purpose: The persistence contract behind entity mailboxes: save a request (detecting duplicates by primary key), save acks, interrupts and replies, read unprocessed messages for a set of shards, fetch replies, reset or clear by shard or address, delete processed messages and run in a transaction. Comes with a wrapper that manages reply handlers, a recipe from a string-encoded driver, a no-op store and an in-memory store for tests.

Module disposition: out-of-scope → a durable queue or durable-execution platform (BullMQ, pg-boss, Temporal, Restate); in app code a small port type in `deps`

Package fate: see package summary (`cluster/index`)

## Exports (16)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `MessageStorage` | class | `out-of-scope` | `type Outbox = { enqueue(msg: Msg, opts?: { key?: string; delayMs?: number }): Op<{ duplicate: boolean }, QueueUnavailable, {}> }` implemented over `queue.add` | Your port has the two or three methods you use, not twenty (CC-03) |
| `SaveResult` | type | `out-of-scope` | `type Saved = { kind: 'saved' } \| { kind: 'duplicate'; originalId: string }` | With BullMQ a duplicate `jobId` returns the existing job |
| `SaveResult` | const | `not-needed` | object literals: `{ kind: 'saved' }`; match with `switch (r.kind)` | No tagged-enum constructors (C09: plain unions) |
| `SaveResultEncoded` | const | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; it is already JSON |  |
| `SaveResult` | namespace | `not-needed` | `Extract<Saved, { kind: 'duplicate' }>` |  |
| `Encoded` | type | `out-of-scope` | the queue's own driver interface; you do not implement one | Writing a storage driver means building the queue |
| `EncodedUnprocessedOptions` | type | `out-of-scope` | nothing; the worker's fetch loop is inside the queue library |  |
| `EncodedRepliesOptions` | type | `out-of-scope` | nothing; `await job.waitUntilFinished(queueEvents)` reads the reply |  |
| `make` | const | `out-of-scope` | `const outbox: Outbox = { enqueue: (msg, o) => airlock({ classify: toQueueError })(() => queue.add(msg.type, msg, { jobId: o?.key, delay: o?.delayMs })) … }` | The recipe between your port and the queue client |
| `makeEncoded` | const | `out-of-scope` | nothing; payload (de)serialisation is done by the queue client |  |
| `noop` | const | `not-needed` | do not enqueue: `await use(handle(msg))` | A store that stores nothing is a direct call |
| `MemoryEntry` | type | `out-of-scope` | `type Entry = { msg: Msg; result?: unknown }` in your test fake |  |
| `MemoryTransaction` | const | `not-needed` | `const fakeDb = { transaction: async (f) => f(fakeDb) }` | A fake dep, not a context reference |
| `MemoryDriver` | class | `out-of-scope` | `const sent: Msg[] = []; const outbox: Outbox = { enqueue: (msg) => op()(async () => { sent.push(msg); return { duplicate: false }; }) }` | Fakes are plain objects (`@better-effect/test` `fakeDeps`); assert on `sent` |
| `layerNoop` | const | `not-needed` | leave the outbox out of the deps of ops that do not need it | No layers (CC-08) |
| `layerMemory` | const | `not-needed` | `await run(placeOrder(input), { ...fakeDeps, outbox })` | Pass the fake |

## You already have this

A twenty-method storage interface so that a SQL table can become a message queue. Message queues are also available as message queues.

**The concept is gone; write this instead** (`not-needed`, 7)

- `MessageStorage.SaveResult` → object literals: `{ kind: 'saved' }`; match with `switch (r.kind)`
- `MessageStorage.SaveResultEncoded` → `JSON.stringify(value)` is the encoding: the same object; it is already JSON
- `MessageStorage.SaveResult` (namespace) → `Extract<Saved, { kind: 'duplicate' }>`
- `MessageStorage.noop` → do not enqueue: `await use(handle(msg))`
- `MessageStorage.MemoryTransaction` → `const fakeDb = { transaction: async (f) => f(fakeDb) }`
- `MessageStorage.layerNoop` → leave the outbox out of the deps of ops that do not need it
- `MessageStorage.layerMemory` → `await run(placeOrder(input), { ...fakeDeps, outbox })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 9)

- `MessageStorage.MessageStorage` → `type Outbox = { enqueue(msg: Msg, opts?: { key?: string; delayMs?: number }): Op<{ duplicate: boolean }, QueueUnavailable, {}> }` implemented over `queue.add`
- `MessageStorage.SaveResult` (type) → `type Saved = { kind: 'saved' } | { kind: 'duplicate'; originalId: string }`
- `MessageStorage.Encoded` (type) → the queue's own driver interface; you do not implement one
- `MessageStorage.EncodedUnprocessedOptions` (type) → nothing; the worker's fetch loop is inside the queue library
- `MessageStorage.EncodedRepliesOptions` (type) → nothing; `await job.waitUntilFinished(queueEvents)` reads the reply
- `MessageStorage.make` → `const outbox: Outbox = { enqueue: (msg, o) => airlock({ classify: toQueueError })(() => queue.add(msg.type, msg, { jobId: o?.key, delay: o?.delayMs })) … }`
- `MessageStorage.makeEncoded` → nothing; payload (de)serialisation is done by the queue client
- `MessageStorage.MemoryEntry` (type) → `type Entry = { msg: Msg; result?: unknown }` in your test fake
- `MessageStorage.MemoryDriver` → `const sent: Msg[] = []; const outbox: Outbox = { enqueue: (msg) => op()(async () => { sent.push(msg); return { duplicate: false }; }) }`

## Use these instead

`MessageStorage`: the hard part of a queue, offered as an interface for you to implement.

- [bullmq](https://www.npmjs.com/package/bullmq): Redis-backed durable jobs with dedupe, delay, retries and results. Fits because: handlers are plain async; `jobId` gives exactly the duplicate detection upstream builds.
- [pg-boss](https://www.npmjs.com/package/pg-boss): the same on Postgres, transactional with your data. Fits because: `send` can run inside your SQL transaction, which is what `WithTransaction` was for.
- [@temporalio/client](https://www.npmjs.com/package/@temporalio/client): durable execution with history, signals and queries. Fits because: when a mailbox with replies is really a workflow.

## Notes and gaps

- The SQL implementations upstream (`SqlMessageStorage`, `SqlRunnerStorage`) are in the next batch (C16) and get the same answer.
- Transactional outbox (write the message in the same transaction as the business row) is a pattern, not a library feature here: pg-boss and graphile-worker support it directly.

---
<!-- file: api/packages/effect/cluster/Reply.md -->

# packages/effect/cluster/Reply → better-effect

Upstream purpose: Replies to entity requests: a terminal reply carrying the final exit of the remote call, and a chunk reply carrying a batch of streamed values with a sequence number. Provides runtime classes, their encoded shapes, the codec for a given RPC and serialisation helpers, one of which turns an unencodable reply into a defect reply.

Module disposition: out-of-scope → the return value of the call (`Result<A, E>` when it crosses a wire), and a `ReadableStream` for streamed replies

Package fate: see package summary (`cluster/index`)

## Exports (13)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isReply` | const | `platform` | `typeof x === 'object' && x !== null && 'kind' in x` |  |
| `Reply` | type | `out-of-scope` | `type Reply<A, E> = { kind: 'done'; requestId: string; result: Result<A, E> } \| { kind: 'chunk'; requestId: string; seq: number; values: A[] }` | Only for hand-built transport. Otherwise: the awaited return value |
| `Encoded` | type | `out-of-scope` | `z.input<typeof Reply>` |  |
| `Encoded` | const | `out-of-scope` | `const ReplyWire = z.discriminatedUnion('kind', [Done, Chunk])` | Any Standard Schema validator; shown with valibot |
| `ReplyWithContext` | class | `not-needed` | the reply object; the schema is imported where encoding happens | No bundling of value plus codec plus services |
| `WithExitEncoded` | interface | `out-of-scope` | `{ kind: 'done', requestId, result: { ok: true, value } \| { ok: false, error: { name, … } } }` | `Result` is already JSON-shaped when its error is plain data |
| `ChunkEncoded` | interface | `out-of-scope` | `{ kind: 'chunk', requestId, seq, values }` |  |
| `Chunk` | class | `standard` | `new ReadableStream<A>({ pull(c) { … } })` returned from the handler; consumed with `for await (const v of stream)` | Web Streams (DL-03): chunking, ordering and back-pressure are in the standard |
| `WithExit` | class | `out-of-scope` | `const r = await run(handle(msg), deps)`; send `r` as is | `Result<A, E>` replaces `Exit`; defects and aborts are told apart with `settle` (CC-01) |
| `Reply` | const | `out-of-scope` | `const Done = z.object({ kind: z.literal('done'), requestId: z.string(), result: ResultOf(Success, Failure) })` | `ResultOf` is two lines of your own: a variant on `ok` |
| `serialize` | const | `platform` | `JSON.stringify(reply)` |  |
| `serializeOrDefect` | const | `out-of-scope` | `try { return JSON.stringify(reply); } catch (cause) { return JSON.stringify({ kind: 'done', requestId, result: { ok: false, error: { name: 'Unencodable', message: String(cause) } } }); }` | A typed fallback instead of a defect that crosses the wire |
| `serializeLastReceived` | const | `out-of-scope` | nothing; resuming a stream after reconnect is the platform's job (Temporal history, SSE `Last-Event-ID`) |  |

## You already have this

A reply protocol with terminal and chunked forms, sequence numbers and acks. HTTP has had response bodies for a while.

**Already in the language or runtime** (`platform`, 2)

- `Reply.isReply` → `typeof x === 'object' && x !== null && 'kind' in x`
- `Reply.serialize` → `JSON.stringify(reply)`

**Covered by an open standard** (`standard`, 1)

- `Reply.Chunk` → `new ReadableStream<A>({ pull(c) { … } })` returned from the handler; consumed with `for await (const v of stream)`

**The concept is gone; write this instead** (`not-needed`, 1)

- `Reply.ReplyWithContext` → the reply object; the schema is imported where encoding happens

**Not ours to ship; write or use this instead** (`out-of-scope`, 9)

- `Reply.Reply` (type) → `type Reply<A, E> = { kind: 'done'; requestId: string; result: Result<A, E> } | { kind: 'chunk'; requestId: string; seq: number; values: A[] }`
- `Reply.Encoded` (type) → `z.input<typeof Reply>`
- `Reply.Encoded` → `const ReplyWire = z.discriminatedUnion('kind', [Done, Chunk])`
- `Reply.WithExitEncoded` (interface) → `{ kind: 'done', requestId, result: { ok: true, value } | { ok: false, error: { name, … } } }`
- `Reply.ChunkEncoded` (interface) → `{ kind: 'chunk', requestId, seq, values }`
- `Reply.WithExit` → `const r = await run(handle(msg), deps)`; send `r` as is
- `Reply.Reply` → `const Done = z.object({ kind: z.literal('done'), requestId: z.string(), result: ResultOf(Success, Failure) })`
- `Reply.serializeOrDefect` → `try { return JSON.stringify(reply); } catch (cause) { return JSON.stringify({ kind: 'done', requestId, result: { ok: false, error: { name: 'Unencodable', message: String(cause) } } }); }`
- `Reply.serializeLastReceived` → nothing; resuming a stream after reconnect is the platform's job (Temporal history, SSE `Last-Event-ID`)

## Use these instead

`Reply`: return values, the long way round.

- Nothing to install: `Response.json(result)`, `ReadableStream`, Server-Sent Events via `text/event-stream`
- [@orpc/server](https://www.npmjs.com/package/@orpc/server): typed RPC with streaming (async iterators / event streams). Fits because: terminal and chunked replies are `return` and `yield`; the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) is in G2.
- [bullmq](https://www.npmjs.com/package/bullmq): job return values, read with `job.waitUntilFinished`. Fits because: a persisted reply is the job's result.
- [devalue](https://www.npmjs.com/package/devalue): serialiser for values JSON cannot carry. Fits because: keeps `Date` and `Map` in replies without a schema per reply.

## Notes and gaps

- How an error class is rebuilt on the receiving side is Q-C11-09 (schema-backed `NamedError`). Until decided, the wire form is plain data with `name`.
- Stream error typing is Q-C08-10.

---
<!-- file: api/packages/effect/cluster/Runner.md -->

# packages/effect/cluster/Runner → better-effect

Upstream purpose: A cluster member that can host entities: its network address, the shard groups it serves and a relative weight used when shards are distributed. A schema-backed class with JSON encode and decode.

Module disposition: out-of-scope → a worker process registered with the platform (Temporal worker on a task queue, BullMQ worker, a pod behind a Service)

Package fate: see package summary (`cluster/index`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Runner` | class | `out-of-scope` | `const worker = new Worker('billing', async (job) => unwrap(await run(handle(job.data), deps)), { connection, concurrency: 8 })` | Groups are queue names; weight is `concurrency` or the replica count |
| `make` | const | `out-of-scope` | the same constructor call; hand-built registry: `{ host, port, groups: ['billing'], weight: 1 }` | Object literal |

## You already have this

A record of who is in the cluster. The orchestrator keeps one, and it is the one that is right.

**Not ours to ship; write or use this instead** (`out-of-scope`, 2)

- `Runner.Runner` → `const worker = new Worker('billing', async (job) => unwrap(await run(handle(job.data), deps)), { connection, concurrency: 8 })`
- `Runner.make` → the same constructor call; hand-built registry: `{ host, port, groups: ['billing'], weight: 1 }`

## Use these instead

Membership is a service the platform runs so that you don't keep a list.

- [bullmq](https://www.npmjs.com/package/bullmq): workers that join a queue by name. Fits because: start more processes to scale; no registry to maintain.
- [@temporalio/worker](https://www.npmjs.com/package/@temporalio/worker): workers polling a task queue. Fits because: versioned deployments and graceful drain are built in.
- [@kubernetes/client-node](https://www.npmjs.com/package/@kubernetes/client-node): list endpoints or pods when you must see the members. Fits because: reads the registry that already exists.

## Notes and gaps

- Weighted shard assignment (`HashRing`, C09) is out of scope for the same reason.

---
<!-- file: api/packages/effect/cluster/RunnerAddress.md -->

# packages/effect/cluster/RunnerAddress → better-effect

Upstream purpose: Host and port of a runner, as a schema-backed class with equality, hashing and a string form.

Module disposition: platform → `URL`, or a `{ host, port }` object literal

Package fate: see package summary (`cluster/index`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RunnerAddress` | class | `platform` | `new URL('http://10.0.0.7:34431')`; or `type Address = { readonly host: string; readonly port: number }` | `url.host` is the map key; `URL.canParse(s)` validates |
| `make` | const | `platform` | `const address = { host: '10.0.0.7', port: 34431 }`; string form `` `${host}:${port}` `` | Object literal |

## You already have this

Host and port, with a class around them. `URL` has been standard since before this needed a schema.

**Already in the language or runtime** (`platform`, 2)

- `RunnerAddress.RunnerAddress` → `new URL('http://10.0.0.7:34431')`; or `type Address = { readonly host: string; readonly port: number }`
- `RunnerAddress.make` → `const address = { host: '10.0.0.7', port: 34431 }`; string form `` `${host}:${port}` ``

## Use these instead

Nothing to install for a host and a port.

- Nothing to install: `URL`, `URL.canParse`
- [valibot](https://www.npmjs.com/package/valibot): validator, if the address arrives as configuration. Fits because: `z.url()` in the `@better-effect/config` schema.

## Notes and gaps

- Peer addresses are normally discovered (DNS, Kubernetes Service), not constructed by application code.

---
<!-- file: api/packages/effect/cluster/RunnerHealth.md -->

# packages/effect/cluster/RunnerHealth → better-effect

Upstream purpose: Decides whether a runner is alive before its shards are taken away: a service with one check, a no-op that always says healthy, a ping implementation with timeout and retries, and a Kubernetes implementation that looks at pod readiness.

Module disposition: out-of-scope → the orchestrator's health checks (Kubernetes probes, platform heartbeats); a hand-written check is `timeout` + `retry`

Package fate: see package summary (`cluster/index`)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RunnerHealth` | class | `out-of-scope` | `type Health = { isAlive(target: URL): Op<boolean, never, {}> }` in `deps` if your code really asks | Normally you answer health checks (`app.get('/healthz', (c) => c.text('ok'))`), you don't perform them |
| `layerNoop` | const | `not-needed` | `const health: Health = { isAlive: () => op()(async () => true) }` | A fake object (CC-03) |
| `makePing` | const | `out-of-scope` | `const ping = (u: URL) => retry(timeout(airlock({ classify: () => new Down() })((signal) => fetch(new URL('/healthz', u), { signal })), 10_000), { times: 5, delay: 500 })`; alive is `(await run(ping(u), {})).kind === 'ok'` | `@better-effect/core` `timeout` and `@better-effect/schedule` `retry`; bounded (CC-06). Bare timeout error type: Q-C08-01 |
| `layerPing` | const | `not-needed` | `wire({ health: () => ({ isAlive: … }) })` | No layers (CC-08) |
| `makeK8s` | const | `out-of-scope` | `const pods = await use(getPods); const alive = pods.items.some((p) => p.status?.podIP === host && isReady(p))` | `getPods` is the memoised list from `cluster/K8sHttpClient`. Simpler: a `readinessProbe` in the pod spec |
| `layerK8s` | const | `not-needed` | the same function placed in `wire({...})` |  |

## You already have this

Health checking for cluster members, in three implementations. The kubelet has been doing this since 2014 and does not need a layer.

**The concept is gone; write this instead** (`not-needed`, 3)

- `RunnerHealth.layerNoop` → `const health: Health = { isAlive: () => op()(async () => true) }`
- `RunnerHealth.layerPing` → `wire({ health: () => ({ isAlive: … }) })`
- `RunnerHealth.layerK8s` → the same function placed in `wire({...})`

**Not ours to ship; write or use this instead** (`out-of-scope`, 3)

- `RunnerHealth.RunnerHealth` → `type Health = { isAlive(target: URL): Op<boolean, never, {}> }` in `deps` if your code really asks
- `RunnerHealth.makePing` → `const ping = (u: URL) => retry(timeout(airlock({ classify: () => new Down() })((signal) => fetch(new URL('/healthz', u), { signal })), 10_000), { times: 5, delay: 500 })`; alive is `(await run(ping(u), {})).kind === 'ok'`
- `RunnerHealth.makeK8s` → `const pods = await use(getPods); const alive = pods.items.some((p) => p.status?.podIP === host && isReady(p))`

## Use these instead

`RunnerHealth`: a liveness probe, reinvented at the application level.

- Nothing to install: `fetch` with `AbortSignal.timeout(ms)`; Kubernetes `livenessProbe`/`readinessProbe`
- [@kubernetes/client-node](https://www.npmjs.com/package/@kubernetes/client-node): read pod readiness from the API server. Fits because: the source of truth, one typed call.
- [hono](https://www.npmjs.com/package/hono): serve `/healthz` from the same fetch handler. Fits because: three lines; works on every runtime.
- [@temporalio/worker](https://www.npmjs.com/package/@temporalio/worker): workers heartbeat to the service. Fits because: liveness is tracked for you, including activity heartbeats.

## Notes and gaps

- A check that decides to take work away from a peer needs a consistent view (leases with fencing). That is why it belongs to the platform that owns the leases.

---
<!-- file: api/packages/effect/cluster/RunnerServer.md -->

# packages/effect/cluster/RunnerServer → better-effect

Upstream purpose: The server side of runner-to-runner RPC: handlers that pass incoming pings, sends and notifications to the local sharding service, a layer that starts the RPC server and registers the runner, a variant bundling the client side, and a client-only variant.

Module disposition: out-of-scope → the worker process entry point of the platform (`worker.run()`, `new Worker(…)`, the Workers module export)

Package fate: see package summary (`cluster/index`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerHandlers` | const | `out-of-scope` | `new Worker('main', async (job) => unwrap(await run(handle(job.data), deps)), { connection })` | The one handler you write: take the message, run the op |
| `layer` | const | `out-of-scope` | `runMain(op()(async ({ signal }) => { const worker = new Worker(…); signal.addEventListener('abort', () => void worker.close()); await once(worker, 'closed'); }))` | `runMain` from the process-main recipe (`airlocks/main.ts`) turns SIGTERM into abort; `worker.close()` drains |
| `layerWithClients` | const | `not-needed` | `wire({ queue: () => new Queue('main', { connection }), worker: ({ queue }: { queue: Queue }) => startWorker(queue) })` | Two entries in the composition root |
| `layerClientOnly` | const | `not-needed` | `wire({ queue: () => new Queue('main', { connection }) })` | Leave the worker out |

## You already have this

Starts a server so cluster nodes can ping each other. Your worker library has an `on('ready')` for that feeling.

**The concept is gone; write this instead** (`not-needed`, 2)

- `RunnerServer.layerWithClients` → `wire({ queue: () => new Queue('main', { connection }), worker: ({ queue }: { queue: Queue }) => startWorker(queue) })`
- `RunnerServer.layerClientOnly` → `wire({ queue: () => new Queue('main', { connection }) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 2)

- `RunnerServer.layerHandlers` → `new Worker('main', async (job) => unwrap(await run(handle(job.data), deps)), { connection })`
- `RunnerServer.layer` → `runMain(op()(async ({ signal }) => { const worker = new Worker(…); signal.addEventListener('abort', () => void worker.close()); await once(worker, 'closed'); }))`

## Use these instead

`RunnerServer`: the listening half of plumbing you are not laying.

- [bullmq](https://www.npmjs.com/package/bullmq): `Worker` with graceful `close()`. Fits because: drain on SIGTERM is one call from the abort handler.
- [@temporalio/worker](https://www.npmjs.com/package/@temporalio/worker): `Worker.create` and `worker.run()`. Fits because: shutdown waits for in-flight activities, matching scope semantics.
- [@restatedev/restate-sdk](https://www.npmjs.com/package/@restatedev/restate-sdk): serves durable handlers over HTTP. Fits because: the server is a fetch handler; the runtime in front of it does the routing.

## Notes and gaps

- Graceful shutdown order (stop taking work, finish in-flight work, dispose deps) is LIFO disposal of `wire` (CC-05).

---
<!-- file: api/packages/effect/cluster/RunnerStorage.md -->

# packages/effect/cluster/RunnerStorage → better-effect

Upstream purpose: The persistence contract for cluster membership and shard ownership: register and unregister runners, record health, list runners, and acquire, refresh and release shard locks. Includes a recipe from a string-encoded driver and an in-memory implementation.

Module disposition: out-of-scope → the platform's coordination store (Temporal service, Redis behind BullMQ, the Durable Objects control plane, Kubernetes leases)

Package fate: see package summary (`cluster/index`)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RunnerStorage` | class | `out-of-scope` | nothing in app code. One leader for one job: a Kubernetes `Lease` (`coordination.k8s.io/v1`) or `select pg_try_advisory_lock($1)` | Membership plus lock leases is a consensus problem; use a store built for it |
| `Encoded` | interface | `out-of-scope` | nothing; no driver to write |  |
| `makeEncoded` | const | `out-of-scope` | Nothing to construct: runner storage belongs to the durable platform (Temporal service, BullMQ's Redis, the Durable Objects control plane); you call its client, e.g. `new Queue('jobs', { connection })` | R-B: concrete replacement added (thin target). |
| `makeMemory` | const | `out-of-scope` | in tests, a fake of your own port: `const locks = new Set<string>(); const lock = { tryAcquire: (k: string) => !locks.has(k) && !!locks.add(k) }` | Fakes are plain objects |
| `layerMemory` | const | `not-needed` | `await run(job, { ...fakeDeps, lock })` | No layers (CC-08) |

## You already have this

Distributed locking as a five-method interface. Implementing it correctly is left as an exercise, usually a postmortem.

**The concept is gone; write this instead** (`not-needed`, 1)

- `RunnerStorage.layerMemory` → `await run(job, { ...fakeDeps, lock })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 4)

- `RunnerStorage.RunnerStorage` → nothing in app code. One leader for one job: a Kubernetes `Lease` (`coordination.k8s.io/v1`) or `select pg_try_advisory_lock($1)`
- `RunnerStorage.Encoded` (interface) → nothing; no driver to write
- `RunnerStorage.makeEncoded` → Nothing to construct: runner storage belongs to the durable platform (Temporal service, BullMQ's Redis, the Durable Objects control plane); you call its client, e.g. `new Queue('jobs', { connection })`
- `RunnerStorage.makeMemory` → in tests, a fake of your own port: `const locks = new Set<string>(); const lock = { tryAcquire: (k: string) => !locks.has(k) && !!locks.add(k) }`

## Use these instead

`RunnerStorage`: bring your own consensus. Or borrow one that has been tested by other people's outages.

- Nothing to install: Postgres advisory locks (`pg_try_advisory_lock`) if Postgres is already there
- [@kubernetes/client-node](https://www.npmjs.com/package/@kubernetes/client-node): Kubernetes `Lease` objects through `CoordinationV1Api`. Fits because: leader election backed by etcd, with typed calls.
- [pg-boss](https://www.npmjs.com/package/pg-boss): Postgres queue with singleton and exclusive-queue policies. Fits because: "only one runs" as a queue option, not a lock you manage.
- [@temporalio/client](https://www.npmjs.com/package/@temporalio/client): one workflow per `workflowId`, enforced by the service. Fits because: uniqueness is a property of the id; no lock table.

## Notes and gaps

- In one process, mutual exclusion is `semaphore(1)` from `@better-effect/sync`; partitioned by key: N-C10-01.
- `SqlRunnerStorage` is in the next batch (C16).

---
<!-- file: api/packages/effect/cluster/Runners.md -->

# packages/effect/cluster/Runners → better-effect

Upstream purpose: The service runners use to talk to each other: ping a runner, send a message and wait for its replies, notify a runner that a persisted message is waiting, and react when a runner disappears. Local delivery is short-circuited. Includes the RPC group for runner-to-runner calls, an RPC-backed implementation that keeps one client per address, and a no-op.

Module disposition: out-of-scope → the platform's routing; in app code, one client object in `deps`

Package fate: see package summary (`cluster/index`)

## Exports (10)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Runners` | class | `out-of-scope` | `deps: { counter: (id: string) => DurableObjectStub<Counter> }` or `deps: { queue: Queue }` | User code addresses an instance or a queue; which machine answers is not visible |
| `make` | const | `out-of-scope` | nothing to build; the stub or queue client is the routed sender |  |
| `makeNoop` | const | `not-needed` | `const queue = { add: async () => { throw new Error('no cluster in this process'); } }` as a test fake | A fake that refuses |
| `layerNoop` | const | `not-needed` | pass that fake in `deps` | No layers (CC-08) |
| `Rpcs` | class | `out-of-scope` | the platform's internal protocol; hand-built: three routes `POST /ping`, `POST /send`, `POST /notify` on a Hono app |  |
| `RpcClient` | interface | `not-needed` | `hc<typeof app>(peerUrl)` (Hono typed client) | Inferred from the routes |
| `makeRpcClient` | const | `out-of-scope` | `const peer = hc<typeof app>(`http://${host}:${port}`)` |  |
| `makeRpc` | const | `out-of-scope` | `const peers = keyed((addr: string) => hc<typeof app>(`http://${addr}`), { idleTtl: 60_000 })` | One client per address with idle eviction: `@better-effect/wire` `keyed` (N-C09-04) |
| `layerRpc` | const | `not-needed` | `wire({ peers: () => keyed(…) })` |  |
| `RpcClientProtocol` | class | `not-needed` | the `fetch` function you pass to the client: `hc(url, { fetch })` | Transport choice is an argument |

## You already have this

A service for messaging the other machines in your cluster, with a fast path for when the other machine is you.

**The concept is gone; write this instead** (`not-needed`, 5)

- `Runners.makeNoop` → `const queue = { add: async () => { throw new Error('no cluster in this process'); } }` as a test fake
- `Runners.layerNoop` → pass that fake in `deps`
- `Runners.RpcClient` (interface) → `hc<typeof app>(peerUrl)` (Hono typed client)
- `Runners.layerRpc` → `wire({ peers: () => keyed(…) })`
- `Runners.RpcClientProtocol` → the `fetch` function you pass to the client: `hc(url, { fetch })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 5)

- `Runners.Runners` → `deps: { counter: (id: string) => DurableObjectStub<Counter> }` or `deps: { queue: Queue }`
- `Runners.make` → nothing to build; the stub or queue client is the routed sender
- `Runners.Rpcs` → the platform's internal protocol; hand-built: three routes `POST /ping`, `POST /send`, `POST /notify` on a Hono app
- `Runners.makeRpcClient` → `const peer = hc<typeof app>(`http://${host}:${port}`)`
- `Runners.makeRpc` → `const peers = keyed((addr: string) => hc<typeof app>(`http://${addr}`), { idleTtl: 60_000 })`

## Use these instead

`Runners`: service-to-service messaging inside a runtime. Outside it, this is called a client.

- Nothing to install: `fetch`
- [hono](https://www.npmjs.com/package/hono): router with an inferred typed client (`hc`). Fits because: enough for three internal routes; Web-standard.
- [@connectrpc/connect](https://www.npmjs.com/package/@connectrpc/connect): schema-first RPC between services. Fits because: deadlines and cancellation map onto `AbortSignal`.
- [@nats-io/transport-node](https://www.npmjs.com/package/@nats-io/transport-node): messaging with request-reply and queue groups. Fits because: when processes really must message each other: subjects route, no shard table.

## Notes and gaps

- `keyed` typed failures at capacity: N-C10-03; TTL question Q-C11-05.
- "Notify that a persisted message is waiting" is how a queue's blocking fetch works internally (Redis `BZPOPMIN`, Postgres `LISTEN/NOTIFY`).

---
<!-- file: api/packages/effect/cluster/ShardId.md -->

# packages/effect/cluster/ShardId → better-effect

Upstream purpose: Identifier of a shard: a group name and a number, interned so equal ids are the same object, with a schema, a guard and conversion to and from the `group:id` string.

Module disposition: out-of-scope → nothing in app code (no shards); if you partition by hand, a number or a `` `${group}:${n}` `` string

Package fate: see package summary (`cluster/index`)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ShardId` | interface | `out-of-scope` | `type ShardId = `${string}:${number}`` | A template literal type; strings compare with `===`, so no interning |
| `isShardId` | const | `platform` | `/^[^:]+:\d+$/.test(s)` |  |
| `ShardId` | const | `standard` | `const ShardId = z.string().check(z.regex(/^[^:]+:\d+$/))` | Any Standard Schema validator; shown with valibot |
| `make` | const | `platform` | `` const shard = `${group}:${n}` as const `` |  |
| `toString` | const | `platform` | `` `${group}:${id}` `` | It is already the string |
| `fromStringEncoded` | function | `platform` | `const i = s.lastIndexOf(':'); const parts = { group: s.slice(0, i), id: Number(s.slice(i + 1)) }` |  |
| `fromString` | function | `platform` | the string itself | No object form to rebuild |

## You already have this

A cached, hashed, schema-backed pair of a string and a number. Also expressible as a string.

**Already in the language or runtime** (`platform`, 5)

- `ShardId.isShardId` → `/^[^:]+:\d+$/.test(s)`
- `ShardId.make` → `` const shard = `${group}:${n}` as const ``
- `ShardId.toString` → `` `${group}:${id}` ``
- `ShardId.fromStringEncoded` → `const i = s.lastIndexOf(':'); const parts = { group: s.slice(0, i), id: Number(s.slice(i + 1)) }`
- `ShardId.fromString` → the string itself

**Covered by an open standard** (`standard`, 1)

- `ShardId.ShardId` → `const ShardId = z.string().check(z.regex(/^[^:]+:\d+$/))`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `ShardId.ShardId` (interface) → `type ShardId = `${string}:${number}``

## Use these instead

Shard ids matter to whoever assigns shards. That is not you any more.

- Nothing to install: template literals and `String.prototype.lastIndexOf`
- [bullmq](https://www.npmjs.com/package/bullmq): queues instead of shards. Fits because: partitioning work is naming a queue; one queue per tenant or workload.
- [@nats-io/transport-node](https://www.npmjs.com/package/@nats-io/transport-node): subjects and queue groups partition work without a shard table. Fits because: plain async iterators over messages.

## Notes and gaps

- Picking a partition for a key by hand: `hash(key) % partitions`, with `HashRing` (C09) pointing at consistent-hashing libraries when partitions change.

---
<!-- file: api/packages/effect/cluster/index.md -->

# packages/effect/cluster/index → better-effect

Upstream purpose: Entry point of `effect/cluster` (before v4 the separate `@effect/cluster` package): re-exports forty modules as namespaces. Together they are a virtual-actor cluster: entities addressed by type and id, placed on runners by shard, with persisted mailboxes, singletons, cron, a workflow engine backend, HTTP/WebSocket/socket transports, SQL storage and Kubernetes helpers.

Module disposition: out-of-scope → a durable platform chosen by the application (Durable Objects, Restate, Temporal, Dapr actors) or a durable queue (BullMQ, pg-boss); handlers and activities run `Op`s with `unwrap(await run(op, deps))` (DL-05)

Package fate: out of scope. `effect/cluster` (formerly `@effect/cluster`) has no `@better-effect/*` counterpart: no cluster runtime, shard manager, mailbox store or inter-node transport is shipped (DL-05, G2 §3.1 "a library, not a platform"). The reusable pieces map to existing packages: `@better-effect/wire` `lazy`/`keyed`, `@better-effect/sync` `channel`/`semaphore`, `@better-effect/schedule` `retry`, `@better-effect/cache` `memo`, `@better-effect/opentelemetry`. Whether the Workers recipe (`airlocks/workers.ts`) gains a Durable Object helper is open (Q-C15-01)

## Exports (40)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ClusterCron` | re-export | `out-of-scope` | `await queue.upsertJobScheduler('report', { pattern: '0 3 * * *' }, { name: 'report' })` (BullMQ) or a Temporal schedule; see `cluster/ClusterCron` | The scheduler of the platform you already run |
| `ClusterError` | re-export | `out-of-scope` | `class Unavailable extends NamedError('Unavailable')<{ target: string; cause: unknown }> {}` mapped at the port; see `cluster/ClusterError` | App-defined tagged errors over the client's failures |
| `ClusterMetrics` | re-export | `standard` | `meter.createObservableGauge('app.inbox.size').addCallback((r) => r.observe(inbox.size))`; see `cluster/ClusterMetrics` | OpenTelemetry Metrics API (CC-07) |
| `ClusterSchema` | re-export | `not-needed` | options at the call site: `queue.add(…)` to persist, `shield(op)` to finish despite abort, `db.transaction(…)`; see `cluster/ClusterSchema` | No annotations read by a runtime |
| `ClusterWorkflowEngine` | re-export | `out-of-scope` | `await (await Worker.create({ taskQueue, workflowsPath, activities })).run()` (Temporal); see `cluster/ClusterWorkflowEngine` | Durable execution is a product (DL-05) |
| `DeliverAt` | re-export | `not-needed` | `queue.add('remind', data, { delay: at.getTime() - now() })`; see `cluster/DeliverAt` | A delay option |
| `Entity` | re-export | `out-of-scope` | `export class Counter extends DurableObject<Env> { async add(n: number) { return unwrap(await run(add(n), depsFor(this.ctx, this.env))); } }`; see `cluster/Entity` | Q-C15-01 is recorded on `Entity.make` |
| `EntityAddress` | re-export | `out-of-scope` | `env.COUNTER.idFromName(id)`, or `{ type: 'Counter', id }`; see `cluster/EntityAddress` |  |
| `EntityId` | re-export | `standard` | `type EntityId = string & { readonly __brand: 'EntityId' }`; see `cluster/EntityId` | Standard Schema brand or a hand-written one |
| `EntityProxy` | re-export | `out-of-scope` | `app.post('/counter/:id/add', async (c) => c.json(await stubFor(c.env, c.req.param('id')).add(await c.req.json())))`; see `cluster/EntityProxy` | Write the gateway routes you want exposed |
| `EntityProxyServer` | re-export | `out-of-scope` | the same route handlers; see `cluster/EntityProxyServer` |  |
| `EntityResource` | re-export | `package` | `const browser = lazy(() => launchBrowser(), { idleTtl: 60_000 }); await using lease = await browser.lease()`; see `cluster/EntityResource` | `@better-effect/wire` `lazy` (N-C09-05, N-C10-04) |
| `EntityType` | re-export | `standard` | `type EntityType = 'Counter' \| 'Cart'`; see `cluster/EntityType` | A literal union |
| `Envelope` | re-export | `out-of-scope` | `Job<Payload>` from the queue, with `{ jobId }` as the idempotency key; see `cluster/Envelope` | The platform owns the wire format |
| `HttpRunner` | re-export | `out-of-scope` | `export default { fetch: app.fetch }` plus a platform client; see `cluster/HttpRunner` | No node-to-node transport of ours |
| `K8sHttpClient` | re-export | `out-of-scope` | `const kc = new KubeConfig(); kc.loadFromCluster(); const core = kc.makeApiClient(CoreV1Api)`; see `cluster/K8sHttpClient` | Official Kubernetes client |
| `K8sTypes` | re-export | `out-of-scope` | `import type { V1Pod } from '@kubernetes/client-node'`; see `cluster/K8sTypes` | 119 vendored types, rule-covered |
| `MachineId` | re-export | `standard` | `Number(process.env.MACHINE_ID)` checked by the `@better-effect/config` schema, or `crypto.randomUUID()` and no machine id; see `cluster/MachineId` |  |
| `Message` | re-export | `out-of-scope` | `job.data` decoded with `decode(Payload)(job.data)`; see `cluster/Message` |  |
| `MessageRetention` | re-export | `out-of-scope` | `{ removeOnComplete: { age: 86_400 } }` (BullMQ); see `cluster/MessageRetention` | A retention setting |
| `MessageStorage` | re-export | `out-of-scope` | a small `Outbox` port over `queue.add`; see `cluster/MessageStorage` | Durable queue |
| `Reply` | re-export | `out-of-scope` | the return value: `const r = await run(handle(msg), deps)`; streams are `ReadableStream`; see `cluster/Reply` |  |
| `Runner` | re-export | `out-of-scope` | `new Worker('billing', async (job) => unwrap(await run(handle(job.data), deps)), { connection })`; see `cluster/Runner` | A worker process |
| `RunnerAddress` | re-export | `platform` | `new URL('http://10.0.0.7:34431')`; see `cluster/RunnerAddress` |  |
| `RunnerHealth` | re-export | `out-of-scope` | a `readinessProbe`, or `retry(timeout(ping(url), 10_000), { times: 5, delay: 500 })`; see `cluster/RunnerHealth` |  |
| `Runners` | re-export | `out-of-scope` | `deps: { queue: Queue }` or a Durable Object stub; see `cluster/Runners` |  |
| `RunnerServer` | re-export | `out-of-scope` | the worker entry point under `runMain`; see `cluster/RunnerServer` |  |
| `RunnerStorage` | re-export | `out-of-scope` | the platform's coordination store; one leader: `select pg_try_advisory_lock($1)`; see `cluster/RunnerStorage` |  |
| `ShardId` | re-export | `out-of-scope` | no shards in app code; by hand `` `${group}:${n}` ``; see `cluster/ShardId` |  |
| `Sharding` | re-export | `out-of-scope` | the client of the platform: `env.COUNTER.get(env.COUNTER.idFromName(id))`, `client.workflow.start(…)`, `queue.add(…)` | Shard assignment and routing are what the platform is for. Rows in batch C16 |
| `ShardingConfig` | re-export | `out-of-scope` | the platform's own settings (wrangler bindings, Temporal worker options, BullMQ worker options), read through `config(schema, source)` where they are yours | Rows in batch C16 |
| `ShardingRegistrationEvent` | re-export | `platform` | `type Registered = { kind: 'entity'; type: string } \| { kind: 'singleton'; name: string }` and a `switch (e.kind)`; platform workers emit their own (`worker.on('ready', …)`) | A discriminated union. Aligned with batch C16, which has the rows |
| `SingleRunner` | re-export | `out-of-scope` | one process: call the op directly, or `keyed(…)` for one instance per id (N-C09-04); durable on one machine: a SQLite- or Postgres-backed queue | Rows in batch C16 |
| `Singleton` | re-export | `out-of-scope` | a Temporal workflow with a fixed `workflowId`, a Durable Object with a fixed name (`idFromName('singleton')`), or a Kubernetes `Lease` | Exactly-one-across-machines needs the coordination store. Rows in batch C16 |
| `SingletonAddress` | re-export | `platform` | the fixed name as a string key: `'report-singleton'` | Aligned with batch C16, which has the rows |
| `Snowflake` | re-export | `platform` | `crypto.randomUUID()`; time-ordered: UUID v7 (`v7()` from `uuid`) | Unique without a machine id. Rows in batch C16 |
| `SocketRunner` | re-export | `out-of-scope` | nothing; the platform's transport (`node:net` if you truly write one) | Rows in batch C16 |
| `SqlMessageStorage` | re-export | `out-of-scope` | `await boss.send('send', data, { singletonKey })` (pg-boss on your Postgres) | A SQL-backed queue as a library. Rows in batch C16 |
| `SqlRunnerStorage` | re-export | `out-of-scope` | `select pg_try_advisory_lock($1)`, or pg-boss queue policies | Rows in batch C16 |
| `TestRunner` | re-export | `package` | `await run(handle(msg), fakeDeps({ entities: fakeEntities() }))` with a hand-written in-memory port (`@better-effect/test`); the platform's local runtime for wiring (miniflare, `TestWorkflowEnvironment`) | `@better-effect/test` `fakeDeps`. Aligned with batch C16, which has the rows |

## You already have this

Forty modules to give a class an address and a mailbox on more than one machine. The platforms below do that part as their day job.

**Already in the language or runtime** (`platform`, 4)

- `index.RunnerAddress` → `new URL('http://10.0.0.7:34431')`; see `cluster/RunnerAddress`
- `index.ShardingRegistrationEvent` → `type Registered = { kind: 'entity'; type: string } | { kind: 'singleton'; name: string }` and a `switch (e.kind)`; platform workers emit their own (`worker.on('ready', …)`)
- `index.SingletonAddress` → the fixed name as a string key: `'report-singleton'`
- `index.Snowflake` → `crypto.randomUUID()`; time-ordered: UUID v7 (`v7()` from `uuid`)

**Covered by an open standard** (`standard`, 4)

- `index.ClusterMetrics` → `meter.createObservableGauge('app.inbox.size').addCallback((r) => r.observe(inbox.size))`; see `cluster/ClusterMetrics`
- `index.EntityId` → `type EntityId = string & { readonly __brand: 'EntityId' }`; see `cluster/EntityId`
- `index.EntityType` → `type EntityType = 'Counter' | 'Cart'`; see `cluster/EntityType`
- `index.MachineId` → `Number(process.env.MACHINE_ID)` checked by the `@better-effect/config` schema, or `crypto.randomUUID()` and no machine id; see `cluster/MachineId`

**The concept is gone; write this instead** (`not-needed`, 2)

- `index.ClusterSchema` → options at the call site: `queue.add(…)` to persist, `shield(op)` to finish despite abort, `db.transaction(…)`; see `cluster/ClusterSchema`
- `index.DeliverAt` → `queue.add('remind', data, { delay: at.getTime() - now() })`; see `cluster/DeliverAt`

**Not ours to ship; write or use this instead** (`out-of-scope`, 28)

- `index.ClusterCron` → `await queue.upsertJobScheduler('report', { pattern: '0 3 * * *' }, { name: 'report' })` (BullMQ) or a Temporal schedule; see `cluster/ClusterCron`
- `index.ClusterError` → `class Unavailable extends NamedError('Unavailable')<{ target: string; cause: unknown }> {}` mapped at the port; see `cluster/ClusterError`
- `index.ClusterWorkflowEngine` → `await (await Worker.create({ taskQueue, workflowsPath, activities })).run()` (Temporal); see `cluster/ClusterWorkflowEngine`
- `index.Entity` → `export class Counter extends DurableObject<Env> { async add(n: number) { return unwrap(await run(add(n), depsFor(this.ctx, this.env))); } }`; see `cluster/Entity`
- `index.EntityAddress` → `env.COUNTER.idFromName(id)`, or `{ type: 'Counter', id }`; see `cluster/EntityAddress`
- `index.EntityProxy` → `app.post('/counter/:id/add', async (c) => c.json(await stubFor(c.env, c.req.param('id')).add(await c.req.json())))`; see `cluster/EntityProxy`
- `index.EntityProxyServer` → the same route handlers; see `cluster/EntityProxyServer`
- `index.Envelope` → `Job<Payload>` from the queue, with `{ jobId }` as the idempotency key; see `cluster/Envelope`
- `index.HttpRunner` → `export default { fetch: app.fetch }` plus a platform client; see `cluster/HttpRunner`
- `index.K8sHttpClient` → `const kc = new KubeConfig(); kc.loadFromCluster(); const core = kc.makeApiClient(CoreV1Api)`; see `cluster/K8sHttpClient`
- `index.K8sTypes` → `import type { V1Pod } from '@kubernetes/client-node'`; see `cluster/K8sTypes`
- `index.Message` → `job.data` decoded with `decode(Payload)(job.data)`; see `cluster/Message`
- `index.MessageRetention` → `{ removeOnComplete: { age: 86_400 } }` (BullMQ); see `cluster/MessageRetention`
- `index.MessageStorage` → a small `Outbox` port over `queue.add`; see `cluster/MessageStorage`
- `index.Reply` → the return value: `const r = await run(handle(msg), deps)`; streams are `ReadableStream`; see `cluster/Reply`
- `index.Runner` → `new Worker('billing', async (job) => unwrap(await run(handle(job.data), deps)), { connection })`; see `cluster/Runner`
- `index.RunnerHealth` → a `readinessProbe`, or `retry(timeout(ping(url), 10_000), { times: 5, delay: 500 })`; see `cluster/RunnerHealth`
- `index.Runners` → `deps: { queue: Queue }` or a Durable Object stub; see `cluster/Runners`
- `index.RunnerServer` → the worker entry point under `runMain`; see `cluster/RunnerServer`
- `index.RunnerStorage` → the platform's coordination store; one leader: `select pg_try_advisory_lock($1)`; see `cluster/RunnerStorage`
- `index.ShardId` → no shards in app code; by hand `` `${group}:${n}` ``; see `cluster/ShardId`
- `index.Sharding` → the client of the platform: `env.COUNTER.get(env.COUNTER.idFromName(id))`, `client.workflow.start(…)`, `queue.add(…)`
- `index.ShardingConfig` → the platform's own settings (wrangler bindings, Temporal worker options, BullMQ worker options), read through `config(schema, source)` where they are yours
- `index.SingleRunner` → one process: call the op directly, or `keyed(…)` for one instance per id (N-C09-04); durable on one machine: a SQLite- or Postgres-backed queue
- `index.Singleton` → a Temporal workflow with a fixed `workflowId`, a Durable Object with a fixed name (`idFromName('singleton')`), or a Kubernetes `Lease`
- `index.SocketRunner` → nothing; the platform's transport (`node:net` if you truly write one)
- `index.SqlMessageStorage` → `await boss.send('send', data, { singletonKey })` (pg-boss on your Postgres)
- `index.SqlRunnerStorage` → `select pg_try_advisory_lock($1)`, or pg-boss queue policies

**Provided by better-effect** (2)

- `index.EntityResource` → `const browser = lazy(() => launchBrowser(), { idleTtl: 60_000 }); await using lease = await browser.lease()`; see `cluster/EntityResource` (`package`)
- `index.TestRunner` → `await run(handle(msg), fakeDeps({ entities: fakeEntities() }))` with a hand-written in-memory port (`@better-effect/test`); the platform's local runtime for wiring (miniflare, `TestWorkflowEnvironment`) (`package`)

## Use these instead

`effect/cluster`: a distributed actor system, included with your standard library like a submarine with a pocket knife.

- Nothing to install: on Cloudflare Workers, Durable Objects with alarms are part of the runtime (the Workers recipe (`airlocks/workers.ts`) target, C-02)
- [@restatedev/restate-sdk](https://www.npmjs.com/package/@restatedev/restate-sdk): durable handlers, virtual objects (keyed single-writer state) and workflows. Fits because: handlers are plain async functions on Node, Bun, Deno, Lambda and Workers; an `Op` runs inside them unchanged.
- [@temporalio/client](https://www.npmjs.com/package/@temporalio/client): durable execution: workflows, schedules, signals, exactly-one per workflow id. Fits because: activities are async functions with cancellation; no lock-in to our types (QG-04).
- [bullmq](https://www.npmjs.com/package/bullmq): Redis-backed durable queue: delay, dedupe, retries, cron schedulers. Fits because: when the need is a persisted mailbox, not actors; workers are plain async callbacks.

## Notes and gaps

- **Package fate: out of scope.** G1 parity row "HTTP, RPC, SQL, CLI, Cluster, Workflow, AI → out of core, thin recipes" and DL-05. For cluster there is nothing to adapt between: the platform calls an async function and that function runs an `Op`.
- **Open, Q-C15-01** (row `cluster/Entity#make`): should the Workers recipe (`airlocks/workers.ts`) include a Durable Object helper (deps from `ctx`/`env`, `alarm()` running an `Op`, abort on eviction)?
- This batch covers 29 of the 40 modules plus this index. `Sharding`, `ShardingConfig`, `ShardingRegistrationEvent`, `SingleRunner`, `Singleton`, `SingletonAddress`, `Snowflake`, `SocketRunner`, `SqlMessageStorage`, `SqlRunnerStorage` and `TestRunner` have their export rows in batch C16; the index rows above give the namespace-level answer and should be reconciled with C16.
- No namespace barrel in better-effect (C-06, per-function entry points), so there is no index to import even for the parts that do map.
- Doc page: a `platform-note`-style section "Cluster, actors and durable messaging: use a platform" under "Coordination primitives", showing an upstream entity next to a Durable Object class and a BullMQ worker that run the same `Op`.
