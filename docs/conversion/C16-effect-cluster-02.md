# Conversion bundle C16-effect-cluster-02 (C16-effect-cluster-02 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/cluster/Sharding.md -->

# packages/effect/cluster/Sharding → better-effect

Upstream purpose: The heart of upstream's cluster: one service that registers entity types and singletons on this node, works out which shard and node own an entity id, delivers messages to local mailboxes or forwards them to the owning node, polls durable storage for unprocessed messages, hands out ids and builds typed clients for entities.

Module disposition: out-of-scope → no `@better-effect/*` cluster; an app-owned `Entities` port in `deps` over a durable-execution or actor platform (Durable Objects, Restate, Temporal, Dapr)

Package fate: see package summary (`cluster/index`, batch C15). This batch treats `effect/cluster` as out of scope (DL-05; G2 lists no cluster recipe)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Sharding` | class | `out-of-scope` | Addressing by key is the platform's job: `const stub = env.CART.get(env.CART.idFromName(cartId)); await stub.addItem(item)` (Durable Objects), or an app port `type Entities = { cart(id: string): { addItem(i: Item): Op<void, CartFailure, {}> } }` used as `await use(deps.entities.cart(id).addItem(item))` | Member by member: `getShardId`/`hasShardId` → the platform routes; `makeClient` → the platform's typed client; `registerEntity` → declare the object/handler with the platform SDK; `registerSingleton` → see `cluster/Singleton`; `send`/`notify`/`sendOutgoing` → the client call; `getSnowflake` → see `cluster/Snowflake`; `isShutdown` → `signal.aborted`; `activeEntityCount`, `getRegistrationEvents` → platform metrics and dashboards |
| `layer` | const | `not-needed` | `wire({ entities: ({ config }: { config: Config }) => restateEntities(config.restateUrl) })` | No layers (CC-08); the composition root is `wire({ … })`. The key holds a client for the platform, not a cluster runtime |

## You already have this

2,257 lines of shard ownership, mailboxes and storage polling behind one service tag. The platforms that do this for a living expose it as "get the object with this name".

**The concept is gone; write this instead** (`not-needed`, 1)

- `Sharding.layer` → `wire({ entities: ({ config }: { config: Config }) => restateEntities(config.restateUrl) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `Sharding.Sharding` → Addressing by key is the platform's job: `const stub = env.CART.get(env.CART.idFromName(cartId)); await stub.addItem(item)` (Durable Objects), or an app port `type Entities = { cart(id: string): { addItem(i: Item): Op<void, CartFailure, {}> } }` used as `await use(deps.entities.cart(id).addItem(item))`

## Use these instead

A distributed actor runtime as a module of the standard library. Someone else's pager can carry this one.

- Nothing to install: Cloudflare Durable Objects when you already deploy to Workers (`env.NS.get(env.NS.idFromName(key))` is the whole sharding API)
- [@restatedev/restate-sdk](https://www.npmjs.com/package/@restatedev/restate-sdk): durable handlers and keyed virtual objects (one writer per key, durable inbox). Fits because: handlers are plain async functions; call `unwrap(await run(op, deps))` inside them and keep typed errors on your side.
- [@temporalio/worker](https://www.npmjs.com/package/@temporalio/worker): durable workflows and activities with their own task routing. Fits because: activities are async functions with an `AbortSignal`-style cancellation you can pass to `run`.
- [@dapr/dapr](https://www.npmjs.com/package/@dapr/dapr): virtual actors with placement handled by the Dapr sidecar. Fits because: promise API, Apache-2.0, the cluster lives outside your process.

## Notes and gaps

- Cluster is a product area (G1 parity table: "HTTP, RPC, SQL, CLI, Cluster, Workflow, AI: out of core"; DL-05). G2's the `airlocks/` recipes (DL-05) list (Hono, Fastify, AWS Lambda, Cloudflare Workers, Drizzle, Kysely, oRPC, React) has no cluster recipe, so this batch follows the C13 convention: out of scope, with npm picks.
- What stays in better-effect is the edge of the entity: a handler body is an `Op`, started with `run(op, deps, { signal })` from the platform's callback, and the client side is a port of `Op`-returning methods built with `airlock`.
- Per-entity options upstream (mailbox capacity, idle time, concurrency, defect retry) are settings of the chosen platform. In-process equivalents exist only for the single-process case: `keyed` (N-C09-04) for per-key lazily created state with idle eviction, `channel` for a bounded mailbox, `retry` for the handler.
- `open` candidate not raised here: whether the Workers recipe (`airlocks/workers.ts`) should carry a typed Durable Object helper. It belongs to that recipe's own design, not to a cluster port.

---
<!-- file: api/packages/effect/cluster/ShardingConfig.md -->

# packages/effect/cluster/ShardingConfig → better-effect

Upstream purpose: The settings record of a cluster node (its own address, shard groups and shards per group, lock refresh and expiry, mailbox size, resident-entity limit, polling and health-check intervals), its default values, layers that provide it, a config description that reads each field with a default, a variant that reads from upper-snake-case environment variables, and a helper that normalises the shard-group lists into two sets.

Module disposition: out-of-scope → the worker settings of the chosen platform; for your own settings records `@better-effect/config` `config(schema, source)` plus an object spread

Package fate: see package summary (`cluster/index`, batch C15). This batch treats `effect/cluster` as out of scope (DL-05; G2 lists no cluster recipe)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ShardingConfig` | class | `out-of-scope` | The platform's own options object (e.g. worker options of the durable-execution SDK). For an app-owned settings record: `const Runner = z.object({ host: z.prefault(z.string(), 'localhost'), port: z.prefault(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()), 34431), shardsPerGroup: z.prefault(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()), 300) }); type Runner = z.output<typeof Runner>` | No service tag (CC-03): the settings are a key in `deps`. Durations are milliseconds, optional addresses are `T \| undefined` instead of Option |
| `defaults` | const | `standard` | `.default(…)` on each field of the schema; the full defaults object is `Runner.parse({})` | One place for the default, next to the field. `v` stands for the project's Standard Schema validator (zod-like spelling) |
| `layer` | const | `not-needed` | `wire({ runner: () => ({ ...Runner.parse({}), ...overrides }) })` | No layers (CC-08); the composition root is `wire({ … })`; merging partial options over defaults is an object spread |
| `layerDefaults` | const | `not-needed` | `wire({ runner: () => Runner.parse({}) })` | No layers (CC-08); the composition root is `wire({ … })` |
| `config` | const | `package` | `@better-effect/config`: `const loadRunner = config(Runner, source)` → `Op<Runner, ConfigError>` | The schema above is the config description; per-field defaults live in it |
| `configFromEnv` | const | `package` | `@better-effect/config`: `const loadRunner = config(Runner, envSource(process.env, { constantCase: true }))`, or validate a hand-mapped object: `config(Runner, { host: process.env.HOST, port: process.env.PORT })` | Env names are upper snake case of the field names upstream. The exact name of the env source helper follows the `@better-effect/config` page (Configuration) |
| `layerFromEnv` | const | `not-needed` | `wire({ runner: async () => ({ ...(unwrap(await run(loadRunner, {}))), ...overrides }) })` | No layers (CC-08); the composition root is `wire({ … })`; a failed load surfaces as `ConfigError` at startup |
| `shardGroupConfig` | const | `platform` | `const available = new Set(cfg.availableShardGroups.toSorted()); const assigned = available.intersection(new Set(cfg.assignedShardGroups))` | `Set.prototype.intersection` (ES2025). Shard groups themselves only exist inside the cluster runtime |

## You already have this

Twenty-four knobs, each one declared four times: in the type, in the defaults, in the config reader and in the environment mapping. A schema with defaults says it once.

**Already in the language or runtime** (`platform`, 1)

- `ShardingConfig.shardGroupConfig` → `const available = new Set(cfg.availableShardGroups.toSorted()); const assigned = available.intersection(new Set(cfg.assignedShardGroups))`

**Covered by an open standard** (`standard`, 1)

- `ShardingConfig.defaults` → `z.optional(S)` on each field of the schema; the full defaults object is `Runner.parse({})`

**The concept is gone; write this instead** (`not-needed`, 3)

- `ShardingConfig.layer` → `wire({ runner: () => ({ ...Runner.parse({}), ...overrides }) })`
- `ShardingConfig.layerDefaults` → `wire({ runner: () => Runner.parse({}) })`
- `ShardingConfig.layerFromEnv` → `wire({ runner: async () => ({ ...(unwrap(await run(loadRunner, {}))), ...overrides }) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `ShardingConfig.ShardingConfig` → The platform's own options object (e.g. worker options of the durable-execution SDK). For an app-owned settings record: `const Runner = z.object({ host: z.prefault(z.string(), 'localhost'), port: z.prefault(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()), 34431), shardsPerGroup: z.prefault(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()), 300) }); type Runner = z.output<typeof Runner>`

**Provided by better-effect** (2)

- `ShardingConfig.config` → `@better-effect/config`: `const loadRunner = config(Runner, source)` → `Op<Runner, ConfigError>` (`package`)
- `ShardingConfig.configFromEnv` → `@better-effect/config`: `const loadRunner = config(Runner, envSource(process.env, { constantCase: true }))`, or validate a hand-mapped object: `config(Runner, { host: process.env.HOST, port: process.env.PORT })` (`package`)

## Use these instead

A configuration service for the configuration of a service. Environment variables were available the whole time.

- Nothing to install: `process.env` / `--env-file` plus `@better-effect/config` with the validator you already use
- [zod](https://www.npmjs.com/package/zod): schema with coercion and defaults for the settings record. Fits because: Standard Schema, so `config(schema, source)` accepts it as is.
- [envalid](https://www.npmjs.com/package/envalid): small env-var validator when you want no schema library. Fits because: plain function returning a frozen object, MIT.

## Notes and gaps

- The record itself is cluster-specific and goes with the cluster (out of scope). The four ways of providing it map to things better-effect already has: schema defaults, `config(schema, source)` and `wire`.
- Upstream reads a nested optional address (host + port, absent when not set). In a schema that is `z.optional(z.object({ host, port }))`; absence is `undefined`.
- Durations upstream accept several input forms. Here they are milliseconds as numbers; a validator transform can accept `'10s'` style strings if the team wants that.

---
<!-- file: api/packages/effect/cluster/ShardingRegistrationEvent.md -->

# packages/effect/cluster/ShardingRegistrationEvent → better-effect

Upstream purpose: A two-variant tagged union describing what a node has registered (an entity type or a singleton address), with generated constructors and a matcher.

Module disposition: platform → a discriminated union type, object literals and a `switch`

Package fate: see package summary (`cluster/index`, batch C15). This batch treats `effect/cluster` as out of scope (DL-05; G2 lists no cluster recipe)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ShardingRegistrationEvent` | type | `platform` | `type RegistrationEvent = { kind: 'entity'; type: string } \| { kind: 'singleton'; name: string }` | Data unions use a `kind` discriminant; failures are told apart by the platform `name` field (DL-58) |
| `EntityRegistered` | interface | `platform` | `type EntityRegistered = Extract<RegistrationEvent, { kind: 'entity' }>`; value: `{ kind: 'entity', type: 'Cart' }` | An object literal is the constructor |
| `SingletonRegistered` | interface | `platform` | `type SingletonRegistered = Extract<RegistrationEvent, { kind: 'singleton' }>`; value: `{ kind: 'singleton', name: 'billing-sweeper' }` | An object literal is the constructor |
| `{ $match: match, EntityRegistered, SingletonRegistered }` | const | `platform` | `switch (e.kind) { case 'entity': return onEntity(e); case 'singleton': return onSingleton(e) }` and the two literals above | Exhaustiveness comes from the compiler (`e satisfies never` in `default`). Upstream exports this as one destructuring of a generated tagged-enum helper (`match`, `EntityRegistered`, `SingletonRegistered`) |

## You already have this

Two event shapes and a factory to build the factory that builds them. The union type was the whole feature.

**Already in the language or runtime** (`platform`, 4)

- `ShardingRegistrationEvent.ShardingRegistrationEvent` (type) → `type RegistrationEvent = { kind: 'entity'; type: string } | { kind: 'singleton'; name: string }`
- `ShardingRegistrationEvent.EntityRegistered` (interface) → `type EntityRegistered = Extract<RegistrationEvent, { kind: 'entity' }>`; value: `{ kind: 'entity', type: 'Cart' }`
- `ShardingRegistrationEvent.SingletonRegistered` (interface) → `type SingletonRegistered = Extract<RegistrationEvent, { kind: 'singleton' }>`; value: `{ kind: 'singleton', name: 'billing-sweeper' }`
- `ShardingRegistrationEvent.{ $match: match, EntityRegistered, SingletonRegistered }` → `switch (e.kind) { case 'entity': return onEntity(e); case 'singleton': return onSingleton(e) }` and the two literals above

## Use these instead

Pattern matching, delivered as a runtime object. `switch` has been shipping since 1995.

- Nothing to install: TypeScript discriminated unions and `switch`

## Notes and gaps

- The events only exist to observe a running cluster node, so nothing in better-effect produces them. The row-level mapping shows the general rule for any tagged union: see "Plain data: use the platform".
- If such events are wanted from a platform, they are its lifecycle hooks or OpenTelemetry events (`span.addEvent('entity.registered', { type })`).

---
<!-- file: api/packages/effect/cluster/SingleRunner.md -->

# packages/effect/cluster/SingleRunner → better-effect

Upstream purpose: A ready-made single-node cluster: sharding with SQL-backed durable message storage, no inter-node transport and no health checks, with settings read from the environment and optionally an in-memory node registry. Upstream uses it to run durable entities and workflows on one process with one database.

Module disposition: out-of-scope → a database-backed job queue (single process, one Postgres) or a durable-execution engine in single-node mode

Package fate: see package summary (`cluster/index`, batch C15). This batch treats `effect/cluster` as out of scope (DL-05; G2 lists no cluster recipe)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `out-of-scope` | `const boss = new PgBoss(databaseUrl); await boss.start(); await boss.work('send-email', async ([job]) => unwrap(await run(sendEmail(job.data), deps))); await boss.send('send-email', { to })` | Durable, at-least-once work on one node is a job queue on the database you already have. In `wire`: `jobs: ({ config }) => startBoss(config.databaseUrl)` with a disposer that calls `boss.stop()` |

## You already have this

A cluster of one. Elsewhere this configuration is known as "a process and a database".

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `SingleRunner.layer` → `const boss = new PgBoss(databaseUrl); await boss.start(); await boss.work('send-email', async ([job]) => unwrap(await run(sendEmail(job.data), deps))); await boss.send('send-email', { to })`

## Use these instead

For when you need a distributed system's vocabulary but only have one machine.

- [pg-boss](https://www.npmjs.com/package/pg-boss): job queue on Postgres with retries, scheduling and singleton keys. Fits because: promise API; a handler is an async function, so the body is `unwrap(await run(op, deps))`.
- [graphile-worker](https://www.npmjs.com/package/graphile-worker): Postgres job queue using `LISTEN/NOTIFY` and `SKIP LOCKED`. Fits because: plain async task functions, MIT, no extra infrastructure.
- [@restatedev/restate-sdk](https://www.npmjs.com/package/@restatedev/restate-sdk): durable execution with keyed objects; the server runs as one binary. Fits because: same handler code later scales past one node without a rewrite.

## Notes and gaps

- The `runnerStorage: 'memory' | 'sql'` option has no counterpart: with one node there is no membership to store.
- Stopping cleanly: register the queue under `wire` with a disposer (`[Symbol.asyncDispose]`), so `await using deps = …` drains it (Resources and cleanup).

---
<!-- file: api/packages/effect/cluster/Singleton.md -->

# packages/effect/cluster/Singleton → better-effect

Upstream purpose: Registers a long-running effect that must run on exactly one node of the cluster at a time; the node that owns the singleton's shard runs it, and another node takes over when ownership moves.

Module disposition: out-of-scope → leader election by the orchestrator or the database: a Kubernetes `Lease`, a Postgres advisory lock held on one connection, or a queue's singleton/cron job

Package fate: see package summary (`cluster/index`, batch C15). This batch treats `effect/cluster` as out of scope (DL-05; G2 lists no cluster recipe)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `out-of-scope` | `const c = await pool.connect(); const { rows } = await c.query('select pg_try_advisory_lock($1) as ok', [key]); if (rows[0].ok) await run(sweeper, deps, { signal })` (retry the lock on an interval when not acquired); or a scheduled singleton job: `await boss.schedule('sweeper', '*/5 * * * *')` | Hold the lock on a dedicated connection for as long as the op runs; losing the connection releases it and should abort `signal`. One replica (`replicas: 1`) is the zero-code version |

## You already have this

"Exactly one of these, cluster-wide" is a promise only your scheduler or your database can keep. A layer cannot.

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `Singleton.make` → `const c = await pool.connect(); const { rows } = await c.query('select pg_try_advisory_lock($1) as ok', [key]); if (rows[0].ok) await run(sweeper, deps, { signal })` (retry the lock on an interval when not acquired); or a scheduled singleton job: `await boss.schedule('sweeper', '*/5 * * * *')`

## Use these instead

The Highlander pattern, as a constructor that returns a layer that registers with a service.

- Nothing to install: a Deployment with `replicas: 1`, a platform cron trigger, or a single named Durable Object
- [pg](https://www.npmjs.com/package/pg): Postgres client; `pg_try_advisory_lock` on a dedicated connection is a leader lock. Fits because: promise API, lock lifetime equals connection lifetime, easy to tie to an `AbortController`.
- [@kubernetes/client-node](https://www.npmjs.com/package/@kubernetes/client-node): official Kubernetes client; `coordination.k8s.io` `Lease` objects for leader election. Fits because: plain promises; the orchestrator, not the app, decides who leads.
- [pg-boss](https://www.npmjs.com/package/pg-boss): queue with cron schedules and singleton keys (one active job per key). Fits because: covers "run this periodically, once" without any election code.

## Notes and gaps

- No `new-in-be` is proposed: a distributed lock needs a shared store, so it cannot be a `@better-effect/sync` primitive (those are in-process). A recipe on the page "Coordination primitives" (section "Cluster singleton") shows the advisory-lock version side by side with the upstream call.
- The in-process cousin is already there: `taskSlot` (N-C09-02) keeps at most one running task per slot within one process.
- `shardGroup` has no counterpart; scoping a singleton to a subset of nodes is a deployment decision (which workload holds the lock).

---
<!-- file: api/packages/effect/cluster/SingletonAddress.md -->

# packages/effect/cluster/SingletonAddress → better-effect

Upstream purpose: A schema-backed value class that identifies a singleton by its name and the shard it lives on, with structural equality and hashing so it can be a map key.

Module disposition: platform → a string key (the singleton's name), or a two-field object type

Package fate: see package summary (`cluster/index`, batch C15). This batch treats `effect/cluster` as out of scope (DL-05; G2 lists no cluster recipe)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SingletonAddress` | class | `platform` | ``type SingletonAddress = { name: string; shard: string }``; as a map key ``const key = `${a.name}:${a.shard}` ``; validated at a boundary: `z.object({ name: z.string(), shard: z.string() })` | No Equal/Hash traits: a string key gives value equality in `Map` and `Set`. Without shards the address is just the name |

## You already have this

A class with a schema, a type id, a hash and an equality method, so that a name and a number can be compared. Strings compare with `===`.

**Already in the language or runtime** (`platform`, 1)

- `SingletonAddress.SingletonAddress` → ``type SingletonAddress = { name: string; shard: string }``; as a map key ``const key = `${a.name}:${a.shard}` ``; validated at a boundary: `z.object({ name: z.string(), shard: z.string() })`

## Use these instead

Value objects for map keys. Template literals remain undefeated.

- Nothing to install: template literals and `Map<string, T>`

## Notes and gaps

- Shard ids exist only inside the cluster runtime (see `cluster/ShardId`, batch C15). Applications that elect a leader by name use the name as the lock key.

---
<!-- file: api/packages/effect/cluster/Snowflake.md -->

# packages/effect/cluster/Snowflake → better-effect

Upstream purpose: A 64-bit, time-ordered id as a branded bigint: 42 bits of milliseconds since a custom epoch (1 Jan 2025 UTC), 10 bits of machine id and 12 bits of per-millisecond sequence. Includes pack and unpack functions, schemas for bigint and string forms, and a stateful generator service that reads the clock and never repeats within a process.

Module disposition: platform → `bigint` shifts and masks for packing/unpacking; `crypto.randomUUID()` or UUID v7 when you only need a unique, sortable id; a snowflake library when you need this exact layout

Package fate: see package summary (`cluster/index`, batch C15). This batch treats `effect/cluster` as out of scope (DL-05; G2 lists no cluster recipe)

## Exports (19)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | const | `not-needed` | Nothing to write. If a nominal type is wanted: `type Snowflake = bigint & { readonly __brand: 'Snowflake' }` | No runtime brand markers; a type-level brand is enough |
| `TypeId` | type | `not-needed` | `'Snowflake'` as the literal in `{ readonly __brand: 'Snowflake' }` | No runtime brand markers; a type-level brand is enough |
| `Snowflake` | type | `platform` | `type Snowflake = bigint & { readonly __brand: 'Snowflake' }` (or plain `bigint`) | Same local-alias rule as `Brand.Branded` |
| `Snowflake` | const | `platform` | `const snowflake = (x: string \| number \| bigint) => BigInt(x) as Snowflake` | `BigInt('123')` already accepts all three input kinds |
| `Snowflake` | namespace | `platform` | `type Parts = { timestamp: number; machineId: number; sequence: number }` and `type IdGenerator = { next(): Snowflake }` | Plain types, no namespace. The generator has no `setMachineId`: pass the machine id when creating it |
| `SnowflakeFromBigInt` | interface | `standard` | `type SnowflakeSchema = typeof SnowflakeFromBigInt` (or `StandardSchemaV1<bigint, Snowflake>`) | Inferred from the validator |
| `SnowflakeFromBigInt` | const | `standard` | `const SnowflakeFromBigInt = z.bigint().brand<'Snowflake'>()` | `v` is a stand-in for the project's Standard Schema validator (zod-like spelling) |
| `SnowflakeFromString` | interface | `standard` | `type SnowflakeFromStringSchema = typeof SnowflakeFromString` | Inferred from the validator |
| `SnowflakeFromString` | const | `standard` | `const SnowflakeFromString = z.pipe(z.string().check(z.regex(/^\d+$/)), z.transform((s) => BigInt(s) as Snowflake))`; encode with `String(id)` | JSON has no bigint, so ids travel as strings. Encode direction is the recorded Q-C08-11 |
| `constEpochMillis` | const | `platform` | `const EPOCH = Date.UTC(2025, 0, 1)` | A constant you own; pick your own epoch |
| `make` | const | `platform` | `const id = (BigInt(ts - EPOCH) << 22n) \| (BigInt(machine % 1024) << 12n) \| BigInt(seq % 4096)` | BigInt literals and bitwise operators (ES2020) |
| `timestamp` | const | `platform` | `const ms = Number(id >> 22n) + EPOCH` | Unix milliseconds |
| `dateTime` | const | `platform` | `new Date(Number(id >> 22n) + EPOCH)` | Timestamps are `Date` (conventions); `Temporal.Instant.fromEpochMilliseconds(ms)` in application code if preferred |
| `machineId` | const | `platform` | `Number((id >> 12n) & 0x3ffn)` | 10 bits |
| `sequence` | const | `platform` | `Number(id & 0xfffn)` | 12 bits |
| `toParts` | const | `platform` | `({ timestamp: Number(id >> 22n) + EPOCH, machineId: Number((id >> 12n) & 0x3ffn), sequence: Number(id & 0xfffn) })` | The three getters in one literal |
| `makeGenerator` | const | `out-of-scope` | Most code: `crypto.randomUUID()` or `uuidv7()`. This layout: `const sf = new Snowflake(EPOCH); const id = sf.generate({ workerId })` from a snowflake library. By hand, a closure: `let seq = 0, at = 0; const next = (now: number) => { if (now > at) { at = now; seq = 0 } else if (seq >= 4096) { at++; seq = 0 } return pack(at, machine, seq++) }` | Read time with the op's `now()` so `fakeClock` controls it in tests. Upstream picks a random machine id until the cluster assigns one |
| `Generator` | class | `not-needed` | `deps.ids` typed `{ next(): Snowflake }`; use as `const id = deps.ids.next()` | No service tag (CC-03); an id generator is a key in `deps`, faked in tests with a counter |
| `layerGenerator` | const | `not-needed` | `wire({ ids: ({ config }: { config: Config }) => snowflakeGenerator({ machineId: config.machineId }) })` | No layers (CC-08); the composition root is `wire({ … })` |

## You already have this

Three bit-fields in a bigint, plus a service, a layer and two schemas to hold them. The arithmetic fits on a napkin.

**Already in the language or runtime** (`platform`, 10)

- `Snowflake.Snowflake` (type) → `type Snowflake = bigint & { readonly __brand: 'Snowflake' }` (or plain `bigint`)
- `Snowflake.Snowflake` → `const snowflake = (x: string | number | bigint) => BigInt(x) as Snowflake`
- `Snowflake.Snowflake` (namespace) → `type Parts = { timestamp: number; machineId: number; sequence: number }` and `type IdGenerator = { next(): Snowflake }`
- `Snowflake.constEpochMillis` → `const EPOCH = Date.UTC(2025, 0, 1)`
- `Snowflake.make` → `const id = (BigInt(ts - EPOCH) << 22n) | (BigInt(machine % 1024) << 12n) | BigInt(seq % 4096)`
- `Snowflake.timestamp` → `const ms = Number(id >> 22n) + EPOCH`
- `Snowflake.dateTime` → `new Date(Number(id >> 22n) + EPOCH)`
- `Snowflake.machineId` → `Number((id >> 12n) & 0x3ffn)`
- `Snowflake.sequence` → `Number(id & 0xfffn)`
- `Snowflake.toParts` → `({ timestamp: Number(id >> 22n) + EPOCH, machineId: Number((id >> 12n) & 0x3ffn), sequence: Number(id & 0xfffn) })`

**Covered by an open standard** (`standard`, 4)

- `Snowflake.SnowflakeFromBigInt` (interface) → `type SnowflakeSchema = typeof SnowflakeFromBigInt` (or `StandardSchemaV1<bigint, Snowflake>`)
- `Snowflake.SnowflakeFromBigInt` → `const SnowflakeFromBigInt = z.bigint().brand<'Snowflake'>()`
- `Snowflake.SnowflakeFromString` (interface) → `type SnowflakeFromStringSchema = typeof SnowflakeFromString`
- `Snowflake.SnowflakeFromString` → `const SnowflakeFromString = z.pipe(z.string().check(z.regex(/^\d+$/)), z.transform((s) => BigInt(s) as Snowflake))`; encode with `String(id)`

**The concept is gone; write this instead** (`not-needed`, 4)

- `Snowflake.TypeId` → Nothing to write. If a nominal type is wanted: `type Snowflake = bigint & { readonly __brand: 'Snowflake' }`
- `Snowflake.TypeId` (type) → `'Snowflake'` as the literal in `{ readonly __brand: 'Snowflake' }`
- `Snowflake.Generator` → `deps.ids` typed `{ next(): Snowflake }`; use as `const id = deps.ids.next()`
- `Snowflake.layerGenerator` → `wire({ ids: ({ config }: { config: Config }) => snowflakeGenerator({ machineId: config.machineId }) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `Snowflake.makeGenerator` → Most code: `crypto.randomUUID()` or `uuidv7()`. This layout: `const sf = new Snowflake(EPOCH); const id = sf.generate({ workerId })` from a snowflake library. By hand, a closure: `let seq = 0, at = 0; const next = (now: number) => { if (now > at) { at = now; seq = 0 } else if (seq >= 4096) { at++; seq = 0 } return pack(at, machine, seq++) }`

## Use these instead

A branded bigint with a context service. `crypto.randomUUID()` has been in every runtime for years and needs no machine id.

- Nothing to install: `crypto.randomUUID()` for uniqueness; `bigint` operators for the bit layout
- [uuid](https://www.npmjs.com/package/uuid): UUID v7: time-ordered, sortable, no machine-id coordination. Fits because: one function call, standard format that databases index well.
- [@sapphire/snowflake](https://www.npmjs.com/package/@sapphire/snowflake): Twitter/Discord-style snowflake generate and deconstruct with a custom epoch. Fits because: small, MIT, synchronous, returns `bigint`.
- [ulid](https://www.npmjs.com/package/ulid): lexicographically sortable 26-character ids. Fits because: string ids, monotonic factory available, no coordination.

## Notes and gaps

- Unlike the rest of this batch, snowflake ids are useful without a cluster. They are still not a better-effect concern: there is nothing effectful, typed-error or dependency-related about packing bits. The docs show the arithmetic on the page "Plain data: use the platform" (section "Snowflake ids").
- Upstream's machine id is assigned by the cluster's runner registry. Outside a cluster the worker id comes from configuration (pod ordinal, region + instance) or you avoid the question with UUID v7.
- Determinism in tests: the generator takes `now` as a parameter or reads the op context clock; random machine id falls under the recorded Q-C10-05 (ambient random).

---
<!-- file: api/packages/effect/cluster/SocketRunner.md -->

# packages/effect/cluster/SocketRunner → better-effect

Upstream purpose: Two ready-made node setups over a socket transport: a full node that serves the node-to-node RPC protocol on a socket server (and logs the listen address), and a client-only node that can send to entities but hosts none.

Module disposition: out-of-scope → the platform's own transport and client SDK; nothing to configure in application code

Package fate: see package summary (`cluster/index`, batch C15). This batch treats `effect/cluster` as out of scope (DL-05; G2 lists no cluster recipe)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `out-of-scope` | A worker process of the chosen platform: `restate.serve({ services: [cart], port: 9080 })` (the engine routes to it); the listen log line is `console.info('listening on', address)` after `listen` | Node-to-node RPC is internal to the platform. For your own service-to-service calls use the oRPC recipe (the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`), G2) or plain `fetch` |
| `layerClientOnly` | const | `out-of-scope` | `const client = clients.connect({ url: config.restateUrl }); await client.objectClient<Cart>({ name: 'cart' }, cartId).addItem(item)`; in `wire`: `entities: ({ config }) => entitiesPort(clients.connect({ url: config.restateUrl }))` | A process that only sends needs a client, not a runner. Wrap calls with `airlock` to get typed failures |

## You already have this

Choosing the wire protocol between your own cluster nodes: a decision most teams are glad to have never been asked.

**Not ours to ship; write or use this instead** (`out-of-scope`, 2)

- `SocketRunner.layer` → A worker process of the chosen platform: `restate.serve({ services: [cart], port: 9080 })` (the engine routes to it); the listen log line is `console.info('listening on', address)` after `listen`
- `SocketRunner.layerClientOnly` → `const client = clients.connect({ url: config.restateUrl }); await client.objectClient<Cart>({ name: 'cart' }, cartId).addItem(item)`; in `wire`: `entities: ({ config }) => entitiesPort(clients.connect({ url: config.restateUrl }))`

## Use these instead

Sockets, serialization and a server layer, assembled so one node can ask another who owns shard 217.

- Nothing to install: `fetch` / `WebSocket` for your own service calls
- [@restatedev/restate-sdk-clients](https://www.npmjs.com/package/@restatedev/restate-sdk-clients): typed client for Restate services and virtual objects (the client-only case). Fits because: promise API over HTTP, works from any runtime.
- [@temporalio/client](https://www.npmjs.com/package/@temporalio/client): client for starting and signalling Temporal workflows. Fits because: promise API; cancellation maps to `AbortSignal`.
- [@nats-io/transport-node](https://www.npmjs.com/package/@nats-io/transport-node): messaging with subjects, queue groups and request/reply, if you really want your own node-to-node bus. Fits because: async iterators and promises, Apache-2.0.

## Notes and gaps

- The HTTP and WebSocket variants of the same idea are in `cluster/HttpRunner` (batch C15) and get the same answer.
- Raw sockets in better-effect are the runtime's (`node:net`, `Bun.listen`, `Deno.listen`), wrapped in a Web Stream when needed; see "Files, paths and terminals: use the runtime".

---
<!-- file: api/packages/effect/cluster/SqlMessageStorage.md -->

# packages/effect/cluster/SqlMessageStorage → better-effect

Upstream purpose: The SQL implementation of the cluster's durable mailbox: tables for messages and replies, per-dialect SQL (Postgres, MySQL, MSSQL, SQLite) for saving requests with de-duplication, fetching unprocessed messages per shard, recording replies and acknowledgements, resetting and clearing, plus the migrations that create the tables and layers that combine or separate migrating from serving.

Module disposition: out-of-scope → a database-backed queue or the durable-execution engine's own store; your own outbox table through the SQL recipe (the SQL recipe (`airlocks/sql.ts`)) if you need one

Package fate: see package summary (`cluster/index`, batch C15). This batch treats `effect/cluster` as out of scope (DL-05; G2 lists no cluster recipe)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `makeEncoded` | const | `out-of-scope` | `const boss = new PgBoss({ connectionString, schema: 'cluster' }); await boss.start()` (start also creates or migrates the tables) | Durable inbox with de-duplication = a queue with a unique job key: `boss.send('cart', msg, { singletonKey: msg.id })` |
| `makeEncodedStorage` | const | `out-of-scope` | `const boss = new PgBoss({ connectionString, schema: 'cluster', migrate: false }); await boss.start()` | Serving without touching DDL: turn the library's auto-migration off and run its migrations from the CLI at deploy |
| `make` | const | `out-of-scope` | An app port over the queue: `type Outbox = { enqueue(m: Msg): Op<void, StorageError, {}>; take(n: number): Op<Msg[], StorageError, {}>; ack(id: string): Op<void, StorageError, {}> }`, each method one `airlock` | Typed encode/decode of payloads is a Standard Schema validator at the port boundary (`decode(schema)(row.payload)`) |
| `migrations` | const | `tooling` | A migration file run by a migration tool at deploy time: `npx node-pg-migrate up` or `npx drizzle-kit migrate` | Schema changes are a deploy step, not something the app does on boot. A queue library creates and migrates its own tables |
| `layerMigrations` | const | `tooling` | A migration file run by a migration tool at deploy time: `npx node-pg-migrate up` or `npx drizzle-kit migrate`; in a container, an init job before the app starts | Schema changes are a deploy step, not something the app does on boot. A queue library creates and migrates its own tables |
| `layerStorage` | const | `not-needed` | `wire({ outbox: ({ db }: { db: Db }) => outboxPort(db) })` | No layers (CC-08); the composition root is `wire({ … })`. The tables are assumed to exist |
| `layerWith` | const | `not-needed` | `wire({ outbox: ({ db }: { db: Db }) => outboxPort(db, { schema: 'tenant_a' }) })` | No layers (CC-08); the composition root is `wire({ … })`; the table prefix is a parameter |
| `layer` | const | `not-needed` | `wire({ outbox: ({ db }: { db: Db }) => outboxPort(db) })` | No layers (CC-08); the composition root is `wire({ … })`; `'cluster'` was only the default prefix |

## You already have this

A message broker written in four SQL dialects, shipped inside an effect library. Queue libraries on Postgres exist and have opinions about `SKIP LOCKED` already.

**The concept is gone; write this instead** (`not-needed`, 3)

- `SqlMessageStorage.layerStorage` → `wire({ outbox: ({ db }: { db: Db }) => outboxPort(db) })`
- `SqlMessageStorage.layerWith` → `wire({ outbox: ({ db }: { db: Db }) => outboxPort(db, { schema: 'tenant_a' }) })`
- `SqlMessageStorage.layer` → `wire({ outbox: ({ db }: { db: Db }) => outboxPort(db) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 3)

- `SqlMessageStorage.makeEncoded` → `const boss = new PgBoss({ connectionString, schema: 'cluster' }); await boss.start()` (start also creates or migrates the tables)
- `SqlMessageStorage.makeEncodedStorage` → `const boss = new PgBoss({ connectionString, schema: 'cluster', migrate: false }); await boss.start()`
- `SqlMessageStorage.make` → An app port over the queue: `type Outbox = { enqueue(m: Msg): Op<void, StorageError, {}>; take(n: number): Op<Msg[], StorageError, {}>; ack(id: string): Op<void, StorageError, {}> }`, each method one `airlock`

**Tooling, not runtime** (`tooling`, 2)

- `SqlMessageStorage.migrations` → A migration file run by a migration tool at deploy time: `npx node-pg-migrate up` or `npx drizzle-kit migrate`
- `SqlMessageStorage.layerMigrations` → A migration file run by a migration tool at deploy time: `npx node-pg-migrate up` or `npx drizzle-kit migrate`; in a container, an init job before the app starts

## Use these instead

At-least-once delivery, hand-rolled per dialect. The queue you were going to install anyway does this before breakfast.

- [pg-boss](https://www.npmjs.com/package/pg-boss): Postgres job queue: de-duplication keys, retries, dead letters, own migrations. Fits because: promise API; handlers call `unwrap(await run(op, deps))`; nothing else to run.
- [bullmq](https://www.npmjs.com/package/bullmq): Redis-backed queue with job ids for de-duplication, delays and flows. Fits because: promise API, MIT, workers are async functions.
- [node-pg-migrate](https://www.npmjs.com/package/node-pg-migrate): SQL/TS migrations for Postgres, run from the CLI. Fits because: keeps DDL out of application start-up.

## Notes and gaps

- SQL is itself a recipe area (G2: Drizzle, Kysely). A team that wants its own transactional outbox writes one table and three queries through that recipe; better-effect does not ship the table.
- The three-way split upstream (migrate + serve, serve only, migrate only) is kept in spirit: serving is a `wire` key, migrating is tooling. Hence the `tooling` rows.
- Dialect switching (`onDialect…`) disappears with the feature: the chosen queue library targets one database.

---
<!-- file: api/packages/effect/cluster/SqlRunnerStorage.md -->

# packages/effect/cluster/SqlRunnerStorage → better-effect

Upstream purpose: The SQL implementation of cluster membership: a table of registered nodes with health and last-heartbeat, a table of shard locks, acquisition and refresh of shard ownership using advisory locks on Postgres and MySQL (row locks with expiry elsewhere), release on shutdown, plus migrations and the same migrate/serve layer split as message storage.

Module disposition: out-of-scope → membership and leases from the orchestrator (Kubernetes `Lease`, the platform's placement service) or a Postgres advisory lock on a dedicated connection

Package fate: see package summary (`cluster/index`, batch C15). This batch treats `effect/cluster` as out of scope (DL-05; G2 lists no cluster recipe)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `out-of-scope` | Lock: `const { rows } = await conn.query('select pg_try_advisory_lock($1, $2) as ok', [ns, n])`; unlock on shutdown: `await conn.query('select pg_advisory_unlock_all()')`. Membership: read it from the orchestrator (`coordinationApi.listNamespacedLease({ namespace })`) rather than a table | Keep one dedicated connection for locks; if it drops, abort the work that depended on them (`controller.abort()`) |
| `migrations` | const | `tooling` | A migration file run by a migration tool at deploy time: `npx node-pg-migrate up` or `npx drizzle-kit migrate` | Schema changes are a deploy step, not something the app does on boot. A queue library creates and migrates its own tables |
| `layerMigrations` | const | `tooling` | A migration file run by a migration tool at deploy time: `npx node-pg-migrate up` or `npx drizzle-kit migrate`; in a container, an init job before the app starts | Schema changes are a deploy step, not something the app does on boot. A queue library creates and migrates its own tables |
| `layerStorage` | const | `not-needed` | `wire({ locks: ({ pool }: { pool: Pool }) => advisoryLocks(pool) })` | No layers (CC-08); the composition root is `wire({ … })`. The tables are assumed to exist |
| `layerWith` | const | `not-needed` | `wire({ locks: ({ pool }: { pool: Pool }) => advisoryLocks(pool, { namespace: 42 }) })` | No layers (CC-08); the composition root is `wire({ … })`; prefix or namespace is a parameter |
| `layer` | const | `not-needed` | `wire({ locks: ({ pool }: { pool: Pool }) => advisoryLocks(pool) })` | No layers (CC-08); the composition root is `wire({ … })` |

## You already have this

Service discovery and distributed locking, implemented in SQL strings. The orchestrator already knows which pods are alive; it has been keeping the list.

**The concept is gone; write this instead** (`not-needed`, 3)

- `SqlRunnerStorage.layerStorage` → `wire({ locks: ({ pool }: { pool: Pool }) => advisoryLocks(pool) })`
- `SqlRunnerStorage.layerWith` → `wire({ locks: ({ pool }: { pool: Pool }) => advisoryLocks(pool, { namespace: 42 }) })`
- `SqlRunnerStorage.layer` → `wire({ locks: ({ pool }: { pool: Pool }) => advisoryLocks(pool) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `SqlRunnerStorage.make` → Lock: `const { rows } = await conn.query('select pg_try_advisory_lock($1, $2) as ok', [ns, n])`; unlock on shutdown: `await conn.query('select pg_advisory_unlock_all()')`. Membership: read it from the orchestrator (`coordinationApi.listNamespacedLease({ namespace })`) rather than a table

**Tooling, not runtime** (`tooling`, 2)

- `SqlRunnerStorage.migrations` → A migration file run by a migration tool at deploy time: `npx node-pg-migrate up` or `npx drizzle-kit migrate`
- `SqlRunnerStorage.layerMigrations` → A migration file run by a migration tool at deploy time: `npx node-pg-migrate up` or `npx drizzle-kit migrate`; in a container, an init job before the app starts

## Use these instead

Leader election via `GET_LOCK` and good intentions. Coordination services exist so that application code doesn't have to become one.

- Nothing to install: the orchestrator's own membership (Kubernetes Endpoints and `Lease` objects)
- [pg](https://www.npmjs.com/package/pg): Postgres client; advisory locks on a reserved connection. Fits because: promise API; lock lifetime is the connection's, which maps cleanly to `using` and `AbortSignal`.
- [@kubernetes/client-node](https://www.npmjs.com/package/@kubernetes/client-node): official Kubernetes client for `Lease`-based ownership and listing live pods. Fits because: plain promises; membership comes from the system that actually knows.
- [node-pg-migrate](https://www.npmjs.com/package/node-pg-migrate): migrations run from the CLI if you do keep a lock table. Fits because: DDL stays a deploy step.

## Notes and gaps

- The `advisoryLocks` helper in the snippets is application code (about twenty lines over `pg`), not a proposed `@better-effect/*` API. It should return a disposable so `await using lock = …` releases it.
- Shard-lock refresh and expiry intervals (see `cluster/ShardingConfig`) are properties of the lease mechanism chosen: `leaseDurationSeconds` on a Kubernetes Lease, connection lifetime for advisory locks.

---
<!-- file: api/packages/effect/cluster/TestRunner.md -->

# packages/effect/cluster/TestRunner → better-effect

Upstream purpose: An in-memory cluster for tests: sharding with in-memory message storage and node registry, no transport and no health checks, default settings.

Module disposition: package → `@better-effect/test` `fakeDeps({ entities: fakeEntities() })` with a hand-written in-memory port; a real database in a container or in-process for integration tests

Package fate: see package summary (`cluster/index`, batch C15). This batch treats `effect/cluster` as out of scope (DL-05; G2 lists no cluster recipe)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `package` | `const deps = fakeDeps({ entities: fakeEntities() })` where `fakeEntities` keeps a `Map<string, CartState>` and returns `Op`s; then `await run(checkout(cartId), deps)` | `@better-effect/test` (Testing). Handlers are plain ops, so most tests call them directly with fake deps and never need a runner |

## You already have this

A fake cluster so tests can exercise the real cluster abstraction. With a port in `deps`, the fake is a `Map`.

**Provided by better-effect** (1)

- `TestRunner.layer` → `const deps = fakeDeps({ entities: fakeEntities() })` where `fakeEntities` keeps a `Map<string, CartState>` and returns `Op`s; then `await run(checkout(cartId), deps)` (`package`)

## Use these instead

In-memory distributed systems: all of the vocabulary, none of the network.

- Nothing to install: `@better-effect/test` `fakeDeps` and `fakeClock`; the platform's own test mode (e.g. the Workers test pool for Durable Objects)
- [@electric-sql/pglite](https://www.npmjs.com/package/@electric-sql/pglite): Postgres compiled to WASM, in-process, for testing a Postgres-backed queue without Docker. Fits because: starts in milliseconds, real SQL semantics.
- [@testcontainers/postgresql](https://www.npmjs.com/package/@testcontainers/postgresql): throwaway Postgres container per test run. Fits because: exercises the real database and the real queue library; plain promises.

## Notes and gaps

- Two levels, as on the Testing page: unit tests with `fakeDeps` (no platform at all) and integration tests against the real platform's local mode. There is no third thing to simulate.
- Contract tests for the port are a shared function of ordinary tests, run once against the fake and once against the real client (same advice as `chat/ChatTest`, C13).
