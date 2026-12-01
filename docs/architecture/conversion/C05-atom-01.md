# Conversion bundle C05-atom-01 (Atom bindings (react, solid, vue) (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/atom/react/Hooks.md -->

# packages/atom/react/Hooks → better-effect

Upstream purpose: The React hooks over an atom registry that comes from context: read a value (re-rendering on change), mount without reading, get a setter, get a refresh callback, read an async result through Suspense, subscribe a callback, and the same family for atom refs (mutable observable cells and their properties).

Module disposition: out-of-scope → the hooks of the state library you render with: jotai (`useAtomValue`, `useSetAtom`, `useAtom`), TanStack Query (`useQuery`, `useSuspenseQuery`, `useMutation`), nanostores (`useStore`) for refs; ops enter through `async ({ signal }) => unwrap(await run(op, deps, { signal }))`; whether the bridge ships as a recipe is Q-C26-01

Package fate: see package summary (`@effect/atom-react`: out of scope, see `atom-react/index`)

## Exports (11)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `useAtomInitialValues` | const | `out-of-scope` | `useHydrateAtoms([[countAtom, 5], [nameAtom, 'Ada']])` from `jotai/utils`; for server state seed the cache once before render: `qc.setQueryData(['user', 1], user)` | Seeding at first render, not after |
| `useAtomValue` | const | `out-of-scope` | `const n = useAtomValue(count)` (jotai); `const { data, error, isPending } = useQuery({ queryKey: ['user', id], queryFn: async ({ signal }) => unwrap(await run(getUser(id), deps, { signal })) })` | The library's own signal is the op's signal, so unmounting cancels the call |
| `useAtomMount` | const | `out-of-scope` | `const store = useStore(); useEffect(() => store.sub(count, () => {}), [store])` (jotai keeps the atom alive while subscribed); for a query, `useQuery({ …, notifyOnChangeProps: [] })` keeps it fetched without re-rendering | Mounting is subscribing; a component that needs no value subscribes to nothing in particular |
| `useAtomSet` | const | `out-of-scope` | `const setCount = useSetAtom(count)`; for an op, `const { mutate } = useMutation({ mutationFn: async (input: NewUser) => unwrap(await run(createUser(input), deps)) })` | A setter that does not subscribe: jotai ships it under the name it deserves |
| `useAtomRefresh` | const | `out-of-scope` | `const refresh = useSetAtom(userAtom)` with `atomWithRefresh` from `jotai/utils` (`refresh()` with no argument); for queries `const { refetch } = useQuery(…)` or `qc.invalidateQueries({ queryKey: ['user'] })` | Refresh upstream re-runs the read function; same here |
| `useAtom` | const | `out-of-scope` | `const [n, setN] = useAtom(count)`; the "promise" mode is `await mutateAsync(input)` (rejects with `E`); the "promiseExit" mode is `const outcome = await use(settle(createUser(input)))` and a `switch (outcome.kind)` | Upstream modes change what the setter returns; a mutation returns its own promise per call, so overlapping writes do not get each other's results |
| `useAtomSuspense` | const | `out-of-scope` | `const { data } = useSuspenseQuery({ queryKey: ['user', id], queryFn: async ({ signal }) => unwrap(await run(getUser(id), deps, { signal })) })`; failures go to the nearest error boundary; to get the failure back as a value use `useQuery` and branch on `status` | "Include failure" is just not using the suspense variant; typing the thrown error is Q-C05-02 |
| `useAtomSubscribe` | const | `out-of-scope` | `const store = useStore(); useEffect(() => { fn(store.get(count)); return store.sub(count, () => fn(store.get(count))) }, [store])`; drop the first `fn` call to skip the immediate run | The cleanup is the unsubscribe |
| `useAtomRef` | const | `out-of-scope` | `const name = useStore($name)` with `import { atom } from 'nanostores'`; or `useSyncExternalStore((cb) => sig.subscribe(cb), () => sig.value)` over a `@preact/signals-core` signal | An atom ref is a mutable observable cell; nanostores and signals both are one |
| `useAtomRefProp` | const | `out-of-scope` | `const nameStore = computed($user, (u) => u.name)` at module scope (`import { computed } from 'nanostores'`); in a component, `useMemo(() => computed($user, (u) => u.name), [$user])` | A derived read-only view; writes go through the parent's `set` |
| `useAtomRefPropValue` | const | `out-of-scope` | `const name = useStore($user, { keys: ['name'] })` for a nanostores `map` store, which re-renders only when `name` changes; or `useStore(nameStore)` from the previous row | Property ref plus subscription in one line |

## You already have this

A hook per registry method, so your component can say "mount" instead of "subscribe". Jotai and TanStack Query already wrote these hooks, and tested them against a real React.

**Not our product area; write this instead** (`out-of-scope`, 11)

