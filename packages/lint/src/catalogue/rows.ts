import type {
  CatalogueMessage,
  CatalogueRow,
  PresetName,
  RuleEngine,
  RuleFix,
  RuleNeeds,
} from '../catalogue.ts';

type Pair = readonly [what: string, fix: string];
/** Preset letter of a row: R recommended, strict and migrate, RS recommended and strict (not migrate), S strict, M migrate, I repository-internal, flag = in no preset (flagged), none = excluded. */
type Letter = 'R' | 'RS' | 'S' | 'M' | 'I' | 'flag' | 'none';

const PRESETS_OF: Readonly<Record<Letter, readonly PresetName[]>> = {
  R: ['recommended', 'strict', 'migrate-from-effect'],
  RS: ['recommended', 'strict'],
  S: ['strict'],
  M: ['migrate-from-effect'],
  I: ['internal'],
  flag: [],
  none: [],
};

interface RowInput {
  readonly id: string;
  readonly kind: CatalogueRow['kind'];
  readonly goal: string;
  readonly severity: CatalogueRow['severity'];
  readonly needs: RuleNeeds;
  readonly fix: RuleFix;
  readonly engine: RuleEngine;
  readonly letter: Letter;
  readonly messages: Readonly<Record<string, Pair>>;
  readonly status: CatalogueRow['status'];
  readonly renamedFrom?: string;
  readonly docRow: string;
}

function messagesOfPairs(pairs: Readonly<Record<string, Pair>>): Record<string, CatalogueMessage> {
  const out: Record<string, CatalogueMessage> = {};
  for (const [key, [what, fix]] of Object.entries(pairs)) out[key] = { what, fix };
  return out;
}

function toRow(input: RowInput): CatalogueRow {
  const presets: readonly PresetName[] =
    input.needs === 'types' && input.letter !== 'flag'
      ? [...PRESETS_OF[input.letter], 'typed']
      : PRESETS_OF[input.letter];
  const base = {
    id: input.id,
    kind: input.kind,
    goal: input.goal,
    severity: input.severity,
    needs: input.needs,
    fix: input.fix,
    engine: input.engine,
    presets: input.letter === 'none' ? [] : presets,
    messages: messagesOfPairs(input.messages),
    status: input.status,
    docRow: input.docRow,
  };
  return input.renamedFrom === undefined ? base : { ...base, renamedFrom: input.renamedFrom };
}

const PLAN = 'lint-and-tooling-plan §3';
const MIGRATION = 'migration-automatic §2';

/** A migrate row: built, warn-free, hosted in L1, only in the migrate-from-effect preset. */
function migrate(
  id: string,
  goal: string,
  fix: RuleFix,
  messages: Readonly<Record<string, Pair>>,
  renamedFrom?: string,
): CatalogueRow {
  const input: RowInput = {
    id,
    kind: 'migrate',
    goal,
    severity: 'error',
    needs: 'syntax-subset',
    fix,
    engine: 'L1',
    letter: 'M',
    messages,
    status: 'built',
    docRow: MIGRATION,
    ...(renamedFrom === undefined ? {} : { renamedFrom }),
  };
  return toRow(input);
}

interface PlanBase {
  readonly id: string;
  readonly goal: string;
  readonly severity: 'error' | 'warn';
  readonly needs: RuleNeeds;
  readonly fix: RuleFix;
  readonly engine?: RuleEngine;
  readonly letter: Letter;
  readonly status?: 'built' | 'backlog';
  readonly renamedFrom?: string;
  readonly kind?: CatalogueRow['kind'];
  readonly docRow?: string;
}

type PlanInput = PlanBase &
  (
    | { readonly messages: Readonly<Record<string, Pair>> }
    | { readonly what: string; readonly how: string }
  );

function messagesOfPlan(input: PlanInput): Readonly<Record<string, Pair>> {
  return 'messages' in input ? input.messages : { found: [input.what, input.how] };
}

function plan(input: PlanInput): CatalogueRow {
  const row: RowInput = {
    id: input.id,
    kind: input.kind ?? 'enforce',
    goal: input.goal,
    severity: input.severity,
    needs: input.needs,
    fix: input.fix,
    engine: input.engine ?? 'L1',
    letter: input.letter,
    messages: messagesOfPlan(input),
    status: input.status ?? 'backlog',
    docRow: input.docRow ?? PLAN,
    ...(input.renamedFrom === undefined ? {} : { renamedFrom: input.renamedFrom }),
  };
  return toRow(row);
}

