import type { CatalogueRow } from '../../../catalogue.ts';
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
        "Write `op<Spec>('name')(async ({ use }) => ...)` with `await use(...)`, a named `Effect.fn` keeps its span string as the op name; see `#generators`",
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
        'The spec of this op depends on a callee that is not an op yet',
        'Convert the callee first, then run `better-effect check --fix` again; see `#generators`',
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
    migrate('migrate-option', 'Effect Option becomes T | undefined, or a some/none union', 'fix', {
      autoType: [
        'An Option type has a direct form as `T | undefined` when `T` excludes undefined, and as a some/none union when it may be undefined',
        'Write `T | undefined` when `T` excludes undefined, and the union `{ kind: "some"; value: T } | { kind: "none" }` when it may be undefined; see `#option`',
      ],
      autoConstruct: [
        'Option.some and Option.none build a value that the new type expresses directly',
        'Write the bare value, such as `1`, when the type is plain, and the tagged object, such as `{ kind: "some" }`, when the type is a union; see `#option`',
      ],
      autoTest: [
        'Option.isSome and Option.isNone test presence with a comparison on undefined, and with a read of `kind` on the union',
        'Compare with `undefined` when the type is plain, and read `kind` when the type is a union; see `#option`',
      ],
      autoMatch: [
        'Option.match takes two handlers that the new form expresses as a conditional',
        'Write the conditional on `undefined` when the type is plain, and on `kind` when the type is a union; see `#option`',
      ],
      autoGetOrElse: [
        'Option.getOrElse with a plain fallback has a direct form',
        'Write `?? fallback` for a plain value that cannot be null, and a conditional on `undefined` for a nullable one; see `#option`',
      ],
      fallbackShape: [
        'This use of Option has no automatic rewrite',
        'Rewrite this use by hand as a plain conditional on `undefined` and on `kind`; see `#option`',
      ],
      fallbackRepresentation: [
        'No representation of the new type can be picked from this use',
        'Give the value an explicit type such as `Option.Option<number>`, then rewrite it by hand; see `#option`',
      ],
      fallbackTruthiness: [
        'A truthiness test on an Option value changes its meaning: an empty string or 0 is a present value that is falsy',
        'Check presence with `Option.isSome` before the rewrite, and compare with `undefined` by hand; see `#option`',
      ],
      needsTypes: [
        'This rewrite needs the type of the Option value, and the rule runs without types here',
        'Run the rule with a typed project such as `tsconfig.json`, so that the type argument can be read; see `#option`',
      ],
    }),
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