- `Hooks.useAtomInitialValues` (const) → `useHydrateAtoms([[countAtom, 5], [nameAtom, 'Ada']])` from `jotai/utils`; for server state seed the cache once before render: `qc.setQueryData(['user', 1], user)`
- `Hooks.useAtomValue` (const) → `const n = useAtomValue(count)` (jotai); `const { data, error, isPending } = useQuery({ queryKey: ['user', id], queryFn: async ({ signal }) => unwrap(await run(getUser(id), deps, { signal })) })`
- `Hooks.useAtomMount` (const) → `const store = useStore(); useEffect(() => store.sub(count, () => {}), [store])` (jotai keeps the atom alive while subscribed); for a query, `useQuery({ …, notifyOnChangeProps: [] })` keeps it fetched without re-rendering
- `Hooks.useAtomSet` (const) → `const setCount = useSetAtom(count)`; for an op, `const { mutate } = useMutation({ mutationFn: async (input: NewUser) => unwrap(await run(createUser(input), deps)) })`
- `Hooks.useAtomRefresh` (const) → `const refresh = useSetAtom(userAtom)` with `atomWithRefresh` from `jotai/utils` (`refresh()` with no argument); for queries `const { refetch } = useQuery(…)` or `qc.invalidateQueries({ queryKey: ['user'] })`
- `Hooks.useAtom` (const) → `const [n, setN] = useAtom(count)`; the "promise" mode is `await mutateAsync(input)` (rejects with `E`); the "promiseExit" mode is `const outcome = await use(settle(createUser(input)))` and a `switch (outcome.kind)`
- `Hooks.useAtomSuspense` (const) → `const { data } = useSuspenseQuery({ queryKey: ['user', id], queryFn: async ({ signal }) => unwrap(await run(getUser(id), deps, { signal })) })`; failures go to the nearest error boundary; to get the failure back as a value use `useQuery` and branch on `status`
- `Hooks.useAtomSubscribe` (const) → `const store = useStore(); useEffect(() => { fn(store.get(count)); return store.sub(count, () => fn(store.get(count))) }, [store])`; drop the first `fn` call to skip the immediate run
- `Hooks.useAtomRef` (const) → `const name = useStore($name)` with `import { atom } from 'nanostores'`; or `useSyncExternalStore((cb) => sig.subscribe(cb), () => sig.value)` over a `@preact/signals-core` signal
- `Hooks.useAtomRefProp` (const) → `const nameStore = computed($user, (u) => u.name)` at module scope (`import { computed } from 'nanostores'`); in a component, `useMemo(() => computed($user, (u) => u.name), [$user])`
- `Hooks.useAtomRefPropValue` (const) → `const name = useStore($user, { keys: ['name'] })` for a nanostores `map` store, which re-renders only when `name` changes; or `useStore(nameStore)` from the previous row

## Use these instead

A hook per registry method, so your component can say "mount" instead of "subscribe". Jotai and TanStack Query already wrote these hooks, and tested them against a real React.

