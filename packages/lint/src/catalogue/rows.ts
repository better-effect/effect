import type {
  CatalogueMessage,
  CatalogueRow,
  PresetName,
  RuleEngine,
  RuleFix,
  RuleNeeds,
} from '../catalogue.ts';

type Pair = readonly [what: string, fix: string];
type Letter = 'R' | 'S' | 'M' | 'none';

const PRESETS_OF: Readonly<Record<Letter, readonly PresetName[]>> = {
  R: ['recommended', 'strict', 'migrate-from-effect'],
  S: ['strict', 'migrate-from-effect'],
  M: ['migrate-from-effect'],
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
    input.needs === 'types' ? [...PRESETS_OF[input.letter], 'typed'] : PRESETS_OF[input.letter];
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

interface PlanInput {
  readonly id: string;
  readonly goal: string;
  readonly severity: 'error' | 'warn';
  readonly needs: RuleNeeds;
  readonly fix: RuleFix;
  readonly engine?: RuleEngine;
  readonly letter: Letter;
  readonly what: string;
  readonly how: string;
  readonly status?: 'built' | 'backlog';
  readonly renamedFrom?: string;
  readonly kind?: CatalogueRow['kind'];
  readonly docRow?: string;
  readonly messages?: Readonly<Record<string, Pair>>;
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
    messages: input.messages ?? { found: [input.what, input.how] },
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
      'Use `run(op, deps)` and an explicit kind check that rethrows the original error; see `#running`',
    ],
    autoRunExit: [
      'The exit value of Effect is a cause tree, while `run` returns a flat Outcome',
      'Use `run` and check `kind`; see `#running`',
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
      '`expectFailure` needs the failure tag and none could be found',
      "Write `expectFailure(await run(op, {}), 'Tag')` yourself",
    ],
    fallbackRunSync: [
      'An op is async and cannot be run synchronously',
      'Make the caller async and `await run(...)`, or make the operand a plain function; see `#running`',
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
      'Wrap the call once in an inline `airlock({ classify })` that names the failure; see `#promise-interop`',
    ],
    autoCallback: [
      'Effect.callback is replaced by a Promise executor inside an airlock',
      'Call `resolve` or `reject` and classify tagged failures; see `#promise-interop`',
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
      'Use `memo(factory, { key, ttl, capacity })`; the TTL reads a Result (`result.ok`), not an Exit; see `#cache-memo`',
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
      'Write `ttl: (result, key) => ms` by hand using `result.ok`, `result.value` or `result.error`; see `#cache-memo`',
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
      autoManagedRuntime: [
        'A managed runtime is a `wire` handle, built lazily on first use',
        'Use `wire(factories)` and `run(op, deps)` with the kind check; see `#services-wire`',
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
        'Switch on `kind` instead; see `#error-handling`',
      ],
      fallbackCause: [
        'This handler reads the cause structure, which is flat here',
        'Check `kind`, `error` and `suppressed` of the Outcome yourself; see `#compensation-settle`',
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
      'Write `op<Spec>()(async ({ use, fail }) => { ... })` with `await use(...)`; see `#combinators`',
    ],
    autoOp: [
      'A standalone value, failure or defect is an op',
      'Write `op()(async ({ fail }) => fail(e))` or `op()(async () => { throw e; })`; see `#combinators`',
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
    'Tagged error and data classes become Tagged(tag) and plain classes',
    'fix',
    {
      autoTaggedError: [
        "This failure class extends Effect's tagged error",
        "Write `class X extends Tagged('X')<Fields> {}` from `@better-effect/core`; see `#tagged-errors`",
      ],
      autoDataError: [
        "This class extends Effect's untagged error",
        "Write `class X extends Tagged('X')<Fields> {}` with the class name as tag; see `#tagged-errors`",
      ],
      autoTaggedClass: [
        'A tagged data class has no counterpart',
        "Write a plain class with `readonly _tag = 'T' as const` and readonly fields set in the constructor; see `#tagged-errors`",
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
        "Name the class, then write `Tagged('Name')`; see `#tagged-errors`",
      ],
      fallbackDataFields: [
        'The fields of this data class are not an object type literal',
        'Write the fields as readonly properties and a constructor by hand; see `#tagged-errors`',
      ],
      fallbackSchemaError: [
        'A schema-backed error has no automatic rewrite',
        'Write a `Tagged` class plus a plain decoder; see `#tagged-errors`',
      ],
    },
  ),
  migrate('migrate-gen', 'Effect generators become async op bodies and plain functions', 'fix', {
    autoGen: [
      'A generator is an Effect-style op body',
      'Write `op<Spec>()(async ({ use }) => ...)` with `await use(...)`, a named `Effect.fn` keeps its name as the function name; see `#generators`',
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
      'An inner generator is not converted yet',
      'Keep this call as it is, because the inner one is rewritten first, then run this rule again',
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
        'Put a resource with a no-op acquire in its place: `await using f = await use(resource(op()(async () => undefined), release))`; see `#resources`',
      ],
      autoScoped: [
        'A scope is the body of an op',
        'Drop `Effect.scoped`, because `await using` releases at the end of the body; see `#resources`',
      ],
      fallbackReleaseExit: [
        '`release` receives only the value, never the exit',
        'Handle the exit inside the using code with `try` and `catch`, and release by value; see `#resources`',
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
    what: 'An exported function has no declared return type',
    how: 'Declare the return type of this exported function',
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
    what: 'The result of `use`, `fail`, `settle` or `run` is dropped, or an op is built and never run, so its failure is lost',
    how: 'Put `await` (or `return`) in front of it',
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
    what: 'This call can be cancelled but the run signal is not passed, so cancelling will not stop it',
    how: 'Add `{ signal }` to the call options (options go last)',
    messages: {
      missingSignal: [
        'This call can be cancelled but the run signal is not passed, so cancelling will not stop it',
        'Add `{ signal }` to the call options (options go last)',
      ],
      addSignal: ['The run signal is not passed', 'Pass the run signal in the call options'],
    },
  }),
  plan({
    id: 'no-nonexhaustive-tag-switch',
    goal: 'New failures never fall through a tag switch (G1)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'fix',
    letter: 'R',
    what: 'A `switch` on `_tag` or `kind` has no exhaustive default, so a new failure falls through silently',
    how: 'Add `default: return x satisfies never;`',
  }),
  plan({
    id: 'unique-tag',
    goal: 'Failure tags identify one class (G1)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1+L3',
    letter: 'R',
    what: 'Two failure classes use the same tag string, so they merge in `recover` and on the wire',
    how: 'Rename one class, because the tag equals the class name',
  }),
  plan({
    id: 'no-fail-without-return',
    goal: 'A failure ends the op body (G1)',
    severity: 'error',
    needs: 'syntax',
    fix: 'fix',
    letter: 'R',
    status: 'built',
    what: '`fail(...)` is not returned, so the code below it still runs and the op may end ok',
    how: 'Write `return fail(...)`',
    messages: {
      failNotReturned: [
        '`fail(...)` is not returned, so the code below it still runs and the op may end ok',
        'Write `return fail(...)`',
      ],
    },
  }),
  plan({
    id: 'no-throw-failure',
    goal: 'Tagged failures are returned, not thrown (G1)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'suggestion',
    letter: 'R',
    renamedFrom: 'no-throw-in-op',
    status: 'built',
    what: 'A tagged failure is thrown, so it becomes a defect and `recover` and `retryOnError` never see it',
    how: 'Return it with `return fail(new X(...))`',
    messages: {
      throwFailure: [
        'A tagged failure is thrown, so it becomes a defect and `recover` and `retryOnError` never see it',
        'Return it with `return fail(new X(...))`',
      ],
      returnFail: [
        'The failure is thrown, not returned',
        'Return the failure with `return fail(...)`',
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
    what: '`run(...)` inside an op starts a fresh call that loses the signal, clock and deps',
    how: 'Call the sub-op with `await use(sub)`',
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
    goal: 'Failures are compared by tag (G1)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'fix',
    letter: 'R',
    what: '`instanceof` on a tagged failure breaks when the failure crossed a process or a second package copy',
    how: "Compare `e._tag === 'Name'`",
  }),
  plan({
    id: 'no-tag-class-mismatch',
    goal: 'A failure class and its tag agree (G1, QG-02)',
    severity: 'error',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    renamedFrom: 'error-extends-tagged',
    status: 'built',
    what: 'The class name and its tag string differ, so logs and `_tag` disagree',
    how: 'Make the tag equal the class name',
    messages: {
      tagMismatch: [
        'The tag of this failure class differs from the class name',
        'Make the tag equal the class name',
      ],
      extendsError: [
        'A failure class extends an error class directly',
        'Use `Tagged(tag)` as the base class instead of the error class',
      ],
      notTagged: ['This class still extends an Effect tagged error', 'Rewrite it to `Tagged(tag)`'],
      renameTag: ['The tag differs from the class name', 'Replace the tag with the class name'],
      extendTagged: [
        'The class does not extend `Tagged`',
        "Use `Tagged('<ClassName>')<{}>` as the base class",
      ],
    },
  }),
  plan({
    id: 'no-tag-on-data',
    goal: '_tag is reserved for failures',
    severity: 'warn',
    needs: 'types',
    fix: 'none',
    engine: 'L2',
    letter: 'S',
    what: 'A `_tag` union is used for plain data, but `_tag` is for failures',
    how: 'Use a `kind` field for data unions',
  }),
  plan({
    id: 'no-ignored-outcome',
    goal: 'Settled outcomes are branched on kind (G6)',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'suggestion',
    letter: 'R',
    what: 'A settled outcome is unused or never branched on `kind`, so abort and defect are dropped',
    how: 'Handle every `kind`, or pass the outcome on',
  }),
  plan({
    id: 'no-signal-swallow',
    goal: 'Aborts are not swallowed (G3)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    renamedFrom: 'no-swallowed-abort',
    what: 'This catch or ignored result eats an abort, so a cancelled run carries on as if nothing happened',
    how: 'Rethrow the abort, or move the recovery into `recover` or `orElse`',
  }),
  plan({
    id: 'no-promise-all-in-op',
    goal: 'Concurrency inside ops uses typed combinators (G5)',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'suggestion',
    letter: 'R',
    renamedFrom: 'no-promise-all-of-ops',
    what: '`Promise.all`, `allSettled`, `race` or `any` inside an op leaves losers running and loses typed failures',
    how: 'Use `await use(all([...]))` (or `allSettled`, `race`, `any`)',
  }),
  plan({
    id: 'no-ambient-clock',
    goal: 'Time and randomness come from the op context (G2)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    what: '`Date.now`, `new Date`, `setTimeout`, `setInterval` or `Math.random` inside an op cannot be controlled in tests',
    how: 'Use `now()`, `await sleep(ms)` or `random()` from the op context',
  }),
  plan({
    id: 'require-using',
    goal: 'Resources, leases and permits are released (G4)',
    severity: 'error',
    needs: 'syntax',
    fix: 'fix',
    letter: 'R',
    renamedFrom: 'no-undisposed-handle',
    what: 'A resource, lease or permit is bound with `const`, so it is never released',
    how: 'Use `await using x = ...` (resource, lease) or `using x = ...` (permit)',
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
    what: 'A number under 50 is passed as milliseconds, which is almost always seconds',
    how: 'Write the value in ms, for example `30_000`',
  }),
  plan({
    id: 'no-escaping-lease-value',
    goal: 'Lease values stay inside the lease block (G4)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    letter: 'R',
    what: '`lease.value` is stored or returned past the lease block, so it may be disposed when used',
    how: 'Keep every use inside the lease block',
  }),
  plan({
    id: 'no-unannotated-factory',
    goal: 'Wire factories are typed so the chain infers (G2)',
    severity: 'error',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    what: 'A `wire` factory reads its deps without a type annotation, so the compiler cannot infer the chain',
    how: 'Add `satisfies Factories<AppDeps>` to the map',
  }),
  plan({
    id: 'no-result-in-factory',
    goal: 'Factories return the dependency itself (G2)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    what: 'A `wire` factory returns a `Result` or an op, which would be stored as the dependency',
    how: 'Throw for a failed build (a startup defect)',
  }),
  plan({
    id: 'no-handle-in-op-body',
    goal: 'Handles are created once, not per run (G7)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    letter: 'R',
    what: '`memo`, `batch`, `lazy`, `keyed` or `wire` is created inside an op, so every run builds a new cache',
    how: 'Create it once in a `wire` factory or at module level',
  }),
  plan({
    id: 'no-retry-if',
    goal: 'The retry option has one name (QG-12)',
    severity: 'error',
    needs: 'syntax',
    fix: 'fix',
    letter: 'R',
    what: '`retryIf` is the name from other libraries, but here the option is `retryOnError`',
    how: 'Rename the key',
  }),
  plan({
    id: 'no-unfiltered-retry',
    goal: 'Retries skip permanent failures (G1)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    letter: 'R',
    what: '`retry` without `retryOnError` retries permanent failures such as `NotFound`',
    how: 'Add `retryOnError` with the transient tags',
  }),
  plan({
    id: 'no-unbounded-repeat',
    goal: 'Repeats are bounded (G3)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    letter: 'R',
    what: '`repeat` has no `times` and no `until`, so only the signal can end it',
    how: 'Add a bound, or run it with a signal',
  }),
  plan({
    id: 'no-unbounded-capacity',
    goal: 'Capacities are finite (G5)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    letter: 'S',
    what: '`Infinity` capacity on a channel, topic or semaphore hides a memory risk',
    how: 'Write a number, or justify `Infinity` in a comment',
  }),
  plan({
    id: 'no-use-in-stream-callback',
    goal: 'Stream callbacks return ops (G3)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'fix',
    letter: 'R',
    what: '`use(...)` inside a stream element callback ties the element to the body and loses the per-element signal',
    how: 'Return the op instead of calling `use`',
  }),
  plan({
    id: 'no-throwing-parse',
    goal: 'Bad input is a typed failure (G1)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    what: '`v.parse` throws, so bad input becomes a defect',
    how: 'Use `await use(decode(schema)(input))` to get a typed `ParseError`',
  }),
  plan({
    id: 'no-leaked-secret',
    goal: 'Secrets are revealed only at the boundary',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    what: '`reveal(x)` is used in a log, template string, `JSON.stringify`, span attribute or failure, which would print the secret',
    how: 'Call `reveal` only at the last step, at the boundary that needs the raw value',
  }),
  plan({
    id: 'no-unlisted-secret',
    goal: 'Secret paths are listed in the config schema',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'S',
    what: 'A secret is wrapped in the schema but its path is not in `secrets`, so validator messages may echo it',
    how: 'Add the path to `config(..., { secrets })`',
  }),
  plan({
    id: 'no-dynamic-span-name',
    goal: 'Span names have low cardinality (QG-02)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    letter: 'S',
    what: 'A span name is built at run time, so cardinality explodes in the tracing backend',
    how: 'Use a literal name and put ids in `attributes`',
  }),
  plan({
    id: 'no-unmapped-failure',
    goal: 'Every failure tag has a mapping entry (G1)',
    severity: 'error',
    needs: 'types',
    fix: 'none',
    engine: 'L2',
    letter: 'R',
    what: '`failures` was widened (`as any`, `Record<string, ...>`), which switches off the one-entry-per-tag check',
    how: 'Remove the cast and add the missing tag entry',
  }),
  plan({
    id: 'no-leaky-failure-body',
    goal: 'HTTP failure bodies expose public fields only',
    severity: 'warn',
    needs: 'types',
    fix: 'none',
    engine: 'L2',
    letter: 'S',
    what: 'A numeric status shorthand sends every field of a failure that has a sensitive field (`cause`, `stack`, `sql`, `token`)',
    how: 'Write a mapper that picks the public fields',
  }),
  plan({
    id: 'no-ambient-deps',
    goal: 'Ops declare every dependency they read (G2)',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    what: 'An op reads a global or module-level singleton instead of its `deps`, so the compiler cannot see the dependency',
    how: "Add it to the op's declared deps and read it from `deps`",
  }),
  plan({
    id: 'no-orphan-promise',
    goal: 'Started promises have an owner (G3)',
    severity: 'error',
    needs: 'types',
    fix: 'none',
    engine: 'L2',
    letter: 'R',
    what: 'A promise is started inside an op and not awaited, returned or given to a scope, so cancel cannot reach it',
    how: 'Await it, or spawn it with `s.spawn(...)` so the scope waits for it',
  }),
  plan({
    id: 'require-abandon-after',
    goal: 'Hard-deadline edges cannot hang (G3)',
    severity: 'error',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    what: 'A hard-deadline edge opens a scope without a bounded wait, so third-party code that ignores the signal can hang it',
    how: 'Pass `{ abandonAfter: <ms> }` as the last argument',
  }),
  plan({
    id: 'no-manual-release',
    goal: 'Scopes release handles (G4)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    what: '`release()`, `dispose()` or `[Symbol.dispose]()` is called by hand on a lease, permit or resource, so cleanup may run twice or be skipped',
    how: 'Declare it with `using` or `await using` and let the scope release it',
  }),
  plan({
    id: 'no-floating-spawn',
    goal: 'Spawned children have an owner (G5)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    what: '`s.spawn(...)` is used on a scope handle that outlives the scope body, so the child has no owner to wait for it',
    how: 'Spawn only inside the `scope` callback and keep `s` local',
  }),
  plan({
    id: 'no-detached-work',
    goal: 'Work runs inside a structured scope (G5)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    what: 'Work is started outside the structured scope (`queueMicrotask`, timer callbacks that call ops, `void run(...)`), so nobody waits for it or cancels it',
    how: 'Use `s.spawn` inside a scope',
  }),
  plan({
    id: 'loop-checks-signal',
    goal: 'Long loops can be cancelled (G5)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    what: 'A loop in an op never awaits and never checks the signal, so a cancel cannot interrupt it',
    how: 'Add `signal.throwIfAborted()` in the loop body, or `await yieldNow()` in a long CPU loop',
  }),
  plan({
    id: 'no-empty-catch',
    goal: 'Errors are handled, not dropped (G6)',
    severity: 'error',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    what: 'A `catch` block is empty or swallows the error, so the outcome is lost',
    how: 'Handle the error (convert it with `recover` by tag), or rethrow it',
  }),
  plan({
    id: 'no-catch-all-in-op',
    goal: 'Defects stay defects (G6)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'suggestion',
    letter: 'R',
    what: 'A bare `catch` turns every error, including defects, into a typed failure',
    how: 'Use `recover` and list the tags you handle, and let defects pass through',
  }),
  plan({
    id: 'no-shared-op-state',
    goal: 'Ops are re-runnable (G7)',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    what: 'An op writes to module-level or closure-captured mutable state, so a retry or memo re-run sees half-finished state',
    how: 'Keep state inside the op body, or put it in a handle created in a `wire` factory',
  }),
  plan({
    id: 'name-your-ops',
    goal: 'Ops have names in traces (QG-02)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    letter: 'R',
    what: 'An op is an anonymous function, so traces and stack frames show no name',
    how: "Pass a name (`op('chargeCard', ...)`) or use a named function",
  }),
  plan({
    id: 'no-generator-ops',
    goal: 'Op bodies are plain async functions (QG-11)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    letter: 'R',
    status: 'built',
    what: 'An op body is a generator (`function*`, `yield*`), but op bodies are plain async functions',
    how: 'Rewrite it as `async` with `await use(...)`',
    messages: {
      generatorOp: [
        'An op body is a generator (`function*`, `yield*`), but op bodies are plain async functions',
        'Rewrite it as `async` with `await use(...)`',
      ],
      effectGen: [
        'An Effect generator (`Effect.gen`, `Effect.fn`) is still in the code, but op bodies are plain async functions',
        'Run `be upgrade` (the `migrate-gen` rule converts it), or write an `async` op body with `await use(...)`',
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
    what: 'A `pipe(...)` or `flow(...)` chain is used to build an op',
    how: 'Write the steps as named `const`s and plain `await` calls',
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
    what: 'Wrappers are nested deeper than 2, for example `retry(timeout(cached(op)))`',
    how: 'Name the inner step as a constant, then wrap that constant',
  }),
  plan({
    id: 'suggest-extract',
    goal: 'Repeated policies are named (QG-11)',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'none',
    engine: 'L1+L3',
    letter: 'S',
    what: 'The same wrapper or policy combination, or the same raw library call, appears several times',
    how: 'Move the combination into a named policy in `policies.ts`, or create an airlock for the library',
  }),
  plan({
    id: 'no-platform-duplicate',
    goal: 'Platform functions are used where they exist (QG-11, QG-14)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'fix',
    letter: 'R',
    what: 'Our helper or a hand-written version is used where the platform has one (`structuredClone`, `AbortSignal.timeout`, `AbortSignal.any`)',
    how: 'Use the platform function',
  }),
  plan({
    id: 'airlock-transient-safe',
    goal: 'Transient lists contain only repeat-safe errors (G7)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    letter: 'R',
    what: '`transient` lists an error that is not known to be safe to repeat, so a retry could repeat a side effect',
    how: 'Justify it in a comment next to the entry, or remove it from `transient`',
    status: 'built',
    messages: {
      transientUnjustified: [
        '`transient` lists an error that is not known to be safe to repeat, so a retry could repeat a side effect',
        'Justify it in a comment next to the entry, or remove it from `transient`',
      ],
      transientNotLiteral: [
        '`transient` is not a literal list, so the rule cannot check each error',
        'Write the errors out in an array literal, each with a justification comment',
      ],
    },
  }),
  plan({
    id: 'no-raw-throwing-call',
    goal: 'Third-party calls go through an airlock (G1)',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'R',
    what: 'A third-party call inside an op does not go through an airlock, so its errors arrive untyped',
    how: "Wrap it with the library's airlock, or create `airlocks/<lib>.ts`",
    status: 'built',
    messages: {
      rawThrowingCall: [
        'A third-party call inside an op does not go through an airlock, so its errors arrive untyped',
        "Wrap it with the library's airlock, or create `airlocks/<lib>.ts`",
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
    what: 'This file still imports Effect (`effect`, `@effect/*`)',
    how: 'Run the migration codemod, or rewrite it with the Effect to better-effect table in the agent guide',
    messages: {
      effectImport: [
        'This file still imports Effect (`effect`, `@effect/*`)',
        'Run the migration codemod, or rewrite it with the Effect to better-effect table in the agent guide',
      ],
    },
  }),
  plan({
    id: 'no-effect-construct',
    goal: 'Migration is done when no Effect construct remains (QG-03)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'none',
    letter: 'M',
    what: 'Effect-style code remains (`Effect.gen`, `yield*` in an op, `Layer`, `Context.Tag`, `Effect.runPromise`, `pipe(Effect...)`)',
    how: 'Replace it with the matching better-effect function listed in the migration report',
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
    what: 'A `scope` call does not state `onExit`, so how it ends its children is a silent default',
    how: "Pass `{ onExit: 'abort' }` (aborts children still running, then waits, like Effect) or `{ onExit: 'join' }` (waits for them)",
    messages: {
      missingOnExit: [
        'A `scope` call does not state `onExit`, so how it ends its children is a silent default',
        "Pass `{ onExit: 'abort' }` (aborts children still running, then waits, like Effect) or `{ onExit: 'join' }` (waits for them)",
      ],
      addOnExitAbort: [
        'This scope aborts the children still running when its body returns, then waits for them',
        "State `onExit: 'abort'`",
      ],
      addOnExitJoin: [
        'This scope waits for the children still running when its body returns',
        "State `onExit: 'join'`",
      ],
    },
  }),
  plan({
    id: 'no-instant-network-retry',
    goal: 'Retries wait before the next attempt (DL-33)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    letter: 'R',
    docRow: 'REPLAN-tooling §3.3 (A4)',
    status: 'built',
    what: 'A retry of a network call has no delay, so a failing service is hit again at once',
    how: 'Add `delay: <milliseconds>` or a `policy` to the retry options',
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
    what: 'A duration is written as a string such as `"5 seconds"`, but durations are plain milliseconds',
    how: 'Write the number of milliseconds, for example `5_000`',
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
    what: "An object or comparison uses an Effect data shape (`_tag` of `'Some'`, `'None'`, `'Left'`, `'Right'`, `'Success'` or `'Failure'`), but better-effect uses plain data",
    how: 'Use `T | undefined` for a missing value, a `Result` (`ok` / `err`) for success or failure, or `{ kind }` for your own variants',
    messages: {
      effectDataShape: [
        "An object or comparison uses an Effect data shape (`_tag` of `'Some'`, `'None'`, `'Left'`, `'Right'`, `'Success'` or `'Failure'`), but better-effect uses plain data",
        'Use `T | undefined` for a missing value, a `Result` (`ok` / `err`) for success or failure, or `{ kind }` for your own variants',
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
    docRow: 'lint-and-tooling-plan §4.1',
    what: 'A namespace is declared, but only erasable syntax is allowed',
    how: 'Replace it with a module or a plain object',
  }),
];

/** All rows in catalogue order: migrate rows first, then enforcers and borrowed rules. */
export const ALL_ROWS: readonly CatalogueRow[] = [...MIGRATE_ROWS, ...ENFORCE_ROWS];
