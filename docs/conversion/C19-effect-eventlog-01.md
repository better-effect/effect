# Conversion bundle C19-effect-eventlog-01 (C19-effect-eventlog-01 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/eventlog/Event.md -->

# packages/effect/eventlog/Event → better-effect

Upstream purpose: Describes one kind of event that can be appended to an event log: a tag, a payload schema with a binary codec derived from it, a function that derives the primary key from the payload, and schemas for the handler's success and error. A large set of helper types extracts those parts from one event or from a union of events.

Module disposition: out-of-scope → no `@better-effect/*` event log; where an app keeps its own log, an event definition is a plain object `{ payload, key }` holding a Standard Schema validator, stored under its tag in a record

Package fate: see package summary (`eventlog/index`): the `effect/eventlog` subpath is out of scope (DL-05; G2 lists no sync recipe)

## Exports (29)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | Nothing to write: `const todoAdded = { payload: TodoAdded, key: (p) => p.id }` | No runtime brand keys: a plain object in a record is the definition |
| `TypeId` | const | `not-needed` | Nothing to write; the definition lives under its tag: `events.todoAdded` | No runtime brand keys: a plain object in a record is the definition |
| `isEvent` | const | `not-needed` | `Object.hasOwn(events, tag)` when the question is "is this a known event tag" | A structural guard for a brand that no longer exists |
| `Event` | interface | `standard` | `type EventDef<P extends StandardSchemaV1 = StandardSchemaV1> = { payload: P; key: (p: StandardSchemaV1.InferOutput<P>) => string }`; the tag is the record key: `const events = { todoAdded, todoDone } as const` | Success and error are not on the definition: they are the declared result and `errors` of the handler op (DL-02). The binary codec is a transport choice (`encode` from a MessagePack library), not a field |
| `EventHandler` | interface | `not-needed` | `const handlers = { todoAdded: (p, meta) => op<…>('todoAdded')(…) } satisfies HandlersFor<typeof events>` | A service marker per handler so layers could track coverage. `satisfies` reports a missing key at compile time |
| `Any` | interface | `not-needed` | `EventDef` (default type parameter) | No type-erased twin needed for a one-parameter object type |
| `AnyWithProps` | interface | `not-needed` | `EventDef` | Same as `Any` upstream; same answer here |
| `ToService` | type | `not-needed` | Nothing: handler coverage is `satisfies HandlersFor<typeof events>` | No handler service markers |
| `Tag` | type | `platform` | `type Tag = keyof typeof events & string` | TypeScript `keyof` |
| `ErrorSchema` | type | `not-needed` | Nothing: failures are `NamedError` classes named in the handler's spec, `op<{ errors: NotFound \| Conflict; deps: … }>()` | Errors are declared on the op, not carried as a schema on the event (DL-02). Errors that cross processes: Q-C11-09 |
| `Error` | type | `core` | `type TodoAddedError = ErrorOf<ReturnType<typeof handlers.todoAdded>>` | `ErrorOf` is N-C08-03 |
| `AddError` | type | `platform` | Widen the union in the handler spec: `op<{ errors: NotFound \| Unauthorized; deps: … }>()` | A union type is the whole mechanism |
| `PayloadSchema` | type | `platform` | `(typeof events)['todoAdded']['payload']` | Indexed access type |
| `PayloadSchemaWithTag` | type | `platform` | `(typeof events)[K]['payload']` | Indexed access by tag replaces a conditional type over a union |
| `Payload` | type | `standard` | `type PayloadOf<K extends keyof typeof events> = StandardSchemaV1.InferOutput<(typeof events)[K]['payload']>` | Or the validator's own `z.output<typeof TodoAdded>` |
| `TaggedPayload` | type | `platform` | `type AnyEvent = { [K in keyof typeof events]: { kind: K; payload: PayloadOf<K> } }[keyof typeof events]` | Mapped type over the record. Data unions use `kind`; failures are told apart by the platform `name` field (DL-58) |
| `SuccessSchema` | type | `not-needed` | Nothing: the success type is the handler op's `A` | No success schema on the definition; add a validator only where the value crosses a process boundary |
| `Success` | type | `core` | `type TodoAddedResult = ValueOf<ReturnType<typeof handlers.todoAdded>>` | `ValueOf` is N-C08-03 |
| `ServicesClient` | type | `not-needed` | Nothing to write; `Deps<typeof op>` gives an op's deps if you need them | Standard Schema validators need no services, so there is nothing to collect |
| `ServicesServer` | type | `not-needed` | Nothing to write | Standard Schema validators need no services, so there is nothing to collect |
| `Services` | type | `not-needed` | Nothing to write | Standard Schema validators need no services, so there is nothing to collect |
| `WithTag` | type | `platform` | `(typeof events)[K]` | Indexed access instead of `Extract` over a union |
| `ExcludeTag` | type | `platform` | `Omit<typeof events, K>` | Built-in utility type |
| `PayloadWithTag` | type | `standard` | `PayloadOf<'todoAdded'>` (the alias shown at `Payload`) | One alias covers both the single-event and the by-tag form |
| `SuccessWithTag` | type | `core` | `ValueOf<ReturnType<(typeof handlers)[K]>>` | N-C08-03 |
| `ErrorWithTag` | type | `core` | `ErrorOf<ReturnType<(typeof handlers)[K]>>` | N-C08-03 |
| `ServicesClientWithTag` | type | `not-needed` | Nothing to write | Standard Schema validators need no services, so there is nothing to collect |
| `make` | function | `standard` | `const TodoAdded = z.object({ id: z.string(), title: z.string() }); const todoAdded = { payload: TodoAdded, key: (p: z.output<typeof TodoAdded>) => p.id }` | `v` is the project's Standard Schema validator (valibot spelling). Payload bytes for the log: `encode(payload)` from `@msgpack/msgpack` after `decode(TodoAdded)(input)` from `@better-effect/schema` |
| `addError` | function | `platform` | Add the class to the handler's `errors` union: `op<{ errors: NotFound \| Unauthorized; … }>()` | No new definition object is built; the spec line changes |

## You already have this

Twenty-nine exports to say "this event has a name, a payload shape and a key". An object literal says it in one line and needs no extractor types.

**Already in the language or runtime** (`platform`, 8)

- `Event.Tag` (type) → `type Tag = keyof typeof events & string`
- `Event.AddError` (type) → Widen the union in the handler spec: `op<{ errors: NotFound | Unauthorized; deps: … }>()`
- `Event.PayloadSchema` (type) → `(typeof events)['todoAdded']['payload']`
- `Event.PayloadSchemaWithTag` (type) → `(typeof events)[K]['payload']`
- `Event.TaggedPayload` (type) → `type AnyEvent = { [K in keyof typeof events]: { kind: K; payload: PayloadOf<K> } }[keyof typeof events]`
- `Event.WithTag` (type) → `(typeof events)[K]`
- `Event.ExcludeTag` (type) → `Omit<typeof events, K>`
- `Event.addError` → Add the class to the handler's `errors` union: `op<{ errors: NotFound | Unauthorized; … }>()`

**Covered by an open standard** (`standard`, 4)

- `Event.Event` (interface) → `type EventDef<P extends StandardSchemaV1 = StandardSchemaV1> = { payload: P; key: (p: StandardSchemaV1.InferOutput<P>) => string }`; the tag is the record key: `const events = { todoAdded, todoDone } as const`
- `Event.Payload` (type) → `type PayloadOf<K extends keyof typeof events> = StandardSchemaV1.InferOutput<(typeof events)[K]['payload']>`
- `Event.PayloadWithTag` (type) → `PayloadOf<'todoAdded'>` (the alias shown at `Payload`)
- `Event.make` → `const TodoAdded = z.object({ id: z.string(), title: z.string() }); const todoAdded = { payload: TodoAdded, key: (p: z.output<typeof TodoAdded>) => p.id }`

**The concept is gone; write this instead** (`not-needed`, 13)

- `Event.TypeId` (type) → Nothing to write: `const todoAdded = { payload: TodoAdded, key: (p) => p.id }`
- `Event.TypeId` → Nothing to write; the definition lives under its tag: `events.todoAdded`
- `Event.isEvent` → `Object.hasOwn(events, tag)` when the question is "is this a known event tag"
- `Event.EventHandler` (interface) → `const handlers = { todoAdded: (p, meta) => op<…>('todoAdded')(…) } satisfies HandlersFor<typeof events>`
- `Event.Any` (interface) → `EventDef` (default type parameter)
- `Event.AnyWithProps` (interface) → `EventDef`
- `Event.ToService` (type) → Nothing: handler coverage is `satisfies HandlersFor<typeof events>`
- `Event.ErrorSchema` (type) → Nothing: failures are `NamedError` classes named in the handler's spec, `op<{ errors: NotFound | Conflict; deps: … }>()`
- `Event.SuccessSchema` (type) → Nothing: the success type is the handler op's `A`
- `Event.ServicesClient` (type) → Nothing to write; `Deps<typeof op>` gives an op's deps if you need them
- `Event.ServicesServer` (type) → Nothing to write
- `Event.Services` (type) → Nothing to write
- `Event.ServicesClientWithTag` (type) → Nothing to write

**Provided by better-effect** (4)

- `Event.Error` → `type TodoAddedError = ErrorOf<ReturnType<typeof handlers.todoAdded>>` (`core`)
- `Event.Success` → `type TodoAddedResult = ValueOf<ReturnType<typeof handlers.todoAdded>>` (`core`)
- `Event.SuccessWithTag` → `ValueOf<ReturnType<(typeof handlers)[K]>>` (`core`)
- `Event.ErrorWithTag` → `ErrorOf<ReturnType<(typeof handlers)[K]>>` (`core`)

## Use these instead

An event is a name and a shape. Your validator already knows how to hold a shape.

