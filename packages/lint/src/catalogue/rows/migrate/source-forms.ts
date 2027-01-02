import type { CatalogueRow } from '../../row-types.ts';
import { migrate } from '../factory.ts';

export const SOURCE_FORM_ROWS: readonly CatalogueRow[] = Object.freeze([
  Object.freeze(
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
          'Write a plain `class` with `readonly` fields set in the `constructor`; see `#tagged-errors`',
        ],
        noteEquality: [
          'The old class compared by structure, the plain class compares by reference',
          'Compare the fields with `===` where equality matters; see `#tagged-errors`',
        ],
        fallbackAnonymous: [
          'An anonymous class has no name to use as the tag',
          "Name the class, then write `NamedError('Name')`; see `#tagged-errors`",
        ],
        fallbackDataFields: [
          'The fields of this data class are not an object type literal',
          'Write the fields as `readonly` properties and a `constructor` by hand; see `#tagged-errors`',
        ],
        fallbackSchemaError: [
          'A schema-backed error has no automatic rewrite',
          'Write a `NamedError` class plus a plain decoder; see `#tagged-errors`',
        ],
        autoErrorTagRead: [
          'A failure is told apart by `name`, not by the old `_tag` field',
          "Compare `e.name === 'Name'` where the old code compared `_tag`, and write `switch (e.name)` for a switch; see `#tagged-errors`",
        ],
        noteErrorWire: [
          'This failure is serialised as a whole, and the new failure has `name` where the old one had `_tag`',
          'Write the encoder by hand so that it reads `name` where the old one read `_tag`; see `#tagged-errors`',
        ],
      },
    ),
  ),
  Object.freeze(
    migrate('migrate-gen', 'Effect generators become async op bodies and plain functions', 'fix', {
      autoGen: [
        'A generator is an Effect-style op body',
        "Write `op<Spec>('loadUser')(async ({ use }) => ...)` with `await use(...)`, a named `Effect.fn` keeps its span string as the op name; see `#generators`",
      ],
      autoSyncFunction: [
        'This generator only runs synchronously and has no async step',
        'Write a plain `function` that throws the tagged error; see `#generators`',
      ],
      autoEffectType: [
        'The Effect type has a counterpart',
        'Replace the Effect type with `Op<A, E, R>` and read its parts with `ValueOf`, `ErrorOf` and `Deps`; see `#generators`',
      ],
      inlineSpec: [
        'The spec is written with type queries',
        'Replace each `typeof` type query with the resolved type',
      ],
      fallbackYield: [
        'This `yield` position has no automatic rewrite',
        'Write `await use(x)` by hand; see `#generators`',
      ],
      fallbackGenShape: [
        'This generator call has extra arguments or options with no automatic rewrite',
        'Convert the generator by hand and apply the extra step to the resulting `op`; see `#generators`',
      ],
      pendingInner: [
        'An inner generator or pipeline is not converted yet',
        'Keep this call as it is, because the inner one is rewritten first, then run `better-effect check --fix` again',
      ],
      pendingCalleeSpec: [
        'The spec of this op waits on a callee that is not an op yet: {{callees}}',
        'Run `better-effect check --fix` again; a callee that this report still names after that run never becomes an op, so write it as an `op` by hand and give a callback parameter its `Op` type; see `#generators`',
      ],
      autoOpContext: [
        'The op context destructures a member the body never reads, or a member that hides a name of an enclosing scope',
        'Drop the members the body never reads, and give a member that hides an outer name (a nested op inside an op) a fresh name such as `use2`; see `#generators`',
      ],
    }),
  ),
  Object.freeze(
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
          "Put a resource with a no-op acquire in its place: `await using f = await use(resource(op('registerCleanup')(async () => undefined), release))`; see `#resources`",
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
          'Write `resource(acquire, (x) => { ... })` with an `async` body; see `#resources`',
        ],
        fallbackResourceShape: [
          'This resource call has a shape with no automatic rewrite',
          'Write `await using x = await use(resource(acquire, release))` by hand; see `#resources`',
        ],
        pendingInner: [
          'An argument still holds an Effect call that another migration rule rewrites first',
          'Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again',
        ],
      },
      'migrate-resources-logging',
    ),
  ),
  Object.freeze(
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
          "Use `traced('name', op)` for spans and `deps.log.child(attributes)` for annotations by hand; see `#logging`",
        ],
        fallbackLog: [
          'This log call has a shape with no automatic rewrite',
          'Write `deps.log.info(message)` by hand; see `#logging`',
        ],
        autoCounter: [
          'An Effect counter belongs to the metric registry of the Effect runtime',
          'Create it with `metrics.getMeter(name).{{method}}(...)` from `@opentelemetry/api` and write `counter.add(n)`; the meter has the package name where Effect used the service name, and the counter records nothing until the app registers an OpenTelemetry SDK; see `#rule-migrate-logging`',
        ],
        manualCounter: [
          'The counter `{{name}}` is used in a way that this rewrite cannot follow: {{reason}}',
          'Create it by hand with `metrics.getMeter(name).{{method}}(...)` from `@opentelemetry/api` and write `counter.add(n, attributes)` for each update; it records nothing until the app registers an OpenTelemetry SDK; see `#rule-migrate-logging`',
        ],
        manualCounterKind: [
          'The counter `{{name}}` has computed options and no automatic rewrite: {{reason}}',
          'Create it by hand with `metrics.getMeter(name).createCounter(...)` from `@opentelemetry/api` when its `incremental` option is `true`, and with `metrics.getMeter(name).createUpDownCounter(...)` when it is not, then write `counter.add(n, attributes)` for each update; it records nothing until the app registers an OpenTelemetry SDK; see `#rule-migrate-logging`',
        ],
        manualMetricUpdate: [
          'This code uses the metric `{{name}}`, and the call that makes the metric cannot be followed',
          'Replace the metric with its instrument of `@opentelemetry/api`, then write `counter.add(n, attributes)` for a counter, `gauge.record(value, attributes)` with the new total for a gauge, and `histogram.record(value, attributes)` for a histogram; it records nothing until the app registers an OpenTelemetry SDK; see `#rule-migrate-logging`',
        ],
        pendingInner: [
          'An argument still holds an Effect call that another migration rule rewrites first',
          'Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again',
        ],
      },
      'migrate-resources-logging',
    ),
  ),
  Object.freeze(
    migrate('migrate-imports', 'Effect imports are added, removed and reported', 'fix', {
      autoAddImport: [
        'A better-effect name is used but not imported',
        'Import `{{name}}` from `{{source}}`',
      ],
      autoRemoveSpecifier: [
        'The effect import `{{name}}` has no references left',
        'Remove `{{name}}` from the import',
      ],
      fallbackMember: [
        '`{{api}}` has no automatic migration',
        'Rewrite `{{api}}` by hand; see `#{{anchor}}`',
      ],
      fallbackBareMember: [
        '`{{api}}` is used as a value, and only a call of it migrates automatically',
        'Write an arrow function that calls `{{api}}` with all its arguments, then run `better-effect check --fix` again; see `#{{anchor}}`',
      ],
      fallbackMemberWithReplacement: [
        '`{{api}}` has no automatic migration',
        'Rewrite `{{api}}` by hand with the replacement of `{{module}}`: {{replacement}}; see `#{{anchor}}`',
      ],
      fallbackTelemetry: [
        '`{{api}}` has no automatic migration',
        'Rewrite `{{api}}` by hand: {{replacement}}; see `#not-yet-covered`',
      ],
      fallbackManagedRuntime: [
        '`{{api}}` has no automatic migration',
        'Rewrite it by hand: build one module-level `wire(map)` and run each op with `run(op, deps)` over the deps it builds (DL-221); see `#runtime-lazy`',
      ],
      fallbackModule: [
        'The effect module `{{module}}` has no automatic path ({{fate}})',
        'Rewrite the use of `{{module}}` by hand; see `#not-yet-covered`',
      ],
      fallbackImportShape: [
        'A default import of effect cannot be migrated automatically',
        'Replace the default `import` with named imports by hand; see `#imports`',
      ],
      fallbackReExport: [
        'A re-export from effect cannot be migrated automatically',
        'Write the `export ... from` re-export from the better-effect package by hand; see `#imports`',
      ],
      retiredName: [
        'The name `{{name}}` is retired and has no better-effect import',
        'Replace `{{name}}` with the counterpart that the guide lists for it; see `#imports`',
      ],
    }),
  ),
  Object.freeze(
    migrate(
      'migrate-option',
      'Effect Option values become undefined or a tagged data union',
      'fix',
      {
        autoType: [
          'Effect Option has a representation as an optional value or a tagged union',
          "Use `T | undefined` when `T` excludes `undefined`; write `{ kind: 'some'; value: T } | { kind: 'none' }` when it includes it; see `#rule-migrate-option`",
        ],
        autoConstruct: [
          'This Option constructor has a direct representation',
          "Write `T` for `some` and `undefined` for `none` in a plain representation; use `{ kind: 'some' as const, value: T }` and `{ kind: 'none' as const }` for a tagged representation; see `#rule-migrate-option`",
        ],
        autoTest: [
          'This Option test has a direct representation',
          "Compare a plain value with `undefined`; check `kind === 'some'` to test for a tagged value and `kind === 'none'` to test for absence; see `#rule-migrate-option`",
        ],
        autoMatch: [
          'This Option match has a direct conditional form',
          'Keep both branches in `condition ? onNone() : onSome(value)`; see `#rule-migrate-option`',
        ],
        autoGetOrElse: [
          'This Option fallback has a direct value form',
          'Use `value ?? fallback` for a plain value and `condition ? value : fallback` when `null` is a value; see `#rule-migrate-option`',
        ],
        autoBridge: [
          'This Option bridge from a nullable value has a direct representation',
          'Write `value ?? undefined` for a plain representation; test the value and build the tagged union for a tagged representation; see `#rule-migrate-option`',
        ],
        autoExtract: [
          'This Option extractor has a direct value form',
          'Use the value itself for `getOrUndefined` and `value ?? null` for `getOrNull` on a plain value; read `value` after a `kind` test for a tagged value; see `#rule-migrate-option`',
        ],
        fallbackShape: [
          'This Option use has a shape without a safe automatic rewrite',
          'Rewrite each reported use of `Option`, `some`, `none`, `isSome`, `isNone`, `match`, `getOrElse`, `fromNullishOr`, `fromUndefinedOr`, `fromNullOr`, `getOrUndefined` and `getOrNull` by hand; see `#rule-migrate-option`',
        ],
        fallbackRepresentation: [
          'The type does not establish which Option representation is safe',
          "Use `T | undefined` when `T` excludes `undefined`; write `{ kind: 'some'; value: T } | { kind: 'none' }` when it includes it; see `#rule-migrate-option`",
        ],
        fallbackTruthiness: [
          'Option truthiness also treats present falsy values as absent',
          "Compare a plain value with `undefined` and a tagged union with `kind === 'some'`; see `#rule-migrate-option`",
        ],
        needsTypes: [
          'Type information is needed to choose an Option representation',
          'Run type-aware linting for `migrate-option` before applying this rewrite; see `#rule-migrate-option`',
        ],
      },
    ),
  ),
  Object.freeze(
    migrate('migrate-pipe', 'pipe chains become nested data-first calls', 'fix', {
      autoPipe: [
        'A pipe chain has a direct form as nested data-first calls',
        'Write this `pipe` chain as nested data-first calls; see `#pipe`',
      ],
      manualPipeArg: [
        'This pipeline argument is not an Effect member and cannot be nested',
        'Rewrite this `pipe` argument as a nested data-first call by hand; see `#pipe`',
      ],
      manualPipeShape: [
        'This pipeline shape (spread or optional call) cannot be rewritten',
        'Rewrite this `pipe` call as nested data-first calls by hand; see `#pipe`',
      ],
    }),
  ),
]);
