# Conversion bundle C26-effect-reactivity-01 (effect/reactivity (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/reactivity/AsyncResult.md -->

# packages/effect/reactivity/AsyncResult → better-effect

Upstream purpose: A render-state value for something asynchronous: not started yet, succeeded with a value and a timestamp, or failed with a cause, plus a flag saying a refresh is in flight and a slot that keeps the last good value across a failure. Comes with constructors, guards, accessors, mappers, three matchers, a type-state builder for exhaustive rendering and a schema.

Module disposition: out-of-scope → the result object of the state library you render with (TanStack Query's `status` / `fetchStatus` / `data` / `error`), or a twelve-line discriminated union over the `settle` outcome; whether better-effect ships that union as `AsyncState<A, E>` is Q-C26-02

Package fate: see package summary (`reactivity/index`)

## Exports (45)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | Nothing to write; the `kind` field is the discriminant | No runtime type-id brands |
| `TypeId` | const | `not-needed` | Nothing to write; the `kind` field is the discriminant | No runtime type-id brands |
| `AsyncResult` | type | `open` | Today: the union in the notes (`type AsyncState<A, E> = Common<A> & ({ kind: 'initial' } \| { kind: 'ok'; value: A } \| { kind: 'failure'; error: E } \| { kind: 'defect'; defect: unknown } \| { kind: 'aborted'; reason: unknown })`), or the library's result (`QueryObserverResult<User, NotFound>`). Q-C26-02 | Would be `AsyncState<A, E>` if shipped |
| `isAsyncResult` | const | `not-needed` | Nothing to write in typed code; for untrusted input `await use(decode(AsyncUser)(input))` | A guard for a value you built yourself is a formality |
| `AsyncResult` | namespace | `not-needed` | Nothing to write; `A` and `E` are ordinary type parameters | Variance helpers and a shared prototype |
| `With` | type | `platform` | `Extract<AsyncState<B, F>, { kind: S['kind'] }>` | Built-in `Extract` |
| `isWaiting` | const | `platform` | `s.waiting` | A field read |
| `Initial` | interface | `platform` | `Extract<AsyncState<A, E>, { kind: 'initial' }>` | A union member |
| `fromExit` | const | `core` | `const o = await use(settle(op)); const s: AsyncState<A, E> = { ...o, waiting: false, at: new Date(), previous: undefined }` | The `settle` outcome already has the right `kind`s; no Exit (DL-27) |
| `fromExitWithPrevious` | const | `core` | `const o = await use(settle(op)); const s: AsyncState<A, E> = { ...o, waiting: false, at: new Date(), previous: valueOf(prev) }` | `valueOf` is the one-liner in the `value` row |
| `waitingFrom` | const | `platform` | `prev ? { ...prev, waiting: true } : { kind: 'initial', waiting: true, at: new Date(), previous: undefined }` |  |
| `isInitial` | const | `platform` | `s.kind === 'initial'` | Narrows |
| `isNotInitial` | const | `platform` | `s.kind !== 'initial'` | Narrows |
| `initial` | const | `platform` | `{ kind: 'initial', waiting: false, at: new Date(), previous: undefined }` | Object literal |
| `Success` | interface | `platform` | `Extract<AsyncState<A, E>, { kind: 'ok' }>` | `kind` is `ok`, as in `settle` (data unions use `kind`) |
| `isSuccess` | const | `platform` | `s.kind === 'ok'` | Narrows |
| `success` | const | `platform` | `{ kind: 'ok', value, waiting: false, at: new Date(), previous: undefined }` | Timestamps are `Date` |
| `Failure` | interface | `platform` | `Exclude<AsyncState<A, E>, { kind: 'initial' \| 'ok' }>` | Three flat kinds instead of one variant holding a cause tree (DL-27) |
| `isFailure` | const | `platform` | `s.kind !== 'initial' && s.kind !== 'ok'` | Narrows to failure, defect or aborted |
| `isInterrupted` | const | `platform` | `s.kind === 'aborted'` | Interruption is an abort |
| `failure` | const | `not-needed` | `const o = await use(settle(op)); if (o.kind !== 'ok') s = { ...o, waiting: false, at: new Date(), previous: undefined }` | There is no Cause to pass in; the non-ok `settle` outcome is the failure |
| `failureWithPrevious` | const | `not-needed` | `s = { ...o, waiting: false, at: new Date(), previous: valueOf(prev) }` for a non-ok outcome `o` | Same; keeps the last good value |
| `fail` | const | `platform` | `{ kind: 'failure', error, waiting: false, at: new Date(), previous: undefined }` | Object literal |
| `failWithPrevious` | const | `platform` | `{ kind: 'failure', error, waiting: false, at: new Date(), previous: valueOf(prev) }` |  |
| `waiting` | const | `platform` | `{ ...s, waiting: true }` | Spread |
| `touch` | const | `platform` | `{ ...s, at: new Date() }` | Spread |
| `replacePrevious` | const | `platform` | `s.kind === 'ok' ? s : { ...s, previous: valueOf(prev) }` |  |
| `value` | const | `platform` | `const valueOf = <A>(s: AsyncState<A, unknown>) => (s.kind === 'ok' ? s.value : s.previous)` | Returns `A \| undefined`; no Option |
| `getOrElse` | const | `platform` | `valueOf(s) ?? fallback()` | `??` |
| `getOrThrow` | const | `platform` | `const v = valueOf(s); if (v === undefined) throw new Error('no value yet')` | A defect (DL-27) |
| `cause` | const | `not-needed` | `s.kind === 'defect' ? s.defect : s.kind === 'aborted' ? s.reason : undefined` | No Cause; the `kind` says which of the three it was |
| `error` | const | `platform` | `s.kind === 'failure' ? s.error : undefined` | The declared error only |
| `toExit` | const | `core` | `if (s.kind === 'ok') return ok(s.value); if (s.kind === 'failure') return err(s.error); throw s.kind === 'defect' ? s.defect : new Error(s.kind)` | `Result` holds declared errors only; the rest stays a throw |
| `map` | const | `platform` | `s.kind === 'ok' ? { ...s, value: f(s.value) } : { ...s, previous: s.previous === undefined ? undefined : f(s.previous) }` | A ternary and two spreads |
| `flatMap` | const | `platform` | `s.kind === 'ok' ? f(s.value) : s` | No `flatMap` anywhere public (CC-08); it is an `if` |
| `match` | const | `platform` | `switch (s.kind) { case 'initial': return skeleton(); case 'ok': return view(s.value); default: return failed(s) }` | Plain control flow |
| `matchWithError` | const | `platform` | `switch (s.kind) { case 'initial': …; case 'ok': …; case 'failure': return onError(s.error); default: return onDefect(s) }` | The typed error has its own `kind` already |
| `matchWithWaiting` | const | `platform` | `if (s.waiting \|\| s.kind === 'initial') return spinner(); switch (s.kind) { case 'ok': …; case 'failure': …; default: … }` |  |
| `all` | const | `platform` | `const bad = states.find((s) => s.kind !== 'ok'); const combined = bad ?? { kind: 'ok' as const, value: states.map(valueOf), waiting: states.some((s) => s.waiting), at: new Date(), previous: undefined }` | First non-ok state wins, as upstream |
| `builder` | const | `platform` | `switch (s.kind) { case 'initial': …; case 'ok': …; case 'failure': …; case 'defect': …; case 'aborted': …; default: s satisfies never }` | The compiler is the exhaustiveness tracker |
| `Defect` | interface | `not-needed` | Nothing to write; `default: s satisfies never` reports the unhandled `kind` | Type-state marker of the builder |
| `Interrupt` | interface | `not-needed` | Nothing to write; `default: s satisfies never` reports the unhandled `kind` | Type-state marker of the builder |
| `Builder` | type | `not-needed` | Nothing to write; a `switch` over `s.kind` | A fluent API that re-implements `switch` with type-level bookkeeping |
| `Schema` | interface | `standard` | `z.output<typeof AsyncUser>` for the value type; the validator keeps its parts as ordinary constants (`User`, `UserError`) | Standard Schema validator of your choice |
| `Schema` | const | `standard` | `const AsyncUser = z.discriminatedUnion('kind', [z.object({ kind: z.literal('initial'), waiting: z.boolean() }), z.object({ kind: z.literal('ok'), value: User, waiting: z.boolean() }), z.object({ kind: z.literal('failure'), error: UserError, waiting: z.boolean() })])`, then `decode(AsyncUser)(input)` | valibot-style `v.`; any Standard Schema validator works |

## You already have this

`AsyncResult`: forty-five exports to say "loading, loaded or broken, and maybe loading again". A union with five `kind`s and a `switch` says it too.

**The platform already does it** (`platform`, 29)

- `AsyncResult.With` → `Extract<AsyncState<B, F>, { kind: S['kind'] }>`
- `AsyncResult.isWaiting` → `s.waiting`
- `AsyncResult.Initial` → `Extract<AsyncState<A, E>, { kind: 'initial' }>`
- `AsyncResult.waitingFrom` → `prev ? { ...prev, waiting: true } : { kind: 'initial', waiting: true, at: new Date(), previous: undefined }`
- `AsyncResult.isInitial` → `s.kind === 'initial'`
- `AsyncResult.isNotInitial` → `s.kind !== 'initial'`
- `AsyncResult.initial` → `{ kind: 'initial', waiting: false, at: new Date(), previous: undefined }`
- `AsyncResult.Success` → `Extract<AsyncState<A, E>, { kind: 'ok' }>`
- `AsyncResult.isSuccess` → `s.kind === 'ok'`
- `AsyncResult.success` → `{ kind: 'ok', value, waiting: false, at: new Date(), previous: undefined }`
- `AsyncResult.Failure` → `Exclude<AsyncState<A, E>, { kind: 'initial' | 'ok' }>`
- `AsyncResult.isFailure` → `s.kind !== 'initial' && s.kind !== 'ok'`
- `AsyncResult.isInterrupted` → `s.kind === 'aborted'`
- `AsyncResult.fail` → `{ kind: 'failure', error, waiting: false, at: new Date(), previous: undefined }`
- `AsyncResult.failWithPrevious` → `{ kind: 'failure', error, waiting: false, at: new Date(), previous: valueOf(prev) }`
- `AsyncResult.waiting` → `{ ...s, waiting: true }`
- `AsyncResult.touch` → `{ ...s, at: new Date() }`
- `AsyncResult.replacePrevious` → `s.kind === 'ok' ? s : { ...s, previous: valueOf(prev) }`
- `AsyncResult.value` → `const valueOf = <A>(s: AsyncState<A, unknown>) => (s.kind === 'ok' ? s.value : s.previous)`
- `AsyncResult.getOrElse` → `valueOf(s) ?? fallback()`
- `AsyncResult.getOrThrow` → `const v = valueOf(s); if (v === undefined) throw new Error('no value yet')`
- `AsyncResult.error` → `s.kind === 'failure' ? s.error : undefined`
- `AsyncResult.map` → `s.kind === 'ok' ? { ...s, value: f(s.value) } : { ...s, previous: s.previous === undefined ? undefined : f(s.previous) }`
- `AsyncResult.flatMap` → `s.kind === 'ok' ? f(s.value) : s`
- `AsyncResult.match` → `switch (s.kind) { case 'initial': return skeleton(); case 'ok': return view(s.value); default: return failed(s) }`
- `AsyncResult.matchWithError` → `switch (s.kind) { case 'initial': …; case 'ok': …; case 'failure': return onError(s.error); default: return onDefect(s) }`
- `AsyncResult.matchWithWaiting` → `if (s.waiting || s.kind === 'initial') return spinner(); switch (s.kind) { case 'ok': …; case 'failure': …; default: … }`
- `AsyncResult.all` → `const bad = states.find((s) => s.kind !== 'ok'); const combined = bad ?? { kind: 'ok' as const, value: states.map(valueOf), waiting: states.some((s) => s.waiting), at: new Date(), previous: undefined }`
- `AsyncResult.builder` → `switch (s.kind) { case 'initial': …; case 'ok': …; case 'failure': …; case 'defect': …; case 'aborted': …; default: s satisfies never }`

**A standard already covers it** (`standard`, 2)

- `AsyncResult.Schema` (interface) → `z.output<typeof AsyncUser>` for the value type; the validator keeps its parts as ordinary constants (`User`, `UserError`)
- `AsyncResult.Schema` (const) → `const AsyncUser = z.discriminatedUnion('kind', [z.object({ kind: z.literal('initial'), waiting: z.boolean() }), z.object({ kind: z.literal('ok'), value: User, waiting: z.boolean() }), z.object({ kind: z.literal('failure'), error: UserError, waiting: z.boolean() })])`, then `decode(AsyncUser)(input)`

**Already in `@better-effect/core`** (`core`, 3)

- `AsyncResult.fromExit` → `const o = await use(settle(op)); const s: AsyncState<A, E> = { ...o, waiting: false, at: new Date(), previous: undefined }`
- `AsyncResult.fromExitWithPrevious` → `const o = await use(settle(op)); const s: AsyncState<A, E> = { ...o, waiting: false, at: new Date(), previous: valueOf(prev) }`
- `AsyncResult.toExit` → `if (s.kind === 'ok') return ok(s.value); if (s.kind === 'failure') return err(s.error); throw s.kind === 'defect' ? s.defect : new Error(s.kind)`

**The concept is gone; write this instead** (`not-needed`, 10)

- `AsyncResult.TypeId` (type) → Nothing to write; the `kind` field is the discriminant
- `AsyncResult.TypeId` (const) → Nothing to write; the `kind` field is the discriminant
- `AsyncResult.isAsyncResult` → Nothing to write in typed code; for untrusted input `await use(decode(AsyncUser)(input))`
- `AsyncResult.AsyncResult` (namespace) → Nothing to write; `A` and `E` are ordinary type parameters
- `AsyncResult.failure` → `const o = await use(settle(op)); if (o.kind !== 'ok') s = { ...o, waiting: false, at: new Date(), previous: undefined }`
- `AsyncResult.failureWithPrevious` → `s = { ...o, waiting: false, at: new Date(), previous: valueOf(prev) }` for a non-ok outcome `o`
- `AsyncResult.cause` → `s.kind === 'defect' ? s.defect : s.kind === 'aborted' ? s.reason : undefined`
- `AsyncResult.Defect` → Nothing to write; `default: s satisfies never` reports the unhandled `kind`
- `AsyncResult.Interrupt` → Nothing to write; `default: s satisfies never` reports the unhandled `kind`
- `AsyncResult.Builder` → Nothing to write; a `switch` over `s.kind`

**Still open; what you write today** (`open`, 1)

- `AsyncResult.AsyncResult` (type) → Today: the union in the notes (`type AsyncState<A, E> = Common<A> & ({ kind: 'initial' } | { kind: 'ok'; value: A } | { kind: 'failure'; error: E } | { kind: 'defect'; defect: unknown } | { kind: 'aborted'; reason: unknown })`), or the library's result (`QueryObserverResult<User, NotFound>`). Q-C26-02

## Use these instead

- Nothing to install: a discriminated union and `switch (s.kind)`; the compiler checks exhaustiveness with `satisfies never`
- [@tanstack/query-core](https://www.npmjs.com/package/@tanstack/query-core): server-state cache: queries, mutations, invalidation by key, stale-while-revalidate, focus refetch, dehydrate/hydrate. Fits because: framework-free core with bindings for React, Solid, Vue, Svelte and Angular; `queryFn` receives an `AbortSignal`; MIT.
- [jotai](https://www.npmjs.com/package/jotai): atoms: primitive, derived, async, writable; a `createStore()` with `get`, `set`, `sub`. Fits because: the same atom-graph model, no runtime behind it; the async read function receives an `AbortSignal`, which is exactly what `run(op, deps, { signal })` wants; MIT.

## Notes and gaps

- Q-C26-02 (open): should better-effect export a framework-neutral render-state type, `AsyncState<A, E>` (`kind: 'initial' | 'ok' | 'failure' | 'defect' | 'aborted'` plus `waiting`, `previous`, `at`) with one constructor `asyncState(outcome, previous?)` over a `settle` outcome, so that any UI recipe and any hand-written store share one shape? Or is the state library's own result object (TanStack's `status` / `fetchStatus` / `data` / `error`) the answer and the union below stays a docs recipe? If it ships: types-only in `@better-effect/core`, or in the recipe of Q-C26-01?
- The union used in every row (twelve lines, written once per app until Q-C26-02 is decided): `type Common<A> = { waiting: boolean; previous: A | undefined; at: Date }` and `type AsyncState<A, E> = Common<A> & ({ kind: 'initial' } | { kind: 'ok'; value: A } | { kind: 'failure'; error: E } | { kind: 'defect'; defect: unknown } | { kind: 'aborted'; reason: unknown })`. The four non-initial kinds are exactly the kinds of the `settle` outcome, so `{ ...outcome, waiting, previous, at }` converts one into the other.
- Differences from upstream, on purpose: (1) no Cause, so "failure" splits into `failure` (declared error), `defect` (a throw) and `aborted` (signal); (2) `at` is on every variant (when this state was produced) instead of only on success; (3) `previous` is `A | undefined`, not an Option; (4) the discriminant is `kind`, because failures are told apart by the platform `name` field (DL-58).
- Sending this value across a process boundary (SSR, a worker): `Date` and `unknown` defects do not survive JSON. Send `at` as an ISO string and reduce `defect` to a message, or use `devalue`. A defect from another process is not something to pattern-match on anyway.
- If you render with TanStack Query, you never build this union: `status` (`pending` / `success` / `error`), `fetchStatus` (`fetching` is upstream's `waiting`) and `data` kept across a failed refetch (upstream's previous success) are the same information.
- G1's parity table has no row for "render state of an async value"; flagged for reconciliation together with Q-C12-01.

---
<!-- file: api/packages/effect/reactivity/Atom.md -->

# packages/effect/reactivity/Atom → better-effect

Upstream purpose: The centre of upstream's UI state library: an atom is a description of a reactive value (plain, derived, or backed by an effect or a stream) that a registry evaluates, caches and disposes. The module adds writable atoms, function atoms for mutations, paged "pull" atoms over streams, keyed families, runtimes that build services from layers for atoms to use, and combinators for idle TTL, keep-alive, debounce, polling, stale-while-revalidate, optimistic updates, focus refresh, storage and URL binding, serialisation for SSR and server-side values.

Module disposition: out-of-scope → no `@better-effect/atom`: UI state is the UI state library's job (jotai for atom graphs, TanStack Query for server state, signals for fine-grained refs); an op enters through `async ({ signal }) => unwrap(await run(op, deps, { signal }))`; whether that bridge ships as a thin recipe is Q-C26-01

Package fate: see package summary (`reactivity/index`)

## Exports (78)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | Nothing to write; values are typed where they are created | No runtime type-id brands |
| `TypeId` | const | `not-needed` | Nothing to write; values are typed where they are created | No runtime type-id brands |
| `Atom` | interface | `out-of-scope` | `Atom<T>` from `jotai/vanilla`: `const count = atom(0)` | A plain config object; the store holds the value |
| `isAtom` | const | `not-needed` | Nothing to write; atoms are typed where they are created | No runtime brands |
| `Type` | type | `out-of-scope` | `ExtractAtomValue<typeof count>` from `jotai/vanilla` |  |
| `Success` | type | `out-of-scope` | `Awaited<ExtractAtomValue<typeof userAtom>>`; in TanStack Query the first type argument: `QueryObserverResult<User, NotFound>['data']` |  |
| `PullSuccess` | type | `out-of-scope` | `InfiniteData<Page>['pages'][number]` from `@tanstack/query-core` | Pages instead of pulled chunks |
| `Failure` | type | `out-of-scope` | `QueryObserverResult<User, NotFound>['error']`; the declared error is `error` itself (`unwrap` throws the failure, DL-62) | The op declares the error; `run` returns it as the `failure` result (no wrapper class: `unwrap` throws the failure itself, DL-62) |
| `WithoutSerializable` | type | `not-needed` | Nothing to write; serialisation is a property of the cache (`dehydrate(qc)`), not of an atom's type | Type-level bookkeeping for a marker we do not have |
| `WritableTypeId` | const | `not-needed` | Nothing to write; values are typed where they are created | No runtime type-id brands |
| `WritableTypeId` | type | `not-needed` | Nothing to write; values are typed where they are created | No runtime type-id brands |
| `Writable` | interface | `out-of-scope` | `WritableAtom<Value, Args, Result>` from `jotai/vanilla` |  |
| `AtomContext` | interface | `out-of-scope` | the read function's arguments in jotai, `(get, { signal, setSelf })`: `atom(async (get, { signal }) => unwrap(await run(getUser(get(userId)), deps, { signal })))` | Dependencies by `get`, cancellation by `signal`; no service lookups inside |
| `WriteContext` | interface | `out-of-scope` | the write function's arguments in jotai, `(get, set, ...args)`: `atom(null, (get, set, by: number) => set(count, get(count) + by))` |  |
| `setIdleTTL` | const | `out-of-scope` | TanStack Query: `gcTime: 60_000` in the query options (`Infinity` keeps it); jotai atoms are released when nothing references them | Milliseconds, not a Duration |
| `isWritable` | const | `platform` | `'write' in a` | An `in` check on a plain object |
| `readable` | const | `out-of-scope` | `atom((get) => get(count) * 2)` |  |
| `writable` | const | `out-of-scope` | `atom((get) => get(count), (_get, set, next: number) => set(count, next))` |  |
| `make` | const | `out-of-scope` | `atom(0)`, `atom((get) => get(count) * 2)`, and for an op `atom(async (get, { signal }) => unwrap(await run(getUser(get(userId)), deps, { signal })))`; for server state `new QueryObserver(qc, { queryKey: ['user', id], queryFn: async ({ signal }) => unwrap(await run(getUser(id), deps, { signal })) })` | One overloaded constructor upstream; the op bridge is Q-C26-01 |
| `AtomRuntime` | interface | `open` | Today: `const app = wire({ api: () => makeApi(), db: ({ api }: { api: Api }) => makeDb(api) }, { retryFailedBuild: false })` at module scope, and in any atom or query `unwrap(await run(listUsers, unwrap(await run(app)), { signal }))`. Q-C26-01 | Would be the `deps` argument of `opQuery` / `opMutation` if the recipe ships |
| `RuntimeFactory` | interface | `not-needed` | `const app = wire({ … }, { retryFailedBuild: false })` (N-C09-05); shared parts are ordinary factories inside the same `wire` | No layers and no memo maps to share (CC-08) |
| `RegistryRuntimeFactory` | interface | `not-needed` | `const makeApp = () => ({ store: createStore(), app: wire({ … }, { retryFailedBuild: false }) })`, one call per request or per test | Scoping by where you call the function |
| `SharedRuntimeFactory` | interface | `not-needed` | `export const app = wire({ … }, { retryFailedBuild: false })` in a module | A module-level constant is shared by definition |
| `context` | function | `not-needed` | `const app = wire({ log: () => makeLogger(), api: ({ log }: { log: Logger }) => makeApi(log) }, { retryFailedBuild: false })` | Global layers become factories in `wire` |
| `runtime` | const | `open` | Today: `export const app = wire({ … }, { retryFailedBuild: false })`, passed to `unwrap(await run(op, unwrap(await run(app)), { signal }))`. Q-C26-01 | Default factory upstream; a constant here |
| `withReactivity` | const | `out-of-scope` | `qc.invalidateQueries({ queryKey: ['users'] })` after the mutation; every query whose key starts with `['users']` refetches | The query library's own keyed invalidation; the framework-free version is Q-C26-03 |
| `subscriptionRef` | const | `out-of-scope` | `const a = atom(state.current); a.onMount = (set) => { const sub = changes.subscribe(); void (async () => { for await (const v of sub) set(v) })(); return () => sub[Symbol.dispose]() }` | Over the variable-plus-`topic` composition of Q-C12-01; writes go through your own `set` helper |
| `FnContext` | interface | `out-of-scope` | TanStack Query: `mutationFn(variables, { client })`; jotai: the write function's `(get, set, ...args)` |  |
| `fnSync` | const | `out-of-scope` | `const result = atom<number \| undefined>(undefined); const call = atom(null, (_get, set, n: number) => set(result, double(n)))` | A value atom and a write-only atom |
| `AtomResultFn` | interface | `out-of-scope` | `const m = new MutationObserver(qc, { mutationFn: async (input: NewUser) => unwrap(await run(createUser(input), deps)) }); m.mutate(input); m.getCurrentResult().status` | `idle` / `pending` / `success` / `error` |
| `Reset` | const | `out-of-scope` | `m.reset()` | A method instead of a magic value written to the atom |
| `Reset` | type | `out-of-scope` | `m.reset()` | A method instead of a magic value written to the atom |
| `Interrupt` | const | `out-of-scope` | `const c = new AbortController(); /* mutationFn: async (input) => unwrap(await run(createUser(input), deps, { signal: c.signal })) */ c.abort()`; for queries `qc.cancelQueries({ queryKey })` | TanStack passes no signal to `mutationFn`; you own the controller |
| `Interrupt` | type | `out-of-scope` | `const c = new AbortController(); /* mutationFn: async (input) => unwrap(await run(createUser(input), deps, { signal: c.signal })) */ c.abort()`; for queries `qc.cancelQueries({ queryKey })` | TanStack passes no signal to `mutationFn`; you own the controller |
| `fn` | const | `out-of-scope` | `new MutationObserver(qc, { mutationFn: async (input: NewUser) => unwrap(await run(createUser(input), deps)) })`; in jotai `atom(null, async (_get, set, input: NewUser) => set(result, await run(createUser(input), deps)))` | The op bridge is Q-C26-01 |
| `PullResult` | type | `out-of-scope` | `InfiniteQueryObserverResult<InfiniteData<Page>, FeedError>` with `hasNextPage` and `isFetchingNextPage` |  |
| `pull` | const | `out-of-scope` | `const feed = new InfiniteQueryObserver(qc, { queryKey: ['feed'], initialPageParam: undefined as string \| undefined, queryFn: async ({ pageParam, signal }) => unwrap(await run(listFeed(pageParam), deps, { signal })), getNextPageParam: (last) => last.next }); feed.fetchNextPage()` | Cursor pages; for a live stream, `for await` over the `AsyncIterable` and `store.set` |
| `family` | const | `out-of-scope` | `atomFamily((id: string) => atom(async (_get, { signal }) => unwrap(await run(getUser(id), deps, { signal }))))` from `jotai-family`; in TanStack Query the key is the family: `['user', id]` |  |
| `withFallback` | const | `out-of-scope` | TanStack Query: `placeholderData: (previous) => previous ?? fallbackUser`; the result says `isPlaceholderData` |  |
| `keepAlive` | const | `out-of-scope` | TanStack Query: `gcTime: Infinity`; jotai: `const off = store.sub(a, () => {})` keeps it mounted |  |
| `autoDispose` | const | `out-of-scope` | Nothing to write; unobserved queries are collected after `gcTime` (5 minutes by default) and unreferenced jotai atoms by the garbage collector | The default |
| `setLazy` | const | `out-of-scope` | Nothing to set; a jotai derived atom computes on read. To compute eagerly, subscribe: `store.sub(a, () => {})` |  |
| `withEquality` | const | `out-of-scope` | `selectAtom(a, (v) => v, (x, y) => x.id === y.id)` from `jotai/vanilla/utils`; TanStack Query: `structuralSharing: (prev, next) => (same(prev, next) ? prev : next)` |  |
| `withLabel` | const | `out-of-scope` | `a.debugLabel = 'currentUser'` | A property assignment |
| `InitialValueOptions` | interface | `out-of-scope` | TanStack Query: `{ initialData, initialDataUpdatedAt }` in the query options |  |
| `initialValue` | const | `out-of-scope` | `store.set(count, 5)` before the first read; TanStack Query: `qc.setQueryData(['user', id], user)` |  |
| `transform` | const | `out-of-scope` | `atom((get) => summarize(get(source)))` | A derived atom is the transform |
| `map` | const | `out-of-scope` | `atom((get) => f(get(a)))` |  |
| `mapResult` | const | `out-of-scope` | TanStack Query: `select: (user) => user.name` in the observer options |  |
| `debounce` | const | `out-of-scope` | `const slow = atom(store.get(src)); slow.onMount = (set) => { let t: ReturnType<typeof setTimeout>; const off = store.sub(src, () => { clearTimeout(t); t = setTimeout(() => set(store.get(src)), 300) }); return () => { clearTimeout(t); off() } }` | `setTimeout`; for streams `debounce` in `@better-effect/stream` (N-C12-01) |
| `withRefresh` | const | `out-of-scope` | TanStack Query: `refetchInterval: 30_000` | Milliseconds |
| `swr` | const | `out-of-scope` | TanStack Query: `staleTime: 30_000, refetchOnWindowFocus: true, refetchOnReconnect: true` | Stale-while-revalidate is the library's default behaviour |
| `optimistic` | const | `out-of-scope` | `onMutate: async (next) => { await qc.cancelQueries({ queryKey }); const before = qc.getQueryData(queryKey); qc.setQueryData(queryKey, next); return { before } }, onError: (_e, _v, ctx) => qc.setQueryData(queryKey, ctx?.before), onSettled: () => qc.invalidateQueries({ queryKey })` | The standard optimistic-update triple |
| `optimisticFn` | const | `out-of-scope` | `new MutationObserver(qc, { mutationFn: async (next: User) => unwrap(await run(saveUser(next), deps)), onMutate, onError, onSettled })` with the three callbacks of the `optimistic` row |  |
| `batch` | const | `out-of-scope` | `notifyManager.batch(() => { qc.setQueryData(k1, a); qc.setQueryData(k2, b) })`; jotai: one write atom, `atom(null, (_get, set) => { set(a, 1); set(b, 2) })` |  |
| `windowFocusSignal` | const | `platform` | `document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') onFocus() }, { signal })` | TanStack Query wraps the same event as `focusManager` |
| `makeRefreshOnSignal` | const | `out-of-scope` | `const off = store.sub(trigger, () => qc.invalidateQueries({ queryKey }))` |  |
| `refreshOnWindowFocus` | const | `out-of-scope` | TanStack Query: `refetchOnWindowFocus: true` (the default) |  |
| `kvs` | const | `out-of-scope` | `atomWithStorage('theme', 'light')` from `jotai/vanilla/utils`; another backend: `atomWithStorage('theme', 'light', createJSONStorage(() => sessionStorage))` | Validate what comes back with a Standard Schema validator if the shape matters |
| `searchParam` | const | `platform` | `new URL(location.href).searchParams.get('q')` to read; `const u = new URL(location.href); u.searchParams.set('q', next); history.replaceState(null, '', u)` to write; `nuqs` wraps this for React frameworks | `URL`, `URLSearchParams`, History API |
| `toStream` | const | `out-of-scope` | `let off = () => {}; const values = new ReadableStream<number>({ start(c) { c.enqueue(store.get(count)); off = store.sub(count, () => c.enqueue(store.get(count))) }, cancel() { off() } })` | A `ReadableStream` is async-iterable, so `@better-effect/stream` operators take it as is |
| `toStreamResult` | const | `out-of-scope` | `let off = () => {}; const users = new ReadableStream<User>({ start(c) { off = obs.subscribe((r) => { if (r.isError) c.error(r.error); else if (r.isSuccess) c.enqueue(r.data) }) }, cancel() { off() } })` | Over a `QueryObserver`; stream error typing is Q-C08-10 |
| `get` | const | `out-of-scope` | `store.get(count)` | The store is a field in `deps`, not a service |
| `modify` | const | `out-of-scope` | `const [out, next] = f(store.get(count)); store.set(count, next)` | Synchronous, so atomic |
| `set` | const | `out-of-scope` | `store.set(count, 5)` |  |
| `update` | const | `out-of-scope` | `store.set(count, (n) => n + 1)` |  |
| `getResult` | const | `out-of-scope` | `const user = await qc.fetchQuery({ queryKey: ['user', id], queryFn: async ({ signal }) => unwrap(await run(getUser(id), deps, { signal })) })`; as an op: `airlock({ classify: toFailure })(() => qc.fetchQuery(options))` | Waits for the first settled value |
| `refresh` | const | `out-of-scope` | `qc.invalidateQueries({ queryKey: ['user', id] })`; jotai: `atomWithRefresh` from `jotai/vanilla/utils` and `store.set(a)` |  |
| `mount` | const | `out-of-scope` | `const off = store.sub(a, () => {}); try { … } finally { off() }` | A subscription is the mount; `finally` is the scope |
| `SerializableTypeId` | const | `not-needed` | Nothing to write; values are typed where they are created | No runtime type-id brands |
| `SerializableTypeId` | type | `not-needed` | Nothing to write; values are typed where they are created | No runtime type-id brands |
| `Serializable` | interface | `out-of-scope` | TanStack Query: the query key is the stable key, `dehydrate(qc, { serializeData: devalue.stringify })` is the encoder | Per cache, not per atom |
| `isSerializable` | const | `not-needed` | Nothing to write; `shouldDehydrateQuery: (q) => q.meta?.ssr === true` if only some queries should travel | No marker to test |
| `serializable` | const | `out-of-scope` | `{ queryKey: ['user', id], queryFn, meta: { ssr: true } }`; validate on arrival with `decode(User)(data)` if the client must not trust the payload | A key plus an optional validator |
| `ServerValueTypeId` | const | `not-needed` | Nothing to write; values are typed where they are created | No runtime type-id brands |
| `withServerValue` | const | `platform` | `atom((get) => (typeof window === 'undefined' ? serverDefault : get(clientValue)))` | A `typeof window` check |
| `withServerValueInitial` | const | `out-of-scope` | TanStack Query: `enabled: typeof window !== 'undefined'`, so the server renders the pending state |  |
| `getServerValue` | const | `out-of-scope` | `store.get(a)` on a store created per request: `const store = createStore()` inside the request handler | Per-request store, no override table |

## You already have this

`Atom`: a state manager, a query cache, a storage binding, a URL router hook and an SSR serializer, in one import. The front-end ecosystem had, at last count, several of each.

**The platform already does it** (`platform`, 4)

- `Atom.isWritable` → `'write' in a`
- `Atom.windowFocusSignal` → `document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') onFocus() }, { signal })`
- `Atom.searchParam` → `new URL(location.href).searchParams.get('q')` to read; `const u = new URL(location.href); u.searchParams.set('q', next); history.replaceState(null, '', u)` to write; `nuqs` wraps this for React frameworks
- `Atom.withServerValue` → `atom((get) => (typeof window === 'undefined' ? serverDefault : get(clientValue)))`

**The concept is gone; write this instead** (`not-needed`, 14)

- `Atom.TypeId` (type) → Nothing to write; values are typed where they are created
- `Atom.TypeId` (const) → Nothing to write; values are typed where they are created
- `Atom.isAtom` → Nothing to write; atoms are typed where they are created
- `Atom.WithoutSerializable` → Nothing to write; serialisation is a property of the cache (`dehydrate(qc)`), not of an atom's type
- `Atom.WritableTypeId` (const) → Nothing to write; values are typed where they are created
- `Atom.WritableTypeId` (type) → Nothing to write; values are typed where they are created
- `Atom.RuntimeFactory` → `const app = wire({ … }, { retryFailedBuild: false })` (N-C09-05); shared parts are ordinary factories inside the same `wire`
- `Atom.RegistryRuntimeFactory` → `const makeApp = () => ({ store: createStore(), app: wire({ … }, { retryFailedBuild: false }) })`, one call per request or per test
- `Atom.SharedRuntimeFactory` → `export const app = wire({ … }, { retryFailedBuild: false })` in a module
- `Atom.context` → `const app = wire({ log: () => makeLogger(), api: ({ log }: { log: Logger }) => makeApi(log) }, { retryFailedBuild: false })`
- `Atom.SerializableTypeId` (const) → Nothing to write; values are typed where they are created
- `Atom.SerializableTypeId` (type) → Nothing to write; values are typed where they are created
- `Atom.isSerializable` → Nothing to write; `shouldDehydrateQuery: (q) => q.meta?.ssr === true` if only some queries should travel
- `Atom.ServerValueTypeId` → Nothing to write; values are typed where they are created

**Not our product area; write this instead** (`out-of-scope`, 58)

- `Atom.Atom` → `Atom<T>` from `jotai/vanilla`: `const count = atom(0)`
- `Atom.Type` → `ExtractAtomValue<typeof count>` from `jotai/vanilla`
- `Atom.Success` → `Awaited<ExtractAtomValue<typeof userAtom>>`; in TanStack Query the first type argument: `QueryObserverResult<User, NotFound>['data']`
- `Atom.PullSuccess` → `InfiniteData<Page>['pages'][number]` from `@tanstack/query-core`
- `Atom.Failure` → `QueryObserverResult<User, NotFound>['error']`; the declared error is `error` itself (`unwrap` throws the failure, DL-62)
- `Atom.Writable` → `WritableAtom<Value, Args, Result>` from `jotai/vanilla`
- `Atom.AtomContext` → the read function's arguments in jotai, `(get, { signal, setSelf })`: `atom(async (get, { signal }) => unwrap(await run(getUser(get(userId)), deps, { signal })))`
- `Atom.WriteContext` → the write function's arguments in jotai, `(get, set, ...args)`: `atom(null, (get, set, by: number) => set(count, get(count) + by))`
- `Atom.setIdleTTL` → TanStack Query: `gcTime: 60_000` in the query options (`Infinity` keeps it); jotai atoms are released when nothing references them
- `Atom.readable` → `atom((get) => get(count) * 2)`
- `Atom.writable` → `atom((get) => get(count), (_get, set, next: number) => set(count, next))`
- `Atom.make` → `atom(0)`, `atom((get) => get(count) * 2)`, and for an op `atom(async (get, { signal }) => unwrap(await run(getUser(get(userId)), deps, { signal })))`; for server state `new QueryObserver(qc, { queryKey: ['user', id], queryFn: async ({ signal }) => unwrap(await run(getUser(id), deps, { signal })) })`
- `Atom.withReactivity` → `qc.invalidateQueries({ queryKey: ['users'] })` after the mutation; every query whose key starts with `['users']` refetches
- `Atom.subscriptionRef` → `const a = atom(state.current); a.onMount = (set) => { const sub = changes.subscribe(); void (async () => { for await (const v of sub) set(v) })(); return () => sub[Symbol.dispose]() }`
- `Atom.FnContext` → TanStack Query: `mutationFn(variables, { client })`; jotai: the write function's `(get, set, ...args)`
- `Atom.fnSync` → `const result = atom<number | undefined>(undefined); const call = atom(null, (_get, set, n: number) => set(result, double(n)))`
- `Atom.AtomResultFn` → `const m = new MutationObserver(qc, { mutationFn: async (input: NewUser) => unwrap(await run(createUser(input), deps)) }); m.mutate(input); m.getCurrentResult().status`
- `Atom.Reset` (const) → `m.reset()`
- `Atom.Reset` (type) → `m.reset()`
- `Atom.Interrupt` (const) → `const c = new AbortController(); /* mutationFn: async (input) => unwrap(await run(createUser(input), deps, { signal: c.signal })) */ c.abort()`; for queries `qc.cancelQueries({ queryKey })`
- `Atom.Interrupt` (type) → `const c = new AbortController(); /* mutationFn: async (input) => unwrap(await run(createUser(input), deps, { signal: c.signal })) */ c.abort()`; for queries `qc.cancelQueries({ queryKey })`
- `Atom.fn` → `new MutationObserver(qc, { mutationFn: async (input: NewUser) => unwrap(await run(createUser(input), deps)) })`; in jotai `atom(null, async (_get, set, input: NewUser) => set(result, await run(createUser(input), deps)))`
- `Atom.PullResult` → `InfiniteQueryObserverResult<InfiniteData<Page>, FeedError>` with `hasNextPage` and `isFetchingNextPage`
- `Atom.pull` → `const feed = new InfiniteQueryObserver(qc, { queryKey: ['feed'], initialPageParam: undefined as string | undefined, queryFn: async ({ pageParam, signal }) => unwrap(await run(listFeed(pageParam), deps, { signal })), getNextPageParam: (last) => last.next }); feed.fetchNextPage()`
- `Atom.family` → `atomFamily((id: string) => atom(async (_get, { signal }) => unwrap(await run(getUser(id), deps, { signal }))))` from `jotai-family`; in TanStack Query the key is the family: `['user', id]`
- `Atom.withFallback` → TanStack Query: `placeholderData: (previous) => previous ?? fallbackUser`; the result says `isPlaceholderData`
- `Atom.keepAlive` → TanStack Query: `gcTime: Infinity`; jotai: `const off = store.sub(a, () => {})` keeps it mounted
- `Atom.autoDispose` → Nothing to write; unobserved queries are collected after `gcTime` (5 minutes by default) and unreferenced jotai atoms by the garbage collector
- `Atom.setLazy` → Nothing to set; a jotai derived atom computes on read. To compute eagerly, subscribe: `store.sub(a, () => {})`
- `Atom.withEquality` → `selectAtom(a, (v) => v, (x, y) => x.id === y.id)` from `jotai/vanilla/utils`; TanStack Query: `structuralSharing: (prev, next) => (same(prev, next) ? prev : next)`
- `Atom.withLabel` → `a.debugLabel = 'currentUser'`
- `Atom.InitialValueOptions` → TanStack Query: `{ initialData, initialDataUpdatedAt }` in the query options
- `Atom.initialValue` → `store.set(count, 5)` before the first read; TanStack Query: `qc.setQueryData(['user', id], user)`
- `Atom.transform` → `atom((get) => summarize(get(source)))`
- `Atom.map` → `atom((get) => f(get(a)))`
- `Atom.mapResult` → TanStack Query: `select: (user) => user.name` in the observer options
- `Atom.debounce` → `const slow = atom(store.get(src)); slow.onMount = (set) => { let t: ReturnType<typeof setTimeout>; const off = store.sub(src, () => { clearTimeout(t); t = setTimeout(() => set(store.get(src)), 300) }); return () => { clearTimeout(t); off() } }`
- `Atom.withRefresh` → TanStack Query: `refetchInterval: 30_000`
- `Atom.swr` → TanStack Query: `staleTime: 30_000, refetchOnWindowFocus: true, refetchOnReconnect: true`
- `Atom.optimistic` → `onMutate: async (next) => { await qc.cancelQueries({ queryKey }); const before = qc.getQueryData(queryKey); qc.setQueryData(queryKey, next); return { before } }, onError: (_e, _v, ctx) => qc.setQueryData(queryKey, ctx?.before), onSettled: () => qc.invalidateQueries({ queryKey })`
- `Atom.optimisticFn` → `new MutationObserver(qc, { mutationFn: async (next: User) => unwrap(await run(saveUser(next), deps)), onMutate, onError, onSettled })` with the three callbacks of the `optimistic` row
- `Atom.batch` → `notifyManager.batch(() => { qc.setQueryData(k1, a); qc.setQueryData(k2, b) })`; jotai: one write atom, `atom(null, (_get, set) => { set(a, 1); set(b, 2) })`
- `Atom.makeRefreshOnSignal` → `const off = store.sub(trigger, () => qc.invalidateQueries({ queryKey }))`
- `Atom.refreshOnWindowFocus` → TanStack Query: `refetchOnWindowFocus: true` (the default)
- `Atom.kvs` → `atomWithStorage('theme', 'light')` from `jotai/vanilla/utils`; another backend: `atomWithStorage('theme', 'light', createJSONStorage(() => sessionStorage))`
- `Atom.toStream` → `let off = () => {}; const values = new ReadableStream<number>({ start(c) { c.enqueue(store.get(count)); off = store.sub(count, () => c.enqueue(store.get(count))) }, cancel() { off() } })`
- `Atom.toStreamResult` → `let off = () => {}; const users = new ReadableStream<User>({ start(c) { off = obs.subscribe((r) => { if (r.isError) c.error(r.error); else if (r.isSuccess) c.enqueue(r.data) }) }, cancel() { off() } })`
- `Atom.get` → `store.get(count)`
- `Atom.modify` → `const [out, next] = f(store.get(count)); store.set(count, next)`
- `Atom.set` → `store.set(count, 5)`
- `Atom.update` → `store.set(count, (n) => n + 1)`
- `Atom.getResult` → `const user = await qc.fetchQuery({ queryKey: ['user', id], queryFn: async ({ signal }) => unwrap(await run(getUser(id), deps, { signal })) })`; as an op: `airlock({ classify: toFailure })(() => qc.fetchQuery(options))`
- `Atom.refresh` → `qc.invalidateQueries({ queryKey: ['user', id] })`; jotai: `atomWithRefresh` from `jotai/vanilla/utils` and `store.set(a)`
- `Atom.mount` → `const off = store.sub(a, () => {}); try { … } finally { off() }`
- `Atom.Serializable` → TanStack Query: the query key is the stable key, `dehydrate(qc, { serializeData: devalue.stringify })` is the encoder
- `Atom.serializable` → `{ queryKey: ['user', id], queryFn, meta: { ssr: true } }`; validate on arrival with `decode(User)(data)` if the client must not trust the payload
- `Atom.withServerValueInitial` → TanStack Query: `enabled: typeof window !== 'undefined'`, so the server renders the pending state
- `Atom.getServerValue` → `store.get(a)` on a store created per request: `const store = createStore()` inside the request handler

**Still open; what you write today** (`open`, 2)

- `Atom.AtomRuntime` → Today: `const app = wire({ api: () => makeApi(), db: ({ api }: { api: Api }) => makeDb(api) }, { retryFailedBuild: false })` at module scope, and in any atom or query `unwrap(await run(listUsers, unwrap(await run(app)), { signal }))`. Q-C26-01
- `Atom.runtime` → Today: `export const app = wire({ … }, { retryFailedBuild: false })`, passed to `unwrap(await run(op, unwrap(await run(app)), { signal }))`. Q-C26-01

## Use these instead

- [jotai](https://www.npmjs.com/package/jotai): atoms: primitive, derived, async, writable; a `createStore()` with `get`, `set`, `sub`. Fits because: the same atom-graph model, no runtime behind it; the async read function receives an `AbortSignal`, which is exactly what `run(op, deps, { signal })` wants; MIT.
- [@tanstack/query-core](https://www.npmjs.com/package/@tanstack/query-core): server-state cache: queries, mutations, invalidation by key, stale-while-revalidate, focus refetch, dehydrate/hydrate. Fits because: framework-free core with bindings for React, Solid, Vue, Svelte and Angular; `queryFn` receives an `AbortSignal`; MIT.
- [nanostores](https://www.npmjs.com/package/nanostores): tiny atom stores with `get`, `set`, `subscribe`, `listen`, `computed`. Fits because: plain objects and callbacks, bindings for every UI framework; MIT.

Also verified, for single rows: [jotai-family](https://www.npmjs.com/package/jotai-family) (`atomFamily`; moved out of jotai in v3), [@nanostores/persistent](https://www.npmjs.com/package/@nanostores/persistent) (storage-backed stores), [nuqs](https://www.npmjs.com/package/nuqs) (typed URL search params for React frameworks).

## Notes and gaps

- Q-C26-01 (open; user-owned "package-or-recipe" decision, H1 §6): is the documented one-line bridge (`queryFn: async ({ signal }) => unwrap(await run(op, deps, { signal }))`) the whole story for UI state, or does better-effect ship a thin a user-owned tanstack-query recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/tanstack-query.ts`) with `opQuery(op, deps)` / `opMutation(makeOp, deps)` that forward the signal, build `deps` once through `wire(…, { retryFailedBuild: false })` and type `error` as `E`? C05 (atom-react / atom-solid / atom-vue bindings) follows the answer: recipe → those packages are out-of-scope with the UI library's own bindings as picks; recipe → they collapse into that one recipe, because TanStack Query already has the framework bindings.
- Snippet dialect: atoms are spelled in jotai (`import { atom, createStore } from 'jotai/vanilla'`, `const store = createStore()`), server state in TanStack Query core (`const qc = new QueryClient()`), fine-grained refs in `@preact/signals-core`. Any equivalent library works; these three were verified against their published typings on 28 Nov 2026.
- The bridge from an op to any of these libraries is one line and needs no package: `async ({ signal }) => unwrap(await run(op, deps, { signal }))`. The library owns caching, subscriptions and rendering state; the op keeps its declared errors (`unwrap` throws the failure itself, so the library's `error` is typed by annotating `E`) and its cancellation (the library's `AbortSignal` is the op's signal). Whether that line deserves a helper package is Q-C26-01.
- Fate for C05 to follow: there is no `@better-effect/atom`, so there is nothing for `atom-react`, `atom-solid` or `atom-vue` to bind. Those packages map to the bindings the chosen state library already publishes (for example `@tanstack/react-query`, `@tanstack/solid-query`, `@tanstack/vue-query`, jotai's React hooks, `@nanostores/react`), each to be verified with `npm view` in C05. Only Q-C26-01 can change this, and then into one recipe, not three.
- Services inside atoms: upstream builds a layer per runtime atom. Here `deps` is built once by `wire({ … }, { retryFailedBuild: false })` (N-C09-05; RT-04 in G2) and handed to `run`. Failure typing of that build is Q-C09-04.
- Streams: an upstream stream atom has two shapes here. Paged data is an infinite query (`pull` row). A live feed is `for await (const v of source) store.set(a, v)` inside a subscription callback, stopped by the subscription's cleanup aborting the signal.
- Docs page suggestion (C13 pattern): "UI state: bring a state library", showing the bridge, the deps handle and the three libraries above side by side with the upstream atom spellings.

---
<!-- file: api/packages/effect/reactivity/AtomHttpApi.md -->

# packages/effect/reactivity/AtomHttpApi → better-effect

Upstream purpose: Glue between upstream's declarative HTTP API client and its atoms: one call produces a service class for a typed client plus `query` and `mutation` helpers that return atoms per endpoint, with optional invalidation keys, stale time and time to live.

Module disposition: out-of-scope → the TanStack Query utilities of the oRPC client chosen in C21: `createTanstackQueryUtils(client)` from `@orpc/tanstack-query`; for APIs you do not own, `openapi-fetch` with `openapi-react-query`

Package fate: see package summary (`reactivity/index`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `AtomHttpApiClient` | interface | `out-of-scope` | `const orpc = createTanstackQueryUtils(client)`; then `orpc.users.get.queryOptions({ input: { id }, staleTime: 30_000 })` and `orpc.users.create.mutationOptions({ onSuccess: () => qc.invalidateQueries({ queryKey: orpc.users.key() }) })` | Keys come from the contract path; `gcTime` replaces time to live |
| `Service` | const | `out-of-scope` | `const client: ContractRouterClient<typeof contract> = createORPCClient(new OpenAPILink(contract, { url })); export const orpc = createTanstackQueryUtils(client)` | A module constant, not a service class (C-07); client creation as in C21 (Q-C21-02) |

## You already have this

`AtomHttpApi`: glue between one in-house abstraction and another. With an off-the-shelf client and an off-the-shelf cache, the glue is also off the shelf.

**Not our product area; write this instead** (`out-of-scope`, 2)

- `AtomHttpApi.AtomHttpApiClient` → `const orpc = createTanstackQueryUtils(client)`; then `orpc.users.get.queryOptions({ input: { id }, staleTime: 30_000 })` and `orpc.users.create.mutationOptions({ onSuccess: () => qc.invalidateQueries({ queryKey: orpc.users.key() }) })`
- `AtomHttpApi.Service` → `const client: ContractRouterClient<typeof contract> = createORPCClient(new OpenAPILink(contract, { url })); export const orpc = createTanstackQueryUtils(client)`

## Use these instead

- [@orpc/tanstack-query](https://www.npmjs.com/package/@orpc/tanstack-query): query and mutation option factories derived from an oRPC client. Fits because: continues the C21 choice (oRPC contract + client); keys, inputs and outputs are typed from the contract; MIT.
- [openapi-fetch](https://www.npmjs.com/package/openapi-fetch): typed `fetch` client over generated OpenAPI types, for APIs you do not own. Fits because: platform `fetch`, no runtime schema layer; pair it with `openapi-react-query`; MIT.
- [@tanstack/query-core](https://www.npmjs.com/package/@tanstack/query-core): server-state cache: queries, mutations, invalidation by key, stale-while-revalidate, focus refetch, dehydrate/hydrate. Fits because: framework-free core with bindings for React, Solid, Vue, Svelte and Angular; `queryFn` receives an `AbortSignal`; MIT.

## Notes and gaps

- This follows the C21 fate (http-api → recipe over oRPC / Hono / Fastify): the client there is the oRPC client over the contract, so its query bindings are the ones oRPC publishes. No `@better-effect/*` code is involved on the browser side, which is why the disposition is out-of-scope and not `adapter`.
- Inside ops on the server the same client is still lifted with `airlock({ classify: toApiFailure })((signal) => client.users.get({ id }, { signal }))` as recorded in C21; the query utilities are for UI code.
- Upstream's `reactivityKeys` option becomes `qc.invalidateQueries({ queryKey: orpc.users.key() })` in the mutation's `onSuccess`. The framework-free form of keyed invalidation is Q-C26-03; the UI bridge question is Q-C26-01.
- Response modes (decoded only, or with the raw response) are a property of the client call, not of the cache; see C21 `HttpApiClient`.

---
<!-- file: api/packages/effect/reactivity/AtomRef.md -->

# packages/effect/reactivity/AtomRef → better-effect

Upstream purpose: A small standalone observable cell, independent of the atom registry: holds a value, notifies subscribers on change, can be mapped, focused on one property (writes go back to the parent) and collected into a reactive array of item refs with push, insert and remove.

Module disposition: out-of-scope → a signal: `signal` / `computed` from `@preact/signals-core` (or a nanostores `atom`); for an op-side observable value see Q-C12-01

Package fate: see package summary (`reactivity/index`)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | Nothing to write; values are typed where they are created | No runtime type-id brands |
| `TypeId` | const | `not-needed` | Nothing to write; values are typed where they are created | No runtime type-id brands |
| `ReadonlyRef` | interface | `out-of-scope` | `ReadonlySignal<string>`: `const name = computed(() => user.value.name)`; read `name.value`, listen `name.subscribe((v) => render(v))` | `map` is `computed` |
| `AtomRef` | interface | `out-of-scope` | `const user = signal({ name: 'Ada', age: 36 })`; set `user.value = next`; update `user.value = { ...user.value, age: 37 }`; a property: `computed(() => user.value.age)` plus `(age: number) => { user.value = { ...user.value, age } }` | A focused property is a `computed` and a setter |
| `Collection` | interface | `out-of-scope` | `const todos = signal<Signal<Todo>[]>([])`; push `todos.value = [...todos.value, signal(item)]`; insert `todos.value = todos.value.toSpliced(i, 0, signal(item))`; remove `todos.value = todos.value.filter((r) => r !== ref)`; plain array `todos.value.map((r) => r.value)` | Array methods on a signal of signals |
| `make` | const | `out-of-scope` | `signal(initial)` |  |
| `collection` | const | `out-of-scope` | `signal(items.map((item) => signal(item)))`; in jotai `splitAtom(listAtom)` from `jotai/vanilla/utils` |  |

## You already have this

`AtomRef`: a value with listeners. The industry calls them signals now and is trying to put them in the language.

**The concept is gone; write this instead** (`not-needed`, 2)

- `AtomRef.TypeId` (type) → Nothing to write; values are typed where they are created
- `AtomRef.TypeId` (const) → Nothing to write; values are typed where they are created

**Not our product area; write this instead** (`out-of-scope`, 5)

- `AtomRef.ReadonlyRef` → `ReadonlySignal<string>`: `const name = computed(() => user.value.name)`; read `name.value`, listen `name.subscribe((v) => render(v))`
- `AtomRef.AtomRef` → `const user = signal({ name: 'Ada', age: 36 })`; set `user.value = next`; update `user.value = { ...user.value, age: 37 }`; a property: `computed(() => user.value.age)` plus `(age: number) => { user.value = { ...user.value, age } }`
- `AtomRef.Collection` → `const todos = signal<Signal<Todo>[]>([])`; push `todos.value = [...todos.value, signal(item)]`; insert `todos.value = todos.value.toSpliced(i, 0, signal(item))`; remove `todos.value = todos.value.filter((r) => r !== ref)`; plain array `todos.value.map((r) => r.value)`
- `AtomRef.make` → `signal(initial)`
- `AtomRef.collection` → `signal(items.map((item) => signal(item)))`; in jotai `splitAtom(listAtom)` from `jotai/vanilla/utils`

## Use these instead

- [@preact/signals-core](https://www.npmjs.com/package/@preact/signals-core): signals: `signal`, `computed`, `effect`, `batch`. Fits because: framework-independent, synchronous, tiny; MIT.
- [nanostores](https://www.npmjs.com/package/nanostores): tiny atom stores with `get`, `set`, `subscribe`, `listen`, `computed`. Fits because: plain objects and callbacks, bindings for every UI framework; MIT.
- [jotai](https://www.npmjs.com/package/jotai): atoms: primitive, derived, async, writable; a `createStore()` with `get`, `set`, `sub`. Fits because: the same atom-graph model, no runtime behind it; the async read function receives an `AbortSignal`, which is exactly what `run(op, deps, { signal })` wants; MIT.

## Notes and gaps

- For UI state use the UI framework's own primitive first (Solid signals, Vue refs, Svelte runes); the picks are the framework-free ones.
- This is the synchronous, UI-side sibling of upstream's SubscriptionRef. The op-side question (a value with a change stream that supports backpressure and `for await`) is Q-C12-01 and is not re-asked here: today a variable plus `topic<T>({ replay: 1 })` (N-C10-02).
- Equality: upstream compares with its structural `Equal`; signals compare with `Object.is`. Assign a new object only when something changed, or compare before assigning.
- TC39 Signals is a proposal, not a platform feature; it is not listed as "platform" for that reason.

---
<!-- file: api/packages/effect/reactivity/AtomRegistry.md -->

# packages/effect/reactivity/AtomRegistry → better-effect

Upstream purpose: The engine behind atoms: a registry holds one node per atom, tracks which nodes depend on which, evaluates lazily, notifies subscribers, removes idle nodes after a TTL, batches updates, and exposes get / set / modify / subscribe / mount / refresh. It is also offered as a service with layers, and as streams and effects over an atom.

Module disposition: out-of-scope → the store of the state library: `createStore()` in jotai (`get`, `set`, `sub`) or `new QueryClient()` in TanStack Query; held as a field in `deps` or created per request

Package fate: see package summary (`reactivity/index`)

## Exports (18)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | Nothing to write; values are typed where they are created | No runtime type-id brands |
| `TypeId` | const | `not-needed` | Nothing to write; values are typed where they are created | No runtime type-id brands |
| `isAtomRegistry` | const | `not-needed` | Nothing to write; `const store = createStore()` is typed where it is created | No runtime brands |
| `AtomRegistry` | interface | `out-of-scope` | `const store = createStore()` from `jotai/vanilla`: `store.get(a)`, `store.set(a, v)`, `const off = store.sub(a, listener)`; for server state `new QueryClient()` | Three methods instead of a dozen |
| `Node` | interface | `not-needed` | Nothing to write; for inspection `qc.getQueryCache().getAll()` or the library's devtools | Internal graph node |
| `make` | const | `out-of-scope` | `createStore()`; `new QueryClient({ defaultOptions: { queries: { gcTime: 60_000, staleTime: 5_000 } } })` | Idle TTL is `gcTime`; seed values with `store.set` / `qc.setQueryData` |
| `AtomRegistry` | const | `not-needed` | `type Deps = { store: ReturnType<typeof createStore> }`, read as `deps.store` | A field in `deps`; no service tags (C-07) |
| `layerOptions` | const | `not-needed` | `wire({ qc: () => { const qc = new QueryClient(options); return Object.assign(qc, { [Symbol.dispose]: () => qc.clear() }) } })` | A factory in `wire` that returns a disposable (CC-08: no layers) |
| `layer` | const | `not-needed` | `wire({ store: () => createStore() })` | Same, with defaults |
| `toStream` | const | `out-of-scope` | `let off = () => {}; const values = new ReadableStream<number>({ start(c) { c.enqueue(store.get(count)); off = store.sub(count, () => c.enqueue(store.get(count))) }, cancel() { off() } })` | Current value first, then each change |
| `toStreamResult` | const | `out-of-scope` | `let off = () => {}; const users = new ReadableStream<User>({ start(c) { off = obs.subscribe((r) => { if (r.isError) c.error(r.error); else if (r.isSuccess) c.enqueue(r.data) }) }, cancel() { off() } })` | Over a `QueryObserver`; stream error typing is Q-C08-10 |
| `getResult` | const | `out-of-scope` | `await qc.fetchQuery({ queryKey: ['user', id], queryFn: async ({ signal }) => unwrap(await run(getUser(id), deps, { signal })) })` | Resolves with the first settled value, rejects with `E` |
| `mount` | const | `out-of-scope` | `const off = store.sub(a, () => {}); try { … } finally { off() }` | Subscribe is mount |
| `consumeSkipInitialRun` | const | `not-needed` | Nothing to write; a hydrated query does not refetch while it is fresh: `staleTime: 30_000` | Internal hydration plumbing |
| `BatchPhase` | const | `not-needed` | Nothing to write | Internal state of the batcher |
| `BatchPhase` | type | `not-needed` | Nothing to write | Internal state of the batcher |
| `batchState` | const | `not-needed` | Nothing to write | Internal state of the batcher, exported |
| `batch` | function | `out-of-scope` | `notifyManager.batch(() => { qc.setQueryData(k1, a); qc.setQueryData(k2, b) })` from `@tanstack/query-core`; in signals `batch(() => { a.value = 1; b.value = 2 })` |  |

## You already have this

`AtomRegistry`: a dependency graph with a garbage collector and a scheduler. Every state library has one inside; the difference is whether you also maintain it.

**The concept is gone; write this instead** (`not-needed`, 11)

- `AtomRegistry.TypeId` (type) → Nothing to write; values are typed where they are created
- `AtomRegistry.TypeId` (const) → Nothing to write; values are typed where they are created
- `AtomRegistry.isAtomRegistry` → Nothing to write; `const store = createStore()` is typed where it is created
- `AtomRegistry.Node` → Nothing to write; for inspection `qc.getQueryCache().getAll()` or the library's devtools
- `AtomRegistry.AtomRegistry` (const) → `type Deps = { store: ReturnType<typeof createStore> }`, read as `deps.store`
- `AtomRegistry.layerOptions` → `wire({ qc: () => { const qc = new QueryClient(options); return Object.assign(qc, { [Symbol.dispose]: () => qc.clear() }) } })`
- `AtomRegistry.layer` → `wire({ store: () => createStore() })`
- `AtomRegistry.consumeSkipInitialRun` → Nothing to write; a hydrated query does not refetch while it is fresh: `staleTime: 30_000`
- `AtomRegistry.BatchPhase` (const) → Nothing to write
- `AtomRegistry.BatchPhase` (type) → Nothing to write
- `AtomRegistry.batchState` → Nothing to write

**Not our product area; write this instead** (`out-of-scope`, 7)

- `AtomRegistry.AtomRegistry` (interface) → `const store = createStore()` from `jotai/vanilla`: `store.get(a)`, `store.set(a, v)`, `const off = store.sub(a, listener)`; for server state `new QueryClient()`
- `AtomRegistry.make` → `createStore()`; `new QueryClient({ defaultOptions: { queries: { gcTime: 60_000, staleTime: 5_000 } } })`
- `AtomRegistry.toStream` → `let off = () => {}; const values = new ReadableStream<number>({ start(c) { c.enqueue(store.get(count)); off = store.sub(count, () => c.enqueue(store.get(count))) }, cancel() { off() } })`
- `AtomRegistry.toStreamResult` → `let off = () => {}; const users = new ReadableStream<User>({ start(c) { off = obs.subscribe((r) => { if (r.isError) c.error(r.error); else if (r.isSuccess) c.enqueue(r.data) }) }, cancel() { off() } })`
- `AtomRegistry.getResult` → `await qc.fetchQuery({ queryKey: ['user', id], queryFn: async ({ signal }) => unwrap(await run(getUser(id), deps, { signal })) })`
- `AtomRegistry.mount` → `const off = store.sub(a, () => {}); try { … } finally { off() }`
- `AtomRegistry.batch` → `notifyManager.batch(() => { qc.setQueryData(k1, a); qc.setQueryData(k2, b) })` from `@tanstack/query-core`; in signals `batch(() => { a.value = 1; b.value = 2 })`

## Use these instead

- [jotai](https://www.npmjs.com/package/jotai): atoms: primitive, derived, async, writable; a `createStore()` with `get`, `set`, `sub`. Fits because: the same atom-graph model, no runtime behind it; the async read function receives an `AbortSignal`, which is exactly what `run(op, deps, { signal })` wants; MIT.
- [@tanstack/query-core](https://www.npmjs.com/package/@tanstack/query-core): server-state cache: queries, mutations, invalidation by key, stale-while-revalidate, focus refetch, dehydrate/hydrate. Fits because: framework-free core with bindings for React, Solid, Vue, Svelte and Angular; `queryFn` receives an `AbortSignal`; MIT.
- [zustand](https://www.npmjs.com/package/zustand): one store object with actions and selectors. Fits because: plain functions, `zustand/vanilla` works outside React; MIT.

## Notes and gaps

- One store per request on the server, one per app in the browser: create it in the request handler or the composition root and pass it down. A module-level store shared between requests leaks one user's state into another's response.
- The registry's custom task scheduler and timer resolution options have no counterpart to configure: the libraries schedule notifications themselves (`notifyManager.setScheduler` exists in TanStack Query if a test needs it).
- Fate recorded in `reactivity/index`; the op bridge question is Q-C26-01.
- Snippet dialect: atoms are spelled in jotai (`import { atom, createStore } from 'jotai/vanilla'`, `const store = createStore()`), server state in TanStack Query core (`const qc = new QueryClient()`), fine-grained refs in `@preact/signals-core`. Any equivalent library works; these three were verified against their published typings on 28 Nov 2026.

---
<!-- file: api/packages/effect/reactivity/AtomRpc.md -->

# packages/effect/reactivity/AtomRpc → better-effect

Upstream purpose: Glue between upstream's RPC client and its atoms: one call produces a service class for a flattened typed RPC client plus `query` (an atom per call, or a pull atom for streaming RPCs) and `mutation` (a function atom) helpers, with invalidation keys, stale time, time to live and a serialisation key for SSR.

Module disposition: out-of-scope → the oRPC client with its TanStack Query utilities: `createTanstackQueryUtils(createORPCClient(new RPCLink({ url })))` from `@orpc/tanstack-query` and `@orpc/client`

Package fate: see package summary (`reactivity/index`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `AtomRpcClient` | interface | `out-of-scope` | `const orpc = createTanstackQueryUtils(client)`; `orpc.users.get.queryOptions({ input: { id }, staleTime: 30_000, gcTime: 300_000 })`; `orpc.users.create.mutationOptions()` | Nested by router path instead of flattened tags |
| `Mutation` | type | `out-of-scope` | `ReturnType<typeof orpc.users.create.mutationOptions>` | Inferred from the router; no distributive conditional type of ours |
| `Query` | type | `out-of-scope` | `ReturnType<typeof orpc.users.get.queryOptions>`; for cursor-paged procedures `orpc.feed.list.infiniteOptions({ input: (cursor: string \| undefined) => ({ cursor }), initialPageParam: undefined, getNextPageParam: (last) => last.next })` | Streaming procedures are oRPC event iterators: `for await (const item of await client.feed.live())` |
| `Service` | const | `out-of-scope` | `const client: RouterClient<typeof router> = createORPCClient(new RPCLink({ url: '/rpc' })); export const orpc = createTanstackQueryUtils(client)` | A module constant, not a service class (C-07) |

## You already have this

`AtomRpc`: the same glue as `AtomHttpApi`, for the other in-house protocol.

**Not our product area; write this instead** (`out-of-scope`, 4)

- `AtomRpc.AtomRpcClient` → `const orpc = createTanstackQueryUtils(client)`; `orpc.users.get.queryOptions({ input: { id }, staleTime: 30_000, gcTime: 300_000 })`; `orpc.users.create.mutationOptions()`
- `AtomRpc.Mutation` → `ReturnType<typeof orpc.users.create.mutationOptions>`
- `AtomRpc.Query` → `ReturnType<typeof orpc.users.get.queryOptions>`; for cursor-paged procedures `orpc.feed.list.infiniteOptions({ input: (cursor: string | undefined) => ({ cursor }), initialPageParam: undefined, getNextPageParam: (last) => last.next })`
- `AtomRpc.Service` → `const client: RouterClient<typeof router> = createORPCClient(new RPCLink({ url: '/rpc' })); export const orpc = createTanstackQueryUtils(client)`

## Use these instead

- [@orpc/tanstack-query](https://www.npmjs.com/package/@orpc/tanstack-query): query and mutation option factories derived from an oRPC client. Fits because: continues the C21 choice (oRPC contract + client); keys, inputs and outputs are typed from the contract; MIT.
- [@orpc/client](https://www.npmjs.com/package/@orpc/client): the typed oRPC client (`RPCLink`, and `OpenAPILink` in `@orpc/openapi-client`). Fits because: plain promises, `signal` per call, Standard Schema contracts; MIT.
- [@tanstack/query-core](https://www.npmjs.com/package/@tanstack/query-core): server-state cache: queries, mutations, invalidation by key, stale-while-revalidate, focus refetch, dehydrate/hydrate. Fits because: framework-free core with bindings for React, Solid, Vue, Svelte and Angular; `queryFn` receives an `AbortSignal`; MIT.

## Notes and gaps

- The fate of upstream's RPC package itself is decided in its own batch. This module only assumes what C15 and C21 already use: oRPC as the RPC and contract library behind the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`). If the RPC batch decides otherwise, these four rows follow it.
- oRPC's streamed and live query option helpers are marked experimental in the version checked (`experimental_streamedOptions`, `experimental_liveOptions`); the rows above use only the stable `queryOptions`, `infiniteOptions`, `mutationOptions` and `key`.
- Upstream's `reactivityKeys` → `qc.invalidateQueries({ queryKey: orpc.users.key() })`; `serializationKey` → the query key; span options → `traced('name', op)` on the server side and the fetch instrumentation on the client (C24). Keyed invalidation without a query library is Q-C26-03.

---
<!-- file: api/packages/effect/reactivity/Hydration.md -->

# packages/effect/reactivity/Hydration → better-effect

Upstream purpose: Server-side rendering support for atoms: collect the values of serialisable atoms from a registry into a transferable list (optionally including still-pending values as promises), and apply such a list to a registry on the client so atoms start with the server's data.

Module disposition: out-of-scope → `dehydrate(qc)` and `hydrate(qc, state)` from `@tanstack/query-core`, with `devalue` or `superjson` when the data is richer than JSON

Package fate: see package summary (`reactivity/index`)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DehydratedAtom` | interface | `out-of-scope` | `DehydratedState` from `@tanstack/query-core` | An ordinary object type, not a marker interface |
| `DehydratedAtomValue` | interface | `out-of-scope` | `DehydratedState['queries'][number]`: `queryKey`, `state.data`, `dehydratedAt` and an optional `promise` | Same four pieces of information |
| `dehydrate` | const | `out-of-scope` | `const state = dehydrate(qc)`; to send pending queries as promises: `dehydrate(qc, { shouldDehydrateQuery: (q) => defaultShouldDehydrateQuery(q) \|\| q.state.status === 'pending' })` | Rich values: `serializeData: devalue.stringify` |
| `toValues` | const | `platform` | `state.queries` | A property read |
| `hydrate` | const | `out-of-scope` | `hydrate(qc, state)`; with a transformer `hydrate(qc, state, { defaultOptions: { deserializeData: devalue.parse } })` | Existing fresher data in the client cache wins |

## You already have this

`Hydration`: serialise a cache on the server, deserialise it in the browser. The query library already ships both verbs.

**The platform already does it** (`platform`, 1)

- `Hydration.toValues` → `state.queries`

**Not our product area; write this instead** (`out-of-scope`, 4)

- `Hydration.DehydratedAtom` → `DehydratedState` from `@tanstack/query-core`
- `Hydration.DehydratedAtomValue` → `DehydratedState['queries'][number]`: `queryKey`, `state.data`, `dehydratedAt` and an optional `promise`
- `Hydration.dehydrate` → `const state = dehydrate(qc)`; to send pending queries as promises: `dehydrate(qc, { shouldDehydrateQuery: (q) => defaultShouldDehydrateQuery(q) || q.state.status === 'pending' })`
- `Hydration.hydrate` → `hydrate(qc, state)`; with a transformer `hydrate(qc, state, { defaultOptions: { deserializeData: devalue.parse } })`

## Use these instead

- [@tanstack/query-core](https://www.npmjs.com/package/@tanstack/query-core): server-state cache: queries, mutations, invalidation by key, stale-while-revalidate, focus refetch, dehydrate/hydrate. Fits because: framework-free core with bindings for React, Solid, Vue, Svelte and Angular; `queryFn` receives an `AbortSignal`; MIT.
- [devalue](https://www.npmjs.com/package/devalue): serialises `Date`, `Map`, `Set`, `BigInt`, cycles for SSR payloads. Fits because: plain functions (`stringify`, `parse`), safe to inline in HTML; MIT.
- [superjson](https://www.npmjs.com/package/superjson): JSON with `Date`, `Map`, `Set`, `BigInt`. Fits because: plain `serialize` / `deserialize`; the usual `serializeData` partner of TanStack Query; MIT.

## Notes and gaps

- Trust boundary: the dehydrated state arrives in HTML and is then treated as typed data. If the client must not trust it (it usually can, it is your own server), validate per query with `decode(User)(data)` (curried `decode`, Standard Schema validator) in `select` or in the component.
- Declared errors do not hydrate as class instances. Dehydrate successes, and let failed queries re-run on the client; TanStack Query redacts errors by default for the same reason.
- With jotai instead of a query cache, hydration is `store.set(a, value)` for each `[atom, value]` pair before first render (React: `useHydrateAtoms`, C05).
- Fate recorded in `reactivity/index`; Q-C26-01 decides whether a recipe would wrap any of this (it would not need to: both functions are plain).

---
<!-- file: api/packages/effect/reactivity/Reactivity.md -->

# packages/effect/reactivity/Reactivity → better-effect

Upstream purpose: A keyed invalidation hub, independent of atoms: handlers register under keys (plain names, or a name with ids such as users plus user 42), `invalidate` runs every handler registered for the given keys, `mutation` invalidates after an effect succeeds, and `query` / `stream` run an effect once and again after each matching invalidation, coalescing invalidations that arrive while a run is in flight and ending on the first failure. Invalidations can be collected and flushed once per batch. Upstream's SQL client uses it for live queries.

Module disposition: open → Q-C26-03: a keyed invalidation hub in `@better-effect/cache` (`invalidation()` with `invalidate`, `watch`, `batch`, tied to `memo` tags), or the documented composition of `@better-effect/sync` `topic<string>` (N-C10-02) and a re-run loop; today's answer is the composition, and in UI code `qc.invalidateQueries({ queryKey })`

Package fate: see package summary (`reactivity/index`)

## Exports (12)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | Nothing to write; values are typed where they are created | No runtime type-id brands |
| `TypeId` | const | `not-needed` | Nothing to write; values are typed where they are created | No runtime type-id brands |
| `Keys` | interface | `platform` | `type Keys = { users: string; orders: number }` and `const key = <K extends keyof Keys & string>(name: K, id?: Keys[K]) => (id === undefined ? name : name + ':' + id)` | An ordinary type and a helper, instead of a global interface to augment |
| `KeysInput` | type | `platform` | `readonly string[]`, for example `[key('users'), key('users', '42')]` | Strings; hash anything else yourself with `JSON.stringify` |
| `Reactivity` | interface | `open` | Today: `Topic<string>` from `@better-effect/sync` (N-C10-02), held as `deps.invalidations`. Q-C26-03 | Would be the `Invalidation` handle if the hub ships |
| `Reactivity` | const | `not-needed` | `type Deps = { invalidations: Topic<string> }`, read as `deps.invalidations` | A field in `deps`; no service tags (C-07) |
| `make` | const | `open` | Today: `const invalidations = topic<string>({ capacity: Infinity })` in the composition root. Q-C26-03 | Would be `invalidation()` |
| `mutation` | const | `new-in-be` | `const saved = await use(saveUser(user)); deps.invalidations.tryPublish('users'); deps.invalidations.tryPublish('users:' + user.id); return saved` | N-C10-02; `use` returns early on failure, so keys are published only after success, as upstream |
| `query` | const | `new-in-be` | `async function* live(signal: AbortSignal) { using sub = deps.invalidations.subscribe(); yield unwrap(await run(listUsers, deps, { signal })); for await (const k of sub) if (keys.has(k)) yield unwrap(await run(listUsers, deps, { signal })) }` | N-C10-02; first result, then one per matching invalidation; ends by throwing on the first failure. Coalescing while a run is in flight is the weak spot (Q-C26-03) |
| `stream` | const | `new-in-be` | `for await (const users of live(signal)) render(users)`; the generator of the `query` row is already an `AsyncIterable`, so `@better-effect/stream` operators accept it | N-C10-02; no separate stream form |
| `invalidate` | const | `new-in-be` | `deps.invalidations.tryPublish('users:42')` | N-C10-02; synchronous |
| `layer` | const | `not-needed` | `wire({ invalidations: () => topic<string>({ capacity: Infinity }) })` | A factory in `wire` (CC-08: no layers) |

## You already have this

`Reactivity`: a `Map<string, Set<() => void>>` promoted to a service with a layer. The idea is good; it is the ceremony that is open to question.

**The platform already does it** (`platform`, 2)

- `Reactivity.Keys` → `type Keys = { users: string; orders: number }` and `const key = <K extends keyof Keys & string>(name: K, id?: Keys[K]) => (id === undefined ? name : name + ':' + id)`
- `Reactivity.KeysInput` → `readonly string[]`, for example `[key('users'), key('users', '42')]`

**The concept is gone; write this instead** (`not-needed`, 4)

- `Reactivity.TypeId` (type) → Nothing to write; values are typed where they are created
- `Reactivity.TypeId` (const) → Nothing to write; values are typed where they are created
- `Reactivity.Reactivity` (const) → `type Deps = { invalidations: Topic<string> }`, read as `deps.invalidations`
- `Reactivity.layer` → `wire({ invalidations: () => topic<string>({ capacity: Infinity }) })`

**Composed from an accepted proposal** (`new-in-be`, 4)

- `Reactivity.mutation` → `const saved = await use(saveUser(user)); deps.invalidations.tryPublish('users'); deps.invalidations.tryPublish('users:' + user.id); return saved`
- `Reactivity.query` → `async function* live(signal: AbortSignal) { using sub = deps.invalidations.subscribe(); yield unwrap(await run(listUsers, deps, { signal })); for await (const k of sub) if (keys.has(k)) yield unwrap(await run(listUsers, deps, { signal })) }`
- `Reactivity.stream` → `for await (const users of live(signal)) render(users)`; the generator of the `query` row is already an `AsyncIterable`, so `@better-effect/stream` operators accept it
- `Reactivity.invalidate` → `deps.invalidations.tryPublish('users:42')`

**Still open; what you write today** (`open`, 2)

- `Reactivity.Reactivity` (interface) → Today: `Topic<string>` from `@better-effect/sync` (N-C10-02), held as `deps.invalidations`. Q-C26-03
- `Reactivity.make` → Today: `const invalidations = topic<string>({ capacity: Infinity })` in the composition root. Q-C26-03

## Use these instead

- Nothing to install for the smallest case: `EventTarget`, as in `bus.dispatchEvent(new Event('users'))` and `bus.addEventListener('users', rerun, { signal })`
- [@tanstack/query-core](https://www.npmjs.com/package/@tanstack/query-core): server-state cache: queries, mutations, invalidation by key, stale-while-revalidate, focus refetch, dehydrate/hydrate. Fits because: framework-free core with bindings for React, Solid, Vue, Svelte and Angular; `queryFn` receives an `AbortSignal`; MIT.
- [mitt](https://www.npmjs.com/package/mitt): typed event emitter, 200 bytes. Fits because: a typed `Map` of handlers and nothing else, when `EventTarget`'s string events are too loose; MIT.

## Notes and gaps

- Q-C26-03 (open): keyed invalidation ("this mutation makes these queries stale; re-run them"). Does `@better-effect/cache` get a small hub, `invalidation()` with `invalidate(keys)`, `watch(keys, op)` (an `AsyncIterable` that yields the first result and one more after each matching invalidation, coalesced while a run is in flight) and `batch(fn)`, also wired to `memo` handles (N-C08-01 `invalidate`) through a `tags` option? Or do the docs show the composition of `topic<string>` (N-C10-02) with a re-run loop, and point UI code at the query library's own `invalidateQueries`? Today's answer is the composition. The SQL batch should reference this question for upstream's reactive queries instead of re-asking.
- Why this is a real question and not just a recipe: the composition handles "publish a key" and "re-run on a key" in three lines, but three behaviours of upstream need care. (1) Coalescing: upstream runs at most one extra time for any number of invalidations that arrive during a run; a buffered subscription re-runs once per message. A subscriber with `capacity: 1, overflow: 'slide'` coalesces, but then a relevant key can be displaced by an irrelevant one, so filtering must happen before buffering. (2) Hierarchy: invalidating `users` should also wake a query registered for `users:42`, and upstream registers both forms for that reason; with plain strings the query must list both, or match by prefix. (3) Batching: collect keys in a `Set` and publish after the unit of work. A hub would hide all three.
- Overlap with existing proposals, referenced and not duplicated: the publish side is `topic` (N-C10-02); `gate` (N-C09-03) is not involved (it holds waiters back, it does not re-run anything); the cached side is the `memo` handle's `invalidate` / `refresh` (N-C08-01), which today takes one key at a time and has no tags. An observable value (Q-C12-01) is a different thing: it carries the value, this carries only "something changed".
- Batching today: `const pending = new Set<string>(); … pending.add('users'); … for (const k of pending) deps.invalidations.tryPublish(k)` at the end of the unit of work (upstream's `withBatch`, which is a method of the service and not a row here).
- In UI code none of this is written by hand: TanStack Query's keys are hierarchical arrays and `qc.invalidateQueries({ queryKey: ['users'] })` refetches `['users', 42]` too, deduplicated per query.
- Typed failure of `topic` operations follows Q-C10-03. G1's parity table has no row for keyed invalidation or live queries; flagged for reconciliation.

---
<!-- file: api/packages/effect/reactivity/index.md -->

# packages/effect/reactivity/index → better-effect

Upstream purpose: Barrel of upstream's UI-state subsystem (`effect/unstable/reactivity`): atoms and their registry, a render-state type for async values, standalone refs, SSR hydration, atom bindings for the HTTP API and RPC clients, and a keyed invalidation service. Framework bindings (React, Solid, Vue) live in separate packages (batch C05).

Module disposition: out-of-scope → no `@better-effect/reactivity` or `@better-effect/atom`: a front-end state library (jotai, TanStack Query, signals) with ops entering through `async ({ signal }) => unwrap(await run(op, deps, { signal }))`; three recorded questions: Q-C26-01 bridge recipe, Q-C26-02 `AsyncState` type, Q-C26-03 keyed invalidation

Package fate: out of scope as a package. UI state management is a product area with no recipe in G2, and it is the best-served area of the whole ecosystem; better-effect stays below it and guarantees only that an op is trivially callable from it (plain async, `AbortSignal` in, `Result` or a typed throw out). Per module: Atom, AtomRegistry, AtomRef, Hydration → out of scope (state library); AtomHttpApi, AtomRpc → out of scope (the oRPC client's TanStack Query utilities, continuing C21); AsyncResult → out of scope with one open row (Q-C26-02); Reactivity → open (Q-C26-03; today `topic` N-C10-02 plus a re-run loop). C05 follows: the atom-react / atom-solid / atom-vue bindings have nothing of ours to bind and map to the state library's own framework bindings, unless Q-C26-01 is answered with a recipe. All three questions touch the user-owned "package-or-recipe" decision (H1 §6) and are recorded, not decided.

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `AsyncResult` | namespace-re-export | `out-of-scope` | `switch (s.kind)` over a five-`kind` union built from the `settle` outcome, or the query library's result object | See `reactivity/AsyncResult`; Q-C26-02 |
| `Atom` | namespace-re-export | `out-of-scope` | `atom(async (_get, { signal }) => unwrap(await run(listUsers, deps, { signal })))` from `jotai/vanilla` | See `reactivity/Atom`; Q-C26-01 |
| `AtomHttpApi` | namespace-re-export | `out-of-scope` | `createTanstackQueryUtils(client)` from `@orpc/tanstack-query` over the C21 oRPC client | See `reactivity/AtomHttpApi` |
| `AtomRef` | namespace-re-export | `out-of-scope` | `signal(initial)` from `@preact/signals-core` | See `reactivity/AtomRef`; op-side observable value is Q-C12-01 |
| `AtomRegistry` | namespace-re-export | `out-of-scope` | `createStore()` from `jotai/vanilla`, or `new QueryClient()` | See `reactivity/AtomRegistry` |
| `AtomRpc` | namespace-re-export | `out-of-scope` | `createTanstackQueryUtils(createORPCClient(new RPCLink({ url: '/rpc' })))` | See `reactivity/AtomRpc` |
| `Hydration` | namespace-re-export | `out-of-scope` | `dehydrate(qc)` on the server, `hydrate(qc, state)` in the browser | See `reactivity/Hydration` |
| `Reactivity` | namespace-re-export | `open` | Today: `const invalidations = topic<string>({ capacity: Infinity })`, `invalidations.tryPublish('users')`, and a re-run loop over `invalidations.subscribe()`. Q-C26-03 | See `reactivity/Reactivity` |

## You already have this

`effect/unstable/reactivity`: a front-end state manager inside a back-end effect system inside a standard library. Somewhere in there is also a `Map` of callbacks.

**Not our product area; write this instead** (`out-of-scope`, 7)

- `reactivity.AsyncResult` → `switch (s.kind)` over a five-`kind` union built from the `settle` outcome, or the query library's result object
- `reactivity.Atom` → `atom(async (_get, { signal }) => unwrap(await run(listUsers, deps, { signal })))` from `jotai/vanilla`
- `reactivity.AtomHttpApi` → `createTanstackQueryUtils(client)` from `@orpc/tanstack-query` over the C21 oRPC client
- `reactivity.AtomRef` → `signal(initial)` from `@preact/signals-core`
- `reactivity.AtomRegistry` → `createStore()` from `jotai/vanilla`, or `new QueryClient()`
- `reactivity.AtomRpc` → `createTanstackQueryUtils(createORPCClient(new RPCLink({ url: '/rpc' })))`
- `reactivity.Hydration` → `dehydrate(qc)` on the server, `hydrate(qc, state)` in the browser

**Still open; what you write today** (`open`, 1)

- `reactivity.Reactivity` → Today: `const invalidations = topic<string>({ capacity: Infinity })`, `invalidations.tryPublish('users')`, and a re-run loop over `invalidations.subscribe()`. Q-C26-03

## Use these instead

- [@tanstack/query-core](https://www.npmjs.com/package/@tanstack/query-core): server-state cache: queries, mutations, invalidation by key, stale-while-revalidate, focus refetch, dehydrate/hydrate. Fits because: framework-free core with bindings for React, Solid, Vue, Svelte and Angular; `queryFn` receives an `AbortSignal`; MIT.
- [jotai](https://www.npmjs.com/package/jotai): atoms: primitive, derived, async, writable; a `createStore()` with `get`, `set`, `sub`. Fits because: the same atom-graph model, no runtime behind it; the async read function receives an `AbortSignal`, which is exactly what `run(op, deps, { signal })` wants; MIT.
- [@preact/signals-core](https://www.npmjs.com/package/@preact/signals-core): signals: `signal`, `computed`, `effect`, `batch`. Fits because: framework-independent, synchronous, tiny; MIT.

## Notes and gaps

- Q-C26-01 (open; user-owned "package-or-recipe" decision, H1 §6): is the documented one-line bridge (`queryFn: async ({ signal }) => unwrap(await run(op, deps, { signal }))`) the whole story for UI state, or does better-effect ship a thin a user-owned tanstack-query recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/tanstack-query.ts`) with `opQuery(op, deps)` / `opMutation(makeOp, deps)` that forward the signal, build `deps` once through `wire(…, { retryFailedBuild: false })` and type `error` as `E`? C05 (atom-react / atom-solid / atom-vue bindings) follows the answer: recipe → those packages are out-of-scope with the UI library's own bindings as picks; recipe → they collapse into that one recipe, because TanStack Query already has the framework bindings.
- Q-C26-02 and Q-C26-03 are stated in full in `reactivity/AsyncResult` and `reactivity/Reactivity`.
- Related, referenced and not re-asked: Q-C12-01 (observable value in `@better-effect/sync` vs composition; `AtomRef` and `Atom.subscriptionRef` are its UI-side face), N-C10-02 (`topic`), N-C09-03 (`gate`), N-C08-01 (`memo` handle), N-C09-05 (`lazy()` deps handle), Q-C09-04 (typed wire failures), Q-C08-10 (stream error typing), Q-C21-02 (client creation in C21).
- No new proposal is made by this batch. The two candidate additions (`AsyncState` in Q-C26-02, an invalidation hub in Q-C26-03) are recorded as open questions with today's spelling, because both depend on the user-owned package-or-recipe decision.
- The bridge from an op to any of these libraries is one line and needs no package: `async ({ signal }) => unwrap(await run(op, deps, { signal }))`. The library owns caching, subscriptions and rendering state; the op keeps its declared errors (`unwrap` throws the failure itself, so the library's `error` is typed by annotating `E`) and its cancellation (the library's `AbortSignal` is the op's signal). Whether that line deserves a helper package is Q-C26-01.
- Docs page suggestion (C13 pattern): "UI state: bring a state library", a platform-note style page that names upstream's atoms, registry, AsyncResult, hydration and Reactivity in its headings and shows each next to the spelling above.
- G1 parity: the table has no rows for UI state, render state of an async value, or keyed invalidation. To add at reconciliation as "out of scope (state library)" / "open".