- Nothing to install: an object literal and `keyof`; the validator you already use for the payload
- [zod](https://www.npmjs.com/package/zod): payload validators with inferred types. Fits because: Standard Schema, so `decode(schema)(input)` from `@better-effect/schema` takes it as is.
- [@msgpack/msgpack](https://www.npmjs.com/package/@msgpack/msgpack): compact binary encoding of validated payloads. Fits because: two plain functions (`encode`, `decode`) over `Uint8Array`, no schema coupling.

## Notes and gaps

- The whole `effect/eventlog` area is out of scope (see `eventlog/index`). This file shows what an event definition shrinks to when an app keeps a log of its own, or when a sync engine owns the log and only the payload shape is yours.
- Upstream derives a binary codec from the payload schema. Standard Schema has no encode direction (Q-C08-11), so the recipe validates first and then encodes the validated value with a general codec.
- `HandlersFor` used above: `type HandlersFor<E extends Record<string, EventDef>> = { [K in keyof E]: (payload: StandardSchemaV1.InferOutput<E[K]['payload']>, meta: { entry: Entry; conflicts: readonly Conflict[] }) => Op<unknown, unknown, any> }`.

---
<!-- file: api/packages/effect/eventlog/EventGroup.md -->

# packages/effect/eventlog/EventGroup → better-effect

Upstream purpose: A builder for a typed collection of event definitions: start from the empty group, add events one by one, and add an error schema to every event in the group at once. Helper types extract the events and their schema requirements.

Module disposition: platform → an object literal of event definitions, `const todoEvents = { todoAdded, todoDone } as const`; groups combine with object spread

Package fate: see package summary (`eventlog/index`): the `effect/eventlog` subpath is out of scope (DL-05; G2 lists no sync recipe)

## Exports (11)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | Nothing to write: `const todoEvents = { todoAdded, todoDone } as const` | No runtime brand keys: a plain object in a record is the definition |
| `TypeId` | const | `not-needed` | Nothing to write | No runtime brand keys: a plain object in a record is the definition |
| `isEventGroup` | const | `not-needed` | Nothing to check: a group is typed where it is declared | A runtime guard for a value you wrote yourself two lines above |
| `EventGroup` | interface | `platform` | `const todoEvents = { todoAdded: { payload: TodoAdded, key: (p) => p.id }, todoDone: { payload: TodoDone, key: (p) => p.id } } as const satisfies Record<string, EventDef>` | `add` is one more key; `addError` is one more class in the handlers' `errors` unions |
| `Any` | interface | `not-needed` | `Record<string, EventDef>` | The built-in record type is the erased form |
| `AnyWithProps` | type | `not-needed` | `Record<string, EventDef>` | Same as `Any` |
| `ToService` | type | `not-needed` | Nothing: coverage is `satisfies HandlersFor<typeof todoEvents>` | No handler service markers |
| `Events` | type | `platform` | `(typeof todoEvents)[keyof typeof todoEvents]` | Indexed access gives the union of definitions |
| `ServicesClient` | type | `not-needed` | Nothing to write | Standard Schema validators need no services, so there is nothing to collect |
| `ServicesServer` | type | `not-needed` | Nothing to write | Standard Schema validators need no services, so there is nothing to collect |
| `empty` | const | `platform` | `{}`; in practice you write the whole literal at once | There is no chain to start |

## You already have this

A fluent builder whose end product is a record. Curly braces produce the same record without the ceremony.

**Already in the language or runtime** (`platform`, 3)

- `EventGroup.EventGroup` (interface) → `const todoEvents = { todoAdded: { payload: TodoAdded, key: (p) => p.id }, todoDone: { payload: TodoDone, key: (p) => p.id } } as const satisfies Record<string, EventDef>`
- `EventGroup.Events` (type) → `(typeof todoEvents)[keyof typeof todoEvents]`
- `EventGroup.empty` → `{}`; in practice you write the whole literal at once

**The concept is gone; write this instead** (`not-needed`, 8)

- `EventGroup.TypeId` (type) → Nothing to write: `const todoEvents = { todoAdded, todoDone } as const`
- `EventGroup.TypeId` → Nothing to write
- `EventGroup.isEventGroup` → Nothing to check: a group is typed where it is declared
- `EventGroup.Any` (interface) → `Record<string, EventDef>`
- `EventGroup.AnyWithProps` (type) → `Record<string, EventDef>`
- `EventGroup.ToService` (type) → Nothing: coverage is `satisfies HandlersFor<typeof todoEvents>`
- `EventGroup.ServicesClient` (type) → Nothing to write
- `EventGroup.ServicesServer` (type) → Nothing to write

## Use these instead

`EventGroup.empty.add(…).add(…)`: object literals, reinvented one method call at a time.

- Nothing to install: an object literal with `as const satisfies Record<string, EventDef>`
- [zod](https://www.npmjs.com/package/zod): the payload validators inside the record. Fits because: Standard Schema; inference flows through the literal with no helper types.

## Notes and gaps

- Combining groups upstream is `EventLog.schema(a, b)`; here it is `{ ...todoEvents, ...userEvents }`. Duplicate tags then show up as a later key overwriting an earlier one, so keep tags prefixed if several teams contribute.
- A group-wide error upstream changes every event's error schema. In better-effect the failure is a `NamedError` class that each handler names in its spec; a shared alias keeps it short: `type GroupErrors = Unauthorized | StoreUnavailable`.

---
<!-- file: api/packages/effect/eventlog/EventJournal.md -->

# packages/effect/eventlog/EventJournal → better-effect

Upstream purpose: The storage contract of the event log and two implementations of it. The journal appends local entries under UUID v7 ids that only move forward, imports entries received from a remote (reporting duplicates and conflicting entries), tracks per remote which local entries are still unsent and which sequence was acknowledged, publishes committed entries to subscribers and offers a per-store lock. Implementations: in memory and IndexedDB. Also the entry and remote-entry schemas and small sequence helpers.

Module disposition: out-of-scope → the storage of the sync engine you adopt; for an app-owned log, a `Journal` port in `deps` (methods returning `Op`) over IndexedDB or SQL, with `uuid` v7 ids

Package fate: see package summary (`eventlog/index`): the `effect/eventlog` subpath is out of scope (DL-05; G2 lists no sync recipe)

## Exports (27)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `EventJournal` | class | `out-of-scope` | App-owned port: `type Journal = { append(items: readonly NewEntry[]): Op<Entry[], JournalError, {}>; entries(): Op<Entry[], JournalError, {}>; importRemote(remoteId: string, batch: readonly RemoteEntry[]): Op<{ duplicates: Entry[] }, JournalError, {}>; unsent(remoteId: string): Op<Entry[], JournalError, {}>; ack(remoteId: string, acks: readonly RemoteAck[]): Op<void, JournalError, {}>; changes: AsyncIterable<Entry> }`; with a sync engine it is the engine's document: `const doc = new Y.Doc()` | Member by member: `write`/`writeMany` → `append` (commit only if the callback op succeeds: run it inside the store's transaction); `writeFromRemote` → `importRemote`; `withRemoteUncommited` → `unsent`; `writeRemoteAcks`/`nextRemoteSequence` → `ack` plus a stored cursor; `changes` → an async iterable fed by `topic` (N-C10-02); `withLock` → `semaphore(1)` per store id from `@better-effect/sync`; `destroy` → delete the database |
| `EventJournalError` | class | `core` | `class JournalError extends NamedError('JournalError')<{ method: string; cause: unknown }> {}` | `NamedError` from `@better-effect/core` |
| `RemoteIdTypeId` | type | `not-needed` | Nothing to write: `const RemoteId = z.uuid().brand<'RemoteId'>()` | The validator owns branding (Brand module, C08) |
| `RemoteIdTypeId` | const | `not-needed` | Nothing to write | No runtime brand key |
| `RemoteId` | type | `standard` | `type RemoteId = z.output<typeof RemoteId>` | A string UUID; raw bytes only where the wire format needs them |
| `RemoteId` | const | `standard` | `const RemoteId = z.uuid().brand<'RemoteId'>()` | `v` is the project's Standard Schema validator (valibot spelling) |
| `makeRemoteIdUnsafe` | const | `platform` | `crypto.randomUUID() as RemoteId` | Web Crypto, every runtime |
| `EntryIdTypeId` | const | `not-needed` | Nothing to write: `const EntryId = z.string().check(z.regex(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)).brand<'EntryId'>()` | No runtime brand key |
| `EntryIdTypeId` | type | `not-needed` | Nothing to write | The validator owns branding |
| `EntryId` | type | `standard` | `type EntryId = z.output<typeof EntryId>` | String form; UUID v7 strings sort by creation time |
| `EntryId` | const | `standard` | `const EntryId = z.string().check(z.regex(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)).brand<'EntryId'>()` | `v` is the project's Standard Schema validator (valibot spelling) |
| `EntryIdOrder` | const | `platform` | `ids.toSorted()` for UUID v7 strings (lowercase hex compares in time order); `entries.toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))` | A comparator is a function (Order module, C09). For byte ids on Node: `Buffer.compare(a, b)` |
| `makeEntryIdUnsafe` | const | `out-of-scope` | `import { v7 as uuidv7 } from 'uuid'; const id = uuidv7() as EntryId`; with a fixed time: `uuidv7({ msecs })` | `crypto.randomUUID()` is v4 only, so v7 comes from a library. `uuid` keeps ids from one process monotonic within a millisecond |
| `warnIfAhead` | const | `out-of-scope` | `const aheadMs = entryMillis(latest) - now(); if (aheadMs > 86_400_000) deps.log.warn('entry id ahead of local clock', { hours: Math.round(aheadMs / 3_600_000), entryId: latest })` | `now()` is the ambient clock (CC-04), so tests can move it. Logger access: Q-C09-06 |
| `entryIdMillis` | const | `platform` | `const entryMillis = (id: string) => Number.parseInt(id.replaceAll('-', '').slice(0, 12), 16)` | The first 48 bits of a UUID v7 are the Unix time in milliseconds |
| `Entry` | class | `standard` | `const Entry = z.object({ id: EntryId, event: z.string(), primaryKey: z.string(), payload: z.instanceof(Uint8Array) }); type Entry = z.output<typeof Entry>`; creation time: `new Date(entryMillis(entry.id))` | A plain object, no class. The derived getters (`idString`, `createdAt`) become one-line functions |
| `RemoteAck` | interface | `platform` | `type RemoteAck = { entryId: EntryId; sequence: number }` | A type alias |
| `RemoteEntry` | class | `standard` | `const RemoteEntry = z.object({ remoteSequence: z.int().check(z.gte(0)), entry: Entry })` | `v` is the project's Standard Schema validator (valibot spelling) |
| `EntryFields` | const | `not-needed` | `Entry` (the validator above already yields a plain object) | Upstream splits "fields" from "class" to dodge the cost of class decoding. No class, no split |
| `entryFromFields` | const | `not-needed` | Nothing: the validated object is the entry | Exists only to build the class from the fields |
| `makeEntries` | const | `out-of-scope` | `const entries = items.map((item) => ({ id: uuidv7() as EntryId, ...item }))` | To stay ahead of an imported id that is later than the local clock: `uuidv7({ msecs: Math.max(Date.now(), entryMillis(latest) + 1) })` |
| `makeMemory` | const | `out-of-scope` | A fake of your port for tests: `const journal = memoryJournal()` (an array, a `Map` by id and a `Map` of per-remote cursors, about forty lines), passed as `fakeDeps({ journal })` | `fakeDeps` is `@better-effect/test`. A sync engine needs no fake: `new Y.Doc()` is already in memory |
| `layerMemory` | const | `not-needed` | `wire({ journal: () => memoryJournal() })` | No layers (CC-08); the composition root is `wire({ … })` |
| `makeIndexedDb` | const | `out-of-scope` | `const db = await openDB('journal', 2, { upgrade(db) { const s = db.createObjectStore('entries', { keyPath: 'id' }); s.createIndex('event', 'event') } }); const journal = indexedDbJournal(db)` | `openDB` is from `idb`. With Yjs the equivalent is a persistence provider attached to the document |
| `nextSequenceAfter` | const | `platform` | `const next = Math.max(start, ...batch.map((e) => e.remoteSequence + 1))` | One `Math.max` |
| `advanceSequence` | const | `platform` | `for (const s of acks.map((a) => a.sequence).toSorted((a, b) => a - b)) { if (s === next) next++; else if (s > next) break }` | Advance over a contiguous run, stop at the first gap |
| `layerIndexedDb` | const | `not-needed` | `wire({ journal: async () => indexedDbJournal(await openDB('journal', 2, { upgrade })) })`; the returned object carries `[Symbol.asyncDispose]` that calls `db.close()` | No layers (CC-08); the composition root is `wire({ … })`; `wire` disposes in reverse order |

## You already have this

A database, in a module, in a standard library. With its own id generator, change feed and lock table, because why stop.

**Already in the language or runtime** (`platform`, 6)

- `EventJournal.makeRemoteIdUnsafe` → `crypto.randomUUID() as RemoteId`
- `EventJournal.EntryIdOrder` → `ids.toSorted()` for UUID v7 strings (lowercase hex compares in time order); `entries.toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))`
- `EventJournal.entryIdMillis` → `const entryMillis = (id: string) => Number.parseInt(id.replaceAll('-', '').slice(0, 12), 16)`
- `EventJournal.RemoteAck` (interface) → `type RemoteAck = { entryId: EntryId; sequence: number }`
- `EventJournal.nextSequenceAfter` → `const next = Math.max(start, ...batch.map((e) => e.remoteSequence + 1))`
- `EventJournal.advanceSequence` → `for (const s of acks.map((a) => a.sequence).toSorted((a, b) => a - b)) { if (s === next) next++; else if (s > next) break }`

**Covered by an open standard** (`standard`, 6)

- `EventJournal.RemoteId` (type) → `type RemoteId = z.output<typeof RemoteId>`
- `EventJournal.RemoteId` → `const RemoteId = z.uuid().brand<'RemoteId'>()`
- `EventJournal.EntryId` (type) → `type EntryId = z.output<typeof EntryId>`
- `EventJournal.EntryId` → `const EntryId = z.string().check(z.regex(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)).brand<'EntryId'>()`
- `EventJournal.Entry` → `const Entry = z.object({ id: EntryId, event: z.string(), primaryKey: z.string(), payload: z.instanceof(Uint8Array) }); type Entry = z.output<typeof Entry>`; creation time: `new Date(entryMillis(entry.id))`
- `EventJournal.RemoteEntry` → `const RemoteEntry = z.object({ remoteSequence: z.int().check(z.gte(0)), entry: Entry })`

**The concept is gone; write this instead** (`not-needed`, 8)

- `EventJournal.RemoteIdTypeId` (type) → Nothing to write: `const RemoteId = z.uuid().brand<'RemoteId'>()`
- `EventJournal.RemoteIdTypeId` → Nothing to write
- `EventJournal.EntryIdTypeId` → Nothing to write: `const EntryId = z.string().check(z.regex(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)).brand<'EntryId'>()`
- `EventJournal.EntryIdTypeId` (type) → Nothing to write
- `EventJournal.EntryFields` → `Entry` (the validator above already yields a plain object)
- `EventJournal.entryFromFields` → Nothing: the validated object is the entry
- `EventJournal.layerMemory` → `wire({ journal: () => memoryJournal() })`
- `EventJournal.layerIndexedDb` → `wire({ journal: async () => indexedDbJournal(await openDB('journal', 2, { upgrade })) })`; the returned object carries `[Symbol.asyncDispose]` that calls `db.close()`

**Not ours to ship; write or use this instead** (`out-of-scope`, 6)

- `EventJournal.EventJournal` → App-owned port: `type Journal = { append(items: readonly NewEntry[]): Op<Entry[], JournalError, {}>; entries(): Op<Entry[], JournalError, {}>; importRemote(remoteId: string, batch: readonly RemoteEntry[]): Op<{ duplicates: Entry[] }, JournalError, {}>; unsent(remoteId: string): Op<Entry[], JournalError, {}>; ack(remoteId: string, acks: readonly RemoteAck[]): Op<void, JournalError, {}>; changes: AsyncIterable<Entry> }`; with a sync engine it is the engine's document: `const doc = new Y.Doc()`
- `EventJournal.makeEntryIdUnsafe` → `import { v7 as uuidv7 } from 'uuid'; const id = uuidv7() as EntryId`; with a fixed time: `uuidv7({ msecs })`
- `EventJournal.warnIfAhead` → `const aheadMs = entryMillis(latest) - now(); if (aheadMs > 86_400_000) deps.log.warn('entry id ahead of local clock', { hours: Math.round(aheadMs / 3_600_000), entryId: latest })`
- `EventJournal.makeEntries` → `const entries = items.map((item) => ({ id: uuidv7() as EntryId, ...item }))`
- `EventJournal.makeMemory` → A fake of your port for tests: `const journal = memoryJournal()` (an array, a `Map` by id and a `Map` of per-remote cursors, about forty lines), passed as `fakeDeps({ journal })`
- `EventJournal.makeIndexedDb` → `const db = await openDB('journal', 2, { upgrade(db) { const s = db.createObjectStore('entries', { keyPath: 'id' }); s.createIndex('event', 'event') } }); const journal = indexedDbJournal(db)`

**Provided by better-effect** (1)

- `EventJournal.EventJournalError` → `class JournalError extends NamedError('JournalError')<{ method: string; cause: unknown }> {}` (`core`)

## Use these instead

Before installing anything: check whether the product needs an append-only journal, or just a table with an `updated_at` column.

- [idb](https://www.npmjs.com/package/idb): promise wrapper over IndexedDB for a hand-written journal. Fits because: tiny, typed, every call is awaitable so it wraps in `airlock` directly.
- [uuid](https://www.npmjs.com/package/uuid): UUID v7 ids that sort by time. Fits because: plain functions, works in browsers, Node and Workers.
- [yjs](https://www.npmjs.com/package/yjs): a CRDT document that is its own journal, with updates as bytes. Fits because: framework-free; you send and apply `Uint8Array` updates with whatever transport you like.

## Notes and gaps

- The journal contract is the engine's core and goes with it (out of scope). The pieces with general value are small and already covered: ids (`uuid`), ordering (string compare), per-store exclusion (`semaphore`), change feed (`topic` or an async iterable), typed failure (`NamedError`).
- `write` upstream takes a callback effect and commits the entry only if it succeeds. In the recipe that is one database transaction around `append` plus the handler; with IndexedDB keep the handler synchronous inside the transaction or write a compensating delete on failure.
- Ids are strings here. Upstream keeps 16 raw bytes for compact storage and wire size; if that matters, store `Uint8Array` and convert at the edges with `uuid`'s `parse` and `stringify`.
- Conflict detection on import (entries for the same event and primary key that are newer than the incoming one) is a query on `(event, primaryKey, id)`; index those columns.

---
<!-- file: api/packages/effect/eventlog/EventLog.md -->

# packages/effect/eventlog/EventLog → better-effect

Upstream purpose: The client-side engine of the event log. It encodes a typed event, appends it to the journal, runs the registered handler inside an optional transaction wrapper and invalidates reactive queries. A registry collects handlers, compactors, remotes and reactivity keys; for every registered remote the engine runs a sync loop that pushes unsent entries, pulls and replays remote entries with their conflicts, and can drive remote compaction. Also the identity (public key plus secret) with its string encoding, and the builder that makes sure every event of a group has a handler.

Module disposition: out-of-scope → a sync engine library; for an app-owned log, one `write(event, payload)` op over the `Journal` port and a `handlers` record, wired with `wire`

Package fate: see package summary (`eventlog/index`): the `effect/eventlog` subpath is out of scope (DL-05; G2 lists no sync recipe)

## Exports (27)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `EventLog` | class | `out-of-scope` | App-owned write path: `const write = <K extends keyof Events>(event: K, input: unknown) => op<{ errors: ParseError \| JournalError \| AppError; deps: LogDeps }>('write')(async ({ use, deps }) => { const payload = await use(decode(events[event].payload)(input)); const [entry] = await use(deps.journal.append([{ event, primaryKey: events[event].key(payload), payload: encode(payload) }])); return use(handlers[event](payload, { entry, conflicts: [] })) })`; or the engine's own call, e.g. `doc.getMap('todos').set(id, todo)` | Member by member: `writeMany` → `append` with several items then a `for` loop over handlers; `entries` → `deps.journal.entries()`; `destroy` → delete the database; `compact` → the engine's snapshot call or the fold shown at `groupCompaction` |
| `Registry` | class | `not-needed` | Plain values in module scope or `deps`: the `handlers` record, a `compactors` record, an array of remotes. One sync task per remote: `group.spawn(syncWith(remote), { key: remote.id })` inside `scope(…, { onExit: 'abort' })` | A mutable registry service existed so layers could register into it. A keyed `spawn` replaces the previous task for that remote (conventions), or use `taskMap` (N-C09-02) |
| `layerRegistry` | const | `not-needed` | Nothing: `const handlers = { … } satisfies HandlersFor<typeof events>` | No layers (CC-08); the composition root is `wire({ … })` |
| `Identity` | class | `not-needed` | `type Identity = { publicKey: string; privateKey: Redacted<Uint8Array> }` as a key in `deps` | No service tag for a value (CC-03). `redacted`/`reveal` are the `@better-effect/config` proposal |
| `SchemaTypeId` | type | `not-needed` | Nothing to write: `const events = { ...todoEvents, ...userEvents } as const` | No runtime brand keys: a plain object in a record is the definition |
| `SchemaTypeId` | const | `not-needed` | Nothing to write | No runtime brand keys: a plain object in a record is the definition |
| `isEventLogSchema` | const | `not-needed` | Nothing to check | The record is typed where it is declared |
| `EventLogSchema` | interface | `platform` | `type Events = typeof events` | The record's own type |
| `schema` | const | `platform` | `const events = { ...todoEvents, ...userEvents } as const` | Object spread combines groups |
| `HandlersTypeId` | type | `not-needed` | Nothing to write | No runtime brand keys: a plain object in a record is the definition |
| `HandlersTypeId` | const | `not-needed` | Nothing to write | No runtime brand keys: a plain object in a record is the definition |
| `Handlers` | interface | `platform` | `const handlers = { todoAdded: (p, { entry, conflicts }) => op<{ errors: DbError; deps: { db: Db } }>('todoAdded')(async ({ deps }) => { await deps.db.insertTodo(p) }), todoDone: … } satisfies HandlersFor<typeof events>` | The chained `.handle(tag, fn)` builder removed a tag from a type-level set each call. `satisfies` checks the same thing: a missing or misspelt key is a compile error naming the key |
| `Handlers` | namespace | `not-needed` | `ErrorOf`, `ValueOf` and `Deps` from `@better-effect/core` on the handler ops; exhaustiveness from `satisfies` | `ValidateReturn` produced a string-literal error message type; the compiler's own "property is missing" does that job |
| `CurrentStoreId` | class | `not-needed` | A parameter: `write('todoAdded', input, { storeId })`, or a field `storeId` in `deps` when one process serves one store | No ambient references for app data (CC-03); the default was the literal `'default'` |
| `HandlerTransaction` | class | `not-needed` | Wrap at the call site: `await db.transaction(async (tx) => unwrap(await run(handlers[event](payload, meta), { ...deps, db: tx })))` | A context reference holding a wrapper function becomes the wrapper function, called. With Drizzle or Kysely this is the recipe's transaction helper (the SQL recipe (`airlocks/sql.ts`)) |
| `IdentitySchema` | const | `standard` | `const IdentitySchema = z.object({ publicKey: z.string(), privateKey: z.pipe(z.base64(), z.transform((s) => redacted(Uint8Array.fromBase64(s)))) })` | `v` is the project's Standard Schema validator (valibot spelling). `Uint8Array.fromBase64` is ES2026; on older runtimes `Buffer.from(s, 'base64')` |
| `decodeIdentityString` | const | `platform` | `const raw = JSON.parse(new TextDecoder().decode(Uint8Array.fromBase64(text, { alphabet: 'base64url' }))); const identity = unwrap(await run(decode(IdentitySchema)(raw), {}))` | base64url → UTF-8 → JSON → validate; upstream throws on bad input, here it is a `ParseError` Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64url'))`. |
| `encodeIdentityString` | const | `platform` | `new TextEncoder().encode(JSON.stringify({ publicKey: id.publicKey, privateKey: reveal(id.privateKey).toBase64() })).toBase64({ alphabet: 'base64url', omitPadding: true })` | `reveal` marks the one place the secret leaves its wrapper Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('base64url')`. |
| `makeIdentity` | const | `platform` | `const identity = { publicKey: crypto.randomUUID(), privateKey: redacted(crypto.getRandomValues(new Uint8Array(32))) }` | Upstream's "public key" is a random UUID naming the identity; the 32 random bytes are the root secret from which the real keys are derived |
| `group` | const | `not-needed` | The `handlers` record, imported by the write path; with dependencies: `wire({ handlers: ({ db }: { db: Db }) => makeHandlers(db) })` | No layers (CC-08); the composition root is `wire({ … })`. Handlers that need deps declare them in their op spec instead of capturing a context |
| `groupBatchCompaction` | const | `out-of-scope` | With a CRDT engine, a snapshot: `const snapshot = Y.encodeStateAsUpdate(doc)`. Own log: a function `compact(entries: readonly Entry[]): NewEntry[]` called on the unsent backlog before pushing | Compaction replaces runs of entries with fewer equivalent ones. Upstream hands the callback `write` and `forward`; a pure function returning the replacement list is easier to test |
| `groupCompaction` | const | `out-of-scope` | `const latest = Object.values(Object.groupBy(entries, (e) => e.primaryKey)).map((group) => group!.at(-1)!)` for last-write-wins per key | `Object.groupBy` is ES2024. Merge instead of pick-last where events are patches |
| `groupReactivity` | const | `out-of-scope` | After a write or a replay: `queryClient.invalidateQueries({ queryKey: ['todos'] })`; or subscribe to the engine: `doc.getMap('todos').observe(() => rerender())` | Invalidation keys per event tag are a lookup table: `const keys = { todoAdded: ['todos'], todoDone: ['todos'] }` |
| `makeReplayFromRemote` | const | `out-of-scope` | `for (const { entry, conflicts } of incoming) { const payload = await use(decode(events[entry.event].payload)(unpack(entry.payload))); await use(handlers[entry.event](payload, { entry, conflicts })) }` | A loop over imported entries calling the same handlers as local writes. Unknown tags: skip and log. With a CRDT engine replay is `Y.applyUpdate(doc, update)` |
| `layerEventLog` | const | `not-needed` | `wire({ journal: () => indexedDbJournal(db), identity: () => loadIdentity(), log: ({ journal, identity }: { journal: Journal; identity: Identity }) => makeLog({ journal, identity, handlers }) })` | No layers (CC-08); the composition root is `wire({ … })` |
| `layer` | const | `not-needed` | Same `wire({ … })` call; there is no separate step that merges handler layers in | No layers (CC-08); the composition root is `wire({ … })` |
| `makeClient` | const | `not-needed` | The `write` function is already typed by tag: `await use(write('todoAdded', { id, title }))` | A second typed facade over a typed function |

## You already have this

A local-first sync engine with pluggable storage, replay, conflict hand-off and compaction, shipped as a submodule of a utility library. It would like you to describe it with seven layers.

**Already in the language or runtime** (`platform`, 6)

- `EventLog.EventLogSchema` (interface) → `type Events = typeof events`
- `EventLog.schema` → `const events = { ...todoEvents, ...userEvents } as const`
- `EventLog.Handlers` (interface) → `const handlers = { todoAdded: (p, { entry, conflicts }) => op<{ errors: DbError; deps: { db: Db } }>('todoAdded')(async ({ deps }) => { await deps.db.insertTodo(p) }), todoDone: … } satisfies HandlersFor<typeof events>`
- `EventLog.decodeIdentityString` → `const raw = JSON.parse(new TextDecoder().decode(Uint8Array.fromBase64(text, { alphabet: 'base64url' }))); const identity = unwrap(await run(decode(IdentitySchema)(raw), {}))` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64url'))`)
- `EventLog.encodeIdentityString` → `new TextEncoder().encode(JSON.stringify({ publicKey: id.publicKey, privateKey: reveal(id.privateKey).toBase64() })).toBase64({ alphabet: 'base64url', omitPadding: true })` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('base64url')`)
- `EventLog.makeIdentity` → `const identity = { publicKey: crypto.randomUUID(), privateKey: redacted(crypto.getRandomValues(new Uint8Array(32))) }`

**Covered by an open standard** (`standard`, 1)

- `EventLog.IdentitySchema` → `const IdentitySchema = z.object({ publicKey: z.string(), privateKey: z.pipe(z.base64(), z.transform((s) => redacted(Uint8Array.fromBase64(s)))) })` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`)

**The concept is gone; write this instead** (`not-needed`, 15)

- `EventLog.Registry` → Plain values in module scope or `deps`: the `handlers` record, a `compactors` record, an array of remotes. One sync task per remote: `group.spawn(syncWith(remote), { key: remote.id })` inside `scope(…, { onExit: 'abort' })`
- `EventLog.layerRegistry` → Nothing: `const handlers = { … } satisfies HandlersFor<typeof events>`
- `EventLog.Identity` → `type Identity = { publicKey: string; privateKey: Redacted<Uint8Array> }` as a key in `deps`
- `EventLog.SchemaTypeId` (type) → Nothing to write: `const events = { ...todoEvents, ...userEvents } as const`
- `EventLog.SchemaTypeId` → Nothing to write
- `EventLog.isEventLogSchema` → Nothing to check
- `EventLog.HandlersTypeId` (type) → Nothing to write
- `EventLog.HandlersTypeId` → Nothing to write
- `EventLog.Handlers` (namespace) → `ErrorOf`, `ValueOf` and `Deps` from `@better-effect/core` on the handler ops; exhaustiveness from `satisfies`
- `EventLog.CurrentStoreId` → A parameter: `write('todoAdded', input, { storeId })`, or a field `storeId` in `deps` when one process serves one store
- `EventLog.HandlerTransaction` → Wrap at the call site: `await db.transaction(async (tx) => unwrap(await run(handlers[event](payload, meta), { ...deps, db: tx })))`
- `EventLog.group` → The `handlers` record, imported by the write path; with dependencies: `wire({ handlers: ({ db }: { db: Db }) => makeHandlers(db) })`
- `EventLog.layerEventLog` → `wire({ journal: () => indexedDbJournal(db), identity: () => loadIdentity(), log: ({ journal, identity }: { journal: Journal; identity: Identity }) => makeLog({ journal, identity, handlers }) })`
- `EventLog.layer` → Same `wire({ … })` call; there is no separate step that merges handler layers in
- `EventLog.makeClient` → The `write` function is already typed by tag: `await use(write('todoAdded', { id, title }))`

**Not ours to ship; write or use this instead** (`out-of-scope`, 5)

- `EventLog.EventLog` → App-owned write path: `const write = <K extends keyof Events>(event: K, input: unknown) => op<{ errors: ParseError | JournalError | AppError; deps: LogDeps }>('write')(async ({ use, deps }) => { const payload = await use(decode(events[event].payload)(input)); const [entry] = await use(deps.journal.append([{ event, primaryKey: events[event].key(payload), payload: encode(payload) }])); return use(handlers[event](payload, { entry, conflicts: [] })) })`; or the engine's own call, e.g. `doc.getMap('todos').set(id, todo)`
- `EventLog.groupBatchCompaction` → With a CRDT engine, a snapshot: `const snapshot = Y.encodeStateAsUpdate(doc)`. Own log: a function `compact(entries: readonly Entry[]): NewEntry[]` called on the unsent backlog before pushing
- `EventLog.groupCompaction` → `const latest = Object.values(Object.groupBy(entries, (e) => e.primaryKey)).map((group) => group!.at(-1)!)` for last-write-wins per key
- `EventLog.groupReactivity` → After a write or a replay: `queryClient.invalidateQueries({ queryKey: ['todos'] })`; or subscribe to the engine: `doc.getMap('todos').observe(() => rerender())`
- `EventLog.makeReplayFromRemote` → `for (const { entry, conflicts } of incoming) { const payload = await use(decode(events[entry.event].payload)(unpack(entry.payload))); await use(handlers[entry.event](payload, { entry, conflicts })) }`

## Use these instead

Sync engines are a product category with funding rounds. Borrow one; do not grow one in `node_modules/effect`.

- [yjs](https://www.npmjs.com/package/yjs): CRDT documents with offline edits and automatic merge. Fits because: no framework, no runtime; updates are `Uint8Array`s you move with your own ops and `AbortSignal`s.
- [tinybase](https://www.npmjs.com/package/tinybase): reactive local store with persisters and synchronizers (IndexedDB, SQLite, WebSocket). Fits because: plain objects and listeners, MIT, promise-based persistence that wraps in `airlock`.
- [@electric-sql/client](https://www.npmjs.com/package/@electric-sql/client): read-path sync of Postgres tables into the client over HTTP. Fits because: the server of record stays your Postgres; the client is an async stream of shape changes.

## Notes and gaps

- Decision for the area is recorded in `eventlog/index`. Suggested docs page (C14 convention): "Local-first sync: bring a sync engine", with the recipe from this file for teams that really want their own log.
- What better-effect contributes when you do run your own log: typed failures on the write path (`ParseError | JournalError | …`), `scope`/keyed `spawn` for one cancellable sync task per remote, `retry` from `@better-effect/schedule` around reconnects, `semaphore(1)` per store, `withSpan('eventlog.write', write(…))` for spans.
- Upstream replays remote entries through the same handlers and passes the newer local entries for the same key as `conflicts`. Keep that argument in the recipe's `meta`; it is the only hook for resolving concurrent edits without a CRDT.
- Remote compaction (client downloads its own encrypted backlog, compacts it and uploads a snapshot that the server swaps in) has no small recipe. If that requirement is real, it is a strong sign to adopt an engine that has it.
- `Uint8Array.prototype.toBase64` / `Uint8Array.fromBase64` (ES2026) are used in the identity snippets; they are in current browsers and in recent Node, Bun and Deno. Older targets: `Buffer` or a base64 helper.

---
<!-- file: api/packages/effect/eventlog/EventLogEncryption.md -->

# packages/effect/eventlog/EventLogEncryption → better-effect

Upstream purpose: Client-side encryption for journal entries. Entries are grouped into size-capped batches, serialised and sealed with AES-256-GCM under a key derived from the identity's root secret; the store id and the entry ids are bound in as associated data. Decryption reverses this and checks that the decrypted ids match the declared ones. The service also offers SHA-256 and identity generation, with constructors over upstream's crypto services or directly over a Web Crypto instance.

Module disposition: platform → Web Crypto (`crypto.subtle` AES-GCM and SHA-256, `crypto.getRandomValues`), called from three small functions

Package fate: see package summary (`eventlog/index`): the `effect/eventlog` subpath is out of scope (DL-05; G2 lists no sync recipe)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `EncryptedBatch` | const | `standard` | `const EncryptedBatch = z.object({ entryIds: z.array(EntryId).check(z.minLength(1)), iv: z.instanceof(Uint8Array), encryptedBatch: z.instanceof(Uint8Array) })` | `v` is the project's Standard Schema validator (valibot spelling) |
| `EncryptedBatch` | interface | `standard` | `type EncryptedBatch = z.output<typeof EncryptedBatch>` | Inferred from the validator |
| `EncryptedRemoteBatch` | interface | `standard` | `type EncryptedRemoteBatch = z.output<typeof EncryptedRemoteBatch>` | Inferred from the validator |
| `EncryptedRemoteBatch` | const | `standard` | `const EncryptedRemoteBatch = EncryptedBatch.extend({ sequence: z.int().check(z.gte(0)) })` | The server adds the sequence of the first entry in the batch |
| `EventLogEncryption` | class | `platform` | `const iv = crypto.getRandomValues(new Uint8Array(12)); const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, bytes))`; open: `await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, sealed)`; hash: `await crypto.subtle.digest('SHA-256', data)` | Member by member: `encrypt`, `decrypt`, `sha256` as shown; `generateIdentity` → see `EventLog.makeIdentity`. A failed decrypt rejects with `OperationError`: map it with `airlock({ classify: (cause) => new DecryptFailed({ cause }) })(…)` instead of letting it be a defect |
| `make` | const | `platform` | `const key = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', labelled(rootSecret)), 'AES-GCM', false, ['encrypt', 'decrypt'])`, then two functions closing over `key` | Upstream derives the key as SHA-256 over a label, a zero byte and the root secret. For a new design prefer `crypto.subtle.deriveKey({ name: 'HKDF', … })` |
| `layer` | const | `not-needed` | `wire({ sealer: ({ identity }: { identity: Identity }) => makeSealer(identity) })` | No layers (CC-08); the composition root is `wire({ … })` |
| `makeEncryptionSubtle` | const | `platform` | A parameter with a default: `const makeSealer = (identity: Identity, c: Crypto = globalThis.crypto) => …` | Passing another `Crypto` (tests, polyfills) is an argument, not a layer |
| `layerSubtle` | const | `not-needed` | `wire({ sealer: ({ identity }: { identity: Identity }) => makeSealer(identity) })` | No layers (CC-08); the composition root is `wire({ … })`; Web Crypto is the default, not an option to wire |

## You already have this

A service, two schemas and four constructors around `crypto.subtle.encrypt`. The platform call takes three arguments.

**Already in the language or runtime** (`platform`, 3)

- `EventLogEncryption.EventLogEncryption` → `const iv = crypto.getRandomValues(new Uint8Array(12)); const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, bytes))`; open: `await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, sealed)`; hash: `await crypto.subtle.digest('SHA-256', data)`
- `EventLogEncryption.make` → `const key = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', labelled(rootSecret)), 'AES-GCM', false, ['encrypt', 'decrypt'])`, then two functions closing over `key`
- `EventLogEncryption.makeEncryptionSubtle` → A parameter with a default: `const makeSealer = (identity: Identity, c: Crypto = globalThis.crypto) => …`

**Covered by an open standard** (`standard`, 4)

- `EventLogEncryption.EncryptedBatch` → `const EncryptedBatch = z.object({ entryIds: z.array(EntryId).check(z.minLength(1)), iv: z.instanceof(Uint8Array), encryptedBatch: z.instanceof(Uint8Array) })`
- `EventLogEncryption.EncryptedBatch` (interface) → `type EncryptedBatch = z.output<typeof EncryptedBatch>`
- `EventLogEncryption.EncryptedRemoteBatch` (interface) → `type EncryptedRemoteBatch = z.output<typeof EncryptedRemoteBatch>`
- `EventLogEncryption.EncryptedRemoteBatch` → `const EncryptedRemoteBatch = EncryptedBatch.extend({ sequence: z.int().check(z.gte(0)) })`

**The concept is gone; write this instead** (`not-needed`, 2)

- `EventLogEncryption.layer` → `wire({ sealer: ({ identity }: { identity: Identity }) => makeSealer(identity) })`
- `EventLogEncryption.layerSubtle` → `wire({ sealer: ({ identity }: { identity: Identity }) => makeSealer(identity) })`

## Use these instead

AES-GCM has been in every browser, Node, Deno, Bun and Workers for years. It did not need a service tag to get there.

- Nothing to install: `crypto.subtle` (`encrypt`, `decrypt`, `digest`, `importKey`, `deriveKey`) and `crypto.getRandomValues`
- [@noble/ciphers](https://www.npmjs.com/package/@noble/ciphers): audited pure-JS AEADs (AES-GCM, XChaCha20-Poly1305) where Web Crypto is missing or a longer nonce is wanted. Fits because: synchronous functions over `Uint8Array`, zero dependencies, MIT.
- [@noble/hashes](https://www.npmjs.com/package/@noble/hashes): SHA-2, HKDF and friends in pure JS. Fits because: same style; handy for synchronous key derivation in tests.

## Notes and gaps

- Associated data upstream is the length-prefixed store id followed by the 16-byte entry ids. Keep that idea if you build your own: it stops a server from replaying a batch into another store or relabelling its ids.
- Batch limits upstream: at most 100 entries and about 256 kB of payload per batch. A `for` loop that starts a new batch when either limit would be exceeded is the whole algorithm.
- Random 96-bit nonces with AES-GCM are safe only for a bounded number of messages per key. An engine that encrypts a long-lived log under one key should rotate keys or use an extended-nonce AEAD; that is one more reason to prefer a maintained engine.
- Secrets stay wrapped: `redacted(bytes)` on the identity, `reveal(identity.privateKey)` only inside key derivation (Q-C11-01 covers wiping).

---
<!-- file: api/packages/effect/eventlog/EventLogMessage.md -->

# packages/effect/eventlog/EventLogMessage → better-effect

Upstream purpose: The wire protocol between an event-log client and its remote server: the store-id brand, the protocol error, the authentication middleware marker, the hello and authenticate handshake, write requests (whole or chunked, encrypted or plaintext) with their acknowledgements, a streaming changes request, and a second group of RPCs for staged remote compaction (status, begin, input headers, fetch, upload part, abort, commit). Large payloads are split into 512 kB chunks and joined again by helper methods.

Module disposition: out-of-scope → the protocol of the sync engine you adopt; for an app-owned protocol, an oRPC contract of Standard Schema validators served through the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)

Package fate: see package summary (`eventlog/index`): the `effect/eventlog` subpath is out of scope (DL-05; G2 lists no sync recipe)

## Exports (35)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `StoreIdTypeId` | type | `not-needed` | Nothing to write: `const StoreId = z.string().brand<'StoreId'>()` | The validator owns branding |
| `StoreIdTypeId` | const | `not-needed` | Nothing to write | No runtime brand key |
| `StoreId` | type | `standard` | `type StoreId = z.output<typeof StoreId>` | Inferred from the validator |
| `StoreId` | const | `standard` | `const StoreId = z.string().brand<'StoreId'>()` | `v` is the project's Standard Schema validator (valibot spelling) |
| `EventLogProtocolError` | class | `core` | `class ProtocolError extends NamedError('ProtocolError')<{ requestTag: string; code: 'Unauthorized' \| 'Forbidden' \| 'NotFound' \| 'InvalidRequest' \| 'InternalServerError'; message: string; publicKey?: string; storeId?: string }> {}` | In-process it is a `NamedError` failure. Across the wire it is the RPC library's typed error (oRPC `.errors({ FORBIDDEN: { … } })`); schema-backed `NamedError` for cross-process use is Q-C11-09 |
| `EventLogAuthentication` | class | `out-of-scope` | `const authed = os.use(({ context, next }) => { if (!context.identity) throw new ORPCError('FORBIDDEN'); return next({ context: { identity: context.identity } }) })` | An oRPC middleware that narrows the context. The protocol belongs to the engine. An RPC of your own is one entry in an oRPC contract (the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) |
| `HelloResponse` | class | `standard` | `const HelloResponse = z.object({ remoteId: RemoteId, challenge: z.instanceof(Uint8Array), firstSequence: z.optional(z.int().check(z.gte(0))), compaction: z.optional(z.literal(true)) })` | A plain validated object, no class |
| `HelloRpc` | class | `out-of-scope` | `hello: oc.output(HelloResponse)` in the contract | The protocol belongs to the engine. An RPC of your own is one entry in an oRPC contract (the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) |
| `Authenticate` | class | `standard` | `const Authenticate = z.object({ publicKey: z.string(), signingPublicKey: z.instanceof(Uint8Array), signature: z.instanceof(Uint8Array), algorithm: z.literal('Ed25519') })` | `v` is the project's Standard Schema validator (valibot spelling) |
| `AuthenticateRpc` | class | `out-of-scope` | `authenticate: oc.input(Authenticate)` | The protocol belongs to the engine. An RPC of your own is one entry in an oRPC contract (the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) |
| `SingleMessage` | class | `platform` | Send the bytes: `socket.send(data)`, or return them as the response body | A wrapper that says "this fits in one frame". With HTTP bodies and Web Streams there is no frame limit to announce |
| `ChunkedMessage` | class | `platform` | Split: `for (let i = 0; i < data.byteLength; i += 512_000) send({ id, index: i / 512_000, total, data: data.subarray(i, i + 512_000) })`; join: `new Uint8Array(await new Blob(parts).arrayBuffer())` | Needed only on transports with a frame-size limit. A streamed request body (`ReadableStream`) removes the need |
| `WriteAck` | const | `standard` | `const WriteAck = z.object({ entryId: EntryId, sequence: z.int().check(z.gte(0)) })` | `v` is the project's Standard Schema validator (valibot spelling) |
| `WriteAck` | type | `standard` | `type WriteAck = z.output<typeof WriteAck>` | Inferred from the validator |
| `WriteChunkedRpc` | class | `out-of-scope` | No separate RPC: the same `write` procedure with a streamed body, or chunk at the socket layer as shown at `ChunkedMessage` | The protocol belongs to the engine. An RPC of your own is one entry in an oRPC contract (the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) |
| `WriteEntries` | class | `standard` | `const WriteEntries = z.object({ publicKey: z.string(), storeId: StoreId, batches: z.array(EncryptedBatch) })`; bytes: `encode(value)` / `decode(bytes)` from `@msgpack/msgpack`, then `decode(WriteEntries)(raw)` | The static codec helpers on the class become the codec library plus the validator |
| `WriteEntriesUnencrypted` | class | `standard` | `const WriteEntriesPlain = z.object({ publicKey: z.string(), storeId: StoreId, entries: z.array(Entry) })` | Same shape with plaintext entries |
| `WriteSingleRpc` | class | `out-of-scope` | `write: oc.input(WriteEntries).output(z.array(WriteAck))` | The protocol belongs to the engine. An RPC of your own is one entry in an oRPC contract (the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) |
| `ChangesRpc` | class | `out-of-scope` | `changes: oc.input(z.object({ publicKey: z.string(), storeId: StoreId, startSequence: z.int().check(z.gte(0)) })).output(eventIterator(z.array(EncryptedRemoteBatch)))`; handler: `async function* ({ input, signal }) { for await (const batch of store.changes(input, signal)) yield batch }` | A streaming RPC is an async generator in oRPC; the client consumes it with `for await` and stops it with its `AbortSignal` |
| `EventLogRemoteRpcs` | class | `out-of-scope` | `const contract = { hello, authenticate, write, changes }` | A contract is an object of procedures. The protocol belongs to the engine. An RPC of your own is one entry in an oRPC contract (the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) |
| `CompactionStatus` | class | `standard` | `const CompactionStatus = z.object({ wanted: z.boolean(), head: z.int() })` | `v` is the project's Standard Schema validator (valibot spelling) |
| `CompactionStatusRpc` | class | `out-of-scope` | `compactionStatus: oc.input(z.object({ publicKey: z.string(), storeId: StoreId })).output(CompactionStatus)` | The protocol belongs to the engine. An RPC of your own is one entry in an oRPC contract (the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) |
| `CompactionBeginResult` | const | `standard` | `const CompactionBeginResult = z.discriminatedUnion('kind', [z.object({ kind: z.literal('started'), stageId: z.string() }), z.object({ kind: z.literal('busy') }), z.object({ kind: z.literal('notWanted') })])` | Data unions use a `kind` discriminant; failures are told apart by the platform `name` field (DL-58) |
| `CompactionBeginResult` | type | `standard` | `type CompactionBeginResult = z.output<typeof CompactionBeginResult>` | Inferred from the validator |
| `CompactionBeginRpc` | class | `out-of-scope` | `compactionBegin: oc.input(z.object({ publicKey: z.string(), storeId: StoreId })).output(CompactionBeginResult)` | The protocol belongs to the engine. An RPC of your own is one entry in an oRPC contract (the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) |
| `CompactionInputHeader` | const | `standard` | `const CompactionInputHeader = z.object({ sequence: z.int().check(z.gte(0)), entryIds: z.array(EntryId).check(z.minLength(1)) })` | `v` is the project's Standard Schema validator (valibot spelling) |
| `CompactionInputHeader` | type | `standard` | `type CompactionInputHeader = z.output<typeof CompactionInputHeader>` | Inferred from the validator |
| `CompactionInputRpc` | class | `out-of-scope` | `const Stage = z.object({ publicKey: z.string(), storeId: StoreId, stageId: z.string() })`; `compactionInput: oc.input(Stage).output(eventIterator(z.array(CompactionInputHeader)))` | Streaming RPC as an async generator. The protocol belongs to the engine. An RPC of your own is one entry in an oRPC contract (the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) |
| `CompactionFetchRpc` | class | `out-of-scope` | `compactionFetch: oc.input(Stage.extend({ batches: z.array(z.int().check(z.gte(0))) })).output(eventIterator(z.array(EncryptedRemoteBatch)))` | The protocol belongs to the engine. An RPC of your own is one entry in an oRPC contract (the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) |
| `CompactionPartRpc` | class | `out-of-scope` | `compactionPart: oc.input(Stage.extend({ index: z.int(), total: z.int(), data: z.instanceof(Uint8Array) }))` | Upload of one piece of a snapshot segment. The protocol belongs to the engine. An RPC of your own is one entry in an oRPC contract (the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) |
| `CompactionAbortRpc` | class | `out-of-scope` | `compactionAbort: oc.input(Stage)`; on the client call it from cleanup: `await using stage = await beginStage()` with an async disposer | Releasing a stage on every exit path is `await using` (Resources and cleanup) |
| `CompactionResult` | const | `standard` | `const CompactionResult = z.discriminatedUnion('kind', [z.object({ kind: z.literal('snapshot'), segmentCount: z.int().check(z.gte(0)) }), z.object({ kind: z.literal('noOp') })])` | Data unions use a `kind` discriminant; failures are told apart by the platform `name` field (DL-58) |
| `CompactionResult` | type | `standard` | `type CompactionResult = z.output<typeof CompactionResult>` | Inferred from the validator |
| `CompactionCommitRpc` | class | `out-of-scope` | `compactionCommit: oc.input(Stage.extend({ result: CompactionResult })).output(z.enum(['committed', 'superseded']))` | The protocol belongs to the engine. An RPC of your own is one entry in an oRPC contract (the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) |
| `EventLogCompactionRpcs` | class | `out-of-scope` | `const compactionContract = { compactionStatus, compactionBegin, compactionInput, compactionFetch, compactionPart, compactionAbort, compactionCommit }`; merge: `{ ...contract, ...compactionContract }` | Merging RPC groups is object spread |

## You already have this

Thirty-five exports of protocol for one product's sync server. If you are not running that server, you need none of them; if you are writing your own, a contract object is a page.

**Already in the language or runtime** (`platform`, 2)

- `EventLogMessage.SingleMessage` → Send the bytes: `socket.send(data)`, or return them as the response body
- `EventLogMessage.ChunkedMessage` → Split: `for (let i = 0; i < data.byteLength; i += 512_000) send({ id, index: i / 512_000, total, data: data.subarray(i, i + 512_000) })`; join: `new Uint8Array(await new Blob(parts).arrayBuffer())`

**Covered by an open standard** (`standard`, 15)

- `EventLogMessage.StoreId` (type) → `type StoreId = z.output<typeof StoreId>`
- `EventLogMessage.StoreId` → `const StoreId = z.string().brand<'StoreId'>()`
- `EventLogMessage.HelloResponse` → `const HelloResponse = z.object({ remoteId: RemoteId, challenge: z.instanceof(Uint8Array), firstSequence: z.optional(z.int().check(z.gte(0))), compaction: z.optional(z.literal(true)) })`
- `EventLogMessage.Authenticate` → `const Authenticate = z.object({ publicKey: z.string(), signingPublicKey: z.instanceof(Uint8Array), signature: z.instanceof(Uint8Array), algorithm: z.literal('Ed25519') })`
- `EventLogMessage.WriteAck` → `const WriteAck = z.object({ entryId: EntryId, sequence: z.int().check(z.gte(0)) })`
- `EventLogMessage.WriteAck` (type) → `type WriteAck = z.output<typeof WriteAck>`
- `EventLogMessage.WriteEntries` → `const WriteEntries = z.object({ publicKey: z.string(), storeId: StoreId, batches: z.array(EncryptedBatch) })`; bytes: `encode(value)` / `decode(bytes)` from `@msgpack/msgpack`, then `decode(WriteEntries)(raw)`
- `EventLogMessage.WriteEntriesUnencrypted` → `const WriteEntriesPlain = z.object({ publicKey: z.string(), storeId: StoreId, entries: z.array(Entry) })`
- `EventLogMessage.CompactionStatus` → `const CompactionStatus = z.object({ wanted: z.boolean(), head: z.int() })`
- `EventLogMessage.CompactionBeginResult` → `const CompactionBeginResult = z.discriminatedUnion('kind', [z.object({ kind: z.literal('started'), stageId: z.string() }), z.object({ kind: z.literal('busy') }), z.object({ kind: z.literal('notWanted') })])`
- `EventLogMessage.CompactionBeginResult` (type) → `type CompactionBeginResult = z.output<typeof CompactionBeginResult>`
- `EventLogMessage.CompactionInputHeader` → `const CompactionInputHeader = z.object({ sequence: z.int().check(z.gte(0)), entryIds: z.array(EntryId).check(z.minLength(1)) })`
- `EventLogMessage.CompactionInputHeader` (type) → `type CompactionInputHeader = z.output<typeof CompactionInputHeader>`
- `EventLogMessage.CompactionResult` → `const CompactionResult = z.discriminatedUnion('kind', [z.object({ kind: z.literal('snapshot'), segmentCount: z.int().check(z.gte(0)) }), z.object({ kind: z.literal('noOp') })])`
- `EventLogMessage.CompactionResult` (type) → `type CompactionResult = z.output<typeof CompactionResult>`

**The concept is gone; write this instead** (`not-needed`, 2)

- `EventLogMessage.StoreIdTypeId` (type) → Nothing to write: `const StoreId = z.string().brand<'StoreId'>()`
- `EventLogMessage.StoreIdTypeId` → Nothing to write

**Not ours to ship; write or use this instead** (`out-of-scope`, 15)

- `EventLogMessage.EventLogAuthentication` → `const authed = os.use(({ context, next }) => { if (!context.identity) throw new ORPCError('FORBIDDEN'); return next({ context: { identity: context.identity } }) })`
- `EventLogMessage.HelloRpc` → `hello: oc.output(HelloResponse)` in the contract
- `EventLogMessage.AuthenticateRpc` → `authenticate: oc.input(Authenticate)`
- `EventLogMessage.WriteChunkedRpc` → No separate RPC: the same `write` procedure with a streamed body, or chunk at the socket layer as shown at `ChunkedMessage`
- `EventLogMessage.WriteSingleRpc` → `write: oc.input(WriteEntries).output(z.array(WriteAck))`
- `EventLogMessage.ChangesRpc` → `changes: oc.input(z.object({ publicKey: z.string(), storeId: StoreId, startSequence: z.int().check(z.gte(0)) })).output(eventIterator(z.array(EncryptedRemoteBatch)))`; handler: `async function* ({ input, signal }) { for await (const batch of store.changes(input, signal)) yield batch }`
- `EventLogMessage.EventLogRemoteRpcs` → `const contract = { hello, authenticate, write, changes }`
- `EventLogMessage.CompactionStatusRpc` → `compactionStatus: oc.input(z.object({ publicKey: z.string(), storeId: StoreId })).output(CompactionStatus)`
- `EventLogMessage.CompactionBeginRpc` → `compactionBegin: oc.input(z.object({ publicKey: z.string(), storeId: StoreId })).output(CompactionBeginResult)`
- `EventLogMessage.CompactionInputRpc` → `const Stage = z.object({ publicKey: z.string(), storeId: StoreId, stageId: z.string() })`; `compactionInput: oc.input(Stage).output(eventIterator(z.array(CompactionInputHeader)))`
- `EventLogMessage.CompactionFetchRpc` → `compactionFetch: oc.input(Stage.extend({ batches: z.array(z.int().check(z.gte(0))) })).output(eventIterator(z.array(EncryptedRemoteBatch)))`
- `EventLogMessage.CompactionPartRpc` → `compactionPart: oc.input(Stage.extend({ index: z.int(), total: z.int(), data: z.instanceof(Uint8Array) }))`
- `EventLogMessage.CompactionAbortRpc` → `compactionAbort: oc.input(Stage)`; on the client call it from cleanup: `await using stage = await beginStage()` with an async disposer
- `EventLogMessage.CompactionCommitRpc` → `compactionCommit: oc.input(Stage.extend({ result: CompactionResult })).output(z.enum(['committed', 'superseded']))`
- `EventLogMessage.EventLogCompactionRpcs` → `const compactionContract = { compactionStatus, compactionBegin, compactionInput, compactionFetch, compactionPart, compactionAbort, compactionCommit }`; merge: `{ ...contract, ...compactionContract }`

**Provided by better-effect** (1)

- `EventLogMessage.EventLogProtocolError` → `class ProtocolError extends NamedError('ProtocolError')<{ requestTag: string; code: 'Unauthorized' | 'Forbidden' | 'NotFound' | 'InvalidRequest' | 'InternalServerError'; message: string; publicKey?: string; storeId?: string }> {}` (`core`)

## Use these instead

A wire protocol is only useful with the server that speaks it. Pick the server first; the protocol comes in the box.

- [@orpc/contract](https://www.npmjs.com/package/@orpc/contract): contract-first RPC definitions with typed errors and streaming outputs. Fits because: inputs and outputs are Standard Schema validators; G2 already plans the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`).
- [zod](https://www.npmjs.com/package/zod): the message validators. Fits because: Standard Schema; one definition gives the runtime check and the TypeScript type.
- [@msgpack/msgpack](https://www.npmjs.com/package/@msgpack/msgpack): binary framing of messages that carry `Uint8Array` fields. Fits because: keeps byte arrays as bytes instead of base64 in JSON.

## Notes and gaps

- Nothing here is reusable outside upstream's own sync server, so the module is out of scope. The rows show the shape each message would take if a team defined a comparable protocol itself.
- `eventIterator` is oRPC's helper for typed streaming outputs. Exact import paths belong to the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) page; the point is that a streaming RPC is an async generator with an `AbortSignal`.
- Upstream marks byte fields as transferable for worker transports. With `postMessage` that is the transfer list: `port.postMessage(msg, [msg.data.buffer])`.
- Chunk reassembly state (parts per message id, bounded by connection) is a `Map` in the connection handler's closure; see `EventLogServer.ChunkedMessageState`.

---
<!-- file: api/packages/effect/eventlog/EventLogRemote.md -->

# packages/effect/eventlog/EventLogRemote → better-effect

Upstream purpose: The client side of a remote event-log replica. A remote exposes its id, a stream of remote changes from a given sequence, a write call returning acknowledgements, a helper that waits for authentication, and optionally the staged compaction client. Constructors build it over the RPC client with either end-to-end encryption or plaintext, performing the hello and signed-challenge handshake and re-authenticating after reconnects.

Module disposition: out-of-scope → the network provider of the sync engine you adopt; for an app-owned protocol, a `Remote` port in `deps` built over an oRPC client, with `retry` for reconnects

Package fate: see package summary (`eventlog/index`): the `effect/eventlog` subpath is out of scope (DL-05; G2 lists no sync recipe)

## Exports (12)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `EventLogRemote` | class | `out-of-scope` | App-owned port: `type Remote = { id: RemoteId; changes(from: number, signal: AbortSignal): AsyncIterable<RemoteEntry>; write(entries: readonly Entry[]): Op<WriteAck[], RemoteError, {}> }`; with an engine: `const provider = new WebsocketProvider(url, room, doc)` | Member by member: `changes` → an async iterable consumed with `for await`, cancelled by `signal`; `write` → an op; `whenAuthenticated` → await the handshake promise inside the port; `compaction` → optional extra methods on the port |
| `CompactionStage` | interface | `platform` | `type CompactionStage = { identity: Identity; storeId: StoreId; stageId: string }` | A type alias |
| `EventLogRemoteCompaction` | interface | `out-of-scope` | Optional methods on the port: `compaction?: { status(): Op<CompactionStatus, RemoteError, {}>; begin(): Op<CompactionBeginResult, RemoteError, {}>; input(stage): AsyncIterable<CompactionInputHeader>; fetch(stage, sequences): AsyncIterable<RemoteEntry>; upload(stage, entries): Op<{ segmentCount: number }, RemoteError, {}>; commit(stage, result): Op<'committed' \| 'superseded', RemoteError, {}>; abort(stage): Promise<void> }` | Streams are async iterables; calls are ops. See the note on remote compaction in `eventlog/EventLog` |
| `EventLogRemoteError` | class | `core` | `class RemoteError extends NamedError('RemoteError')<{ method: string; cause: unknown }> {}`; test with `error instanceof RemoteError` or `error.name === 'RemoteError'` | The static `is` guard is `instanceof` |
| `EventLogRemoteClient` | class | `out-of-scope` | `const client: ContractRouterClient<typeof contract> = createORPCClient(new RPCLink({ url }))` | A typed client from the contract; no service class around it. It is a key in `deps` |
| `makeWith` | const | `out-of-scope` | `const makeRemote = (client: Client, codec: { encodeWrite(entries: readonly Entry[]): Promise<Uint8Array>; decodeChanges(bytes: Uint8Array): Promise<RemoteEntry[]> }): Remote => ({ … })` | A factory taking the two codec functions as an argument. Calls go through `airlock({ classify: (cause) => new RemoteError({ method: 'write', cause }) })((signal) => client.write(body, { signal }))` |
| `makeEncryptedWith` | const | `out-of-scope` | `makeRemote(client, sealedCodec(sealer, identity), { compaction: true })` | The encrypted variant is the same factory with a codec that seals and opens batches (see `eventlog/EventLogEncryption`) |
| `makeEncrypted` | const | `out-of-scope` | `makeRemote(client, sealedCodec(sealer, identity))` | Defaults instead of a second export |
| `makeUnencrypted` | const | `out-of-scope` | `makeRemote(client, plainCodec)` where `plainCodec` only packs and unpacks | Same factory, pass-through codec |
| `layerEncryptedWith` | const | `not-needed` | `wire({ client: () => createORPCClient(new RPCLink({ url })), remote: ({ client, sealer, identity }: { client: Client; sealer: Sealer; identity: Identity }) => makeRemote(client, sealedCodec(sealer, identity), { compaction: true }) })` | No layers (CC-08); the composition root is `wire({ … })` |
| `layerEncrypted` | const | `not-needed` | `wire({ remote: ({ client, sealer, identity }: { client: Client; sealer: Sealer; identity: Identity }) => makeRemote(client, sealedCodec(sealer, identity)) })` | No layers (CC-08); the composition root is `wire({ … })` |
| `layerUnencrypted` | const | `not-needed` | `wire({ remote: ({ client }: { client: Client }) => makeRemote(client, plainCodec) })` | No layers (CC-08); the composition root is `wire({ … })` |

## You already have this

Seven ways to construct "a connection to the sync server": with, encrypted-with, encrypted, unencrypted, and the same again as layers.

**Already in the language or runtime** (`platform`, 1)

- `EventLogRemote.CompactionStage` (interface) → `type CompactionStage = { identity: Identity; storeId: StoreId; stageId: string }`

**The concept is gone; write this instead** (`not-needed`, 3)

- `EventLogRemote.layerEncryptedWith` → `wire({ client: () => createORPCClient(new RPCLink({ url })), remote: ({ client, sealer, identity }: { client: Client; sealer: Sealer; identity: Identity }) => makeRemote(client, sealedCodec(sealer, identity), { compaction: true }) })`
- `EventLogRemote.layerEncrypted` → `wire({ remote: ({ client, sealer, identity }: { client: Client; sealer: Sealer; identity: Identity }) => makeRemote(client, sealedCodec(sealer, identity)) })`
- `EventLogRemote.layerUnencrypted` → `wire({ remote: ({ client }: { client: Client }) => makeRemote(client, plainCodec) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 7)

- `EventLogRemote.EventLogRemote` → App-owned port: `type Remote = { id: RemoteId; changes(from: number, signal: AbortSignal): AsyncIterable<RemoteEntry>; write(entries: readonly Entry[]): Op<WriteAck[], RemoteError, {}> }`; with an engine: `const provider = new WebsocketProvider(url, room, doc)`
- `EventLogRemote.EventLogRemoteCompaction` (interface) → Optional methods on the port: `compaction?: { status(): Op<CompactionStatus, RemoteError, {}>; begin(): Op<CompactionBeginResult, RemoteError, {}>; input(stage): AsyncIterable<CompactionInputHeader>; fetch(stage, sequences): AsyncIterable<RemoteEntry>; upload(stage, entries): Op<{ segmentCount: number }, RemoteError, {}>; commit(stage, result): Op<'committed' | 'superseded', RemoteError, {}>; abort(stage): Promise<void> }`
- `EventLogRemote.EventLogRemoteClient` → `const client: ContractRouterClient<typeof contract> = createORPCClient(new RPCLink({ url }))`
- `EventLogRemote.makeWith` → `const makeRemote = (client: Client, codec: { encodeWrite(entries: readonly Entry[]): Promise<Uint8Array>; decodeChanges(bytes: Uint8Array): Promise<RemoteEntry[]> }): Remote => ({ … })`
- `EventLogRemote.makeEncryptedWith` → `makeRemote(client, sealedCodec(sealer, identity), { compaction: true })`
- `EventLogRemote.makeEncrypted` → `makeRemote(client, sealedCodec(sealer, identity))`
- `EventLogRemote.makeUnencrypted` → `makeRemote(client, plainCodec)` where `plainCodec` only packs and unpacks

**Provided by better-effect** (1)

- `EventLogRemote.EventLogRemoteError` → `class RemoteError extends NamedError('RemoteError')<{ method: string; cause: unknown }> {}`; test with `error instanceof RemoteError` or `error.name === 'RemoteError'` (`core`)

## Use these instead

Reconnecting WebSockets and resumable change streams are solved problems with names on npm.

- [@orpc/client](https://www.npmjs.com/package/@orpc/client): typed RPC client over fetch or WebSocket, with streaming responses. Fits because: promise and async-iterator API with `AbortSignal`, so every call is one `airlock`.
- [y-websocket](https://www.npmjs.com/package/y-websocket): WebSocket provider that keeps a Yjs document in sync with a server. Fits because: the engine handles handshake, resume and awareness; you only own the document.
- [partysocket](https://www.npmjs.com/package/partysocket): reconnecting WebSocket with the standard `WebSocket` interface. Fits because: drop-in for hand-written protocols; no framework attached.

## Notes and gaps

- Reconnect policy in the recipe: `retry(connectAndSync(remote), { policy: exponential({ base: 500, max: 30_000 }), retryOnError: 'RemoteError' })` from `@better-effect/schedule`, inside the per-remote task spawned by the log.
- Upstream authenticates each session by signing a server challenge with a key derived from the identity (see `eventlog/EventLogSessionAuth`). In an app-owned protocol, ordinary session auth (cookie or bearer token on the WebSocket upgrade) is usually enough, and end-to-end encryption stays a separate concern.
- `changes` upstream returns a queue that can fail with a typed error. Here it is an `AsyncIterable`; how a stream carries a typed failure is Q-C08-10.
- The option to skip decrypting batches whose entries are already stored locally is an optimisation of upstream's protocol; in a recipe it is a lookup by entry id before calling `decrypt`.

---
<!-- file: api/packages/effect/eventlog/EventLogServer.md -->

# packages/effect/eventlog/EventLogServer → better-effect

Upstream purpose: Shared server-side pieces of the event-log protocol: the authentication middleware that hands the connection's identity to protected RPCs, the common RPC handlers (hello with a challenge, authenticate with signature verification and key binding, single and chunked writes, change streaming with echo suppression), per-connection state for chunk reassembly and authenticated keys, and a framer that decides between a single frame and chunks.

Module disposition: out-of-scope → the server of the sync engine you adopt; for an app-owned protocol, oRPC handlers behind the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) on Hono or Fastify, with per-connection state in a closure

Package fate: see package summary (`eventlog/index`): the `effect/eventlog` subpath is out of scope (DL-05; G2 lists no sync recipe)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerAuthMiddleware` | const | `out-of-scope` | `const authed = os.use(({ context, next }) => { if (!context.identity) throw new ORPCError('FORBIDDEN'); return next({ context: { identity: context.identity } }) })` | Middleware is a function in the RPC library; nothing to provide as a layer |
| `layerRpcHandlers` | const | `out-of-scope` | `const router = implement(contract).router({ hello: …, authenticate: …, write: authed.handler(async ({ input, context }) => unwrap(await run(storeWrite(context.identity, input), deps))), changes: authed.handler(async function* ({ input, signal }) { … }) })` | Each handler body starts an op with `run` (or `run` and maps the `Result` to the RPC's typed errors). Options upstream: `authorizeIdentity`, key binding, storage `write` and `changes` → arguments of your router factory |
| `ChunkedMessageState` | class | `not-needed` | `const pending = new Map<number, { parts: Uint8Array[]; count: number; bytes: number }>()` declared in the connection handler | A context reference with a default value is a local variable with an initialiser |
| `ConnectionWrites` | class | `out-of-scope` | `const mine = new Set<string>()` per connection: add ids on write, and in the changes loop `if (!mine.delete(entry.id)) send(entry)` | Echo suppression: do not send a client the entries it just wrote on the same connection |
| `AuthenticatedIdentities` | class | `not-needed` | `const authenticated = new Set<string>()` in the connection handler | Per-connection annotation → a `Set` in the closure |
| `makeFramer` | const | `platform` | `const frames = data.byteLength <= 512_000 ? [data] : Array.from({ length: Math.ceil(data.byteLength / 512_000) }, (_, i) => data.subarray(i * 512_000, (i + 1) * 512_000))` | `subarray` does not copy. Not needed at all on transports with streamed bodies |

## You already have this

Three context annotations to remember what one WebSocket connection has done so far. A closure over the socket remembers it for free.

**Already in the language or runtime** (`platform`, 1)

- `EventLogServer.makeFramer` → `const frames = data.byteLength <= 512_000 ? [data] : Array.from({ length: Math.ceil(data.byteLength / 512_000) }, (_, i) => data.subarray(i * 512_000, (i + 1) * 512_000))`

**The concept is gone; write this instead** (`not-needed`, 2)

- `EventLogServer.ChunkedMessageState` → `const pending = new Map<number, { parts: Uint8Array[]; count: number; bytes: number }>()` declared in the connection handler
- `EventLogServer.AuthenticatedIdentities` → `const authenticated = new Set<string>()` in the connection handler

**Not ours to ship; write or use this instead** (`out-of-scope`, 3)

- `EventLogServer.layerAuthMiddleware` → `const authed = os.use(({ context, next }) => { if (!context.identity) throw new ORPCError('FORBIDDEN'); return next({ context: { identity: context.identity } }) })`
- `EventLogServer.layerRpcHandlers` → `const router = implement(contract).router({ hello: …, authenticate: …, write: authed.handler(async ({ input, context }) => unwrap(await run(storeWrite(context.identity, input), deps))), changes: authed.handler(async function* ({ input, signal }) { … }) })`
- `EventLogServer.ConnectionWrites` → `const mine = new Set<string>()` per connection: add ids on write, and in the changes loop `if (!mine.delete(entry.id)) send(entry)`

## Use these instead

A WebSocket handler, some `Set`s and a challenge. The frameworks below have routed this since before sync was fashionable.

- [@orpc/server](https://www.npmjs.com/package/@orpc/server): implements a contract with typed context, middleware and streaming handlers. Fits because: handlers are async functions (or async generators) that can call `unwrap(await run(op, deps))`; planned the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`).
- [hono](https://www.npmjs.com/package/hono): HTTP and WebSocket routing on Node, Bun, Deno and Workers. Fits because: Web-standard `Request`/`Response`; planned the Hono recipe (`airlocks/hono.ts`).
- [ws](https://www.npmjs.com/package/ws): WebSocket server for Node when no framework is wanted. Fits because: event callbacks that start ops; the socket's close event aborts the connection's `AbortController`.

## Notes and gaps

- Connection lifetime maps to one `scope`: `scope(async (group) => { group.spawn(streamChanges(conn)); await conn.closed }, { onExit: 'abort' })`, aborted when the socket closes, so the change stream and any in-flight writes stop together.
- The session challenge upstream expires after 30 seconds and binds the first signing key seen for an identity (trust on first use), rejecting other keys afterwards. If you copy the idea, store the binding with the identity and compare with a constant-time check.
- Suggested docs mention only (no API): "Per-connection state: use the closure", under Dependencies and wiring.

---
<!-- file: api/packages/effect/eventlog/EventLogServerEncrypted.md -->

# packages/effect/eventlog/EventLogServerEncrypted → better-effect

Upstream purpose: The server for end-to-end encrypted event logs. It never sees plaintext: it stores encrypted batches per identity and store, assigns sequences, streams changes, and supports staged compaction in which a client uploads a compacted snapshot that the server activates, keeps restorable for a grace period and later prunes. The module defines the storage contract (including the compaction primitives), the compaction tuning options and errors, an in-memory storage, and the layers that mount everything on an RPC server.

Module disposition: out-of-scope → the server of the sync engine you adopt; for an app-owned blob-log server, a `BatchStore` port over SQL (Drizzle or Kysely) behind oRPC handlers

Package fate: see package summary (`eventlog/index`): the `effect/eventlog` subpath is out of scope (DL-05; G2 lists no sync recipe)

## Exports (18)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerRpcHandlers` | const | `not-needed` | `const router = makeRouter({ store, remoteId })` passed to the RPC library | No layers (CC-08); the composition root is `wire({ … })`. Handlers are functions, built by a factory that takes the store |
| `layer` | const | `not-needed` | `wire({ store: ({ db }: { db: Db }) => sqlBatchStore(db), router: ({ store }: { store: Store }) => makeRouter({ store }) })`, then `app.use('/rpc/*', rpcHandler(router))` | No layers (CC-08); the composition root is `wire({ … })`; mounting is the HTTP framework's job |
| `Storage` | class | `out-of-scope` | App-owned port: `type BatchStore = { id: RemoteId; write(publicKey: string, storeId: StoreId, batches: readonly EncryptedBatch[]): Op<WriteAck[], StoreError, {}>; changes(publicKey: string, storeId: StoreId, from: number, signal: AbortSignal): AsyncIterable<EncryptedRemoteBatch>; bindSigningKey(publicKey: string, key: Uint8Array): Op<Uint8Array, StoreError, {}>; compaction?: BatchStoreCompaction }` | Member by member: `getId` → a field; `getOrCreateSessionAuthBinding` → `bindSigningKey`; `write`, `changes` as shown; `compaction` → optional sub-port |
| `StorageCompaction` | interface | `out-of-scope` | `type BatchStoreCompaction = { config: CompactionConfig; status(…): Op<CompactionStoreStatus, never, {}>; begin(…): Op<BeginResult, never, {}>; inputHeaders(…): AsyncIterable<CompactionBatchHeader>; fetch(…): AsyncIterable<EncryptedRemoteBatch>; part(…): Op<void, CompactionNotFound \| CompactionInvalidRequest, {}>; commit(…): Op<'committed' \| 'superseded', CompactionNotFound, {}>; abort(…): Promise<void>; rollback(…): Op<void, CompactionRollbackError, {}> }` | Only worth writing if staged compaction is a requirement; otherwise leave the sub-port out |
| `CompactionStoreStatus` | interface | `platform` | `type CompactionStoreStatus = { head: number; base: number; activeKeptCount: number; lagHead: number; noOp: { at: number; count: number } \| undefined }` | A type alias |
| `CompactionBeginResult` | type | `platform` | `type BeginResult = { kind: 'started'; stageId: string } \| { kind: 'busy'; expiresAt: Date }` | Data unions use a `kind` discriminant; failures are told apart by the platform `name` field (DL-58); timestamps are `Date` |
| `CompactionBatchHeader` | interface | `platform` | `type CompactionBatchHeader = { sequence: number; entryIds: readonly EntryId[] }` | A type alias |
| `CompactionActivation` | interface | `platform` | `type CompactionActivation = { activationId: string; base: number; keptCount: number \| undefined; active: boolean; supersededAt: Date \| undefined; restorable: boolean }` | Optional values are `T \| undefined`; timestamps are `Date` (conventions) |
| `CompactionNotFound` | class | `core` | `class CompactionNotFound extends NamedError('CompactionNotFound')<{ stageId: string }> {}` | `NamedError` from `@better-effect/core` |
| `CompactionInvalidRequest` | class | `core` | `class CompactionInvalidRequest extends NamedError('CompactionInvalidRequest')<{ stageId: string; message: string }> {}` | `NamedError` from `@better-effect/core` |
| `CompactionRollbackError` | class | `core` | `class CompactionRollbackError extends NamedError('CompactionRollbackError')<{ reason: 'NotActive' \| 'NoPrevious' \| 'PruneStarted' }> {}` | `NamedError` from `@better-effect/core` |
| `CompactionOptions` | interface | `platform` | `type CompactionOptions = Partial<CompactionConfig>` | `Partial` of the resolved record |
| `CompactionConfig` | interface | `platform` | `type CompactionConfig = { graceMs: number; lagMs: number; stageTtlMs: number; thresholdFloor: number; sweepIntervalMs: number }` | Durations are milliseconds (conventions) |
| `makeCompactionConfig` | const | `platform` | `const config: CompactionConfig = { graceMs: 30 * 86_400_000, lagMs: 86_400_000, stageTtlMs: 600_000, thresholdFloor: 1000, sweepIntervalMs: 3_600_000, ...options }` | Defaults plus spread. Range checks belong in a validator if the values come from configuration: `config(CompactionConfigSchema, source)` from `@better-effect/config` |
| `makeStorageMemory` | const | `out-of-scope` | `const store = memoryBatchStore()` for tests, passed as `fakeDeps({ store })` | A fake of the port: a `Map` from `publicKey/storeId` to an array of batches. `fakeDeps` is `@better-effect/test` |
| `makeStorageMemoryWith` | const | `out-of-scope` | `const store = memoryBatchStore({ compaction: { graceMs: 0 } })` | Options as an argument with defaults instead of a second export |
| `layerStorageMemory` | const | `not-needed` | `wire({ store: () => memoryBatchStore() })` | No layers (CC-08); the composition root is `wire({ … })` |
| `layerStorageMemoryWith` | const | `not-needed` | `wire({ store: () => memoryBatchStore({ compaction }) })` | No layers (CC-08); the composition root is `wire({ … })` |

## You already have this

A server whose job is to store bytes it cannot read, in order. Eighteen exports later it also garbage-collects them on a five-knob schedule.

**Already in the language or runtime** (`platform`, 7)

- `EventLogServerEncrypted.CompactionStoreStatus` (interface) → `type CompactionStoreStatus = { head: number; base: number; activeKeptCount: number; lagHead: number; noOp: { at: number; count: number } | undefined }`
- `EventLogServerEncrypted.CompactionBeginResult` (type) → `type BeginResult = { kind: 'started'; stageId: string } | { kind: 'busy'; expiresAt: Date }`
- `EventLogServerEncrypted.CompactionBatchHeader` (interface) → `type CompactionBatchHeader = { sequence: number; entryIds: readonly EntryId[] }`
- `EventLogServerEncrypted.CompactionActivation` (interface) → `type CompactionActivation = { activationId: string; base: number; keptCount: number | undefined; active: boolean; supersededAt: Date | undefined; restorable: boolean }`
- `EventLogServerEncrypted.CompactionOptions` (interface) → `type CompactionOptions = Partial<CompactionConfig>`
- `EventLogServerEncrypted.CompactionConfig` (interface) → `type CompactionConfig = { graceMs: number; lagMs: number; stageTtlMs: number; thresholdFloor: number; sweepIntervalMs: number }`
- `EventLogServerEncrypted.makeCompactionConfig` → `const config: CompactionConfig = { graceMs: 30 * 86_400_000, lagMs: 86_400_000, stageTtlMs: 600_000, thresholdFloor: 1000, sweepIntervalMs: 3_600_000, ...options }`

**The concept is gone; write this instead** (`not-needed`, 4)

- `EventLogServerEncrypted.layerRpcHandlers` → `const router = makeRouter({ store, remoteId })` passed to the RPC library
- `EventLogServerEncrypted.layer` → `wire({ store: ({ db }: { db: Db }) => sqlBatchStore(db), router: ({ store }: { store: Store }) => makeRouter({ store }) })`, then `app.use('/rpc/*', rpcHandler(router))`
- `EventLogServerEncrypted.layerStorageMemory` → `wire({ store: () => memoryBatchStore() })`
- `EventLogServerEncrypted.layerStorageMemoryWith` → `wire({ store: () => memoryBatchStore({ compaction }) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 4)

- `EventLogServerEncrypted.Storage` → App-owned port: `type BatchStore = { id: RemoteId; write(publicKey: string, storeId: StoreId, batches: readonly EncryptedBatch[]): Op<WriteAck[], StoreError, {}>; changes(publicKey: string, storeId: StoreId, from: number, signal: AbortSignal): AsyncIterable<EncryptedRemoteBatch>; bindSigningKey(publicKey: string, key: Uint8Array): Op<Uint8Array, StoreError, {}>; compaction?: BatchStoreCompaction }`
- `EventLogServerEncrypted.StorageCompaction` (interface) → `type BatchStoreCompaction = { config: CompactionConfig; status(…): Op<CompactionStoreStatus, never, {}>; begin(…): Op<BeginResult, never, {}>; inputHeaders(…): AsyncIterable<CompactionBatchHeader>; fetch(…): AsyncIterable<EncryptedRemoteBatch>; part(…): Op<void, CompactionNotFound | CompactionInvalidRequest, {}>; commit(…): Op<'committed' | 'superseded', CompactionNotFound, {}>; abort(…): Promise<void>; rollback(…): Op<void, CompactionRollbackError, {}> }`
- `EventLogServerEncrypted.makeStorageMemory` → `const store = memoryBatchStore()` for tests, passed as `fakeDeps({ store })`
- `EventLogServerEncrypted.makeStorageMemoryWith` → `const store = memoryBatchStore({ compaction: { graceMs: 0 } })`

**Provided by better-effect** (3)

- `EventLogServerEncrypted.CompactionNotFound` → `class CompactionNotFound extends NamedError('CompactionNotFound')<{ stageId: string }> {}` (`core`)
- `EventLogServerEncrypted.CompactionInvalidRequest` → `class CompactionInvalidRequest extends NamedError('CompactionInvalidRequest')<{ stageId: string; message: string }> {}` (`core`)
- `EventLogServerEncrypted.CompactionRollbackError` → `class CompactionRollbackError extends NamedError('CompactionRollbackError')<{ reason: 'NotActive' | 'NoPrevious' | 'PruneStarted' }> {}` (`core`)

## Use these instead

An ordered blob store with a retention policy. A table with a `bigserial` column has been waiting for this moment.

- [@orpc/server](https://www.npmjs.com/package/@orpc/server): the RPC surface in front of the store. Fits because: plain async handlers; Standard Schema inputs; planned the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`).
- [kysely](https://www.npmjs.com/package/kysely): typed SQL for the batch table, sequences and activation log. Fits because: promise-based with `AbortSignal`-friendly drivers; planned the SQL recipe (`airlocks/sql.ts`).
- [better-sqlite3](https://www.npmjs.com/package/better-sqlite3): embedded SQLite for a single-node server. Fits because: one file, no service to run; upstream's own packaged server uses SQLite for the same reason.

## Notes and gaps

- The sweep that prunes superseded snapshots after the grace period is a repeated op: `repeat(sweep, { delay: config.sweepIntervalMs })` from `@better-effect/schedule`, spawned in the server's root scope.
- Stage expiry (`stageTtl`) upstream is in-process bookkeeping with timestamps; in SQL it is an `expires_at` column and a `where expires_at > now()` predicate.
- Upstream also ships this server as a container image (`packages/tools/eventlog-server`). That tool is outside this batch; its fate follows this package: out of scope.

---
<!-- file: api/packages/effect/eventlog/EventLogServerUnencrypted.md -->

# packages/effect/eventlog/EventLogServerUnencrypted → better-effect

Upstream purpose: The server for plaintext event logs. Unlike the encrypted server it can read entries, so it authorises reads and writes per identity and store, maps client store ids to server stores, runs the registered event handlers on the server when entries arrive, lets server code write events itself, and compacts the backlog it sends to clients. Defines the storage, store-mapping and authorisation contracts, their errors, an in-memory storage and the layers that assemble the server with or without mounting an RPC server.

Module disposition: out-of-scope → a server-authoritative sync service (Postgres-backed: ElectricSQL, PowerSync, Zero); for an app-owned server, ordinary RPC handlers that validate, authorise, write to SQL in a transaction and publish changes

Package fate: see package summary (`eventlog/index`): the `effect/eventlog` subpath is out of scope (DL-05; G2 lists no sync recipe)

## Exports (16)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `EventLogServerUnencrypted` | class | `out-of-scope` | Server-side write is a function in `deps`: `type ServerLog = { write<K extends keyof Events>(storeId: StoreId, event: K, payload: PayloadOf<K>): Op<void, StoreError \| AppError, {}> }` | Member `makeWrite(schema)` returned a typed writer; the port method is already typed by the `events` record |
| `makeWrite` | const | `not-needed` | `await use(deps.serverLog.write(storeId, 'todoAdded', { id, title }))` | No factory step: the method is generic over the event tag |
| `layerRpcHandlers` | const | `not-needed` | `const router = makeRouter({ store, authorize, resolveStore, handlers })` passed to the RPC library | No layers (CC-08); the composition root is `wire({ … })`. Handlers are functions built by a factory |
| `EventLogServerStoreError` | class | `core` | `class StoreError extends NamedError('StoreError')<{ reason: 'NotFound' \| 'PersistenceFailure'; publicKey?: string; storeId?: StoreId; message?: string }> {}` | `NamedError` from `@better-effect/core`; `recover(op, { StoreError: (e) => … })` handles it |
| `EventLogServerAuthError` | class | `core` | `class AuthError extends NamedError('AuthError')<{ reason: 'Unauthorized' \| 'Forbidden'; publicKey: string; storeId?: StoreId; message?: string }> {}` | `NamedError` from `@better-effect/core`; mapped to the RPC's 401/403 at the handler edge |
| `EventLogServerAuthorization` | class | `out-of-scope` | `type Authorize = { write(who: string, storeId: StoreId, entries: readonly Entry[]): Op<void, AuthError, {}>; read(who: string, storeId: StoreId): Op<void, AuthError, {}>; identity(who: string, signingKey?: Uint8Array): Op<void, AuthError, {}> }` as a key in `deps` | Your existing permission check behind three methods. No service tag (CC-03) |
| `StoreMapping` | class | `out-of-scope` | `type ResolveStore = (who: string, requested: StoreId) => Op<StoreId, StoreError, {}>` as a key in `deps` | `hasStore` is `settle(resolveStore(…))` and a check on `kind`, or a second small function |
| `layerStoreMappingStatic` | const | `not-needed` | `wire({ resolveStore: () => (_who, requested) => op<{ errors: StoreError; deps: {} }>('resolveStore')(async ({ fail }) => requested === only ? only : fail(new StoreError({ reason: 'NotFound', storeId: requested }))) })` | No layers (CC-08); the composition root is `wire({ … })`. A single allowed store is an equality check |
| `Storage` | class | `out-of-scope` | App-owned port: `type EntryStore = { id: RemoteId; write(storeId: StoreId, entries: readonly Entry[]): Op<RemoteEntry[], StoreError, {}>; changes(storeId: StoreId, from: number, signal: AbortSignal): AsyncIterable<RemoteEntry>; entriesAfter(storeId: StoreId, entry: Entry): Op<RemoteEntry[], StoreError, {}>; transaction<A, E>(body: (tx: EntryStore) => Op<A, E, {}>): Op<A, E \| StoreError, {}> }` | Member by member: `getId` → field; `getOrCreateSessionAuthBinding` → a method only if you keep challenge auth; `withTransaction` → `transaction` taking a function, or the SQL recipe's own helper |
| `compactBacklog` | const | `out-of-scope` | `const outgoing = compact(backlog)` where `compact` is the pure function from `EventLog.groupCompaction`: `Object.values(Object.groupBy(backlog, (e) => e.entry.primaryKey)).map((g) => g!.at(-1)!)` | Applied to what a late client would otherwise download entry by entry |
| `makeStorageMemory` | const | `out-of-scope` | `const store = memoryEntryStore()` for tests, passed as `fakeDeps({ store })` | A fake of the port: per store an array and a `Map` by id. `fakeDeps` is `@better-effect/test` |
| `layerStorageMemory` | const | `not-needed` | `wire({ store: () => memoryEntryStore() })` | No layers (CC-08); the composition root is `wire({ … })` |
| `make` | const | `out-of-scope` | `const makeServerLog = (d: { store: EntryStore; handlers: Handlers }): ServerLog => ({ write: (storeId, event, payload) => op<…>('write')(async ({ use }) => { await use(d.store.transaction((tx) => appendAndHandle(tx, storeId, event, payload))) }) })` | A factory function over its deps. Storage write and handler run in one transaction |
| `layerServer` | const | `not-needed` | `wire({ store: ({ db }: { db: Db }) => sqlEntryStore(db), serverLog: ({ store }: { store: Store }) => makeServerLog({ store, handlers }) })` | No layers (CC-08); the composition root is `wire({ … })` |
| `layer` | const | `not-needed` | The same `wire({ … })` plus mounting: `app.use('/rpc/*', rpcHandler(makeRouter(deps)))` | No layers (CC-08); the composition root is `wire({ … })`; mounting is the HTTP framework's job |
| `layerNoRpcServer` | const | `not-needed` | `const router = makeRouter(deps)`; mount it wherever you like | "Handlers without a server" is just the router value |

## You already have this

A server that receives a typed command, checks permissions, runs a handler in a transaction and stores a row. Upstream calls this an unencrypted event-log server; elsewhere it is called a backend.

**The concept is gone; write this instead** (`not-needed`, 7)

- `EventLogServerUnencrypted.makeWrite` → `await use(deps.serverLog.write(storeId, 'todoAdded', { id, title }))`
- `EventLogServerUnencrypted.layerRpcHandlers` → `const router = makeRouter({ store, authorize, resolveStore, handlers })` passed to the RPC library
- `EventLogServerUnencrypted.layerStoreMappingStatic` → `wire({ resolveStore: () => (_who, requested) => op<{ errors: StoreError; deps: {} }>('resolveStore')(async ({ fail }) => requested === only ? only : fail(new StoreError({ reason: 'NotFound', storeId: requested }))) })`
- `EventLogServerUnencrypted.layerStorageMemory` → `wire({ store: () => memoryEntryStore() })`
- `EventLogServerUnencrypted.layerServer` → `wire({ store: ({ db }: { db: Db }) => sqlEntryStore(db), serverLog: ({ store }: { store: Store }) => makeServerLog({ store, handlers }) })`
- `EventLogServerUnencrypted.layer` → The same `wire({ … })` plus mounting: `app.use('/rpc/*', rpcHandler(makeRouter(deps)))`
- `EventLogServerUnencrypted.layerNoRpcServer` → `const router = makeRouter(deps)`; mount it wherever you like

**Not ours to ship; write or use this instead** (`out-of-scope`, 7)

- `EventLogServerUnencrypted.EventLogServerUnencrypted` → Server-side write is a function in `deps`: `type ServerLog = { write<K extends keyof Events>(storeId: StoreId, event: K, payload: PayloadOf<K>): Op<void, StoreError | AppError, {}> }`
- `EventLogServerUnencrypted.EventLogServerAuthorization` → `type Authorize = { write(who: string, storeId: StoreId, entries: readonly Entry[]): Op<void, AuthError, {}>; read(who: string, storeId: StoreId): Op<void, AuthError, {}>; identity(who: string, signingKey?: Uint8Array): Op<void, AuthError, {}> }` as a key in `deps`
- `EventLogServerUnencrypted.StoreMapping` → `type ResolveStore = (who: string, requested: StoreId) => Op<StoreId, StoreError, {}>` as a key in `deps`
- `EventLogServerUnencrypted.Storage` → App-owned port: `type EntryStore = { id: RemoteId; write(storeId: StoreId, entries: readonly Entry[]): Op<RemoteEntry[], StoreError, {}>; changes(storeId: StoreId, from: number, signal: AbortSignal): AsyncIterable<RemoteEntry>; entriesAfter(storeId: StoreId, entry: Entry): Op<RemoteEntry[], StoreError, {}>; transaction<A, E>(body: (tx: EntryStore) => Op<A, E, {}>): Op<A, E | StoreError, {}> }`
- `EventLogServerUnencrypted.compactBacklog` → `const outgoing = compact(backlog)` where `compact` is the pure function from `EventLog.groupCompaction`: `Object.values(Object.groupBy(backlog, (e) => e.entry.primaryKey)).map((g) => g!.at(-1)!)`
- `EventLogServerUnencrypted.makeStorageMemory` → `const store = memoryEntryStore()` for tests, passed as `fakeDeps({ store })`
- `EventLogServerUnencrypted.make` → `const makeServerLog = (d: { store: EntryStore; handlers: Handlers }): ServerLog => ({ write: (storeId, event, payload) => op<…>('write')(async ({ use }) => { await use(d.store.transaction((tx) => appendAndHandle(tx, storeId, event, payload))) }) })`

**Provided by better-effect** (2)

- `EventLogServerUnencrypted.EventLogServerStoreError` → `class StoreError extends NamedError('StoreError')<{ reason: 'NotFound' | 'PersistenceFailure'; publicKey?: string; storeId?: StoreId; message?: string }> {}` (`core`)
- `EventLogServerUnencrypted.EventLogServerAuthError` → `class AuthError extends NamedError('AuthError')<{ reason: 'Unauthorized' | 'Forbidden'; publicKey: string; storeId?: StoreId; message?: string }> {}` (`core`)

## Use these instead

Server-authoritative sync over a real database is sold by several vendors with open-source clients. They have opinions about conflict handling so you do not have to form them at 2 a.m.

- [@electric-sql/client](https://www.npmjs.com/package/@electric-sql/client): streams Postgres table changes to clients over HTTP; writes go through your own API. Fits because: your API handlers stay plain ops; the read path is an async stream you consume with `for await`.
- [@powersync/web](https://www.npmjs.com/package/@powersync/web): Postgres/MongoDB to client-side SQLite sync with an upload queue. Fits because: promise API on the client; the backend write endpoint is ordinary handler code.
- [@rocicorp/zero](https://www.npmjs.com/package/@rocicorp/zero): query-driven sync from Postgres with server-run mutators. Fits because: mutators are async functions on both sides, which is where an op is started.

## Notes and gaps

- The server-side handler run is the part worth keeping in any design: validate the payload with `decode(schema)(input)`, authorise, then run the handler op inside the database transaction so the stored entry and its effects commit together.
- Upstream gives server-originated writes a synthetic identity per store. In the recipe the server simply calls `serverLog.write` with no client identity involved.
- Authorisation failures map to transport errors at one place, the RPC handler: `recover(op, { AuthError: (e) => rpcError(e.reason === 'Forbidden' ? 403 : 401) })`.

---
<!-- file: api/packages/effect/eventlog/EventLogSessionAuth.md -->

# packages/effect/eventlog/EventLogSessionAuth → better-effect

Upstream purpose: The session authentication scheme of the event-log protocol: a canonical, length-prefixed byte encoding of the payload to be signed (a context label, the remote id, the server challenge, the identity's public key and its signing key), Ed25519 signing and verification over that encoding with length and algorithm checks, random challenge generation with a 30-second lifetime, and derivation of the signing public key from an identity's root secret.

Module disposition: platform → Web Crypto: `crypto.subtle.sign` / `verify` with `'Ed25519'`, `crypto.getRandomValues` for the challenge; failures as one `NamedError` class

Package fate: see package summary (`eventlog/index`): the `effect/eventlog` subpath is out of scope (DL-05; G2 lists no sync recipe)

## Exports (16)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `AuthPayloadContext` | const | `platform` | `const AUTH_CONTEXT = 'myapp-auth-v1'` | A domain-separation string constant; choose your own |
| `Ed25519PublicKeyLength` | const | `platform` | `32` | A property of Ed25519 (RFC 8032), not an API |
| `Ed25519SignatureLength` | const | `platform` | `64` | A property of Ed25519 (RFC 8032) |
| `SessionAuthChallengeLength` | const | `platform` | `32`, used as `crypto.getRandomValues(new Uint8Array(32))` | A number |
| `SessionAuthChallengeTimeToLiveMillis` | const | `platform` | `const CHALLENGE_TTL_MS = 30_000`; check with the ambient clock: `now() - issuedAt > CHALLENGE_TTL_MS` | `now()` from the op context (CC-04), so tests control it |
| `SessionAuthPayload` | interface | `platform` | `type SessionAuthPayload = { remoteId: string; challenge: Uint8Array; publicKey: string; signingPublicKey: Uint8Array }` | A type alias |
| `EventLogSessionAuthError` | class | `core` | `class SessionAuthError extends NamedError('SessionAuthError')<{ reason: 'InvalidPayload' \| 'InvalidContext' \| 'InvalidAlgorithm' \| 'InvalidKeyLength' \| 'InvalidSignatureLength' \| 'CryptoFailure'; message: string; cause?: unknown }> {}` | `NamedError` from `@better-effect/core` |
| `encodeSessionAuthPayload` | const | `platform` | `const enc = new TextEncoder(); const fields = [enc.encode(AUTH_CONTEXT), enc.encode(p.remoteId), p.challenge, enc.encode(p.publicKey), p.signingPublicKey]; const bytes = new Uint8Array(await new Blob(fields.flatMap((f) => [u32(f.byteLength), f])).arrayBuffer())` | Length-prefix each field so the encoding is unambiguous; `u32` writes a big-endian length with `DataView.setUint32` |
| `decodeSessionAuthPayload` | const | `platform` | `const view = new DataView(b.buffer, b.byteOffset); let o = 0; const next = () => { const n = view.getUint32(o); o += 4; return b.subarray(o, (o += n)) }` called once per field, then `new TextDecoder('utf-8', { fatal: true }).decode(…)` for the text fields | Return `fail(new SessionAuthError({ reason: 'InvalidPayload', … }))` when a length runs past the end or bytes are left over |
| `signSessionAuthPayloadBytes` | const | `platform` | `const key = await crypto.subtle.importKey('pkcs8', privateKeyBytes, 'Ed25519', false, ['sign']); const signature = new Uint8Array(await crypto.subtle.sign('Ed25519', key, payload))` | Web Crypto supports Ed25519 in current browsers, Node, Deno, Bun and Workers. Wrap in `airlock({ classify: (cause) => new SessionAuthError({ reason: 'CryptoFailure', message: 'sign failed', cause }) })(…)` |
| `verifySessionAuthPayloadBytes` | const | `platform` | `const key = await crypto.subtle.importKey('raw', signingPublicKey, 'Ed25519', true, ['verify']); const ok = await crypto.subtle.verify('Ed25519', key, signature, payload)` | Check the lengths (32 and 64) first and fail with the typed error; `verify` returns a boolean |
| `signSessionAuthPayload` | const | `platform` | `const signature = await sign(await encodePayload(p), privateKeyBytes)` | Composition of the two functions above |
| `verifySessionAuthPayload` | const | `platform` | `const ok = await verify(await encodePayload(p), p.signingPublicKey, signature)` | Composition of the two functions above |
| `makeSessionAuthChallenge` | const | `platform` | `const challenge = crypto.getRandomValues(new Uint8Array(32))` | Cryptographically secure on every runtime |
| `verifySessionAuthenticateRequest` | const | `platform` | `if (req.algorithm !== 'Ed25519') return fail(new SessionAuthError({ reason: 'InvalidAlgorithm', message: req.algorithm })); const ok = await verify(await encodePayload(req), req.signingPublicKey, req.signature)` | An algorithm check followed by `verify`, inside an op so the failure is typed |
| `deriveSigningPublicKey` | const | `out-of-scope` | `import { ed25519 } from '@noble/curves/ed25519.js'; const seed = new Uint8Array(await crypto.subtle.digest('SHA-256', labelled(reveal(identity.privateKey)))); const publicKey = ed25519.getPublicKey(seed)` | Web Crypto cannot import a raw Ed25519 seed or compute the public key from it without a PKCS#8 detour, so this one step uses a library |

## You already have this

Challenge, sign, verify. Web Crypto spells the last two `sign` and `verify`, which was presumably too obvious.

**Already in the language or runtime** (`platform`, 14)

- `EventLogSessionAuth.AuthPayloadContext` → `const AUTH_CONTEXT = 'myapp-auth-v1'`
- `EventLogSessionAuth.Ed25519PublicKeyLength` → `32`
- `EventLogSessionAuth.Ed25519SignatureLength` → `64`
- `EventLogSessionAuth.SessionAuthChallengeLength` → `32`, used as `crypto.getRandomValues(new Uint8Array(32))`
- `EventLogSessionAuth.SessionAuthChallengeTimeToLiveMillis` → `const CHALLENGE_TTL_MS = 30_000`; check with the ambient clock: `now() - issuedAt > CHALLENGE_TTL_MS`
- `EventLogSessionAuth.SessionAuthPayload` (interface) → `type SessionAuthPayload = { remoteId: string; challenge: Uint8Array; publicKey: string; signingPublicKey: Uint8Array }`
- `EventLogSessionAuth.encodeSessionAuthPayload` → `const enc = new TextEncoder(); const fields = [enc.encode(AUTH_CONTEXT), enc.encode(p.remoteId), p.challenge, enc.encode(p.publicKey), p.signingPublicKey]; const bytes = new Uint8Array(await new Blob(fields.flatMap((f) => [u32(f.byteLength), f])).arrayBuffer())`
- `EventLogSessionAuth.decodeSessionAuthPayload` → `const view = new DataView(b.buffer, b.byteOffset); let o = 0; const next = () => { const n = view.getUint32(o); o += 4; return b.subarray(o, (o += n)) }` called once per field, then `new TextDecoder('utf-8', { fatal: true }).decode(…)` for the text fields
- `EventLogSessionAuth.signSessionAuthPayloadBytes` → `const key = await crypto.subtle.importKey('pkcs8', privateKeyBytes, 'Ed25519', false, ['sign']); const signature = new Uint8Array(await crypto.subtle.sign('Ed25519', key, payload))`
- `EventLogSessionAuth.verifySessionAuthPayloadBytes` → `const key = await crypto.subtle.importKey('raw', signingPublicKey, 'Ed25519', true, ['verify']); const ok = await crypto.subtle.verify('Ed25519', key, signature, payload)`
- `EventLogSessionAuth.signSessionAuthPayload` → `const signature = await sign(await encodePayload(p), privateKeyBytes)`
- `EventLogSessionAuth.verifySessionAuthPayload` → `const ok = await verify(await encodePayload(p), p.signingPublicKey, signature)`
- `EventLogSessionAuth.makeSessionAuthChallenge` → `const challenge = crypto.getRandomValues(new Uint8Array(32))`
- `EventLogSessionAuth.verifySessionAuthenticateRequest` → `if (req.algorithm !== 'Ed25519') return fail(new SessionAuthError({ reason: 'InvalidAlgorithm', message: req.algorithm })); const ok = await verify(await encodePayload(req), req.signingPublicKey, req.signature)`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `EventLogSessionAuth.deriveSigningPublicKey` → `import { ed25519 } from '@noble/curves/ed25519.js'; const seed = new Uint8Array(await crypto.subtle.digest('SHA-256', labelled(reveal(identity.privateKey)))); const publicKey = ed25519.getPublicKey(seed)`

**Provided by better-effect** (1)

- `EventLogSessionAuth.EventLogSessionAuthError` → `class SessionAuthError extends NamedError('SessionAuthError')<{ reason: 'InvalidPayload' | 'InvalidContext' | 'InvalidAlgorithm' | 'InvalidKeyLength' | 'InvalidSignatureLength' | 'CryptoFailure'; message: string; cause?: unknown }> {}` (`core`)

## Use these instead

Rolling your own authentication handshake is a rite of passage. So is regretting it. Consider signed tokens first.

- Nothing to install: `crypto.subtle.sign('Ed25519', …)`, `crypto.subtle.verify('Ed25519', …)`, `crypto.subtle.importKey`, `crypto.getRandomValues`
- [@noble/curves](https://www.npmjs.com/package/@noble/curves): audited Ed25519 with raw-seed keys and public-key derivation. Fits because: synchronous functions over `Uint8Array`, zero dependencies, runs everywhere.
- [jose](https://www.npmjs.com/package/jose): signed tokens (JWS/JWT, including EdDSA) when a standard format beats a custom byte layout. Fits because: Web Crypto underneath, promise API, no framework.

## Notes and gaps

- The scheme is specific to upstream's sync protocol, but each step is a platform call, so the module disposition is `platform`. Only seed-to-public-key derivation needs a library.
- Upstream reports a distinct reason when Web Crypto or Ed25519 is unavailable. On the supported targets (C-03: ECMAScript and WHATWG primitives) it is available; a feature check at startup is `await crypto.subtle.generateKey('Ed25519', false, ['sign'])` inside a `try`.
- Server side, remember the challenge with its issue time per connection and reject it after the TTL using the ambient `now()`; `fakeClock` from `@better-effect/test` covers the expiry test.
- Secrets: the private key bytes stay inside `redacted(…)` and are revealed only at `importKey` (Q-C11-01 for wiping).

---
<!-- file: api/packages/effect/eventlog/EventRow.md -->

# packages/effect/eventlog/EventRow → better-effect

Upstream purpose: A shortcut for the common case where an event log mirrors table rows. From a tag, a struct schema and a key declaration it defines one event whose payload is a three-way union (set a whole row, patch some non-key fields, remove by key), provides constructors for those writes, a handler helper that resolves an incoming operation against conflicting newer ones before calling set, patch or remove callbacks, and a compactor that folds several operations on one row into the minimal equivalent.

Module disposition: out-of-scope → a row-sync library (TinyBase, TanStack DB, RxDB); for an app-owned log, a three-variant discriminated union validator and a `switch`

Package fate: see package summary (`eventlog/index`): the `effect/eventlog` subpath is out of scope (DL-05; G2 lists no sync recipe)

## Exports (13)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RequiredField` | type | `platform` | `type RequiredKeys<T> = { [K in keyof T]-?: undefined extends T[K] ? never : K }[keyof T] & string` | A mapped type over the row type; with a validator you rarely need it, the key field is simply named |
| `KeyValues` | type | `platform` | `Pick<Todo, 'id'>` (or `Pick<Row, 'tenantId' \| 'id'>` for a composite key) | Built-in `Pick` |
| `DefaultKeyField` | type | `not-needed` | Nothing: name the key field explicitly, `key: (row: Todo) => row.id` | Type-level filtering of fields that may serve as a key by default. A one-line key function is clearer |
| `KeyDeclaration` | type | `platform` | `type KeyOf<Row> = (row: Row) => string`, e.g. `(r) => r.tenantId + '/' + r.id` | A function instead of a declaration object with an optional `derive` |
| `PrimaryKey` | type | `platform` | `string` | The key function returns a string |
| `PatchFields` | type | `platform` | `Partial<Omit<Todo, 'id'>>` | Built-in `Partial` and `Omit` |
| `PayloadSchema` | type | `standard` | `const TodoOp = z.discriminatedUnion('kind', [z.object({ kind: z.literal('set'), row: Todo }), z.object({ kind: z.literal('patch'), key: z.string(), fields: z.partial(z.omit(Todo, { 'id': true })) }), z.object({ kind: z.literal('remove'), key: z.string() })])` | `v` is the project's Standard Schema validator (valibot spelling). Data unions use a `kind` discriminant; failures are told apart by the platform `name` field (DL-58) |
| `Payload` | type | `standard` | `type TodoOp = z.output<typeof TodoOp>` | Inferred from the validator |
| `Write` | type | `platform` | `type Write = { event: 'todo'; payload: TodoOp }` | A type alias |
| `EventRow` | interface | `out-of-scope` | `const todoRow = { payload: TodoOp, key: (op: TodoOp) => (op.kind === 'set' ? op.row.id : op.key) }` as one entry of `events`; with TinyBase the row API is the product: `store.setRow('todos', id, todo)` | Members `set`/`patch`/`remove` are object literals: `{ kind: 'patch', key: id, fields: { done: true } }`; `keyOf` is the key function |
| `make` | const | `out-of-scope` | `const events = { todo: { payload: TodoOp, key: (op: TodoOp) => (op.kind === 'set' ? op.row.id : op.key) } } as const`; engine form: `const store = createMergeableStore()` then `store.setRow('todos', id, todo)`, `store.setPartialRow('todos', id, { done: true })`, `store.delRow('todos', id)` | A generic helper `rowEvent(Todo, (r) => r.id)` that builds the union is fifteen lines if several tables need it |
| `handler` | const | `out-of-scope` | `todo: (p, { conflicts }) => op<{ errors: DbError; deps: { db: Db } }>('todo')(async ({ deps }) => { const o = resolve(p, conflicts); if (!o) return; switch (o.kind) { case 'set': return deps.db.upsertTodo(o.row); case 'patch': return deps.db.patchTodo(o.key, o.fields); case 'remove': return deps.db.deleteTodo(o.key) } })` | `resolve` drops fields that a newer conflicting entry already set, and drops the whole operation after a newer remove. `switch` on `kind` is exhaustive under `strict` |
| `compaction` | const | `out-of-scope` | `const fold = (ops: readonly TodoOp[]) => ops.reduce<TodoOp \| undefined>((acc, o) => (o.kind !== 'patch' \|\| !acc ? o : acc.kind === 'set' ? { kind: 'set', row: { ...acc.row, ...o.fields } } : acc.kind === 'patch' ? { ...acc, fields: { ...acc.fields, ...o.fields } } : acc), undefined)` applied per key | Set and remove replace what came before; a patch merges into an earlier set or patch. Row-sync libraries do this internally |

## You already have this

Set, patch, remove: the event-sourced spelling of `INSERT`, `UPDATE`, `DELETE`, complete with a compactor to undo the event sourcing.

**Already in the language or runtime** (`platform`, 6)

- `EventRow.RequiredField` (type) → `type RequiredKeys<T> = { [K in keyof T]-?: undefined extends T[K] ? never : K }[keyof T] & string`
- `EventRow.KeyValues` (type) → `Pick<Todo, 'id'>` (or `Pick<Row, 'tenantId' | 'id'>` for a composite key)
- `EventRow.KeyDeclaration` (type) → `type KeyOf<Row> = (row: Row) => string`, e.g. `(r) => r.tenantId + '/' + r.id`
- `EventRow.PrimaryKey` (type) → `string`
- `EventRow.PatchFields` (type) → `Partial<Omit<Todo, 'id'>>`
- `EventRow.Write` (type) → `type Write = { event: 'todo'; payload: TodoOp }`

**Covered by an open standard** (`standard`, 2)

- `EventRow.PayloadSchema` (type) → `const TodoOp = z.discriminatedUnion('kind', [z.object({ kind: z.literal('set'), row: Todo }), z.object({ kind: z.literal('patch'), key: z.string(), fields: z.partial(z.omit(Todo, { 'id': true })) }), z.object({ kind: z.literal('remove'), key: z.string() })])`
- `EventRow.Payload` (type) → `type TodoOp = z.output<typeof TodoOp>`

**The concept is gone; write this instead** (`not-needed`, 1)

- `EventRow.DefaultKeyField` (type) → Nothing: name the key field explicitly, `key: (row: Todo) => row.id`

**Not ours to ship; write or use this instead** (`out-of-scope`, 4)

- `EventRow.EventRow` (interface) → `const todoRow = { payload: TodoOp, key: (op: TodoOp) => (op.kind === 'set' ? op.row.id : op.key) }` as one entry of `events`; with TinyBase the row API is the product: `store.setRow('todos', id, todo)`
- `EventRow.make` → `const events = { todo: { payload: TodoOp, key: (op: TodoOp) => (op.kind === 'set' ? op.row.id : op.key) } } as const`; engine form: `const store = createMergeableStore()` then `store.setRow('todos', id, todo)`, `store.setPartialRow('todos', id, { done: true })`, `store.delRow('todos', id)`
- `EventRow.handler` → `todo: (p, { conflicts }) => op<{ errors: DbError; deps: { db: Db } }>('todo')(async ({ deps }) => { const o = resolve(p, conflicts); if (!o) return; switch (o.kind) { case 'set': return deps.db.upsertTodo(o.row); case 'patch': return deps.db.patchTodo(o.key, o.fields); case 'remove': return deps.db.deleteTodo(o.key) } })`
- `EventRow.compaction` → `const fold = (ops: readonly TodoOp[]) => ops.reduce<TodoOp | undefined>((acc, o) => (o.kind !== 'patch' || !acc ? o : acc.kind === 'set' ? { kind: 'set', row: { ...acc.row, ...o.fields } } : acc.kind === 'patch' ? { ...acc, fields: { ...acc.fields, ...o.fields } } : acc), undefined)` applied per key

## Use these instead

If the events are "row changed", the thing you want is a synced table. Those ship ready-made.

- [tinybase](https://www.npmjs.com/package/tinybase): reactive tables with mergeable (CRDT) rows, persisters and synchronizers. Fits because: rows are plain objects, listeners are callbacks, persistence is promise-based.
- [@tanstack/db](https://www.npmjs.com/package/@tanstack/db): client-side collections with live queries and optimistic mutations over your own backend. Fits because: mutation handlers are async functions, the natural place to call `unwrap(await run(op, deps))`.
- [rxdb](https://www.npmjs.com/package/rxdb): offline-first document database with replication plugins. Fits because: replication handlers are plain async push and pull functions.

## Notes and gaps

- `@tanstack/db` is at a release-candidate version at the time of writing (1.0.0-rc); treat it as a pick to watch if stability rules (DL-06) apply to your project.
- Conflict resolution upstream is field-level last-writer-wins by entry id order. If the product needs anything smarter (text merging, counters), that is CRDT territory: Yjs or Automerge.
- Composite keys upstream need a `derive` function unless all key fields are strings, numbers or bytes. Here the key is always a function returning a string, so the question does not arise.

---
<!-- file: api/packages/effect/eventlog/SqlEventJournal.md -->

# packages/effect/eventlog/SqlEventJournal → better-effect

Upstream purpose: An implementation of the client journal contract on a SQL database: it creates its tables on start (entries, known remotes, per-remote cursors), with dialect-specific SQL for the supported databases, and implements append, remote import with conflict lookup, unsent tracking and acknowledgement inside transactions. Table names are configurable.

Module disposition: out-of-scope → the `Journal` port from `eventlog/EventJournal` implemented with Kysely or Drizzle (the SQL recipe (`airlocks/sql.ts`)); or the sync engine's own SQLite persistence

Package fate: see package summary (`eventlog/index`): the `effect/eventlog` subpath is out of scope (DL-05; G2 lists no sync recipe)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `out-of-scope` | `const sqlJournal = (db: Kysely<JournalDb>): Journal => ({ append: (items) => airlock({ classify: (cause) => new JournalError({ method: 'append', cause }) })(() => db.transaction().execute(async (tx) => { const rows = items.map((it) => ({ id: uuidv7(), ...it })); await tx.insertInto('entries').values(rows).execute(); return rows })), … })` | A factory over the query builder. Table names are arguments with defaults; tables come from a migration, not from start-up code |
| `layer` | const | `not-needed` | `wire({ db: () => new Kysely<JournalDb>({ dialect }), journal: ({ db }: { db: Db }) => sqlJournal(db) })` | No layers (CC-08); the composition root is `wire({ … })` |

## You already have this

Seven hundred lines so a journal can live in SQL, including its own `CREATE TABLE IF NOT EXISTS` per dialect. Migration tools exist.

**The concept is gone; write this instead** (`not-needed`, 1)

- `SqlEventJournal.layer` → `wire({ db: () => new Kysely<JournalDb>({ dialect }), journal: ({ db }: { db: Db }) => sqlJournal(db) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `SqlEventJournal.make` → `const sqlJournal = (db: Kysely<JournalDb>): Journal => ({ append: (items) => airlock({ classify: (cause) => new JournalError({ method: 'append', cause }) })(() => db.transaction().execute(async (tx) => { const rows = items.map((it) => ({ id: uuidv7(), ...it })); await tx.insertInto('entries').values(rows).execute(); return rows })), … })`

## Use these instead

The journal is three tables. Any query builder that can do a transaction can host it.

- [kysely](https://www.npmjs.com/package/kysely): typed SQL query builder with dialects for Postgres, MySQL and SQLite. Fits because: promise API, transactions as a callback; planned the SQL recipe (`airlocks/sql.ts`).
- [drizzle-orm](https://www.npmjs.com/package/drizzle-orm): schema-first typed SQL with migrations. Fits because: tables declared in TypeScript replace the create-table-on-start code; planned the SQL recipe (`airlocks/sql.ts`).
- [better-sqlite3](https://www.npmjs.com/package/better-sqlite3): embedded SQLite driver for Node. Fits because: the simplest store for a single-node journal or server.

## Notes and gaps

- Schema for the recipe: `entries(id primary key, event, primary_key, payload, timestamp)` with an index on `(event, primary_key, id)` for conflict lookup; `remotes(remote_id, entry_id, sequence)`; `remote_cursors(remote_id, next_sequence)`.
- On the client, SQLite in the browser (WASM, OPFS) works with the same code through a Kysely dialect; engines such as PowerSync bundle that for you.

---
<!-- file: api/packages/effect/eventlog/SqlEventLogServerEncrypted.md -->

# packages/effect/eventlog/SqlEventLogServerEncrypted → better-effect

Upstream purpose: SQL-backed storage for the encrypted event-log server: tables for the remote id, signing-key bindings, encrypted batches per identity and store with their sequences, and the whole staged-compaction machinery (stages, uploaded segments, activations, rollback, pruning sweep), written for several SQL dialects. A convenience layer also supplies the Web Crypto digest it needs.

Module disposition: out-of-scope → the `BatchStore` port from `eventlog/EventLogServerEncrypted` implemented with Kysely or Drizzle; or the server of the sync engine you adopt

Package fate: see package summary (`eventlog/index`): the `effect/eventlog` subpath is out of scope (DL-05; G2 lists no sync recipe)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `makeStorage` | const | `out-of-scope` | `const sqlBatchStore = (db: Kysely<ServerDb>, options: Partial<CompactionConfig> = {}): BatchStore => ({ id, write: (publicKey, storeId, batches) => airlock({ classify: (cause) => new StoreError({ reason: 'PersistenceFailure', message: String(cause) }) })(() => db.transaction().execute((tx) => insertBatches(tx, publicKey, storeId, batches))), changes: (publicKey, storeId, from, signal) => pollChanges(db, publicKey, storeId, from, signal) })` | A factory over the query builder. The scope key upstream is a hash of public key and store id: `await crypto.subtle.digest('SHA-256', …)` |
| `layerStorage` | const | `not-needed` | `wire({ db: () => new Kysely<ServerDb>({ dialect }), store: ({ db }: { db: Db }) => sqlBatchStore(db, compaction) })` | No layers (CC-08); the composition root is `wire({ … })` |
| `layerStorageSubtle` | const | `not-needed` | The same `wire({ … })`: Web Crypto is the default, so there is no variant | No layers (CC-08); the composition root is `wire({ … })`. A layer whose only job is to pre-supply the platform's SHA-256 |

## You already have this

Sixteen hundred lines of dialect-aware SQL to keep opaque blobs in order. The longest module in the area stores data it is forbidden to understand.

**The concept is gone; write this instead** (`not-needed`, 2)

- `SqlEventLogServerEncrypted.layerStorage` → `wire({ db: () => new Kysely<ServerDb>({ dialect }), store: ({ db }: { db: Db }) => sqlBatchStore(db, compaction) })`
- `SqlEventLogServerEncrypted.layerStorageSubtle` → The same `wire({ … })`: Web Crypto is the default, so there is no variant

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `SqlEventLogServerEncrypted.makeStorage` → `const sqlBatchStore = (db: Kysely<ServerDb>, options: Partial<CompactionConfig> = {}): BatchStore => ({ id, write: (publicKey, storeId, batches) => airlock({ classify: (cause) => new StoreError({ reason: 'PersistenceFailure', message: String(cause) }) })(() => db.transaction().execute((tx) => insertBatches(tx, publicKey, storeId, batches))), changes: (publicKey, storeId, from, signal) => pollChanges(db, publicKey, storeId, from, signal) })`

## Use these instead

Blob in, sequence out. Pick a database you already operate.

- [kysely](https://www.npmjs.com/package/kysely): typed SQL query builder with dialects for Postgres, MySQL and SQLite. Fits because: promise API, transactions as a callback; planned the SQL recipe (`airlocks/sql.ts`).
- [drizzle-orm](https://www.npmjs.com/package/drizzle-orm): schema-first typed SQL with migrations. Fits because: tables declared in TypeScript replace the create-table-on-start code; planned the SQL recipe (`airlocks/sql.ts`).
- [better-sqlite3](https://www.npmjs.com/package/better-sqlite3): embedded SQLite driver for Node. Fits because: the simplest store for a single-node journal or server.

## Notes and gaps

- Change streaming from SQL is either polling with a cursor (`where sequence >= $from order by sequence limit $n`, `sleep` between empty polls, stop on `signal.aborted`) or the database's notification channel. Both are plain async generators.
- The pruning sweep is `repeat(sweep, { delay: sweepIntervalMs })` from `@better-effect/schedule` in the server's root scope.
- Table creation belongs in migrations (`drizzle-kit` or Kysely's migrator), which also removes the per-dialect branches.

---
<!-- file: api/packages/effect/eventlog/SqlEventLogServerUnencrypted.md -->

# packages/effect/eventlog/SqlEventLogServerUnencrypted → better-effect

Upstream purpose: SQL-backed storage for the plaintext event-log server: tables for the remote id, signing-key bindings, stores and their entries with sequences, batched inserts, change streaming, lookup of later entries for the same event and key, and a transaction wrapper used around handler execution. Table prefix and insert batch size are configurable.

Module disposition: out-of-scope → the `EntryStore` port from `eventlog/EventLogServerUnencrypted` implemented with Kysely or Drizzle; or a Postgres-backed sync service

Package fate: see package summary (`eventlog/index`): the `effect/eventlog` subpath is out of scope (DL-05; G2 lists no sync recipe)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `makeStorage` | const | `out-of-scope` | `const sqlEntryStore = (db: Kysely<ServerDb>): EntryStore => ({ id, write: (storeId, entries) => airlock({ classify: toStoreError })(() => db.insertInto('entries').values(entries.map((e) => ({ store_id: storeId, ...toRow(e) }))).returning(['entry_id', 'sequence']).execute()), changes: (storeId, from, signal) => pollChanges(db, storeId, from, signal), entriesAfter: …, transaction: (body) => … })` | A factory over the query builder. Insert batch size is a `for` loop over `entries` in slices of 200 |
| `layerStorage` | const | `not-needed` | `wire({ db: () => new Kysely<ServerDb>({ dialect }), store: ({ db }: { db: Db }) => sqlEntryStore(db) })` | No layers (CC-08); the composition root is `wire({ … })` |

## You already have this

An entries table with a sequence column and a transaction helper. Also known as "a table".

**The concept is gone; write this instead** (`not-needed`, 1)

- `SqlEventLogServerUnencrypted.layerStorage` → `wire({ db: () => new Kysely<ServerDb>({ dialect }), store: ({ db }: { db: Db }) => sqlEntryStore(db) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `SqlEventLogServerUnencrypted.makeStorage` → `const sqlEntryStore = (db: Kysely<ServerDb>): EntryStore => ({ id, write: (storeId, entries) => airlock({ classify: toStoreError })(() => db.insertInto('entries').values(entries.map((e) => ({ store_id: storeId, ...toRow(e) }))).returning(['entry_id', 'sequence']).execute()), changes: (storeId, from, signal) => pollChanges(db, storeId, from, signal), entriesAfter: …, transaction: (body) => … })`

## Use these instead

If the data is already in Postgres, the sync vendors read its replication stream directly. No second copy of every row as an event.

- [kysely](https://www.npmjs.com/package/kysely): typed SQL query builder with dialects for Postgres, MySQL and SQLite. Fits because: promise API, transactions as a callback; planned the SQL recipe (`airlocks/sql.ts`).
- [drizzle-orm](https://www.npmjs.com/package/drizzle-orm): schema-first typed SQL with migrations. Fits because: tables declared in TypeScript replace the create-table-on-start code; planned the SQL recipe (`airlocks/sql.ts`).
- [@electric-sql/pglite](https://www.npmjs.com/package/@electric-sql/pglite): Postgres compiled to WASM for tests and local development. Fits because: the same SQL as production, in-process, so store tests need no container.

## Notes and gaps

- `transaction(body)` in the port hands a transaction-bound store to the body, so handler ops write through the same transaction: `store.transaction((tx) => appendAndHandle(tx, …))`.
- Batched inserts: `for (let i = 0; i < rows.length; i += 200) await tx.insertInto('entries').values(rows.slice(i, i + 200)).execute()`.

---
<!-- file: api/packages/effect/eventlog/index.md -->

# packages/effect/eventlog/index → better-effect

Upstream purpose: The entry point of the `effect/eventlog` subpath: re-exports fifteen modules as namespaces. Together they form a local-first, event-sourced sync engine: typed event definitions and handlers, a client journal (memory, IndexedDB, SQL), replication to remote servers over RPC with optional end-to-end encryption and signed session authentication, conflict hand-off, local and remote compaction, and two server implementations with memory and SQL storage.

Module disposition: out-of-scope → no `@better-effect/*` package; adopt a sync engine (CRDT document, synced tables or Postgres-backed sync), or keep an app-owned log behind `Journal` and `Remote` ports in `deps`

Package fate: out of scope (the `effect/eventlog` subpath of the `effect` package; local-first sync is a product area, DL-05, and G2 lists no sync recipe). Its generic pieces map to existing things: `NamedError`, `op`, `scope`/`spawn` in `@better-effect/core`; `retry`/`repeat` in `@better-effect/schedule`; `decode` in `@better-effect/schema`; `semaphore` and `topic` in `@better-effect/sync`; `wire` in `@better-effect/wire`; `fakeDeps` and `fakeClock` in `@better-effect/test`; `redacted`/`reveal` in `@better-effect/config`; Web Crypto for encryption and signatures; Standard Schema validators for every message and event shape; oRPC, Drizzle and Kysely through their planned recipes. The packaged server under `packages/tools/eventlog-server` follows the same fate

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Event` | namespace-re-export | `out-of-scope` | No namespace to import; see `eventlog/Event`: `const todoAdded = { payload: TodoAdded, key: (p) => p.id }` | No namespace barrels (C-06); the area is not shipped |
| `EventGroup` | namespace-re-export | `out-of-scope` | No namespace to import; see `eventlog/EventGroup`: `const todoEvents = { todoAdded, todoDone } as const` | No namespace barrels (C-06); the area is not shipped |
| `EventJournal` | namespace-re-export | `out-of-scope` | No namespace to import; see `eventlog/EventJournal`: a `Journal` port in `deps`, ids from `uuidv7()` | No namespace barrels (C-06); the area is not shipped |
| `EventLog` | namespace-re-export | `out-of-scope` | No namespace to import; see `eventlog/EventLog`: `await use(write('todoAdded', { id, title }))` over a `handlers` record | No namespace barrels (C-06); the area is not shipped |
| `EventLogEncryption` | namespace-re-export | `out-of-scope` | No namespace to import; see `eventlog/EventLogEncryption`: `await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, bytes)` | No namespace barrels (C-06); the area is not shipped |
| `EventLogMessage` | namespace-re-export | `out-of-scope` | No namespace to import; see `eventlog/EventLogMessage`: `const contract = { hello, authenticate, write, changes }` of Standard Schema validators | No namespace barrels (C-06); the area is not shipped |
| `EventLogRemote` | namespace-re-export | `out-of-scope` | No namespace to import; see `eventlog/EventLogRemote`: a `Remote` port: `changes(from, signal)` as an async iterable, `write(entries)` as an op | No namespace barrels (C-06); the area is not shipped |
| `EventLogServer` | namespace-re-export | `out-of-scope` | No namespace to import; see `eventlog/EventLogServer`: RPC handlers with per-connection state in a closure | No namespace barrels (C-06); the area is not shipped |
| `EventLogServerEncrypted` | namespace-re-export | `out-of-scope` | No namespace to import; see `eventlog/EventLogServerEncrypted`: a `BatchStore` port over SQL behind the RPC router | No namespace barrels (C-06); the area is not shipped |
| `EventLogServerUnencrypted` | namespace-re-export | `out-of-scope` | No namespace to import; see `eventlog/EventLogServerUnencrypted`: validate, authorise, write in a transaction, publish | No namespace barrels (C-06); the area is not shipped |
| `EventLogSessionAuth` | namespace-re-export | `out-of-scope` | No namespace to import; see `eventlog/EventLogSessionAuth`: `await crypto.subtle.verify('Ed25519', key, signature, payload)` | No namespace barrels (C-06); the area is not shipped |
| `EventRow` | namespace-re-export | `out-of-scope` | No namespace to import; see `eventlog/EventRow`: `z.discriminatedUnion('kind', [set, patch, remove])` and a `switch` | No namespace barrels (C-06); the area is not shipped |
| `SqlEventJournal` | namespace-re-export | `out-of-scope` | No namespace to import; see `eventlog/SqlEventJournal`: the `Journal` port implemented with Kysely or Drizzle | No namespace barrels (C-06); the area is not shipped |
| `SqlEventLogServerEncrypted` | namespace-re-export | `out-of-scope` | No namespace to import; see `eventlog/SqlEventLogServerEncrypted`: the `BatchStore` port implemented with Kysely or Drizzle | No namespace barrels (C-06); the area is not shipped |
| `SqlEventLogServerUnencrypted` | namespace-re-export | `out-of-scope` | No namespace to import; see `eventlog/SqlEventLogServerUnencrypted`: the `EntryStore` port implemented with Kysely or Drizzle | No namespace barrels (C-06); the area is not shipped |

## You already have this

Fifteen modules and about thirteen thousand lines: a sync engine, its protocol, its crypto and two servers, filed under "utilities".

**Not ours to ship; write or use this instead** (`out-of-scope`, 15)

- `index.Event` → No namespace to import; see `eventlog/Event`: `const todoAdded = { payload: TodoAdded, key: (p) => p.id }`
- `index.EventGroup` → No namespace to import; see `eventlog/EventGroup`: `const todoEvents = { todoAdded, todoDone } as const`
- `index.EventJournal` → No namespace to import; see `eventlog/EventJournal`: a `Journal` port in `deps`, ids from `uuidv7()`
- `index.EventLog` → No namespace to import; see `eventlog/EventLog`: `await use(write('todoAdded', { id, title }))` over a `handlers` record
- `index.EventLogEncryption` → No namespace to import; see `eventlog/EventLogEncryption`: `await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, bytes)`
- `index.EventLogMessage` → No namespace to import; see `eventlog/EventLogMessage`: `const contract = { hello, authenticate, write, changes }` of Standard Schema validators
- `index.EventLogRemote` → No namespace to import; see `eventlog/EventLogRemote`: a `Remote` port: `changes(from, signal)` as an async iterable, `write(entries)` as an op
- `index.EventLogServer` → No namespace to import; see `eventlog/EventLogServer`: RPC handlers with per-connection state in a closure
- `index.EventLogServerEncrypted` → No namespace to import; see `eventlog/EventLogServerEncrypted`: a `BatchStore` port over SQL behind the RPC router
- `index.EventLogServerUnencrypted` → No namespace to import; see `eventlog/EventLogServerUnencrypted`: validate, authorise, write in a transaction, publish
- `index.EventLogSessionAuth` → No namespace to import; see `eventlog/EventLogSessionAuth`: `await crypto.subtle.verify('Ed25519', key, signature, payload)`
- `index.EventRow` → No namespace to import; see `eventlog/EventRow`: `z.discriminatedUnion('kind', [set, patch, remove])` and a `switch`
- `index.SqlEventJournal` → No namespace to import; see `eventlog/SqlEventJournal`: the `Journal` port implemented with Kysely or Drizzle
- `index.SqlEventLogServerEncrypted` → No namespace to import; see `eventlog/SqlEventLogServerEncrypted`: the `BatchStore` port implemented with Kysely or Drizzle
- `index.SqlEventLogServerUnencrypted` → No namespace to import; see `eventlog/SqlEventLogServerUnencrypted`: the `EntryStore` port implemented with Kysely or Drizzle

## Use these instead

Choosing a sync engine is an architecture decision. It deserves better than arriving as a transitive import.

- [yjs](https://www.npmjs.com/package/yjs): CRDT documents: offline edits, automatic merge, byte updates over any transport. Fits because: framework-free and runtime-free; updates move through your own ops with your own `AbortSignal`s.
- [@automerge/automerge](https://www.npmjs.com/package/@automerge/automerge): JSON-like CRDT documents with full history. Fits because: plain functions over immutable documents, MIT, binary changes you store and ship yourself.
- [tinybase](https://www.npmjs.com/package/tinybase): reactive local tables with persistence and synchronisation. Fits because: plain objects and promises; small enough to read.
- [@electric-sql/client](https://www.npmjs.com/package/@electric-sql/client): Postgres as the source of truth, synced to clients over HTTP. Fits because: keeps writes in your own API handlers, which is where ops run.

## Notes and gaps

- Decision: out of scope, following the C13/C14 convention for product areas without a G2 recipe (out of scope, recipe, npm picks). Suggested docs page: "Local-first sync: bring a sync engine", which names every upstream `eventlog` module and shows the three routes: CRDT document, synced tables, Postgres-backed sync, plus the app-owned recipe from `eventlog/EventLog`.
- No `new-in-be` proposals and no open questions come out of this area. Every generic capability it uses already has a home (see package fate). Related recorded questions it touches: Q-C08-10 (typed failure on a stream, for change feeds), Q-C08-11 (schema encode direction, for binary payloads), Q-C09-06 (ambient logger), Q-C11-01 (redacted wipe), Q-C11-09 (schema-backed `NamedError` across processes, for protocol errors).
- Dependencies of this area that other batches decide: `effect/rpc` (→ oRPC recipe), `effect/sql` (→ Drizzle/Kysely recipes), `effect/crypto` (→ Web Crypto), `effect/reactivity` (→ the UI library's query invalidation), `effect/encoding` binary codecs.
- Not picked on purpose: sync engines that are themselves built on Effect (ST-46) and packages under non-permissive or commercial licences (ST-44).