- [jotai](https://www.npmjs.com/package/jotai): atoms with hooks (`useAtomValue`, `useSetAtom`, `useAtom`), a `createStore()` and `jotai/utils` helpers. Fits because: the same atom-graph model with no runtime behind it; async reads receive an `AbortSignal`, which is the op signal; MIT.
- [@tanstack/react-query](https://www.npmjs.com/package/@tanstack/react-query): server-state hooks: `useQuery`, `useSuspenseQuery`, `useMutation`, `HydrationBoundary`. Fits because: `queryFn` receives an `AbortSignal` and may throw `E`; one core shared with Solid and Vue; MIT.
- [@nanostores/react](https://www.npmjs.com/package/@nanostores/react): `useStore` over nanostores atoms, maps and computed values. Fits because: plain objects and callbacks as the state layer, a hook only where React needs it; MIT.

Verified with `npm view` on 29 Nov 2026: `jotai@3.0.2`, `@tanstack/react-query@5.108.4`, `@nanostores/react@2.0.1`.

## Notes and gaps

- Everything here is a thin recipe between a registry in React context and React's render cycle. The libraries named above already ship that recipe; better-effect would be a second, unmaintained copy of it (G2 out-of-scope rule for UI state, C26).
- Hook mapping at a glance: value → `useAtomValue` / `useQuery`; setter → `useSetAtom` / `useMutation`; Suspense → `useSuspenseQuery`; ref → `useStore` from `@nanostores/react`.
- Q-C26-01 (open, user-owned, not re-asked): if the op bridge ships as a user-owned tanstack-query recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/tanstack-query.ts`), the hooks above collapse into the TanStack hooks plus `opQuery` / `opMutation`, never into three framework packages.
- Q-C05-02 (new, open): `useSuspenseQuery` and error boundaries receive the rejected `E` typed as `Error` by default. Do the docs recommend a one-time `declare module '@tanstack/react-query' { interface Register { defaultError: AppFailure } }` (an app-wide union of NamedError failures), or leave error narrowing to a `isTagged(err, 'NotFound')` check at the boundary?
- Docs page: the section "UI state: bring a state library" (C26 page suggestion) shows the hook mapping for react; its heading names upstream `@effect/atom-react`.

---
<!-- file: api/packages/atom/react/ReactHydration.md -->

# packages/atom/react/ReactHydration → better-effect

Upstream purpose: A React component that takes dehydrated atom values (server-rendered state) and loads them into the registry from context: values for atoms not seen yet are applied during render, values for atoms already present are applied after commit so a transition does not change the screen early.

Module disposition: out-of-scope → `HydrationBoundary` from `@tanstack/react-query` with `dehydrate(qc)` on the server; jotai: `useHydrateAtoms`

Package fate: see package summary (`@effect/atom-react`: out of scope)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HydrationBoundaryProps` | interface | `out-of-scope` | `type Props = ComponentProps<typeof HydrationBoundary>` (a `state` prop plus children) from `@tanstack/react-query` | Same two props |
| `HydrationBoundary` | const | `out-of-scope` | `createElement(HydrationBoundary, { state: dehydrate(qc) }, children)`; in JSX `<HydrationBoundary state={dehydratedState}>` | Same render-phase versus post-commit rule for new versus existing queries; the server half is the C26 `Hydration` module (`dehydrate` / `hydrate`) |

## You already have this

A hook per registry method, so your component can say "mount" instead of "subscribe". Jotai and TanStack Query already wrote these hooks, and tested them against a real React.

**Not our product area; write this instead** (`out-of-scope`, 2)

- `ReactHydration.HydrationBoundaryProps` (interface) → `type Props = ComponentProps<typeof HydrationBoundary>` (a `state` prop plus children) from `@tanstack/react-query`
- `ReactHydration.HydrationBoundary` (const) → `createElement(HydrationBoundary, { state: dehydrate(qc) }, children)`; in JSX `<HydrationBoundary state={dehydratedState}>`

## Use these instead

A hook per registry method, so your component can say "mount" instead of "subscribe". Jotai and TanStack Query already wrote these hooks, and tested them against a real React.

- [jotai](https://www.npmjs.com/package/jotai): atoms with hooks (`useAtomValue`, `useSetAtom`, `useAtom`), a `createStore()` and `jotai/utils` helpers. Fits because: the same atom-graph model with no runtime behind it; async reads receive an `AbortSignal`, which is the op signal; MIT.
- [@tanstack/react-query](https://www.npmjs.com/package/@tanstack/react-query): server-state hooks: `useQuery`, `useSuspenseQuery`, `useMutation`, `HydrationBoundary`. Fits because: `queryFn` receives an `AbortSignal` and may throw `E`; one core shared with Solid and Vue; MIT.

Verified with `npm view` on 29 Nov 2026: `@tanstack/react-query@5.108.4`, `jotai@3.0.2`.

## Notes and gaps

- Serialising the dehydrated state across the wire (devalue or superjson) is covered in the C26 `Hydration` module; not repeated here.
- Docs page: the section "UI state: bring a state library" (C26 page suggestion) shows the hook mapping for react; its heading names upstream `@effect/atom-react`.

---
<!-- file: api/packages/atom/react/RegistryContext.md -->

# packages/atom/react/RegistryContext → better-effect

Upstream purpose: The React context that carries the atom registry (with a default one when no provider is present), a provider that creates a registry for a subtree and disposes it shortly after unmount, and a helper that schedules registry work on React's scheduler at low priority.

Module disposition: out-of-scope → the provider of the state library: jotai `<Provider store={store}>`, TanStack `<QueryClientProvider client={qc}>`

Package fate: see package summary (`@effect/atom-react`: out of scope)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `scheduleTask` | function | `platform` | `const defer = (f: () => void) => { const id = setTimeout(f, 0); return () => clearTimeout(id) }`; where available, `scheduler.postTask(f, { priority: 'background', signal })` with an `AbortController` for the cancel | Upstream reaches into React's scheduler package; the browser has its own scheduler |
| `RegistryContext` | const | `out-of-scope` | `const store = createStore()`, provided with `<Provider store={store}>` and read with `useStore()`; for server state `useQueryClient()` | The default registry with a 400 ms idle lifetime corresponds to `gcTime: 400` on the query client |
| `RegistryProvider` | const | `out-of-scope` | `const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { gcTime: 5_000 } } })); return createElement(QueryClientProvider, { client: qc }, children)`; jotai: `createElement(Provider, { store }, children)` | Options map as: initial values → `useHydrateAtoms` / `qc.setQueryData`; idle TTL → `gcTime`; scheduler and timeout resolution → nothing, the library schedules itself |

## You already have this

A hook per registry method, so your component can say "mount" instead of "subscribe". Jotai and TanStack Query already wrote these hooks, and tested them against a real React.

**The platform does it; write this instead** (`platform`, 1)

- `RegistryContext.scheduleTask` (function) → `const defer = (f: () => void) => { const id = setTimeout(f, 0); return () => clearTimeout(id) }`; where available, `scheduler.postTask(f, { priority: 'background', signal })` with an `AbortController` for the cancel

**Not our product area; write this instead** (`out-of-scope`, 2)

- `RegistryContext.RegistryContext` (const) → `const store = createStore()`, provided with `<Provider store={store}>` and read with `useStore()`; for server state `useQueryClient()`
- `RegistryContext.RegistryProvider` (const) → `const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { gcTime: 5_000 } } })); return createElement(QueryClientProvider, { client: qc }, children)`; jotai: `createElement(Provider, { store }, children)`

## Use these instead

A hook per registry method, so your component can say "mount" instead of "subscribe". Jotai and TanStack Query already wrote these hooks, and tested them against a real React.

- [jotai](https://www.npmjs.com/package/jotai): atoms with hooks (`useAtomValue`, `useSetAtom`, `useAtom`), a `createStore()` and `jotai/utils` helpers. Fits because: the same atom-graph model with no runtime behind it; async reads receive an `AbortSignal`, which is the op signal; MIT.
- [@tanstack/react-query](https://www.npmjs.com/package/@tanstack/react-query): server-state hooks: `useQuery`, `useSuspenseQuery`, `useMutation`, `HydrationBoundary`. Fits because: `queryFn` receives an `AbortSignal` and may throw `E`; one core shared with Solid and Vue; MIT.

Verified with `npm view` on 29 Nov 2026: `jotai@3.0.2`, `@tanstack/react-query@5.108.4`.

## Notes and gaps

- Dependencies: the store or query client is a field of `deps` when ops need it (`deps.qc.invalidateQueries(…)`), and is created once per provider mount, not per render.
- Docs page: the section "UI state: bring a state library" (C26 page suggestion) shows the hook mapping for react; its heading names upstream `@effect/atom-react`.

---
<!-- file: api/packages/atom/react/ScopedAtom.md -->

# packages/atom/react/ScopedAtom → better-effect

Upstream purpose: Creates an atom instance owned by a React provider, so each mounted subtree gets its own atom made from a factory (optionally taking an input prop); exposes the provider, the context and a `use` accessor.

Module disposition: out-of-scope → a React context holding a per-subtree atom or store, twelve lines of your own; or `jotai-scope` for scoped stores

Package fate: see package summary (`@effect/atom-react`: out of scope)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | Nothing to write; the factory's return type says what it is | No runtime type-id brands |
| `TypeId` | const | `not-needed` | Nothing to write | No runtime type-id brands |
| `ScopedAtom` | interface | `out-of-scope` | `type Scoped<A, Input> = { use(): A; Provider: FC<{ value: Input; children?: ReactNode }> }` | Upstream also exposes the context itself; keep it module-private |
| `make` | const | `out-of-scope` | `const Ctx = createContext(null as unknown as PrimitiveAtom<string>); const UserProvider = (p: { value: string; children?: ReactNode }) => { const [a] = useState(() => atom(p.value)); return createElement(Ctx.Provider, { value: a }, p.children) }; const useUser = () => useContext(Ctx)` | Created once per provider; changing `value` later does not rebuild it, same as upstream |

## You already have this

A hook per registry method, so your component can say "mount" instead of "subscribe". Jotai and TanStack Query already wrote these hooks, and tested them against a real React.

**The concept is gone; write this instead** (`not-needed`, 2)

- `ScopedAtom.TypeId` (type) → Nothing to write; the factory's return type says what it is
- `ScopedAtom.TypeId` (const) → Nothing to write

**Not our product area; write this instead** (`out-of-scope`, 2)

- `ScopedAtom.ScopedAtom` (interface) → `type Scoped<A, Input> = { use(): A; Provider: FC<{ value: Input; children?: ReactNode }> }`
- `ScopedAtom.make` (const) → `const Ctx = createContext(null as unknown as PrimitiveAtom<string>); const UserProvider = (p: { value: string; children?: ReactNode }) => { const [a] = useState(() => atom(p.value)); return createElement(Ctx.Provider, { value: a }, p.children) }; const useUser = () => useContext(Ctx)`

## Use these instead

A hook per registry method, so your component can say "mount" instead of "subscribe". Jotai and TanStack Query already wrote these hooks, and tested them against a real React.

- [jotai](https://www.npmjs.com/package/jotai): atoms with hooks (`useAtomValue`, `useSetAtom`, `useAtom`), a `createStore()` and `jotai/utils` helpers. Fits because: the same atom-graph model with no runtime behind it; async reads receive an `AbortSignal`, which is the op signal; MIT.
- [jotai-scope](https://www.npmjs.com/package/jotai-scope): isolated scopes for jotai atoms. Fits because: scoping without writing the context yourself; MIT.

Verified with `npm view` on 29 Nov 2026: `jotai@3.0.2`, `jotai-scope@0.12.2`.

## Notes and gaps

- `jotai-scope` is the right pick when the same atoms must be isolated per subtree rather than building atoms per subtree.
- Docs page: the section "UI state: bring a state library" (C26 page suggestion) shows the hook mapping for react; its heading names upstream `@effect/atom-react`.

---
<!-- file: api/packages/atom/react/index.md -->

# packages/atom/react/index → better-effect

Upstream purpose: Barrel that re-exports the four React modules (hooks, registry context, hydration, scoped atoms) as the package entry point.

Module disposition: not-needed → no `@better-effect/atom-react`: import the hooks from the state library directly; the op bridge is `async ({ signal }) => unwrap(await run(op, deps, { signal }))`

Package fate: out of scope: no `@better-effect/atom-react` (no `@better-effect/atom` to bind, C26); Q-C26-01 could turn the whole family into one a user-owned tanstack-query recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/tanstack-query.ts`), not three framework packages

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` | star-re-export:./Hooks.ts | `not-needed` | `import { useAtomValue, useSetAtom } from 'jotai'` or `import { useQuery, useMutation } from '@tanstack/react-query'` | Barrel; see `atom-react/Hooks` |
| `*` | star-re-export:./RegistryContext.ts | `not-needed` | `import { Provider } from 'jotai'` or `import { QueryClientProvider } from '@tanstack/react-query'` | Barrel; see `atom-react/RegistryContext` |
| `*` | star-re-export:./ReactHydration.ts | `not-needed` | `import { HydrationBoundary } from '@tanstack/react-query'` | Barrel; see `atom-react/ReactHydration` |
| `*` | star-re-export:./ScopedAtom.ts | `not-needed` | Your own context and provider (see `atom-react/ScopedAtom`), or `import { createScope } from 'jotai-scope'` | Barrel; see `atom-react/ScopedAtom` |

## You already have this

A hook per registry method, so your component can say "mount" instead of "subscribe". Jotai and TanStack Query already wrote these hooks, and tested them against a real React.

**The concept is gone; write this instead** (`not-needed`, 4)

- `index.*` (star-re-export:./Hooks.ts) → `import { useAtomValue, useSetAtom } from 'jotai'` or `import { useQuery, useMutation } from '@tanstack/react-query'`
- `index.*` (star-re-export:./RegistryContext.ts) → `import { Provider } from 'jotai'` or `import { QueryClientProvider } from '@tanstack/react-query'`
- `index.*` (star-re-export:./ReactHydration.ts) → `import { HydrationBoundary } from '@tanstack/react-query'`
- `index.*` (star-re-export:./ScopedAtom.ts) → Your own context and provider (see `atom-react/ScopedAtom`), or `import { createScope } from 'jotai-scope'`

## Use these instead

A hook per registry method, so your component can say "mount" instead of "subscribe". Jotai and TanStack Query already wrote these hooks, and tested them against a real React.

- [jotai](https://www.npmjs.com/package/jotai): atoms with hooks (`useAtomValue`, `useSetAtom`, `useAtom`), a `createStore()` and `jotai/utils` helpers. Fits because: the same atom-graph model with no runtime behind it; async reads receive an `AbortSignal`, which is the op signal; MIT.
- [@tanstack/react-query](https://www.npmjs.com/package/@tanstack/react-query): server-state hooks: `useQuery`, `useSuspenseQuery`, `useMutation`, `HydrationBoundary`. Fits because: `queryFn` receives an `AbortSignal` and may throw `E`; one core shared with Solid and Vue; MIT.
- [@nanostores/react](https://www.npmjs.com/package/@nanostores/react): `useStore` over nanostores atoms, maps and computed values. Fits because: plain objects and callbacks as the state layer, a hook only where React needs it; MIT.
- [@preact/signals-react](https://www.npmjs.com/package/@preact/signals-react): signals usable in React components. Fits because: fine-grained refs without a registry; MIT.

Verified with `npm view` on 29 Nov 2026: `jotai@3.0.2`, `@tanstack/react-query@5.108.4`, `@nanostores/react@2.0.1`, `@preact/signals-react@3.12.0`.

## Notes and gaps

- Package fate: `@effect/atom-react` is out of scope (assumed from C26, to be confirmed with Q-C26-01). Five modules, 24 exports: 1 platform, 6 not-needed (two brand rows, four barrel rows), 17 out-of-scope with a library hook as replacement.
- No barrels of our own: Q-C40-04 covers whether `@better-effect/*` packages ship them.
- Docs page: the section "UI state: bring a state library" (C26 page suggestion) shows the hook mapping for react; its heading names upstream `@effect/atom-react`.

---
<!-- file: api/packages/atom/solid/Hooks.md -->

# packages/atom/solid/Hooks → better-effect

Upstream purpose: The Solid counterparts of the React hooks: they take accessor functions (so the atom can be reactive), return Solid accessors, and cover value, mount, setter, refresh, combined, subscribe, and atom-ref reads. There is no Suspense hook.

Module disposition: out-of-scope → `createQuery` / `createMutation` from `@tanstack/solid-query` for server state; `useStore` from `@nanostores/solid` (returns an accessor) for client state; Solid's own signals for refs

Package fate: see package summary (`@effect/atom-solid`: out of scope, see `atom-solid/index`)

## Exports (10)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `useAtomInitialValues` | const | `out-of-scope` | `qc.setQueryData(['user', 1], user)` once before render; for nanostores `$count.set(5)` at the root | Seeding before the first read |
| `useAtomValue` | const | `out-of-scope` | `const user = createQuery(() => ({ queryKey: ['user', id()], queryFn: async ({ signal }) => unwrap(await run(getUser(id()), deps, { signal })) }))`, read `user.data`; client state `const count = useStore($count)` | Options are an accessor, so the key follows signals |
| `useAtomMount` | const | `out-of-scope` | `createEffect(() => { const off = $count.listen(() => {}); onCleanup(off) })` | Subscribe with cleanup |
| `useAtomSet` | const | `out-of-scope` | `const create = createMutation(() => ({ mutationFn: async (input: NewUser) => unwrap(await run(createUser(input), deps)) })); create.mutate(input)`; nanostores `$count.set(n)` needs no hook | A store setter is just a method |
| `useAtomRefresh` | const | `out-of-scope` | `() => user.refetch()` or `qc.invalidateQueries({ queryKey: ['user'] })` |  |
| `useAtom` | const | `out-of-scope` | `const count = useStore($count); const setCount = (n: number) => $count.set(n)`; async result: `await create.mutateAsync(input)` or `await use(settle(createUser(input)))` | Same mode mapping as React `useAtom` |
| `useAtomSubscribe` | const | `out-of-scope` | `createEffect(() => { const off = $count.subscribe((n) => fn(n)); onCleanup(off) })` | `subscribe` runs immediately; `listen` does not |
| `useAtomRef` | const | `out-of-scope` | `const [name, setName] = createSignal('Ada')`; the accessor is the ref | Solid's primitive is already the thing |
| `useAtomRefProp` | const | `out-of-scope` | `const name = createMemo(() => user().name)` | Derived read-only view |
| `useAtomRefPropValue` | const | `out-of-scope` | `const name = createMemo(() => user().name)`, or a path read `state.user.name` on a `createStore` from `solid-js/store` | Fine-grained by construction |

## You already have this

The same hooks again, this time taking functions that return atoms, because signals were already functions.

**Not our product area; write this instead** (`out-of-scope`, 10)

- `Hooks.useAtomInitialValues` (const) → `qc.setQueryData(['user', 1], user)` once before render; for nanostores `$count.set(5)` at the root
- `Hooks.useAtomValue` (const) → `const user = createQuery(() => ({ queryKey: ['user', id()], queryFn: async ({ signal }) => unwrap(await run(getUser(id()), deps, { signal })) }))`, read `user.data`; client state `const count = useStore($count)`
- `Hooks.useAtomMount` (const) → `createEffect(() => { const off = $count.listen(() => {}); onCleanup(off) })`
- `Hooks.useAtomSet` (const) → `const create = createMutation(() => ({ mutationFn: async (input: NewUser) => unwrap(await run(createUser(input), deps)) })); create.mutate(input)`; nanostores `$count.set(n)` needs no hook
- `Hooks.useAtomRefresh` (const) → `() => user.refetch()` or `qc.invalidateQueries({ queryKey: ['user'] })`
- `Hooks.useAtom` (const) → `const count = useStore($count); const setCount = (n: number) => $count.set(n)`; async result: `await create.mutateAsync(input)` or `await use(settle(createUser(input)))`
- `Hooks.useAtomSubscribe` (const) → `createEffect(() => { const off = $count.subscribe((n) => fn(n)); onCleanup(off) })`
- `Hooks.useAtomRef` (const) → `const [name, setName] = createSignal('Ada')`; the accessor is the ref
- `Hooks.useAtomRefProp` (const) → `const name = createMemo(() => user().name)`
- `Hooks.useAtomRefPropValue` (const) → `const name = createMemo(() => user().name)`, or a path read `state.user.name` on a `createStore` from `solid-js/store`

## Use these instead

The same hooks again, this time taking functions that return atoms, because signals were already functions.

- [@tanstack/solid-query](https://www.npmjs.com/package/@tanstack/solid-query): `createQuery`, `createMutation`, `QueryClientProvider` for Solid. Fits because: same query core as every other framework; options are an accessor so keys follow signals; MIT.
- [@nanostores/solid](https://www.npmjs.com/package/@nanostores/solid): `useStore` returning a Solid accessor over a nanostores store. Fits because: plain stores outside the component tree; MIT.
- [solid-js](https://www.npmjs.com/package/solid-js): signals, memos, effects, context and `solid-js/store`. Fits because: nothing to install beyond Solid itself for local state; MIT.

Verified with `npm view` on 29 Nov 2026: `@tanstack/solid-query@5.108.4`, `@nanostores/solid@1.1.1`, `solid-js@2.0.4`.

## Notes and gaps

- Upstream's Solid hooks take thunks (`() => atom`) so the atom can be reactive; `createQuery(() => ({ … }))` follows the same rule, which is a good sign about the shape.
- Q-C05-01 (new, open): one recommended pair for the docs page 'UI state: bring a state library': TanStack Query for server state plus nanostores for client state works for React, Solid and Vue with one mental model each; jotai is React-only. Is that the recommended pair, or do we list jotai first for React?
- Docs page: the section "UI state: bring a state library" (C26 page suggestion) shows the hook mapping for solid; its heading names upstream `@effect/atom-solid`.

---
<!-- file: api/packages/atom/solid/RegistryContext.md -->

# packages/atom/solid/RegistryContext → better-effect

Upstream purpose: A Solid context that carries the atom registry (default registry when absent) and a provider component that creates one for a subtree and disposes it on cleanup.

Module disposition: out-of-scope → `QueryClientProvider` from `@tanstack/solid-query`, or a plain Solid `createContext` holding a store

Package fate: see package summary (`@effect/atom-solid`: out of scope)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RegistryContext` | const | `out-of-scope` | `const qc = new QueryClient(); … useQueryClient()`; or `const StoreCtx = createContext(createStore())` | Default value in the context, like upstream |
| `RegistryProvider` | const | `out-of-scope` | `createComponent(QueryClientProvider, { client: qc, get children() { return props.children } })` (JSX: `<QueryClientProvider client={qc}>`) | Dispose: `onCleanup(() => qc.clear())` |

## You already have this

The same hooks again, this time taking functions that return atoms, because signals were already functions.

**Not our product area; write this instead** (`out-of-scope`, 2)

- `RegistryContext.RegistryContext` (const) → `const qc = new QueryClient(); … useQueryClient()`; or `const StoreCtx = createContext(createStore())`
- `RegistryContext.RegistryProvider` (const) → `createComponent(QueryClientProvider, { client: qc, get children() { return props.children } })` (JSX: `<QueryClientProvider client={qc}>`)

## Use these instead

The same hooks again, this time taking functions that return atoms, because signals were already functions.

- [@tanstack/solid-query](https://www.npmjs.com/package/@tanstack/solid-query): `createQuery`, `createMutation`, `QueryClientProvider` for Solid. Fits because: same query core as every other framework; options are an accessor so keys follow signals; MIT.
- [solid-js](https://www.npmjs.com/package/solid-js): signals, memos, effects, context and `solid-js/store`. Fits because: nothing to install beyond Solid itself for local state; MIT.

Verified with `npm view` on 29 Nov 2026: `@tanstack/solid-query@5.108.4`, `solid-js@2.0.4`.

## Notes and gaps

- No gaps beyond the shared Q-C26-01 (recipe versus recipe, user-owned), Q-C26-02 and Q-C26-03, recorded in C26.
- Docs page: the section "UI state: bring a state library" (C26 page suggestion) shows the hook mapping for solid; its heading names upstream `@effect/atom-solid`.

---
<!-- file: api/packages/atom/solid/index.md -->

# packages/atom/solid/index → better-effect

Upstream purpose: Barrel that re-exports the Solid hooks and registry context as the package entry point.

Module disposition: not-needed → no `@better-effect/atom-solid`: import from `@tanstack/solid-query` / `@nanostores/solid` directly

Package fate: out of scope: no `@better-effect/atom-solid` (C26; Q-C26-01 could replace it with one recipe)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` | star-re-export:./Hooks.ts | `not-needed` | `import { createQuery, createMutation } from '@tanstack/solid-query'`; `import { useStore } from '@nanostores/solid'` | Barrel; see `atom-solid/Hooks` |
| `*` | star-re-export:./RegistryContext.ts | `not-needed` | `import { QueryClientProvider, useQueryClient } from '@tanstack/solid-query'` | Barrel; see `atom-solid/RegistryContext` |

## You already have this

The same hooks again, this time taking functions that return atoms, because signals were already functions.

**The concept is gone; write this instead** (`not-needed`, 2)

- `index.*` (star-re-export:./Hooks.ts) → `import { createQuery, createMutation } from '@tanstack/solid-query'`; `import { useStore } from '@nanostores/solid'`
- `index.*` (star-re-export:./RegistryContext.ts) → `import { QueryClientProvider, useQueryClient } from '@tanstack/solid-query'`

## Use these instead

The same hooks again, this time taking functions that return atoms, because signals were already functions.

- [@tanstack/solid-query](https://www.npmjs.com/package/@tanstack/solid-query): `createQuery`, `createMutation`, `QueryClientProvider` for Solid. Fits because: same query core as every other framework; options are an accessor so keys follow signals; MIT.
- [@nanostores/solid](https://www.npmjs.com/package/@nanostores/solid): `useStore` returning a Solid accessor over a nanostores store. Fits because: plain stores outside the component tree; MIT.
- [solid-js](https://www.npmjs.com/package/solid-js): signals, memos, effects, context and `solid-js/store`. Fits because: nothing to install beyond Solid itself for local state; MIT.

Verified with `npm view` on 29 Nov 2026: `@tanstack/solid-query@5.108.4`, `@nanostores/solid@1.1.1`, `solid-js@2.0.4`.

## Notes and gaps

- Package fate: `@effect/atom-solid` is out of scope (assumed from C26, to be confirmed with Q-C26-01). Three modules, 14 exports: 12 out-of-scope, 2 not-needed (barrel rows); no new-in-be.
- Docs page: the section "UI state: bring a state library" (C26 page suggestion) shows the hook mapping for solid; its heading names upstream `@effect/atom-solid`.

---
<!-- file: api/packages/atom/vue/index.md -->

# packages/atom/vue/index → better-effect

Upstream purpose: The whole Vue package in one file: it re-exports six reactivity modules from the core (registry, async result, atoms, refs, HTTP-API atoms, RPC atoms) and adds an injection key, a default registry, an inject helper and composables for atom value, setter, combined and ref reads.

Module disposition: out-of-scope → `useQuery` / `useMutation` from `@tanstack/vue-query` and `useStore` from `@nanostores/vue` (returns a Vue ref); the six namespace re-exports point at the C26 module rows

Package fate: out of scope: no `@better-effect/atom-vue` (C26; Q-C26-01 could replace the family with one recipe)

## Exports (13)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `AtomRegistry` | namespace-re-export | `out-of-scope` | `const store = createStore()` or `new QueryClient()` | See `reactivity/AtomRegistry` |
| `AsyncResult` | namespace-re-export | `out-of-scope` | `switch (s.kind)` over the five-kind union from the `settle` outcome, or the query result's `status` | See `reactivity/AsyncResult`; Q-C26-02 |
| `Atom` | namespace-re-export | `out-of-scope` | `atom(async (_get, { signal }) => unwrap(await run(listUsers, deps, { signal })))` from `jotai/vanilla` | See `reactivity/Atom`; Q-C26-01 |
| `AtomRef` | namespace-re-export | `out-of-scope` | `const name = shallowRef('Ada')` (Vue) or `signal('Ada')` from `@preact/signals-core` | See `reactivity/AtomRef` |
| `AtomHttpApi` | namespace-re-export | `out-of-scope` | `createTanstackQueryUtils(client)` from `@orpc/tanstack-query` over the C21 oRPC client | See `reactivity/AtomHttpApi` |
| `AtomRpc` | namespace-re-export | `out-of-scope` | `createTanstackQueryUtils(createORPCClient(new RPCLink({ url: '/rpc' })))` | See `reactivity/AtomRpc` |
| `registryKey` | const | `out-of-scope` | `app.use(VueQueryPlugin, { queryClient })` installs the client; for your own store `const storeKey: InjectionKey<Store> = Symbol('store'); app.provide(storeKey, store)` | Upstream key is a global `Symbol.for`; a module-private symbol is enough |
| `defaultRegistry` | const | `out-of-scope` | `export const queryClient = new QueryClient()` | A module constant; use `wire` with `Symbol.dispose` when it needs teardown |
| `injectRegistry` | const | `out-of-scope` | `const qc = useQueryClient()`; for your own store `inject(storeKey, fallbackStore)` | Falls back to a default, like upstream |
| `useAtom` | const | `out-of-scope` | `const count = useStore($count)` (a Vue ref) plus `$count.set`; async: `const { mutateAsync } = useMutation({ mutationFn })` or `await use(settle(op))` | Overlapping writes: `mutateAsync` resolves per call; upstream's promise modes may resolve with another write's result |
| `useAtomValue` | const | `out-of-scope` | `const user = useQuery({ queryKey: ['user', id], queryFn: async ({ signal }) => unwrap(await run(getUser(id.value), deps, { signal })) })`; client state `useStore($count)` | The key accepts refs or getters, so it follows reactive input |
| `useAtomSet` | const | `out-of-scope` | `const { mutate } = useMutation({ mutationFn: async (input: NewUser) => unwrap(await run(createUser(input), deps)) })`; stores: `$count.set(n)` |  |
| `useAtomRef` | const | `out-of-scope` | `const name = useStore($name)` or Vue's own `ref` / `computed` | A ref reads as a ref |

## You already have this

Six namespace re-exports and four composables: a package whose main feature is the re-export. Vue has `ref`.

**Not our product area; write this instead** (`out-of-scope`, 13)

- `index.AtomRegistry` (namespace-re-export) → `const store = createStore()` or `new QueryClient()`
- `index.AsyncResult` (namespace-re-export) → `switch (s.kind)` over the five-kind union from the `settle` outcome, or the query result's `status`
- `index.Atom` (namespace-re-export) → `atom(async (_get, { signal }) => unwrap(await run(listUsers, deps, { signal })))` from `jotai/vanilla`
- `index.AtomRef` (namespace-re-export) → `const name = shallowRef('Ada')` (Vue) or `signal('Ada')` from `@preact/signals-core`
- `index.AtomHttpApi` (namespace-re-export) → `createTanstackQueryUtils(client)` from `@orpc/tanstack-query` over the C21 oRPC client
- `index.AtomRpc` (namespace-re-export) → `createTanstackQueryUtils(createORPCClient(new RPCLink({ url: '/rpc' })))`
- `index.registryKey` (const) → `app.use(VueQueryPlugin, { queryClient })` installs the client; for your own store `const storeKey: InjectionKey<Store> = Symbol('store'); app.provide(storeKey, store)`
- `index.defaultRegistry` (const) → `export const queryClient = new QueryClient()`
- `index.injectRegistry` (const) → `const qc = useQueryClient()`; for your own store `inject(storeKey, fallbackStore)`
- `index.useAtom` (const) → `const count = useStore($count)` (a Vue ref) plus `$count.set`; async: `const { mutateAsync } = useMutation({ mutationFn })` or `await use(settle(op))`
- `index.useAtomValue` (const) → `const user = useQuery({ queryKey: ['user', id], queryFn: async ({ signal }) => unwrap(await run(getUser(id.value), deps, { signal })) })`; client state `useStore($count)`
- `index.useAtomSet` (const) → `const { mutate } = useMutation({ mutationFn: async (input: NewUser) => unwrap(await run(createUser(input), deps)) })`; stores: `$count.set(n)`
- `index.useAtomRef` (const) → `const name = useStore($name)` or Vue's own `ref` / `computed`

## Use these instead

Six namespace re-exports and four composables: a package whose main feature is the re-export. Vue has `ref`.

- [@tanstack/vue-query](https://www.npmjs.com/package/@tanstack/vue-query): `useQuery`, `useMutation`, `VueQueryPlugin` for Vue 3. Fits because: reactive keys, `queryFn` gets an `AbortSignal`; MIT.
- [@nanostores/vue](https://www.npmjs.com/package/@nanostores/vue): `useStore` returning a Vue ref over a nanostores store. Fits because: plain stores, one line per component; MIT.
- [vue](https://www.npmjs.com/package/vue): `ref`, `shallowRef`, `computed`, `watchEffect`, `provide` / `inject`. Fits because: local state needs nothing else; MIT.
- [@orpc/tanstack-query](https://www.npmjs.com/package/@orpc/tanstack-query): TanStack Query utilities for an oRPC client. Fits because: the C21 API recipe choice, typed end to end; MIT.

Verified with `npm view` on 29 Nov 2026: `@tanstack/vue-query@5.108.4`, `@nanostores/vue@1.1.0`, `vue@3.5.46`, `@orpc/tanstack-query@1.16.7`.

## Notes and gaps

- Package fate: `@effect/atom-vue` is out of scope (assumed from C26, to be confirmed with Q-C26-01). One module, 13 exports; the package is a single file.
- Vue's reactivity core (`ref`, `shallowRef`, `computed`, `watchEffect`, `provide` / `inject`) already does most of what the composables wrap.
- Docs page: the section "UI state: bring a state library" (C26 page suggestion) shows the hook mapping for vue; its heading names upstream `@effect/atom-vue`.