const MIGRATE_ROWS: readonly CatalogueRow[] = [
  migrate('migrate-run', 'Effect run entry points become run and its result kinds', 'fix', {
    autoRun: [
      "Effect's runner rejects on failure, while `run` never rejects",
      'Write `unwrap(await run(op, deps))` where the caller relied on the rejection, or switch on the result kind; see `#running`',
    ],
    autoRunExit: [
      'The exit value of Effect is a cause tree, while `run` returns a flat result read by `kind`',
      'Use `run` and switch on `kind` (`ok`, `failure`, `defect`, `aborted`); see `#running`',
    ],
    autoRunFactoryDeps: [
      'A factory map is not a deps object',
      'Create the deps with `wire(map)` and run the op with them; see `#running`',
    ],
    autoRunProvide: [
      '`run` takes the deps as its second argument',
      'Write `run(op, deps)` instead of providing them with `Effect.provide`; see `#running`',
    ],
    autoRunSyncUnwrap: [
      'The operand of the synchronous runner is already a plain function',
      'Call it directly; see `#running`',
    ],
    fallbackExitUsage: [
      'This use of the exit value has no automatic rewrite',
      'Switch on `kind` (`ok`, `failure`, `defect`, `aborted`) instead; see `#running`',
    ],
    fallbackFlipTag: [
      'The flipped failure is not awaited where it is run, so no failure read can be written',
      "Write `await run(op, {})` and read `error` when `kind` is `'failure'` yourself; see `#running`",
    ],
    fallbackRunSync: [
      'An op is async and cannot be run synchronously',
      'Make the caller async and write `unwrap(await run(op, {}))`, or, when the operand is a plain function, call it directly; see `#running`',
    ],
    fallbackRunFork: [
      '`run` has no background fork',
      'Run inside `scope` with `s.spawn` or await `run(...)`; see `#running`',
    ],
    pendingInner: [
      'The operand is still an `Effect.gen`',
      'Keep this call as it is, because `migrate-gen` converts the operand first, then run this rule again',
    ],
  }),
  migrate('migrate-promise-interop', 'Promise lifters become inline airlock calls', 'fix', {
    autoAirlock: [
      "Effect's promise lifters have no counterpart",
      'Wrap the call once in an inline `airlock({ classify, retryOnError: false })` that names the failure; see `#promise-interop`',
    ],
    autoCallback: [
      'Effect.callback is replaced by a Promise executor inside an airlock',
      'Call `resolve` or `reject` and classify tagged failures; see `#promise-interop`',
    ],
    noteSignal: [
      'The cancellation signal is not passed to `{{name}}`',
      'Add `{ signal }` to the call, and take `signal` in the callback, to cancel the real request; see `#promise-interop`',
    ],
    fallbackResumeEffect: [
      '`resume` receives an effect that is not a plain succeed, fail or die',
      'Call `resolve` with the value yourself inside the executor; see `#promise-interop`',
    ],
    fallbackCatchEffect: [
      'The catch mapping returns an effect, but `classify` must return an error value',
      'Return the error object itself; see `#promise-interop`',
    ],
    fallbackFinalizer: [
      'The callback returns a finalizer that is not `Effect.sync`',
      'Add an abort listener on the signal by hand; see `#promise-interop`',
    ],
  }),
  migrate(
    'migrate-concurrency',
    'All, race, timeout and fork calls become their better-effect forms',
    'fix',
    {
      autoAll: [
        'Effect runs this one at a time unless told otherwise, while `all` is concurrent by default',
        'Pass `concurrency` explicitly, where `1` keeps the old behaviour; see `#concurrency`',
      ],
      autoAny: [
        "Effect's `race` returns the first success, which is `any` here, while our `race` returns the first to settle",
        'Use `any([...])`; see `#concurrency`',
      ],
      autoTimeout: [
        '`timeout` takes milliseconds and waits for the aborted operation to stop',
        'Pass a number and, for a fallback, `{ orElse }`; see `#timeout`',
      ],
      autoScope: [
        'A forked fiber is a child of a `scope`',
        "Spawn it with `s.spawn` inside `scope(..., { onExit: 'abort' })`; see `#concurrency`",
      ],
      fallbackTimeoutFallback: [
        'The `orElse` fallback is not a plain value',
        'Rewrite it by hand as `() => value` or an op; see `#timeout`',
      ],
      fallbackTimeoutShape: [
        'This timeout has a shape without an automatic rewrite',
        'Write `timeout(op, ms, { orElse })` by hand with the duration in milliseconds; see `#timeout`',
      ],
      fallbackFiber: [
        'The fiber escapes this block (stored, returned or passed on)',
        'Write the child with `scope` and `s.spawn` yourself; see `#concurrency`',
      ],
      fallbackConcurrency: [
        'This option has no direct counterpart',
        'Write the concurrency by hand, because `allSettled` has a different result shape; see `#concurrency`',
      ],
      pendingInner: [
        'An argument still holds an Effect call that another migration rule rewrites first',
        'Keep this call as it is, because the inner rule converts it first, then run this rule again',
      ],
    },
  ),
  migrate('migrate-schedule', 'Retry and repeat schedules become retry and repeat options', 'fix', {
    autoRetry: [
      "Effect's schedule options map to explicit `retry` options",
      'Write `times`, `delay` or `policy`, and `retryOnError`; see `#retry`',
    ],
    autoRetryIdempotent: [
      'A retry around a deadline needs the `idempotent` mark',
      'Check that the call is safe to repeat, or remove the retry; see `#retry`',
    ],
    autoRepeat: [
      "Effect's `repeat` options map to `repeat(op, { times, delay })`",
      'Write the count and the wait explicitly; see `#retry`',
    ],
    suggestRetryOnValue: [
      'A fake error forces this retry',
      'Use `retryIf` on the value and delete the fake error; see `#retry-on-value`',
    ],
    retryOnValue: [
      'The check retries through an error',
      'Rewrite the check into `retryIf` on the value',
    ],
    fallbackSchedule: [
      'This schedule has no `retry` counterpart yet',
      'Write `times`, `delay` or a `policy` function by hand; see `#retry`',
    ],
    fallbackDuration: [
      'This duration is not a constant',
      'Pass the number of milliseconds, computed by hand; see `#retry`',
    ],
  }),
  migrate('migrate-cache', 'Caches become memoised factories', 'fix', {
    autoMemo: [
      "Effect's cache object becomes a memoised factory",
      'Use `memo(factory, { key, ttl, capacity })`; the TTL reads a Result (`result.kind`), not an Exit; see `#cache-memo`',
    ],
    autoMemoHoist: [
      'A cache made inside an op is built again on every run',
      'Create it once at module level and read it in the op; if it needs a value of the op, build it in a `wire` factory by hand; see `#cache-memo`',
    ],
    autoCacheGet: [
      '`Cache.get` is a call of the memoised function',
      'Call `cache(key)`; see `#cache-memo`',
    ],
    autoCacheMember: [
      'Cache maintenance is a member of the memoised function',
      'Call `cache.invalidate(key)` or `cache.clear()`; see `#cache-memo`',
    ],
    fallbackTtl: [
      'This TTL reads more than the Result of the load',
      'Write `ttl: (result, key) => ms` by hand using `result.kind`, `result.value` or `result.error`; see `#cache-memo`',
    ],
    fallbackCacheMember: [
      '`set` and `refresh` have no counterpart on `memo`',
      'Call `invalidate(key)` and then the memoised function, or drop the call; see `#cache-memo`',
    ],
    fallbackCacheShape: [
      'This cache construction has a shape without an automatic rewrite',
      'Write `memo(factory, { key, ttl, capacity })` by hand; see `#cache-memo`',
    ],
  }),
  migrate(
    'migrate-services',
    'Service classes, layers and runtimes become interfaces, factories and wire',
    'fix',
    {
      autoServiceInterface: [
        'A service class is a plain interface in the deps object',
        'Declare an interface and read it as `deps.<key>`; see `#services-wire`',
      ],
      autoServiceFactory: [
        'The static layer becomes a factory entry',
        'Write an exported map entry `{ key: factory }` for `wire`; see `#services-wire`',
      ],
      autoLayerEntry: [
        'A layer becomes a factory entry',
        'Write `{ key: () => value }` and pass the map to `wire`; see `#services-wire`',
      ],
      autoLayerMerge: [
        'Merged layers are merged factory maps',
        'Put the maps into one object with spreads; see `#services-wire`',
      ],
      autoServiceDeps: [
        'The service named as the R of an effect type is a key of the deps object',
        'Write `{ <key>: X }` and import `X` as a type; see `#services-wire`',
      ],
      autoLayerType: [
        'A `Layer.Layer<X>` return type is the factory map of the entry',
        'Write `{ <key>: () => X }`; see `#services-wire`',
      ],
      autoLayerReturnType: [
        'A `Layer.Layer<X, E>` return type has no factory map counterpart, because the error comes from the factory',
        'Drop the annotation and let the type be inferred; see `#services-wire`',
      ],
      autoLayerParamType: [
        'A `Layer.Layer<...>` parameter holds a factory map now, and a map has no error or requirement arguments',
        'Write `Record<string, (deps: never) => unknown>` as the parameter type; see `#services-wire`',
      ],
      autoManagedRuntime: [
        'A managed runtime is a `wire` handle, built lazily on first use',
        'Use `wire(factories, { retryFailedBuild: false })` and `unwrap(await run(op, deps))`; see `#services-wire`',
      ],
      autoStaticLayerUse: [
        'A static layer of a service class is an exported factory constant',
        'Use the constant named after the service and the member, and import it; see `#services-wire`',
      ],
      autoServiceImport: [
        'An imported service class is only a type now',
        'Import it with a `type` specifier, and add the factory constants that the file uses; see `#services-wire`',
      ],
      fallbackLayer: [
        'This layer use has no per-file rewrite',
        'Write the dependency by hand as a factory function; see `#services-wire`',
      ],
      fallbackServiceMember: [
        'This service member has no counterpart on an interface',
        'Move it to a plain function or constant by hand; see `#services-wire`',
      ],
      pendingInner: [
        'An argument still holds an Effect call that another migration rule rewrites first',
        'Keep this call as it is, because the inner rule converts it first, then run this rule again',
      ],
    },
  ),
  migrate(
    'migrate-error-handling',
    'Catch, orElse and mapError calls become recover, orElse and mapError',
    'fix',
    {
      autoRecover: [
        "Effect's error combinator has a direct counterpart",
        'Use `recover`, `orElse`, `mapError` or `asResult`; see `#error-handling`',
      ],
      autoOrElse: [
        'An Effect fallback has a direct better-effect form',
        'Replace it with `orElse`; see `#error-handling`',
      ],
      autoMapError: [
        'An Effect error mapping has a direct better-effect form',
        'Replace it with `mapError`; see `#error-handling`',
      ],
      autoAsResult: [
        'An Effect either has a direct better-effect form',
        'Replace it with `asResult`; see `#error-handling`',
      ],
      autoRecoverFail: [
        'A handler that fails again needs an op',
        'Return a failing op from the handler; see `#error-handling`',
      ],
      autoSettleBody: [
        "Effect's cause handler becomes a settle body",
        'Use `use(settle(op))`, then branch on `kind` (`ok`, `failure`, `defect`, `aborted`); see `#compensation-settle`',
      ],
      autoSettleExit: [
        '`Effect.exit` is `settle`',
        'Use `use(settle(op))` and read `kind`; see `#error-handling`',
      ],
      autoCatchIf: [
        '`catchIf` is a handler that fails again when the predicate is false',
        'Write `orElse` with that branch; see `#error-handling`',
      ],
      fallbackExitUsage: [
        'This use of the exit value has no automatic rewrite',
        'Switch on `kind` (`ok`, `failure`, `defect`, `aborted`) instead; see `#error-handling`',
      ],
      fallbackCause: [
        'This handler reads the cause structure, which is flat here',
        'Switch on `kind` of the result and read `error`, `defect`, `reason` or `errors` yourself; see `#compensation-settle`',
      ],
      autoDefectText: [
        'Rendering a thrown value as text needs no cause',
        'Write `x instanceof Error ? x.stack ?? x.message : String(x)` (⚑ S4-08, default a); see `#error-handling`',
      ],
      fallbackCausePretty: [
        'A cause has no counterpart here',
        'Read the thrown value from the `defect` member of `settle(op)` and write the text by hand, or move the code that builds the value out of the call so it can be read twice; see `#error-handling`',
      ],
      pendingInner: [
        'An argument still holds an Effect call that another migration rule rewrites first',
        'Keep this call as it is, because the inner rule converts it first, then run this rule again',
      ],
    },
  ),
  migrate('migrate-combinators', 'Map, tap and flatMap style combinators become ops', 'fix', {
    autoCombinator: [
      'This Effect combinator has a direct counterpart',
      'Use the data-first function (`map`, `tap`, `provide`, `orElse`); see `#combinators`',
    ],
    autoBody: [
      'A callback that returns an effect becomes an op body',
      "Write `op<Spec>('name')(async ({ use, fail }) => { ... })` with `await use(...)`; see `#combinators`",
    ],
    autoOp: [
      'A standalone value, failure or defect is an op',
      "Write `op('name')(async ({ fail }) => fail(e))` or `op('name')(async () => { throw e; })`; see `#combinators`",
    ],
    autoFlip: ['`flip` has no core counterpart', 'Import the generated `flip` helper; see `#flip`'],
    fallbackCombinator: [
      'This combinator has a shape without an automatic rewrite',
      'Write an op body with `use` by hand; see `#combinators`',
    ],
    pendingInner: [
      'An argument still holds an Effect call that another migration rule rewrites first',
      'Keep this call as it is, because the inner rule converts it first, then run this rule again',
    ],
  }),
  migrate(
    'migrate-time',
    'Durations, sleeps and clocks become milliseconds, op context calls and fake clocks',
    'fix',
    {
      autoDuration: [
        'A duration is a number of milliseconds, not an Effect value',
        'Write the millisecond value, e.g. `5_000`; see `#time`',
      ],
      autoNow: [
        'The ambient clock is `now()` in the op context',
        'Use `now()` instead of `Clock.currentTimeMillis`; see `#time`',
      ],
      autoFakeClock: [
        'A pinned clock layer is a fake clock passed to the run',
        "Use `fakeClock({ now, sleep: 'real' })` and `run(op, deps, { clock })`; see `#time`",
      ],
      autoClockMover: [
        'TestClock moves with async mover calls',
        'Write `await clock.advance(ms)` or `await clock.set(time)`; see `#time`',
      ],
      autoParseDuration: [
        'This duration text is not a plain literal of the duration grammar',
        'Wrap it in `parseDurationMs(text)` from the generated duration helper; see `#time`',
      ],
      fallbackDuration: [
        'This duration has no automatic rewrite',
        'Write the number of milliseconds by hand, e.g. `5_000`; see `#time`',
      ],
      fallbackClock: [
        'This clock use has no automatic rewrite',
        'Create `const clock = fakeClock({ now, sleep })` and pass `{ clock }` as the third argument of `run`; see `#time`',
      ],
      pendingInner: [
        'The clock is provided to a runner that is not migrated yet',
        'Keep this call as it is, because `migrate-run` converts the runner first, then run this rule again',
      ],
    },
  ),
  migrate(
    'migrate-tagged-error',
    'Tagged error and data classes become NamedError(tag) and plain classes',
    'fix',
    {
      autoTaggedError: [
        "This failure class extends Effect's tagged error",
        "Write `class X extends NamedError('X')<Fields> {}` from `@better-effect/core`; see `#tagged-errors`",
      ],
      autoDataError: [
        "This class extends Effect's untagged error",
        "Write `class X extends NamedError('X')<Fields> {}` with the class name as tag; see `#tagged-errors`",
      ],
      autoTaggedClass: [
        'A tagged data class has no counterpart',
        "Write a plain class with `readonly kind = 'T'` and readonly fields set in the constructor; see `#tagged-errors`",
      ],
      autoDataClass: [
        'A data class has no counterpart',
        'Write a plain class with readonly fields set in the constructor; see `#tagged-errors`',
      ],
      noteEquality: [
        'The old class compared by structure, the plain class compares by reference',
        'Compare the fields yourself where equality matters; see `#tagged-errors`',
      ],
      fallbackAnonymous: [
        'An anonymous class has no name to use as the tag',
        "Name the class, then write `NamedError('Name')`; see `#tagged-errors`",
      ],
      fallbackDataFields: [
        'The fields of this data class are not an object type literal',
        'Write the fields as readonly properties and a constructor by hand; see `#tagged-errors`',
      ],
      fallbackSchemaError: [
        'A schema-backed error has no automatic rewrite',
        'Write a `NamedError` class plus a plain decoder; see `#tagged-errors`',
      ],
      autoErrorTagRead: [
        'A failure is told apart by `name`, not by the old `_tag` field',
        "Compare `e.name === 'Name'` or `switch (e.name)`; see `#tagged-errors`",
      ],
      noteErrorWire: [
        'This failure is serialised as a whole, and the new failure has `name` where the old one had `_tag`',
        'Check the wire format and write the encoder for the fields it needs by hand; see `#tagged-errors`',
      ],
    },
  ),
  migrate('migrate-gen', 'Effect generators become async op bodies and plain functions', 'fix', {
    autoGen: [
      'A generator is an Effect-style op body',
      "Write `op<Spec>('name')(async ({ use }) => ...)` with `await use(...)`, a named `Effect.fn` keeps its span string as the op name; see `#generators`",
    ],
    autoSyncFunction: [
      'This generator only runs synchronously and has no async step',
      'Write a plain function that throws the tagged error; see `#generators`',
    ],
    autoEffectType: [
      'The Effect type has a counterpart',
      'Use `Op<A, E, R>`, `ValueOf`, `ErrorOf` or `Deps`; see `#generators`',
    ],
    inlineSpec: [
      'The spec is written with type queries',
      'Replace the type queries with the resolved types',
    ],
    fallbackYield: [
      'This `yield` position has no automatic rewrite',
      'Write `await use(x)` by hand; see `#generators`',
    ],
    fallbackGenShape: [
      'This generator call has extra arguments or options with no automatic rewrite',
      'Convert the generator by hand and apply the extra step to the resulting op; see `#generators`',
    ],
    pendingInner: [
      'An inner generator or pipeline is not converted yet',
      'Keep this call as it is, because the inner one is rewritten first, then run this rule again',
    ],
    pendingCalleeSpec: [
      'The spec of this op depends on a callee that is not an op yet',
      'Convert the callee first (or add its error type), then run this rule again; see `#generators`',
    ],
    autoOpContext: [
      'The op context destructures a member the body never reads, or a member that hides a name of an enclosing scope',
      'Drop the members the body never reads, and give a member that hides an outer name (a nested op inside an op) a fresh name such as `use2`; see `#generators`',
    ],
  }),
  migrate(
    'migrate-resources',
    'Acquire/release and ensuring become resource, await using and try/finally',
    'fix',
    {
      autoResource: [
        'Acquire and release of Effect have a counterpart',
        'Write `await using x = await use(resource(acquire, release))` and read the value as `x.value`; see `#resources`',
      ],
      autoEnsuring: [
        'A finalizer of Effect has no counterpart',
        'Write `try { ... } finally { await use(shield(cleanup)); }`; see `#resources`',
      ],
      autoFinalizer: [
        'A scope finalizer has no counterpart',
        "Put a resource with a no-op acquire in its place: `await using f = await use(resource(op('name')(async () => undefined), release))`; see `#resources`",
      ],
      autoScoped: [
        'A scope is the body of an op',
        'Drop `Effect.scoped`, because `await using` releases at the end of the body; see `#resources`',
      ],
      fallbackReleaseExit: [
        '`release` receives only the value, never the exit',
        'Check the `kind` of the `Result` inside the using code (`ok`, `failure`, `defect`, `aborted`) and release by value; see `#resources`',
      ],
      fallbackRelease: [
        'The release is not a function literal, so its effect cannot be seen',
        'Write `resource(acquire, (x) => { ... })` with a plain or async body; see `#resources`',
      ],
      fallbackResourceShape: [
        'This resource call has a shape with no automatic rewrite',
        'Write `await using x = await use(resource(acquire, release))` by hand; see `#resources`',
      ],
      pendingInner: [
        'An argument still holds an Effect call that another migration rule rewrites first',
        'Keep this call as it is, because the inner rule converts it first, then run this rule again',
      ],
    },
    'migrate-resources-logging',
  ),
  migrate(
    'migrate-logging',
    'Effect log calls and logger layers become the declared logger dependency',
    'fix',
    {
      autoLog: [
        "Effect's logger is an ambient service",
        'Use the declared dependency `deps.log.info(message, fields)` of type `MigratedLogger`; see `#logging`',
      ],
      autoLogger: [
        'A custom Effect logger is a factory entry',
        'Use `{ log: () => logger }` as the factory entry, where `logger` implements `MigratedLogger`; see `#logging`',
      ],
      autoLogChild: [
        'Log annotations are attributes of a child logger',
        'Use `deps.log.child({ ... })` provided to the body; see `#logging`',
      ],
      fallbackLogger: [
        'This logger reads more than the message',
        'Write a `MigratedLogger` by hand, one method per level; see `#logging`',
      ],
      fallbackLogAnnotation: [
        'Log spans and computed annotations have no counterpart',
        "Use `traced('name', op)` for spans or `deps.log.child(attributes)` by hand; see `#logging`",
      ],
      fallbackLog: [
        'This log call has a shape with no automatic rewrite',
        'Write `deps.log.info(message)` by hand; see `#logging`',
      ],
      pendingInner: [
        'An argument still holds an Effect call that another migration rule rewrites first',
        'Keep this call as it is, because the inner rule converts it first, then run this rule again',
      ],
    },
    'migrate-resources-logging',
  ),
  migrate('migrate-imports', 'Effect imports are added, removed and reported', 'fix', {
    autoAddImport: [
      'A better-effect name is used but not imported',
      'Import `{{name}}` from `{{source}}`',
    ],
    autoRemoveSpecifier: [
      'The effect import `{{name}}` has no references left',
      'Remove the specifier',
    ],
    fallbackMember: [
      '`{{api}}` has no automatic migration',
      'Rewrite it by hand; see the guide section `#{{anchor}}`',
    ],
    fallbackModule: [
      'The effect module `{{module}}` has no automatic path ({{fate}})',
      'Rewrite it by hand; see `#not-yet-covered`',
    ],
    fallbackImportShape: [
      'A default import of effect cannot be migrated automatically',
      'Rewrite it by hand; see `#imports`',
    ],
    fallbackReExport: [
      'A re-export from effect cannot be migrated automatically',
      'Write the re-export from the better-effect package by hand; see `#imports`',
    ],
    retiredName: [
      'The name `{{name}}` is retired and has no better-effect import',
      'Use `run`, an inline `airlock` or `wire` instead; see `#imports`',
    ],
  }),
  migrate('migrate-pipe', 'pipe chains become nested data-first calls', 'fix', {
    autoPipe: [
      'A pipe chain has a direct form as nested data-first calls',
      'Write this pipeline as nested data-first calls; see `#pipe`',
    ],
    manualPipeArg: [
      'This pipeline argument is not an Effect member and cannot be nested',
      'Rewrite it by hand; see `#pipe`',
    ],
    manualPipeShape: [
      'This pipeline shape (spread or optional call) cannot be rewritten',
      'Rewrite it by hand; see `#pipe`',
    ],
  }),
];

