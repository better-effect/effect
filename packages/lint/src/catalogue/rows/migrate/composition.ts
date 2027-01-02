import type { CatalogueRow } from '../../row-types.ts';
import { migrate } from '../factory.ts';

export const COMPOSITION_ROWS: readonly CatalogueRow[] = Object.freeze([
  Object.freeze(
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
          'Put the maps into one object with `...` spreads; see `#services-wire`',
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
          'Drop the `Layer.Layer<X, E>` annotation and let the type be inferred; see `#services-wire`',
        ],
        autoLayerParamType: [
          'A `Layer.Layer<...>` parameter holds a factory map now, and a map has no error or requirement arguments',
          'Write `Record<string, (deps: never) => unknown>` as the parameter type; see `#services-wire`',
        ],
        autoManagedRuntime: [
          'A managed runtime is a `wire` handle, built lazily on first use',
          "Use `wire(factories, { onBuildFailure: 'keep' })` and `unwrap(await run(op, deps))`; see `#services-wire`",
        ],
        autoStaticLayerUse: [
          'A static layer of a service class is an exported factory constant',
          'Replace the use with the factory constant named after the service and the member, and add its `import`; see `#services-wire`',
        ],
        autoServiceImport: [
          'An imported service class is only a type now',
          'Import it with a `type` specifier, and add the factory constants that the file uses; see `#services-wire`',
        ],
        fallbackLayer: [
          'This layer use has no per-file rewrite',
          'Write the dependency by hand as a factory `function`; see `#services-wire`',
        ],
        fallbackServiceMember: [
          'This service member has no counterpart on an interface',
          'Move the member to a plain `function` by hand; see `#services-wire`',
        ],
        pendingInner: [
          'An argument still holds an Effect call that another migration rule rewrites first',
          'Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again',
        ],
      },
    ),
  ),
  Object.freeze(
    migrate(
      'migrate-error-handling',
      'Catch, orElse and mapError calls become recover, orElse and mapError',
      'fix',
      {
        autoRecover: [
          "Effect's error combinator has a direct counterpart",
          'Replace the Effect combinator with `recover`; see `#error-handling`',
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
          'Return an op that calls `fail(error)` from the handler; see `#error-handling`',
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
          'Switch on `kind` of the result and read the member that `kind` names yourself; see `#compensation-settle`',
        ],
        autoDefectText: [
          'Rendering a thrown value as text needs no cause',
          'Write `x instanceof Error ? x.stack ?? x.message : String(x)` (⚑ S4-08, default a); see `#error-handling`',
        ],
        fallbackCausePretty: [
          'A cause has no counterpart here',
          'Read the thrown value from the `defect` member of `settle(op)` and write the text by hand; see `#error-handling`',
        ],
        pendingInner: [
          'An argument still holds an Effect call that another migration rule rewrites first',
          'Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again',
        ],
      },
    ),
  ),
  Object.freeze(
    migrate('migrate-combinators', 'Map, tap and flatMap style combinators become ops', 'fix', {
      autoCombinator: [
        'This Effect combinator has a direct counterpart',
        'Use the data-first function (`map`, `tap`, `provide`, `orElse`); see `#combinators`',
      ],
      autoBody: [
        'A callback that returns an effect becomes an op body',
        "Write `op<Spec>('loadUser')(async ({ use, fail }) => { ... })` with `await use(...)`; see `#combinators`",
      ],
      autoOp: [
        'A standalone value, failure or defect is an op',
        "Write `op<{ errors: E }>('rejectOrder')(async ({ fail }) => fail(e))` for a failure and `op('stopOnBadConfig')(async () => { throw e; })` for a defect; see `#combinators`",
      ],
      autoFlip: [
        '`flip` has no core counterpart',
        'Import the generated `flip` helper; see `#flip`',
      ],
      autoShield: [
        '`Effect.uninterruptible` becomes core `shield`, which lets the region finish when the caller aborts',
        'Keep `shield`: after the region the caller ends aborted, and a typed failure inside is dropped (D-38); see `#combinators`',
      ],
      fallbackCombinator: [
        'This combinator has a shape without an automatic rewrite',
        'Write an op body with `use` by hand; see `#combinators`',
      ],
      pendingInner: [
        'An argument still holds an Effect call that another migration rule rewrites first',
        'Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again',
      ],
    }),
  ),
  Object.freeze(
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
        autoRandom: [
          'Random numbers come from `random()` in the op context',
          'Use `random()` instead of `Random.next`, with plain arithmetic for a range; see `#time`',
        ],
        autoFakeClock: [
          'A pinned clock layer is a fake clock passed to the run',
          "Use `fakeClock({ now, sleep: 'real' })` and `run(op, deps, { clock })`; see `#time`",
        ],
        autoFakeRandom: [
          'A seed is a fake random passed to the run, and it draws other values than Effect did',
          'Use `run(op, deps, { random: fakeRandom({ seed }) })` and update the expected values; see `#time`',
        ],
        autoClockMover: [
          'TestClock moves with async mover calls',
          'Write `await clock.advance(ms)` to move by a delta and `await clock.setTime(time)` to move to a time; see `#time`',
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
        fallbackRandom: [
          'This random use has no automatic rewrite',
          'Write it by hand over `random()` from the op context; see `#time`',
        ],
        pendingInner: [
          'The clock is provided to a runner that is not migrated yet',
          'Keep this call as it is, because `migrate-run` converts the runner first, then run this rule again',
        ],
      },
    ),
  ),
]);