const ENFORCE_ROWS: readonly CatalogueRow[] = [
  plan({
    id: 'explicit-return-type',
    goal: 'Exported functions declare their return type, so op types stay visible',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    status: 'built',
    docRow: 'REPLAN-tooling §3.3',
    messages: {
      missingReturnType: [
        'An exported function has no declared return type',
        'Declare the return type of this exported function',
      ],
      addReturnType: ['The return type is inferred only', 'Add the inferred return type'],
    },
  }),
  plan({
    id: 'no-floating-op',
    goal: 'A dropped result loses its failure (G1)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'fix',
    letter: 'R',
    status: 'built',
    messages: {
      floatingCall: [
        'The result of `use`, `fail`, `settle` or `run` is dropped, or an op is built and never run, so its failure is lost',
        'Put `await` (or `return`) in front of it',
      ],
      floatingOp: [
        'The result of `use`, `fail`, `settle` or `run` is dropped, or an op is built and never run, so its failure is lost',
        'Put `await` (or `return`) in front of it',
      ],
      awaitUse: ['This op is built but never run', 'Wrap it as `await use(<expr>)`'],
    },
  }),
  plan({
    id: 'forward-signal',
    goal: 'Cancellable calls receive the run signal (G3)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'suggestion',
    letter: 'R',
    renamedFrom: 'no-dropped-signal',
    status: 'built',
    messages: {
      missingSignal: [
        'This call can be cancelled but the run signal is not passed, so cancelling will not stop it',
        'Add `{ signal }` to the call options (options go last)',
      ],
      addSignal: ['The run signal is not passed', 'Pass the run signal in the call options'],
    },
  }),
  plan({
    id: 'no-nonexhaustive-switch',
    renamedFrom: 'no-nonexhaustive-tag-switch',
    docRow: 'lint-and-tooling-plan §3.1 #3',
    goal: 'New failures never fall through a tag switch (G1)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'fix',
    letter: 'R',
    messages: {
      nonExhaustiveSwitch: [
        "A `switch` on an error's `name` or on `kind` has no exhaustive default, so a new failure falls through silently",
        'add `default: return x satisfies never;`',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-duplicate-error-name',
    renamedFrom: 'unique-tag',
    docRow: 'lint-and-tooling-plan §3.1 #4',
    goal: 'Failure tags identify one class and never reuse a platform error name (G1, DL-144)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1+L3',
    letter: 'R',
    messages: {
      duplicateTag: [
        'Two failure classes carry the same `name` string, so they merge in `recover` and on the wire',
        'rename one class; the `name` equals the class name',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-fail-without-return',
    goal: 'A failure ends the op body (G1)',
    severity: 'error',
    needs: 'syntax',
    fix: 'fix',
    letter: 'R',
    status: 'built',
    messages: {
      failNotReturned: [
        '`fail(...)` is not returned, so the code below it still runs and the op may end ok',
        'Write `return fail(...)`',
      ],
    },
  }),
  plan({
    id: 'no-throw-in-op',
    goal: 'A throw in an op body is returned with fail, or ended with unreachable (G1, DL-122)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'suggestion',
    letter: 'R',
    renamedFrom: 'no-throw-failure',
    status: 'built',
    docRow: 'lint-and-tooling-plan §3.1 #6',
    messages: {
      throwInOp: [
        'A `throw` inside an op body turns an expected failure into a defect, so `recover` and `retryOnError` never see it',
        'Return it with `return fail(new X(...))` for an expected failure; for a branch that cannot happen call `unreachable()`',
      ],
      returnFail: [
        'The failure is thrown, not returned',
        'Return the failure with `return fail(...)`',
      ],
      returnFailAndDeclare: [
        'The failure is thrown, not returned, and its class is not among the errors the op declares',
        'Return it with `return fail(new X(...))` and add the class to the `errors` of the op spec',
      ],
      callUnreachable: [
        'A thrown `Error` marks a branch that cannot happen',
        'Call `return unreachable(...)` to end it as a defect on purpose',
      ],
    },
  }),
  plan({
    id: 'no-nested-run',
    goal: 'Sub-ops are called with use, not run (G2)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'suggestion',
    letter: 'R',
    status: 'built',
    messages: {
      nestedRun: [
        '`run(...)` inside an op starts a fresh call that loses the signal, clock and deps',
        'Call the sub-op with `await use(sub)`',
      ],
      useSub: [
        'The deps and options of this `run` call are inherited by `use`',
        'Call the sub-op with `use(sub)`',
      ],
      useSubAddBinding: [
        'The op context does not destructure `use` yet',
        'Call the sub-op with `use(sub)` and add `use` to the destructured context parameter',
      ],
    },
  }),
  plan({
    id: 'no-instanceof-failure',
    docRow: 'lint-and-tooling-plan §3.1 #8',
    goal: 'Failures are compared by tag (G1)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'fix',
    letter: 'R',
    messages: {
      instanceofFailure: [
        '`instanceof` on a tagged failure breaks when the failure crossed a process or a second package copy',
        "compare `e.name === 'Name'`",
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-name-class-mismatch',
    docRow: 'lint-and-tooling-plan §3.1 #9',
    goal: 'A failure class and its tag agree (G1, QG-02)',
    severity: 'error',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    renamedFrom: 'no-tag-class-mismatch',
    status: 'built',
    messages: {
      tagMismatch: [
        'The class name and the string given to `NamedError` differ, so logs and `name` disagree',
        'make the two equal',
      ],
      extendsError: [
        'A failure class extends an error class directly',
        'Use `NamedError(name)` as the base class instead of the error class',
      ],
      notTagged: [
        'This class still extends an Effect tagged error',
        'Rewrite it to `NamedError(name)`',
      ],
      renameTag: [
        'The string given to `NamedError` differs from the class name',
        'Replace the string with the class name',
      ],
      extendTagged: [
        'The class does not extend `NamedError`',
        "Use `NamedError('<ClassName>')<{}>` as the base class",
      ],
    },
  }),
  plan({
    id: 'no-tag-on-data',
    docRow: 'lint-and-tooling-plan §3.1 #10',
    goal: 'data unions use kind; failures use name',
    severity: 'warn',
    needs: 'types',
    fix: 'none',
    engine: 'L2',
    letter: 'S',
    messages: {
      tagOnData: [
        'A `_tag` union is used for plain data, and errors here are told apart by `name`, not `_tag`',
        'use a `kind` field for data unions',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-ignored-outcome',
    goal: 'Settled outcomes are branched on kind (G6)',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'suggestion',
    letter: 'R',
    messages: {
      ignoredOutcome: [
        'The result of `run` or `settle` is dropped or never checked on `kind`, so a failure, an abort or a defect is lost',
        'check `kind`, pass the result to `unwrap` or another function, or in a test wrap it in `expectOk`',
      ],
      expectOk: [
        'A test drops the result of `run` or `settle`',
        'wrap the awaited call in `expectOk(...)`',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-signal-swallow',
    goal: 'Aborts are not swallowed (G3)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    renamedFrom: 'no-swallowed-abort',
    messages: {
      abortSwallowed: [
        'This catch or ignored result eats an abort, so a cancelled run carries on as if nothing happened',
        'Rethrow the abort, or move the recovery into `recover` or `orElse`',
      ],
      rethrowAbort: [
        'Rethrow the abort before the catch block handles the error',
        'Add a check of the run signal that rethrows the error as the first statement of the catch block',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-promise-all-in-op',
    goal: 'Concurrency inside ops uses typed combinators (G5)',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'suggestion',
    letter: 'R',
    renamedFrom: 'no-promise-all-of-ops',
    messages: {
      promiseCombinator: [
        '`Promise.all`, `allSettled`, `race` or `any` inside an op leaves losers running and loses typed failures',
        'Use `await use(all([...]))` (or `allSettled`, `race`, `any`)',
      ],
      useCombinator: [
        'Run the ops through the core combinator instead of the `Promise` one',
        'Replace the call with `use(<combinator>([...]))` of the matching core combinator',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-ambient-clock',
    goal: 'Time and randomness come from the op context (G2)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    messages: {
      ambientClock: [
        '`Date.now`, `new Date`, `setTimeout`, `setInterval` or `Math.random` inside an op cannot be controlled in tests',
        'Use `now()`, `await sleep(ms)` or `random()` from the op context',
      ],
      useNow: [
        'The op context has a clock that tests can control',
        'Use `now()` from the op context',
      ],
      useRandom: [
        'The op context has a random source that tests can seed',
        'Use `random()` from the op context',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'require-using',
    goal: 'Resources, leases and permits are released (G4)',
    severity: 'error',
    needs: 'syntax',
    fix: 'fix',
    letter: 'R',
    renamedFrom: 'no-undisposed-handle',
    status: 'built',
    messages: {
      requireUsing: [
        'A resource, lease or permit is bound with `const`, so it is never released',
        'Use `await using x = ...` (resource, lease) or `using x = ...` (permit)',
      ],
    },
  }),
  plan({
    id: 'no-suspicious-duration',
    goal: 'Durations are written in milliseconds (QG-14)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    messages: {
      suspiciousDuration: [
        'A number under 50 is passed as milliseconds, which is almost always seconds',
        'Write the value in ms, for example `30_000`',
      ],
      toMilliseconds: [
        'The number reads as seconds',
        'Replace it with the value in milliseconds, for example `30_000`',
      ],
      markMilliseconds: [
        'The number is meant in milliseconds',
        'Add the unit comment `/* ms */` right after the number',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-escaping-lease-value',
    goal: 'Lease values stay inside the lease block (G4)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    letter: 'R',
    messages: {
      escapingLeaseValue: [
        '`lease.value` is stored or returned past the lease block, so it may be disposed when used',
        'Keep every use inside the lease block',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-unannotated-factory',
    goal: 'Wire factories are typed so the chain infers (G2)',
    severity: 'error',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    messages: {
      unannotatedFactory: [
        'A `wire` factory reads its deps without a type annotation, so the compiler cannot infer the chain',
        'Add `satisfies Factories<AppDeps>` to the map',
      ],
      addSatisfies: [
        'The map has no type that anchors inference of its factories',
        'Add `satisfies Factories<AppDeps>` after the map',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-result-in-factory',
    goal: 'Factories return the dependency itself (G2)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    messages: {
      resultInFactory: [
        'A `wire` factory returns a `Result` (`ok(...)`, `err(...)` or a `{ kind }` object), which would be stored as the dependency itself',
        'Return the value, or raise a typed failure through the factory context `fail`',
      ],
      opInFactory: [
        'A `wire` factory returns an op, which would be stored as the dependency and never run',
        'Run it with `await use(op)` of the factory context and return its value',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-handle-in-op-body',
    goal: 'Handles are created once, not per run (G7)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    letter: 'R',
    messages: {
      handleInOpBody: [
        '`memo`, `batch`, `lazy`, `resourceMap` or `wire` is created inside an op, so every run builds a new cache',
        'Create it once in a `wire` factory or at module level',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-retry-if',
    docRow: 'lint-and-tooling-plan §3.1 #21',
    goal: 'Failures are retried through `retryOnError`, values through `retryIf` (QG-12, type-aware)',
    severity: 'error',
    needs: 'types',
    fix: 'fix',
    engine: 'L2',
    letter: 'R',
    messages: {
      retryIfTakesError: [
        '`retryIf` decides on the returned value, but the types show this predicate takes the error',
        'Rename the key to `retryOnError`',
      ],
      retryIfDoesNotFitRetryOnError: [
        '`retryIf` decides on the returned value, but the types show this predicate takes the error, and as written it does not fit `retryOnError`',
        'Move the predicate to `retryOnError`, widen its parameter to every error of the op and return a boolean or a promise of one',
      ],
      retryOnErrorAlreadySet: [
        '`retryIf` decides on the returned value, but the types show this predicate takes the error, and `retryOnError` is already set',
        'Move this check into `retryOnError` and remove `retryIf`',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-unfiltered-retry',
    docRow: 'lint-and-tooling-plan §3.1 #22',
    goal: 'Retries skip permanent failures (G1)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    letter: 'R',
    messages: {
      unfilteredRetry: [
        '`retry` without `retryOnError` retries permanent failures such as `NotFound`',
        'Add `retryOnError` with the names of the transient errors',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-unbounded-repeat',
    goal: 'Repeats are bounded (G3)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    letter: 'R',
    messages: {
      unboundedRepeat: [
        '`repeat` has no `times` and no `until`, so only the signal can end it',
        'Add a bound, or run it with a signal',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-unbounded-capacity',
    goal: 'Capacities are finite (G5)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    letter: 'S',
    messages: {
      unboundedCapacity: [
        '`Infinity` capacity on a channel, topic or semaphore hides a memory risk',
        'Write a number, or justify `Infinity` in a comment',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-use-in-stream-callback',
    goal: 'Stream callbacks return ops (G3)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'fix',
    letter: 'R',
    messages: {
      useInStreamCallback: [
        '`use(...)` inside a stream element callback ties the element to the body and loses the per-element signal',
        'return the op instead of calling `use`',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-throwing-parse',
    goal: 'Bad input is a typed failure (G1)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    messages: {
      throwingParse: [
        '`v.parse` throws, so bad input becomes a defect',
        'Use `await use(decode(schema)(input))` to get a typed `ParseError`',
      ],
      useDecode: [
        'A typed `ParseError` replaces the thrown library error',
        'Use `await use(decode(schema)(input))`',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-leaked-secret',
    goal: 'Secrets are revealed only at the boundary',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    messages: {
      leakedSecret: [
        '`reveal(x)` is used in a log, template string, `JSON.stringify`, span attribute or failure, which would print the secret',
        'call `reveal` only at the last step, at the boundary that needs the raw value',
      ],
      revealOutsideBoundary: [
        '`reveal(...)` is called in a file that is not listed in `allowRevealIn`',
        'move the call into one of the boundary modules',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-unlisted-secret',
    goal: 'Secret paths are listed in the config schema',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'S',
    messages: {
      unlistedSecret: [
        'The secret at `{{path}}` is wrapped in the schema but its path is not in `secrets`, so validator messages may echo it',
        'add the path to `config(..., { secrets })`',
      ],
      addSecretPath: [
        'The path `{{path}}` is missing from the `secrets` option',
        'add it to `secrets`',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-dynamic-span-name',
    goal: 'Span names have low cardinality (QG-02)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    letter: 'S',
    messages: {
      dynamicSpanName: [
        'A span name is built at run time, so cardinality explodes in the tracing backend',
        'use a literal name and put ids in `attributes`',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-unmapped-failure',
    goal: 'Every failure tag has a mapping entry (G1)',
    severity: 'error',
    needs: 'types',
    fix: 'none',
    engine: 'L2',
    letter: 'R',
    messages: {
      widenedFailures: [
        '`failures` was widened (`as any`, `Record<string, ...>`), which switches off the one-entry-per-tag check',
        'remove the cast and add the missing tag entry',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-leaky-failure-body',
    goal: 'HTTP failure bodies expose public fields only',
    severity: 'warn',
    needs: 'types',
    fix: 'none',
    engine: 'L2',
    letter: 'S',
    messages: {
      leakyFailureBody: [
        'A numeric status shorthand sends every field of `{{tag}}`, which has the sensitive field `{{field}}`',
        'write a mapper that picks the public fields',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-ambient-deps',
    goal: 'Ops declare every dependency they read (G2)',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    docRow: 'lint-and-tooling-plan §3.2 #32',
    messages: {
      ambientDep: [
        'An op reads `{{name}}`, a global or module-level singleton, instead of its deps, so the compiler cannot see the dependency',
        "add it to the app's `deps.ts` and to the op's declared deps and read it from `deps`",
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-orphan-promise',
    goal: 'Started promises have an owner (G3)',
    severity: 'error',
    needs: 'types',
    fix: 'none',
    engine: 'L2',
    letter: 'R',
    messages: {
      orphanPromise: [
        'A promise is started inside an op and not awaited, returned or given to a scope, so cancel cannot reach it (`void p` and `.catch(() => {})` do not count)',
        'Await it, or wrap it in an airlock op and give that op to `s.spawn(...)` so the scope waits for it',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'require-abandon-after',
    goal: 'Hard-deadline edges cannot hang (G3)',
    severity: 'error',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    messages: {
      missingAbandonAfter: [
        'A hard-deadline edge opens a scope without a bounded wait, so third-party code that ignores the signal can hang it',
        'Pass `{ abandonAfter: <ms> }` as the last argument, as the recipe does',
      ],
      addAbandonAfter: [
        'Bound the wait of this scope',
        'Add `abandonAfter` with the suggested milliseconds to the scope options',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-manual-release',
    goal: 'Scopes release handles (G4)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    messages: {
      manualRelease: [
        '`release()`, `dispose()` or `[Symbol.dispose]()` is called by hand on a lease, permit or resource, so cleanup may run twice or be skipped',
        'Declare it with `using` or `await using` and let the scope release it',
      ],
      removeManualRelease: [
        'The block that declares the binding already releases it',
        'Delete the manual call',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-floating-spawn',
    goal: 'Spawned children have an owner (G5)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    messages: {
      escapingScope: [
        '`s.spawn(...)` is used on a scope handle that outlives the scope body (stored, returned, used in a timer or callback), so the child has no owner to wait for it',
        'Spawn only inside the `scope` callback and keep `s` local',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-detached-work',
    goal: 'Work runs inside a structured scope (G5)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    messages: {
      detachedWork: [
        'Work is started outside the structured scope (`queueMicrotask`, `setTimeout` or `setImmediate` callbacks that call ops, `void run(...)`), so nobody waits for it or cancels it',
        'Use `s.spawn` inside a scope',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'loop-checks-signal',
    goal: 'Long loops can be cancelled (G5)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    messages: {
      loopIgnoresSignal: [
        'A loop in an op never awaits and never checks the signal, so a cancel cannot interrupt it',
        'Add `signal.throwIfAborted()` in the loop body, or `await yieldNow()` in a long CPU loop',
      ],
      throwIfAborted: [
        'Check the run signal at the start of each pass',
        'Add `<signal>.throwIfAborted();` as the first statement of the loop body',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-generic-error',
    docRow: 'lint-and-tooling-plan §3.2 #39',
    goal: 'A created error carries a name to recover by (G1, DL-122)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    letter: 'flag',
    messages: {
      genericError: [
        'A bare `new Error(...)` in app code has no name to recover by and no typed fields',
        "Declare a named class, `class X extends NamedError('X')<{ ... }> {}`, and `fail(new X(...))`; platform `TypeError` / `AggregateError` stay allowed, and tests are exempt",
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-comments',
    docRow: 'D1 DL-216 and DL-217',
    goal: 'Our own code carries no comments except workaround links, tool directives with a reason and DL-217 doc blocks on public exports (DL-216, DL-217)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    letter: 'flag',
    messages: {
      comment: [
        'This comment is not a workaround link or a tool directive, and our code carries no other comments',
        'Delete it and say the same in a name, a type or a test title; keep only a "// workaround: <https URL or #issue>" line for a known bug',
      ],
      workaroundTarget: [
        'This workaround comment is not exactly "workaround: <https URL or #issue>"',
        'Write "// workaround: <https URL or #issue>" and nothing else on the line',
      ],
      directiveReason: [
        'This tool directive gives no reason',
        'Add " -- <why the rule or the type error does not apply here>" after it, or remove the directive',
      ],
      docNotPublic: [
        'This doc comment is not on an exported declaration of the public entry',
        'Delete it; internal code, members and bodies carry no doc comments (DL-217)',
      ],
      docShape: [
        'This doc comment of a public export is not one summary sentence, optional @deprecated or @internal, and one @see link: {{problem}}',
        'Write one summary sentence and "@see <https link to the doc page>"; move examples and other prose to the doc page',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-catch-all-in-op',
    docRow: 'lint-and-tooling-plan §3.2 #40',
    goal: 'Defects stay defects (G6)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'suggestion',
    letter: 'R',
    messages: {
      catchAllToFailure: [
        'A bare `catch` turns every error, including defects, into a typed failure',
        'use `recover` and list the error names you handle; let defects pass through',
      ],
      narrowByName: [
        'This catch handles every error',
        'add a check on `name` and rethrow the rest',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-shared-op-state',
    goal: 'Ops are re-runnable (G7)',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    messages: {
      sharedOpState: [
        'An op writes to state that outlives one run, so a retry or a memo re-run sees half-finished data',
        'keep the state inside the op body, or put it in a handle created in a `wire` factory',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'name-your-ops',
    docRow: 'lint-and-tooling-plan §3.2 #42',
    goal: 'Ops have names in traces (QG-02)',
    severity: 'error',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    messages: {
      unnamedOp: [
        'An op is defined without a name, so its span, its stack frame and `liveOps` cannot say which op it is',
        "name it where it is defined, `op<Spec>('chargeCard')(async ({ use, fail, deps, signal }) => ...)`; use `traced('name', x)` only for an extra span",
      ],
      nameFromBinding: [
        'The constant that holds the op already has a good name',
        'use `{{name}}` as the name of the op',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-generator-ops',
    goal: 'Op bodies are plain async functions (QG-11)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    letter: 'R',
    status: 'built',
    messages: {
      generatorOp: [
        'An op body is a generator (`function*`, `yield*`), but op bodies are plain async functions',
        'Rewrite it as `async` with `await use(...)`',
      ],
      effectGen: [
        'An Effect generator (`Effect.gen`, `Effect.fn`) is still in the code, but op bodies are plain async functions',
        'Run `better-effect upgrade` (the `migrate-gen` rule converts it), or write an `async` op body with `await use(...)`',
      ],
    },
  }),
  plan({
    id: 'no-pipe-chains',
    goal: 'Ops are built with named steps (QG-11)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    status: 'built',
    messages: {
      pipeChain: [
        'A `pipe(...)` or `flow(...)` chain is used to build an op',
        'Write the steps as named `const`s and plain `await` calls',
      ],
    },
  }),
  plan({
    id: 'max-wrapper-depth',
    goal: 'Wrappers nest at most two deep (QG-11)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'suggestion',
    letter: 'R',
    messages: {
      wrapperTooDeep: [
        'Wrappers are nested {{depth}} deep, more than the limit of {{max}}',
        'name the inner step as a constant, then wrap that constant',
      ],
      extractInner: [
        'The inner wrappers can be a constant of their own',
        'move them into `const {{name}}` and wrap that constant',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'suggest-extract',
    docRow: 'lint-and-tooling-plan §3.2 #46',
    goal: 'Repeated policies are named (QG-11)',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'none',
    engine: 'L1+L3',
    letter: 'S',
    messages: {
      repeatedPolicy: [
        'The wrapper combination `{{combination}}` appears {{count}} times',
        'move it into a named policy in `policies.ts` and use that policy',
      ],
      repeatedRawCall: [
        'The library call `{{callee}}` appears {{count}} times outside an airlock',
        'create an airlock for the library: copy the recipe for that library from the agent guide into `airlocks/` (in a monorepo, into the workspace library of airlocks), and call that airlock',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-platform-duplicate',
    goal: 'Platform functions are used where they exist (QG-11, QG-14)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'fix',
    letter: 'R',
    messages: {
      platformDuplicate: [
        '`{{name}}` from `{{module}}` duplicates a function the platform already has',
        'use `{{platform}}`',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-unsafe-transient',
    renamedFrom: 'airlock-transient-safe',
    docRow: 'lint-and-tooling-plan §3.2 #48',
    goal: 'Transient lists contain only repeat-safe errors (G7)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    status: 'built',
    messages: {
      transientUnjustified: [
        'The `transient` list names an error class that does not carry the `transient` flag, or a deadlock or serialization error on an airlock that wraps one SQL statement, so a retry could repeat a side effect or one statement of a lost transaction',
        'list only classes declared with the `transient` flag; retry a deadlock by listing it on the airlock that wraps the whole transaction; or remove the entry',
      ],
      transientNotLiteral: [
        '`transient` is not a literal list, so the rule cannot check each error',
        'Write the errors out in an array literal of classes declared with the `transient` flag',
      ],
    },
  }),
  plan({
    id: 'no-raw-throwing-call',
    docRow: 'lint-and-tooling-plan §3.2 #49',
    goal: 'Third-party calls go through an airlock (G1)',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    status: 'built',
    messages: {
      rawThrowingCall: [
        'A third-party call inside an op does not go through an airlock, so its errors arrive untyped',
        "Wrap it with the library's airlock (copy the recipe from the agent guide when one exists), or create `airlocks/<lib>.ts`; for a one-off call use an inline `airlock({ classify })((signal) => call(signal))`",
      ],
    },
  }),
  plan({
    id: 'no-effect-import',
    goal: 'Migration is done when no Effect import remains (QG-03)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    letter: 'M',
    status: 'built',
    messages: {
      effectImport: [
        'This file still imports Effect (`effect`, `@effect/*`)',
        'Run the migration codemod, or rewrite it with the Effect to better-effect table in the agent guide',
      ],
    },
  }),
  plan({
    id: 'explicit-scope-exit',
    goal: 'Scope exits are explicit after migration (DV-05)',
    severity: 'error',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    docRow: 'REPLAN-tooling §3.3 (A4)',
    status: 'built',
    messages: {
      missingOnExit: [
        'A `scope(...)` call does not state how it ends its children, so that is a silent default',
        "Pass `scope(fn, { onExit: 'abort' })` (aborts children still running, then waits, like Effect) or `scope(fn, { onExit: 'join' })` (waits for them)",
      ],
      addOnExitAbort: [
        'This scope aborts the children still running when its body returns, then waits for them',
        "State `scope(fn, { onExit: 'abort' })`",
      ],
      addOnExitJoin: [
        'This scope waits for the children still running when its body returns',
        "State `scope(fn, { onExit: 'join' })`",
      ],
    },
  }),
  plan({
    id: 'no-instant-network-retry',
    goal: 'Retries wait before the next attempt (DL-33)',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    docRow: 'REPLAN-tooling §3.3 (A4)',
    status: 'built',
    messages: {
      instantNetworkRetry: [
        'A retry of a network call has no delay, so a failing service is hit again at once',
        'Add `delay: <milliseconds>` or a `policy` to the retry options',
      ],
    },
  }),
  plan({
    id: 'no-duration-string',
    goal: 'Durations are numbers of milliseconds (CK-05, MR-04)',
    severity: 'error',
    needs: 'syntax',
    letter: 'R',
    docRow: 'REPLAN-tooling §3.3 (CK-05)',
    fix: 'fix',
    status: 'built',
    messages: {
      durationString: [
        'A duration is written as a string such as `"5 seconds"`, but durations are plain milliseconds',
        'Write the number of milliseconds, for example `5_000`',
      ],
    },
  }),
  plan({
    id: 'no-effect-data-shape',
    goal: 'Plain data replaces Effect data shapes (CK-05, MR-04)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    letter: 'R',
    docRow: 'REPLAN-tooling §3.3 (CK-05)',
    status: 'built',
    messages: {
      effectDataShape: [
        "An object or comparison uses an Effect data shape (`_tag` of `'Some'`, `'None'`, `'Left'`, `'Right'`, `'Success'` or `'Failure'`), but better-effect uses plain data",
        'Use `T | undefined` for a missing value, a `Result` (`ok` / `err`) for success or failure, or `{ kind }` for your own variants',
      ],
    },
  }),
  plan({
    id: 'core-mcwa-only',
    goal: 'Core uses only the WinterTC Minimum Common Web API (C-03, DL-36)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    letter: 'I',
    docRow: 'lint-and-tooling-plan §3.2a #54',
    messages: {
      nonMcwaGlobal: [
        '`{{name}}` is a global that is not in the WinterTC Minimum Common Web API, so core would fail on runtimes that lack it',
        'use the listed web API, or move the code out of core',
      ],
      nonMcwaImport: [
        '`{{source}}` is a Node module, which core must not import',
        'use a web API, or move the code out of core',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-top-level-await',
    goal: 'Published packages have no top-level await (C-06, DL-37)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    letter: 'I',
    docRow: 'lint-and-tooling-plan §3.2a #55',
    messages: {
      topLevelAwait: [
        '`await` or `for await` runs at module top level in a package we publish, which breaks `require()` of our ESM on Node 22.12 and later',
        'move the work into a function that the caller awaits',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-runtime-sniffing',
    goal: 'Our library source detects platform features by presence, never by runtime name or version (PC-011)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    letter: 'I',
    docRow: 'G8-platform-conventions PC-011',
    messages: {
      runtimeSniffing: [
        '`{{name}}` reads the name or version of the runtime, so the code depends on which runtime runs it instead of on what the runtime can do',
        "check for the feature itself, for example `typeof Uint8Array.fromBase64 === 'function'`, or import the entry point that provides it",
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-magic-option-values',
    goal: 'Tunable numbers passed to our functions are named constants (CC-15, DL-122)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    letter: 'I',
    docRow: 'lint-and-tooling-plan §3.2 #65',
    messages: {
      magicOptionValue: [
        'The option `{{name}}` is set to an inline number, so nobody can find or tune it in one place',
        'move the number into a named constant next to the use, or into config when it differs per environment, and pass the constant; 0 and 1 may stay inline',
      ],
      magicTimeout: [
        'The deadline of `timeout` is an inline number, so nobody can find or tune it in one place',
        'move the number into a named constant next to the use, or into config when it differs per environment, and pass the constant; 0 and 1 may stay inline',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'kernel-boundary',
    goal: 'Raw primitives are used only in `@better-effect/kernel` (DL-191)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    letter: 'I',
    docRow: 'D1 DL-191',
    messages: {
      rawThrow: [
        'a `throw` is raw control flow that only `@better-effect/kernel` may use (DL-191 reason a)',
        'return the failure with `fail` in an op, call `unreachable()` for a bug, or move a public argument check behind `unwrap` in `src/airlocks/`',
      ],
      rawCatch: [
        'a `catch` clause is raw control flow that only `@better-effect/kernel` may use (DL-191 reason a)',
        'read the outcome with `settle`, recover with `recover` or `orElse`, or put the throwing third-party call behind an `airlock` in `src/airlocks/`',
      ],
      promiseCatch: [
        '`.{{name}}(handler)` installs a raw rejection handler, which only `@better-effect/kernel` may do (DL-191 reason e)',
        'remove the handler, pass the call that returns the promise to `airlock` in `src/airlocks/`, and map its error in the `classify` option',
      ],
      cancellationGraph: [
        '`{{name}}` builds the cancellation graph, which only `@better-effect/kernel` may do (DL-191 reason b)',
        'use `ctx.signal`, or bound the work with `timeout`',
      ],
      hostScheduler: [
        '`{{name}}` uses a host scheduler, which only `@better-effect/kernel` may do (DL-191 reason c)',
        'use `ctx.sleep`, `yieldNow` or `timeout`, so that the clock can be replaced in tests',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-weakmap-side-table',
    goal: 'Data a module attaches to objects lives under a `Symbol.for` property, not in a module-level side table (DL-226)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    letter: 'I',
    docRow: 'D1 DL-226',
    messages: {
      sideTable: [
        'a module-level `new {{name}}` is a side table: it is module state, and a second copy of the package or another realm does not share it (DL-226)',
        "put the data in a non-enumerable, non-writable property keyed by `Symbol.for('@better-effect/<pkg>/<name>')`, copying a frozen object first",
      ],
      disableWithoutDecision: [
        'this directive turns `no-weakmap-side-table` off without an owner decision id',
        'add after `--` the `DL-<n>` decision that needs the value to stay invisible, or use a `Symbol.for` property',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'airlock-at-edges',
    goal: '`airlock` is called only in a border folder (`airlocks/**`) or the kernel (DL-196)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    letter: 'I',
    docRow: 'D1 DL-196',
    messages: {
      airlockOutsideEdge: [
        '`airlock(...)` is called outside the border folders (`{{borders}}`), so throwing third-party code is turned into typed failures in the wrong place',
        'move the call into a file under `{{borders}}`, export the op from there and import it where it is used',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'race-semantics',
    goal: 'Every `race` is confirmed as first-to-settle (⚑ LB-01, DV-11)',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'M',
    docRow: 'lint-and-tooling-plan §3.2b P2',
    messages: {
      raceSemantics: [
        '`race` here means the first to settle; in code that came from Effect it meant the first to succeed',
        'Use `any` for the first success; keep `race` only where the first to settle is meant',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'unwrap-at-edges',
    goal: '`unwrap` is for edges, never inside an op (⚑ LB-02, DL-62); with `anywhere`, only a border folder or the kernel calls it (DL-196)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'suggestion',
    letter: 'R',
    docRow: 'lint-and-tooling-plan §3.2c #57',
    messages: {
      unwrapInOp: [
        '`unwrap(...)` is called inside an op body; it throws the failure, and a throw inside an op is a defect, so the typed failure is lost',
        'write `await use(sub)` inside an op; keep `unwrap(await run(op, deps, { signal }))` for edges: a route handler, a fetch function, a script main function, a test',
      ],
      unwrapOutsideEdge: [
        '`unwrap(...)` is called outside the border folders (`{{borders}}`), so a typed failure becomes a throw away from the border',
        'return the result to the caller, or move the call into a file under `{{borders}}` and export that function from there',
      ],
      useUse: [
        'This `unwrap` wraps `await run(...)` inside an op',
        'write `await use(sub)` instead',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-renamed-api',
    goal: 'A public name that core has renamed is rewritten to its new name (DL-123)',
    severity: 'error',
    needs: 'syntax',
    fix: 'fix',
    letter: 'R',
    messages: {
      renamedApi: ['`{{from}}` is the old name of `{{to}}`', 'Write `{{to}}`'],
    },
    status: 'built',
  }),
  plan({
    id: 'no-underscore-tag',
    goal: 'The `name` field, not `_tag`, tells errors apart (⚑ LB-02, DL-58)',
    severity: 'error',
    needs: 'syntax',
    fix: 'fix',
    letter: 'R',
    docRow: 'lint-and-tooling-plan §3.2c #58',
    messages: {
      underscoreTag: [
        'A `_tag` field is declared on an error class or read from an error, but errors here are told apart by the platform `name` field',
        "declare the class with `class NotFound extends NamedError('NotFound')<{ id: string }> {}`, compare `e.name === 'NotFound'`, and key `recover` by `name`",
      ],
      useName: ['This reads `_tag`', 'read `name` instead'],
    },
    status: 'built',
  }),
  plan({
    id: 'no-unused-deps',
    goal: 'An op declares only the deps its body reads (G2, G8 EA-07)',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'suggestion',
    letter: 'R',
    docRow: 'lint-and-tooling-plan §3.2c #59',
    messages: {
      unusedDep: [
        'The spec of this op declares a dep that its body never reads, so every caller has to provide something the op does not use',
        'remove the dep from the spec, or read it from `deps`',
      ],
    },
    status: 'built',
  }),
  plan({
    id: 'no-conflicting-dep-names',
    renamedFrom: 'consistent-dep-names',
    goal: 'One dependency has one name in every op (DL-47, whole-program, L3 pass reserved T-993)',
    severity: 'error',
    needs: 'types',
    fix: 'none',
    engine: 'L1+L3',
    letter: 'R',
    docRow: 'D1 DL-47',
    messages: {
      inconsistentDepName: [
        'The same dependency is read under different names in different ops, so a reader cannot tell it is one thing',
        'Use one name for the dependency in every op',
      ],
    },
  }),
  plan({
    id: 'no-floating-promises',
    goal: 'Borrowed: promises are awaited or handled',
    severity: 'error',
    needs: 'types',
    fix: 'none',
    engine: 'L2',
    letter: 'R',
    kind: 'borrowed',
    status: 'built',
    docRow: 'lint-and-tooling-plan §4.1',
    what: 'A promise is created and neither awaited nor handled',
    how: 'Await it, return it, or hand it to a scope',
  }),
  plan({
    id: 'no-misused-promises',
    goal: 'Borrowed: promises are not used where a value is expected',
    severity: 'error',
    needs: 'types',
    fix: 'none',
    engine: 'L2',
    letter: 'R',
    kind: 'borrowed',
    status: 'built',
    docRow: 'lint-and-tooling-plan §4.1',
    what: 'A promise is passed where a plain value or a synchronous callback is expected',
    how: 'Await the promise first, or pass a synchronous callback',
  }),
  plan({
    id: 'no-namespace',
    goal: 'Borrowed: namespaces are not erasable syntax',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    letter: 'R',
    kind: 'borrowed',
    status: 'built',
    docRow: 'lint-and-tooling-plan §4.1',
    what: 'A namespace is declared, but only erasable syntax is allowed',
    how: 'Replace it with a module or a plain object',
  }),
  plan({
    id: 'consistent-type-imports',
    goal: 'Borrowed: a type-only name comes from import type (DL-166)',
    severity: 'error',
    needs: 'syntax',
    fix: 'fix',
    letter: 'R',
    kind: 'borrowed',
    status: 'built',
    docRow: 'lint-and-tooling-plan §4.1',
    what: 'A name used only as a type is imported as a value, so the import is not erased',
    how: 'Write a top-level `import type { Name }` statement; with ESLint, register the typescript-eslint plugin for `.ts` files',
  }),
  plan({
    id: 'no-empty',
    goal: 'Borrowed: errors are handled, not dropped (G6)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    letter: 'R',
    kind: 'borrowed',
    status: 'built',
    docRow: 'lint-and-tooling-plan §4.1',
    renamedFrom: 'no-empty-catch',
    what: 'A block is empty; an empty `catch` swallows the error and the outcome is lost',
    how: 'Handle the error (convert it with `recover`, keyed by error `name`), or rethrow it; a comment inside the block counts as handled',
  }),
  plan({
    id: 'no-eval',
    goal: 'Borrowed: no string is run as code (QG-02)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    letter: 'RS',
    kind: 'borrowed',
    status: 'built',
    docRow: 'lint-and-tooling-plan §4.2',
    what: '`eval` runs a string as code, which the type checker, the debugger and type stripping cannot see',
    how: 'Pass a function instead of a code string; read data with `JSON.parse` or a schema',
  }),
  plan({
    id: 'no-new-func',
    goal: 'Borrowed: no string is run as code (QG-02)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    letter: 'RS',
    kind: 'borrowed',
    status: 'built',
    docRow: 'lint-and-tooling-plan §4.2',
    what: '`new Function` builds a function from a string of code, which the type checker cannot see',
    how: 'Write the function in the source and pass it; pick one from a map when the choice is dynamic',
  }),
];

// ---- T-1505 migrate-schema rows (kept as one separate block; merge after T-1504 and #215) ----
const SEE_RULE = 'see `#rule-migrate-schema`';
const SCHEMA_MIGRATE_ROWS: readonly CatalogueRow[] = [
  migrate(
    'migrate-schema',
    'Effect Schema values, decoding and issue reads become zod/mini and @better-effect/schema',
    'fix',
    {
      autoStruct: [
        'An Effect struct schema has a direct counterpart',
        `Write \`z.object({ ... })\` from \`zod/mini\`; ${SEE_RULE}`,
      ],
      autoString: [
        'An Effect string schema has a direct counterpart',
        `Write \`z.string()\`; ${SEE_RULE}`,
      ],
      autoOptionalKey: [
        'An optional key is an optional schema in the shape',
        `Write \`z.optional(schema)\`; ${SEE_RULE}`,
      ],
      autoAnnotate: [
        'A custom message is the `error` parameter of the schema',
        `Write \`z.string({ error: 'message' })\`, or \`z.object(shape, { error: 'message' })\`; ${SEE_RULE}`,
      ],
      autoMissingKey: [
        'A message for a missing key is an `error` callback that looks at the input',
        `Write \`z.string({ error: (issue) => (issue.input === undefined ? 'missing key message' : 'type message') })\`, or \`z.string({ error: 'text' })\` when both messages are the same; ${SEE_RULE}`,
      ],
      fallbackAnnotate: [
        'This annotation has no counterpart',
        `Keep the text in a comment, or write the schema by hand; ${SEE_RULE}`,
      ],
      autoNonEmpty: [
        'A non-empty check is a minimum length of one',
        `Write \`z.minLength(1, { error: 'message' })\`; ${SEE_RULE}`,
      ],
      autoFilter: [
        'A filter that returns `true` or a message is a refinement',
        `Write \`z.refine<T>(test, { error: 'message' })\`; ${SEE_RULE}`,
      ],
      autoFilterCheck: [
        'A filter that returns `true` or a message, written as a block or with a computed message, is a custom check',
        `Write \`z.check<T>((ctx) => { ... ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true }) })\`, with the function kept as it is; ${SEE_RULE}`,
      ],
      fallbackFilter: [
        'This filter builds its message at run time',
        `Write a \`z.check\` that pushes the issue by hand; ${SEE_RULE}`,
      ],
      autoFilterThrows: [
        'A filter that returns `true` or a message is a refinement; this one can throw, and a throw now ends the decode as a defect, not an issue',
        `Write \`z.refine<T>(test, { error: 'message' })\`; a value the check rejects is an issue, and an exception it throws still propagates as a defect; ${SEE_RULE}`,
      ],
      autoFilterCheckThrows: [
        'A filter that returns `true` or a message, written as a block or with a computed message, is a custom check; this one can throw, and a throw now ends the decode as a defect, not an issue',
        `Write \`z.check<T>((ctx) => { ... ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true }) })\`, with the function kept as it is; an exception it throws still propagates as a defect; ${SEE_RULE}`,
      ],
      fallbackFilterThrows: [
        'This filter builds its message at run time and can throw; a throw now ends the decode as a defect, not an issue',
        `Write a \`z.check\` that pushes an issue for each value the function rejects; an exception it throws still propagates as a defect; ${SEE_RULE}`,
      ],
      autoSchemaType: [
        'The decoded and encoded types come from the zod types',
        `Write \`z.infer<typeof S>\` and \`z.input<typeof S>\`; ${SEE_RULE}`,
      ],
      autoDecode: [
        'Decoding unknown input is an op that fails with `ParseError`',
        `Write \`decode(schema)(input)\` from \`@better-effect/schema\`; ${SEE_RULE}`,
      ],
      fallbackDecodeSync: [
        'A parse that throws has no counterpart',
        `Write \`decode(schema)(input)\` inside an op, then handle \`ParseError\`; ${SEE_RULE}`,
      ],
      autoSchemaError: [
        'The schema error is `ParseError`',
        `Write \`ParseError\` from \`@better-effect/schema\`; ${SEE_RULE}`,
      ],
      autoErrorIssues: [
        'The parse error carries a flat list `issues`',
        `Read \`error.issues\`; ${SEE_RULE}`,
      ],
      autoIssueFormatter: [
        'The standard-schema formatter is not needed, the issues are already flat',
        `Delete the formatter; ${SEE_RULE}`,
      ],
      autoIssueRead: [
        'The first issue message is read from `issues` directly',
        `Write \`error.issues[0]?.message\`; ${SEE_RULE}`,
      ],
      autoIssueFormat: [
        'Formatting the whole issue list can expose the rejected input',
        `Write \`formatIssues(error.issues, { includeInput: true })\` and check that the input is not secret; ${SEE_RULE}`,
      ],
      fallbackIssueFormatter: [
        'This formatter is used as a value',
        `Call \`formatIssues(issues)\` by hand; ${SEE_RULE}`,
      ],
      fallbackTransform: [
        'A transformation, class, brand or tagged struct has no automatic rewrite',
        `Write a \`z.codec\` or keep a stub, and read the report entry; ${SEE_RULE}`,
      ],
    },
  ),
];
// ---- end of the T-1505 block ----

/** All rows in catalogue order: migrate rows first, then enforcers and borrowed rules. */
export const ALL_ROWS: readonly CatalogueRow[] = [
  ...MIGRATE_ROWS,
  ...SCHEMA_MIGRATE_ROWS,
  ...ENFORCE_ROWS,
];
