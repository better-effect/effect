/*
# Feature: yagni-effect/migrate-logging (packages/lint, src/rules/migrate-logging.ts)

Task T-781 (phase 3 re-plan; the logging half split out of `migrate-resources-logging`, which is superseded; resources moved to `migrate-resources`). Rule kind: migration. Mode: syntax. Fix: automatic everywhere (D-41 a, DV-24); a shape that cannot be converted keeps its text and reports a fallback line (DL-24, R-01). Rule name in configs: `@better-effect/migrate-logging`.

Target (DV-24: no own logger; the platform `console`-compatible logger or the user's logger through a port, P-09, Q-MIG-08): a declared dependency `log` of type `MigratedLogger` (`debug`, `info`, `warn`, `error` taking `(message, fields?)`, plus `child(attributes)`), imported from the generated module `src/migrated/log.ts`, which also exports `consoleLogger(attributes?)`. The CLI writes that module; this rule only adds the type and the calls (imports come from migrate-imports, D-YE-06). The default instance is wired at the composition root by the services/wire rules.

Rewrites:
- `Effect.log(msg, ...rest)` becomes `deps.log.info(msg, ...)`; level functions map to their level: `logDebug` and `logTrace` to `debug`, `logInfo` to `info`, `logWarning` to `warn`, `logError` and `logFatal` to `error`. Message arguments are joined with one space: when all are string literals the result is one string literal, otherwise one template literal in which each non-string argument is written `${String(x)}`; a trailing object literal becomes the `fields` argument.
- Inside an op body (after migrate-gen) the statement `await use(Effect.log(...))` becomes the plain call, and the spec gains `log: MigratedLogger`: a literal `deps` object type gets the member at its end, a `Deps<...>` type query becomes `Deps<...> & { log: MigratedLogger }`, a missing spec becomes `op<{ deps: { log: MigratedLogger } }>()`. `deps` is destructured when used, `use` is dropped from the destructuring when no longer used (context order `use, fail, deps, signal, now, sleep`).
- `Effect.log(...)` outside an op body becomes a small op that takes the logger: `op<{ deps: { log: MigratedLogger } }>()(async ({ deps }) => { deps.log.info(...); })`.
- `Logger.layer([Logger.make(({ message }) => body)])` becomes the factory entry `{ log: () => { ... } }` whose logger is `{ ...consoleLogger(), debug: write, info: write, warn: write, error: write }` with `write` the converted callback (`child` comes from `consoleLogger()`); the callback may read only `message`. A callback that reads anything else (`logLevel`, `annotations`, `date`, ...) cannot be split per level without guessing: `fallbackLogger`.
- `Effect.annotateLogs(body, { k: 'v' })` with an object literal becomes a child logger for the body: an op that provides `log: deps.log.child({ k: 'v' })` to `body`. A non-literal attribute object and `Effect.withLogSpan` have no counterpart (spans come from `traced`): `fallbackLogAnnotation`, text unchanged.
- Console logging that is not Effect logging (`Effect.sync(() => console.log(...))`, the router's EMF lines) is not touched.

Message ids and texts (what is wrong, then Fix):
- `autoLog`: "Effect's logger is an ambient service. Fix: use the declared dependency `deps.log.info(message, fields)` (`MigratedLogger`)."
- `autoLogger`: "A custom Effect logger is a factory entry. Fix: wire `{ log: () => logger }` where `logger` implements `MigratedLogger`."
- `autoLogChild`: "Log annotations are attributes of a child logger. Fix: `deps.log.child({ ... })` provided to the body."
- `fallbackLogger`: "This logger reads more than the message. Fix: implement `MigratedLogger` by hand, one method per level."
- `fallbackLogAnnotation`: "Log spans and computed annotations have no counterpart. Fix: use `traced('name', op)` for spans or `deps.log.child(attributes)` by hand."

Guide anchor `#logging`. How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-logging` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect`, `Logger` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-logging @fix:auto @phase3 @D-41 @DV-24 @map:Effect.log @pr55:src/cli/endpoint.ts:138
Scenario: Effect.log inside an op body becomes deps.log.info and the spec gains log
  Given a statement `await use(Effect.log(...))` in an op body with a literal deps spec
  When the rule runs with --fix
  Then it reports `autoLog` with link `#logging` and the output is the second block
  And `log: MigratedLogger` is added to the spec deps, `use` leaves the destructuring and `deps` stays
```
```ts
const made = op<{ deps: { stripe: Stripe } }>()(async ({ use, deps }) => {
  await use(Effect.log(`created ${id}`));
});
```
```ts
const made = op<{ deps: { stripe: Stripe; log: MigratedLogger } }>()(async ({ deps }) => {
  deps.log.info(`created ${id}`);
});
```

```gherkin
@rule:migrate-logging @fix:auto @phase3 @D-41 @DV-24 @map:Effect.log
Scenario: the spec is a type query, a type query with errors, or missing
  Given three op bodies that log, one per spec shape
  When the rule runs with --fix
  Then `Deps<...>` becomes `Deps<...> & { log: MigratedLogger }`, a missing spec becomes `op<{ deps: { log: MigratedLogger } }>()`, and `deps` is destructured when it was not
```
```ts
const a = op<{ errors: ErrorOf<typeof load>; deps: Deps<typeof load> }>()(async ({ use }) => {
  const v = await use(load);
  await use(Effect.log('loaded'));
  return v;
});
const b = op()(async ({ use }) => {
  await use(Effect.log('hello'));
});
```
```ts
const a = op<{ errors: ErrorOf<typeof load>; deps: Deps<typeof load> & { log: MigratedLogger } }>()(async ({ use, deps }) => {
  const v = await use(load);
  deps.log.info('loaded');
  return v;
});
const b = op<{ deps: { log: MigratedLogger } }>()(async ({ deps }) => {
  deps.log.info('hello');
});
```

```gherkin
@rule:migrate-logging @fix:auto @phase3 @D-41 @DV-24 @map:Effect.logInfo
Scenario: level-specific log functions map to their level
  Given one call of each level function in an op body
  When the rule runs with --fix
  Then `logDebug` and `logTrace` give `debug`, `logInfo` gives `info`, `logWarning` gives `warn`, `logError` and `logFatal` give `error`
```
```ts
const a = op<{ deps: { x: X } }>()(async ({ use, deps }) => {
  await use(Effect.logDebug('d'));
  await use(Effect.logTrace('t'));
  await use(Effect.logInfo('i'));
  await use(Effect.logWarning('slow'));
  await use(Effect.logError(`failed ${id}`));
  await use(Effect.logFatal('dead'));
});
```
```ts
const a = op<{ deps: { x: X; log: MigratedLogger } }>()(async ({ deps }) => {
  deps.log.debug('d');
  deps.log.debug('t');
  deps.log.info('i');
  deps.log.warn('slow');
  deps.log.error(`failed ${id}`);
  deps.log.error('dead');
});
```

```gherkin
@rule:migrate-logging @fix:auto @phase3 @D-41 @DV-24 @map:Effect.log
Scenario: Effect.log outside an op body becomes a standalone op using deps.log
  Given `const note = Effect.log('hello')` at module level
  When the rule runs with --fix
  Then the constant is a small op that takes the logger
```
```ts
const note = Effect.log('hello');
```
```ts
const note = op<{ deps: { log: MigratedLogger } }>()(async function note({ deps }) { deps.log.info('hello'); });
```

```gherkin
@rule:migrate-logging @fix:auto @phase3 @D-41 @DV-24 @map:Effect.log
Scenario: structured arguments become a message and a fields object
  Given `Effect.log('a', 'b', { id })` and a call with an identifier argument
  When the rule runs with --fix
  Then string arguments are joined with one space, a trailing object literal is the fields argument and another argument is wrapped in `String(...)`
```
```ts
const a = op<{ deps: { x: X } }>()(async ({ use, deps }) => {
  await use(Effect.log('a', 'b', { id }));
  await use(Effect.logWarning('bad', reason));
});
```
```ts
const a = op<{ deps: { x: X; log: MigratedLogger } }>()(async ({ deps }) => {
  deps.log.info('a b', { id });
  deps.log.warn(`bad ${String(reason)}`);
});
```

```gherkin
@rule:migrate-logging @fix:auto @phase3 @D-41 @DV-24 @map:Logger.layer @map:Logger.make @pr55:src/cli/ensure-endpoint.ts:88
Scenario: Logger.layer with a custom Logger.make becomes a factory entry
  Given the plain operator logger that writes the message with console.log
  When the rule runs with --fix
  Then it reports `autoLogger` and the layer becomes `{ log: () => ... }` whose logger writes every level through the converted callback and keeps `child` from `consoleLogger()`
```
```ts
const logLayer = Logger.layer([Logger.make(({ message }) => console.log(String(message)))]);
```
```ts
const logLayer = {
  log: () => {
    const write = (message: string) => console.log(String(message));
    return { ...consoleLogger(), debug: write, info: write, warn: write, error: write };
  },
};
```

```gherkin
@rule:migrate-logging @fix:auto @phase3 @D-41 @DV-24 @map:Effect.annotateLogs
Scenario: annotateLogs with an object literal becomes a child logger
  Given `Effect.annotateLogs(body, { k: 'v' })` at module level
  When the rule runs with --fix
  Then it reports `autoLogChild` and the output is an op that provides `deps.log.child({ k: 'v' })` to the body
  And the spec deps are those of the body plus the logger
```
```ts
const tagged = Effect.annotateLogs(body, { k: 'v' });
```
```ts
const tagged = op<{ errors: ErrorOf<typeof body>; deps: Deps<typeof body> & { log: MigratedLogger } }>()(async function tagged({ use, deps }) {
  return await use(provide(body, { log: deps.log.child({ k: 'v' }) }));
});
```

```gherkin
@rule:migrate-logging @fix:auto @phase3 @D-41 @DV-24 @T-874 @map:Logger.make @e2e:sample/src/batch.ts:11
Scenario: a standalone Logger.make returned from a function becomes a MigratedLogger
  Given an arrow function annotated `Logger.Logger<unknown, void>` whose body is `Logger.make(({ message }) => { ... })` with no `Logger.layer` around it
  When the rule runs with --fix
  Then it reports `autoLogger`, the return type becomes `MigratedLogger`, and the body returns `{ ...consoleLogger(), debug: write, info: write, warn: write, error: write }` with `write` the converted callback (the callback may read only `message`)
```
```ts
export const collect = (lines: string[]): Logger.Logger<unknown, void> =>
  Logger.make(({ message }) => {
    lines.push(String(message));
  });
```
```ts
export const collect = (lines: string[]): MigratedLogger => {
  const write = (message: string) => {
    lines.push(String(message));
  };
  return { ...consoleLogger(), debug: write, info: write, warn: write, error: write };
};
```


```gherkin
@rule:migrate-logging @fix:auto @phase3 @D-41 @DV-24 @T-876 @map:Logger.layer @e2e:e2e-sample/test/sample.test.ts:97
Scenario: Logger.layer over a logger value that is not an inline Logger.make becomes a factory entry
  Given `Logger.layer([collectLogs(lines)])` where `collectLogs` is a function of the project that returns the logger
  When the rule runs with --fix
  Then it reports `autoLogger` at 2:18 and the layer becomes `{ log: () => collectLogs(lines) }` (the value is already the logger of the log dep, so nothing is converted here)
```
```ts
const logLayer = Logger.layer([collectLogs(lines)]);
```
```ts
const logLayer = { log: () => collectLogs(lines) };
```

## Fallback reports (code stays valid)

```gherkin
@rule:migrate-logging @fix:none @phase3 @DL-24 @map:Effect.withLogSpan
Scenario: withLogSpan and annotateLogs with computed attributes
  Given one call of each
  When the rule runs with --fix
  Then each reports `fallbackLogAnnotation` and the text does not change
```
```ts
const a = Effect.withLogSpan(body, 'span');
const b = Effect.annotateLogs(body, attrs);
```

```gherkin
@rule:migrate-logging @fix:none @phase3 @DL-24 @map:Logger.make
Scenario: a custom logger that reads the log level
  Given `Logger.make(({ logLevel, message }) => ...)` inside `Logger.layer`
  When the rule runs with --fix
  Then it reports `fallbackLogger` and the text does not change
```
```ts
const l = Logger.layer([Logger.make(({ logLevel, message }) => console.log(logLevel.label, String(message)))]);
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-logging @fix:none @D-41
Scenario: console logging that is not Effect logging
  Given `Effect.sync(() => console.log(line))` and a plain `console.info` call
  When the rule runs
  Then there is no report (migrate-combinators owns the sync call, and EMF lines stay top-level)
```
```ts
const emit = Effect.sync(() => console.log(line));
console.info('boot');
```

```gherkin
@rule:migrate-logging @fix:none @D-41
Scenario: already migrated
  Given an op body that already calls `deps.log.info(...)`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
const made = op<{ deps: { log: MigratedLogger } }>()(async ({ deps }) => { deps.log.info('x'); });
```

```gherkin
@rule:migrate-logging @fix:none @D-41
Scenario: a log method of another library
  Given `Effect` is not imported from effect and `log` is a member of a local object
  When the rule runs
  Then there is no report
```
```ts
import { Effect } from './local-effect';
Effect.log('not ours');
```

```gherkin
@rule:migrate-logging @fix:none @D-41
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```

```gherkin
@rule:migrate-logging @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `const note = Effect.log('hello')`
  When the rule runs with --fix in <host>
  Then the output is the standalone op of the "outside an op body" scenario byte for byte
  Examples:
    | host   |
    | oxlint |
    | eslint |
    | rslint |
```

## Gap scenarios from the e2e re-run #3 (T-886, T-889)

```gherkin
@rule:migrate-logging @fix:auto @phase3 @D-41 @DV-24 @T-886 @map:Effect.logInfo @e2e:e2e-sample/src/batch.ts:19
Scenario: the return annotation of the function gains the log dependency together with the op spec
  Given an arrow function annotated `Op<string, never, { store: Store }>` whose op body (a `Deps<...>` spec) calls `await use(Effect.logInfo(...))`
  When the rule runs with --fix
  Then it reports `autoLog` at 4:15, the spec becomes `Deps<...> & { log: MigratedLogger }` and the annotation becomes `Op<string, never, { store: Store } & { log: MigratedLogger }>`, so the annotation and the body agree (TS2322 otherwise)
  And an annotation that is not an `Op<A, E, R>` type reference is left as it is
```
```ts
export const loggedLoad = (id: string): Op<string, never, { store: Store }> =>
  op<{ errors: ErrorOf<typeof load>; deps: Deps<typeof load> }>()(async ({ use }) => {
    const name = await use(load(id));
    await use(Effect.logInfo(`loaded ${name}`));
    return name;
  });
```
```ts
export const loggedLoad = (id: string): Op<string, never, { store: Store } & { log: MigratedLogger }> =>
  op<{ errors: ErrorOf<typeof load>; deps: Deps<typeof load> & { log: MigratedLogger } }>()(async ({ use, deps }) => {
    const name = await use(load(id));
    deps.log.info(`loaded ${name}`);
    return name;
  });
```

```gherkin
@rule:migrate-logging @fix:auto @phase3 @D-41 @DV-24 @T-889 @map:Logger.layer @map:Effect.provide @e2e:e2e-sample/test/sample.test.ts:80
Scenario: Logger.layer provided as deps holds the logger itself, not a factory
  Given `Effect.provide(p, Logger.layer([collectLogs(lines)]))` where the layer is the deps argument of a provide
  When the rule runs with --fix
  Then it reports `autoLogger` at 2:34 and the layer becomes the deps object `{ log: collectLogs(lines) }` (deps hold the service value; the factory form `{ log: () => ... }` is only for `wire`), otherwise `deps.log.info` is not a function and the logger test fails
```
```ts
const logged = Effect.provide(p, Logger.layer([collectLogs(lines)]));
```
```ts
const logged = Effect.provide(p, { log: collectLogs(lines) });
```

## Logger layer inside a provided merge (T-1271)

The deps check climbs through Layer merges: a `Logger.layer([...])` that is an argument of a `Layer.merge`, `Layer.mergeAll`, `Layer.provide` or `Layer.provideMerge` call (any depth) that is itself the deps of `Effect.provide` (`Effect.provide(op, deps)`, or the data-last `Effect.provide(deps)` of a pipe) holds the logger itself, because migrate-services turns that merge into a spread of plain deps (T-1187). Only `Layer` imported from effect counts; any other call between the layer and the provide (a project helper, a local `Layer` object) stops the climb and the layer stays a factory entry. The merge itself is left to migrate-services. These scenarios import `Effect`, `Layer` and `Logger` from effect.

```gherkin
@rule:migrate-logging @fix:auto @D-41 @DV-24 @T-1271 @map:Logger.layer @map:Layer.merge @map:Effect.provide @e2e:e2e-sample/test/sample.test.ts:80
Scenario: Logger.layer inside a Layer.merge that is the provide deps holds the logger itself
  Given `Effect.provide(p, Layer.merge(okStore, Logger.layer([collectLogs(lines)])))`
  When the rule runs with --fix
  Then it reports `autoLogger` at 2:55 and the layer becomes `{ log: collectLogs(lines) }`, otherwise the spread deps hold a factory and `deps.log.info` is not a function
```
```ts
const logged = Effect.provide(p, Layer.merge(okStore, Logger.layer([collectLogs(lines)])));
```
```ts
const logged = Effect.provide(p, Layer.merge(okStore, { log: collectLogs(lines) }));
```

```gherkin
@rule:migrate-logging @fix:auto @D-41 @DV-24 @T-1271 @map:Logger.layer @map:Layer.merge @map:Effect.provide @e2e:e2e-sample/test/sample.test.ts:80
Scenario: the pipe form with a data-last Effect.provide holds the logger itself, with or without a merge
  Given `p.pipe(Effect.provide(Layer.merge(okStore, Logger.layer([...]))))` and `p.pipe(Effect.provide(Logger.layer([...])))`
  When the rule runs with --fix
  Then both layers become `{ log: collectLogs(lines) }`
```
```ts
const logged = p.pipe(Effect.provide(Layer.merge(okStore, Logger.layer([collectLogs(lines)]))));
const quiet = p.pipe(Effect.provide(Logger.layer([collectLogs(lines)])));
```
```ts
const logged = p.pipe(Effect.provide(Layer.merge(okStore, { log: collectLogs(lines) })));
const quiet = p.pipe(Effect.provide({ log: collectLogs(lines) }));
```

```gherkin
@rule:migrate-logging @fix:auto @D-41 @DV-24 @T-1271 @map:Logger.layer @map:Layer.merge @map:Layer.mergeAll @map:Effect.provide
Scenario: a nested merge and a mergeAll that are the provide deps hold the logger itself
  Given `Layer.merge(a, Layer.merge(b, Logger.layer([...])))` and `Layer.mergeAll(a, b, Logger.layer([...]))` as provide deps
  When the rule runs with --fix
  Then both layers become `{ log: collectLogs(lines) }`
```
```ts
const nested = Effect.provide(p, Layer.merge(a, Layer.merge(b, Logger.layer([collectLogs(lines)]))));
const all = Effect.provide(p, Layer.mergeAll(a, b, Logger.layer([collectLogs(lines)])));
```
```ts
const nested = Effect.provide(p, Layer.merge(a, Layer.merge(b, { log: collectLogs(lines) })));
const all = Effect.provide(p, Layer.mergeAll(a, b, { log: collectLogs(lines) }));
```

```gherkin
@rule:migrate-logging @fix:auto @D-41 @DV-24 @T-1271 @map:Logger.layer @map:Logger.make @map:Layer.merge @map:Effect.provide
Scenario: a custom Logger.make layer inside a provided merge holds the logger itself
  Given `Logger.layer([Logger.make(({ message }) => ...)])` inside a `Layer.merge` that is the provide deps
  When the rule runs with --fix
  Then `log` is the logger built at once by an immediately called arrow function, not a factory
```
```ts
const logged = Effect.provide(p, Layer.merge(okStore, Logger.layer([Logger.make(({ message }) => console.log(String(message)))])));
```
```ts
const logged = Effect.provide(p, Layer.merge(okStore, {
  log: (() => {
    const write = (message: string) => console.log(String(message));
    return { ...consoleLogger(), debug: write, info: write, warn: write, error: write };
  })(),
}));
```

```gherkin
@rule:migrate-logging @fix:auto @D-41 @DV-24 @T-1271 @map:Logger.layer @map:Layer.merge
Scenario: a merge that is not the provide deps keeps the factory entry
  Given a merge held by a const, a merge in the op position of provide, and a layer wrapped in a project helper inside the provide deps
  When the rule runs with --fix
  Then each layer becomes the factory entry `{ log: () => collectLogs(lines) }`
```
```ts
const live = Layer.merge(okStore, Logger.layer([collectLogs(lines)]));
const odd = Effect.provide(Layer.merge(okStore, Logger.layer([collectLogs(lines)])), deps);
const wrapped = Effect.provide(p, withTracing(Logger.layer([collectLogs(lines)])));
```
```ts
const live = Layer.merge(okStore, { log: () => collectLogs(lines) });
const odd = Effect.provide(Layer.merge(okStore, { log: () => collectLogs(lines) }), deps);
const wrapped = Effect.provide(p, withTracing({ log: () => collectLogs(lines) }));
```

```gherkin
@rule:migrate-logging @fix:auto @D-41 @DV-24 @T-1271 @map:Logger.layer
Scenario: a local Layer object is not an effect merge
  Given `Layer` is a local object (only `Effect` and `Logger` come from effect) and `Effect.provide(p, Layer.merge(okStore, Logger.layer([...])))`
  When the rule runs with --fix
  Then the layer keeps the factory entry `{ log: () => collectLogs(lines) }`
```
```ts
const Layer = { merge: (a: unknown, b: unknown) => [a, b] };
const logged = Effect.provide(p, Layer.merge(okStore, Logger.layer([collectLogs(lines)])));
```
```ts
const Layer = { merge: (a: unknown, b: unknown) => [a, b] };
const logged = Effect.provide(p, Layer.merge(okStore, { log: () => collectLogs(lines) }));
```

## Named ops (SP-15, DL-50, DV-37, T-1054)

Every op this rule writes (a standalone `Effect.log`, and `Effect.annotateLogs` through the shared `opBlock` of `migrate-combinators/suggest.ts`) is named where it is defined, as a named async function body, because core `op()` has no name argument yet and `name-your-ops` (error in `recommended`) accepts a named body. The name is, in order: the const the op is initialised to, the const that holds the arrow function whose body is the op, the property key the op is the value of; otherwise the fallback site name `<file stem>_L<line>` (SP-15 gives `<file>:<line>`, which is not an identifier). A name that the body already mentions as an identifier gets the suffix `Op`. A body that uses `this` or `arguments` stays an unnamed arrow. Naming is shared with migrate-combinators (`migrate-combinators/naming.ts`). The existing scenarios `Effect.log outside an op body ...` (named `note`) and `annotateLogs with an object literal ...` (named `tagged`) show the const-name case.

```gherkin
@rule:migrate-logging @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.annotateLogs
Scenario: an annotateLogs op without a binding gets the file and line name of its call
  Given `Effect.annotateLogs(body, { k: 'v' });` on line 3 of `src/sample.ts`
  When the rule runs with --fix
  Then the op body is `async function sample_L3({ use, deps })`
```
```ts
const first = 1;
Effect.annotateLogs(body, { k: 'v' });
```
```ts
const first = 1;
op<{ errors: ErrorOf<typeof body>; deps: Deps<typeof body> & { log: MigratedLogger } }>()(async function sample_L3({ use, deps }) {
  return await use(provide(body, { log: deps.log.child({ k: 'v' }) }));
});
```

```gherkin
@rule:migrate-logging @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.annotateLogs
Scenario: an annotateLogs op as an object property value takes the property key
  Given `const jobs = { tagged: Effect.annotateLogs(body, { k: 'v' }) }`
  When the rule runs with --fix
  Then the op body is `async function tagged({ use, deps })`
```
```ts
const jobs = { tagged: Effect.annotateLogs(body, { k: 'v' }) };
```
```ts
const jobs = { tagged: op<{ errors: ErrorOf<typeof body>; deps: Deps<typeof body> & { log: MigratedLogger } }>()(async function tagged({ use, deps }) {
  return await use(provide(body, { log: deps.log.child({ k: 'v' }) }));
}) };
```

```gherkin
@rule:migrate-logging @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.log
Scenario: a standalone log op without a binding gets the file and line name of its call
  Given `Effect.log('hello');` on line 3 of `src/sample.ts`
  When the rule runs with --fix
  Then the op body is `async function sample_L3({ deps })`
```
```ts
const first = 1;
Effect.log('hello');
```
```ts
const first = 1;
op<{ deps: { log: MigratedLogger } }>()(async function sample_L3({ deps }) { deps.log.info('hello'); });
```

```gherkin
@rule:migrate-logging @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.annotateLogs
Scenario: a name the body already mentions gets the Op suffix
  Given `const deps = Effect.annotateLogs(body, { k: 'v' })`, whose written body mentions `deps`
  When the rule runs with --fix
  Then the op body is `async function depsOp({ use, deps })`
```
```ts
const deps = Effect.annotateLogs(body, { k: 'v' });
```
```ts
const deps = op<{ errors: ErrorOf<typeof body>; deps: Deps<typeof body> & { log: MigratedLogger } }>()(async function depsOp({ use, deps }) {
  return await use(provide(body, { log: deps.log.child({ k: 'v' }) }));
});
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateLoggingRule } from '../../src/rules/migrate-logging.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Effect, Logger } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
// T-1271 scenarios also import `Layer` from effect.
const LAYER_HEADER = "import { Effect, Layer, Logger } from 'effect';\n";
const withLayer = (code: string): string => `${LAYER_HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-logging] console logging that is not Effect logging',
    code: withHeader(
      lines('const emit = Effect.sync(() => console.log(line));', "console.info('boot');"),
    ),
  },
  {
    name: '[migrate-logging] already migrated',
    code: withHeader(
      "const made = op<{ deps: { log: MigratedLogger } }>()(async ({ deps }) => { deps.log.info('x'); });",
    ),
  },
  {
    name: '[migrate-logging] a log method of another library',
    code: lines("import { Effect } from './local-effect';", "Effect.log('not ours');"),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-logging] a standalone Logger.make returned from a function becomes a MigratedLogger',
    code: withHeader(
      lines(
        'export const collect = (lines: string[]): Logger.Logger<unknown, void> =>',
        '  Logger.make(({ message }) => {',
        '    lines.push(String(message));',
        '  });',
      ),
    ),
    errors: [reportAt('autoLogger', 3, 3)],
    output: withHeader(
      lines(
        'export const collect = (lines: string[]): MigratedLogger => {',
        '  const write = (message: string) => {',
        '    lines.push(String(message));',
        '  };',
        '  return { ...consoleLogger(), debug: write, info: write, warn: write, error: write };',
        '};',
      ),
    ),
  },
  {
    name: '[migrate-logging] Effect.log inside an op body becomes deps.log.info and the spec gains log',
    code: withHeader(
      lines(
        'const made = op<{ deps: { stripe: Stripe } }>()(async ({ use, deps }) => {',
        '  await use(Effect.log(`created ${id}`));',
        '});',
      ),
    ),
    errors: [report('autoLog')],
    output: withHeader(
      lines(
        'const made = op<{ deps: { stripe: Stripe; log: MigratedLogger } }>()(async ({ deps }) => {',
        '  deps.log.info(`created ${id}`);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging] the spec is a type query, a type query with errors, or missing',
    code: withHeader(
      lines(
        'const a = op<{ errors: ErrorOf<typeof load>; deps: Deps<typeof load> }>()(async ({ use }) => {',
        '  const v = await use(load);',
        "  await use(Effect.log('loaded'));",
        '  return v;',
        '});',
        'const b = op()(async ({ use }) => {',
        "  await use(Effect.log('hello'));",
        '});',
      ),
    ),
    errors: [report('autoLog'), report('autoLog')],
    output: withHeader(
      lines(
        'const a = op<{ errors: ErrorOf<typeof load>; deps: Deps<typeof load> & { log: MigratedLogger } }>()(async ({ use, deps }) => {',
        '  const v = await use(load);',
        "  deps.log.info('loaded');",
        '  return v;',
        '});',
        'const b = op<{ deps: { log: MigratedLogger } }>()(async ({ deps }) => {',
        "  deps.log.info('hello');",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging] level-specific log functions map to their level',
    code: withHeader(
      lines(
        'const a = op<{ deps: { x: X } }>()(async ({ use, deps }) => {',
        "  await use(Effect.logDebug('d'));",
        "  await use(Effect.logTrace('t'));",
        "  await use(Effect.logInfo('i'));",
        "  await use(Effect.logWarning('slow'));",
        '  await use(Effect.logError(`failed ${id}`));',
        "  await use(Effect.logFatal('dead'));",
        '});',
      ),
    ),
    errors: [
      report('autoLog'),
      report('autoLog'),
      report('autoLog'),
      report('autoLog'),
      report('autoLog'),
      report('autoLog'),
    ],
    output: withHeader(
      lines(
        'const a = op<{ deps: { x: X; log: MigratedLogger } }>()(async ({ deps }) => {',
        "  deps.log.debug('d');",
        "  deps.log.debug('t');",
        "  deps.log.info('i');",
        "  deps.log.warn('slow');",
        '  deps.log.error(`failed ${id}`);',
        "  deps.log.error('dead');",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging] Effect.log outside an op body becomes a standalone op using deps.log',
    filename: 'src/sample.ts',
    code: withHeader("const note = Effect.log('hello');"),
    errors: [report('autoLog')],
    output: withHeader(
      "const note = op<{ deps: { log: MigratedLogger } }>()(async function note({ deps }) { deps.log.info('hello'); });",
    ),
  },
  {
    name: '[migrate-logging] structured arguments become a message and a fields object',
    code: withHeader(
      lines(
        'const a = op<{ deps: { x: X } }>()(async ({ use, deps }) => {',
        "  await use(Effect.log('a', 'b', { id }));",
        "  await use(Effect.logWarning('bad', reason));",
        '});',
      ),
    ),
    errors: [report('autoLog'), report('autoLog')],
    output: withHeader(
      lines(
        'const a = op<{ deps: { x: X; log: MigratedLogger } }>()(async ({ deps }) => {',
        "  deps.log.info('a b', { id });",
        '  deps.log.warn(`bad ${String(reason)}`);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging] Logger.layer with a custom Logger.make becomes a factory entry',
    code: withHeader(
      'const logLayer = Logger.layer([Logger.make(({ message }) => console.log(String(message)))]);',
    ),
    errors: [report('autoLogger')],
    output: withHeader(
      lines(
        'const logLayer = {',
        '  log: () => {',
        '    const write = (message: string) => console.log(String(message));',
        '    return { ...consoleLogger(), debug: write, info: write, warn: write, error: write };',
        '  },',
        '};',
      ),
    ),
  },
  {
    name: '[migrate-logging] annotateLogs with an object literal becomes a child logger',
    filename: 'src/sample.ts',
    code: withHeader("const tagged = Effect.annotateLogs(body, { k: 'v' });"),
    errors: [report('autoLogChild')],
    output: withHeader(
      lines(
        'const tagged = op<{ errors: ErrorOf<typeof body>; deps: Deps<typeof body> & { log: MigratedLogger } }>()(async function tagged({ use, deps }) {',
        "  return await use(provide(body, { log: deps.log.child({ k: 'v' }) }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging] withLogSpan and annotateLogs with computed attributes',
    code: withHeader(
      lines(
        "const a = Effect.withLogSpan(body, 'span');",
        'const b = Effect.annotateLogs(body, attrs);',
      ),
    ),
    errors: [report('fallbackLogAnnotation'), report('fallbackLogAnnotation')],
    output: null,
  },
  {
    name: '[migrate-logging] a custom logger that reads the log level',
    code: withHeader(
      'const l = Logger.layer([Logger.make(({ logLevel, message }) => console.log(logLevel.label, String(message)))]);',
    ),
    errors: [report('fallbackLogger')],
    output: null,
  },
  {
    name: '[migrate-logging] Logger.layer over a logger value that is not an inline Logger.make becomes a factory entry',
    code: withHeader('const logLayer = Logger.layer([collectLogs(lines)]);'),
    errors: [reportAt('autoLogger', 2, 18)],
    output: withHeader('const logLayer = { log: () => collectLogs(lines) };'),
  },
  {
    name: '[migrate-logging] the return annotation of the function gains the log dependency together with the op spec',
    code: lines(
      "import { Effect } from 'effect';",
      'export const loggedLoad = (id: string): Op<string, never, { store: Store }> =>',
      '  op<{ errors: ErrorOf<typeof load>; deps: Deps<typeof load> }>()(async ({ use }) => {',
      '    const name = await use(load(id));',
      '    await use(Effect.logInfo(`loaded ${name}`));',
      '    return name;',
      '  });',
    ),
    errors: [reportAt('autoLog', 5, 15)],
    output: lines(
      "import { Effect } from 'effect';",
      'export const loggedLoad = (id: string): Op<string, never, { store: Store } & { log: MigratedLogger }> =>',
      '  op<{ errors: ErrorOf<typeof load>; deps: Deps<typeof load> & { log: MigratedLogger } }>()(async ({ use, deps }) => {',
      '    const name = await use(load(id));',
      '    deps.log.info(`loaded ${name}`);',
      '    return name;',
      '  });',
    ),
  },
  {
    name: '[migrate-logging] Logger.layer provided as deps holds the logger itself, not a factory',
    code: withHeader('const logged = Effect.provide(p, Logger.layer([collectLogs(lines)]));'),
    errors: [reportAt('autoLogger', 2, 34)],
    output: withHeader('const logged = Effect.provide(p, { log: collectLogs(lines) });'),
  },
  {
    name: '[migrate-logging] an annotateLogs op without a binding gets the file and line name of its call',
    filename: 'src/sample.ts',
    code: withHeader(lines('const first = 1;', "Effect.annotateLogs(body, { k: 'v' });")),
    errors: [reportAt('autoLogChild', 3, 1)],
    output: withHeader(
      lines(
        'const first = 1;',
        'op<{ errors: ErrorOf<typeof body>; deps: Deps<typeof body> & { log: MigratedLogger } }>()(async function sample_L3({ use, deps }) {',
        "  return await use(provide(body, { log: deps.log.child({ k: 'v' }) }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging] an annotateLogs op as an object property value takes the property key',
    filename: 'src/sample.ts',
    code: withHeader("const jobs = { tagged: Effect.annotateLogs(body, { k: 'v' }) };"),
    errors: [report('autoLogChild')],
    output: withHeader(
      lines(
        'const jobs = { tagged: op<{ errors: ErrorOf<typeof body>; deps: Deps<typeof body> & { log: MigratedLogger } }>()(async function tagged({ use, deps }) {',
        "  return await use(provide(body, { log: deps.log.child({ k: 'v' }) }));",
        '}) };',
      ),
    ),
  },
  {
    name: '[migrate-logging] a standalone log op without a binding gets the file and line name of its call',
    filename: 'src/sample.ts',
    code: withHeader(lines('const first = 1;', "Effect.log('hello');")),
    errors: [reportAt('autoLog', 3, 1)],
    output: withHeader(
      lines(
        'const first = 1;',
        "op<{ deps: { log: MigratedLogger } }>()(async function sample_L3({ deps }) { deps.log.info('hello'); });",
      ),
    ),
  },
  {
    name: '[migrate-logging] a name the body already mentions gets the Op suffix',
    filename: 'src/sample.ts',
    code: withHeader("const deps = Effect.annotateLogs(body, { k: 'v' });"),
    errors: [report('autoLogChild')],
    output: withHeader(
      lines(
        'const deps = op<{ errors: ErrorOf<typeof body>; deps: Deps<typeof body> & { log: MigratedLogger } }>()(async function depsOp({ use, deps }) {',
        "  return await use(provide(body, { log: deps.log.child({ k: 'v' }) }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging] Logger.layer inside a Layer.merge that is the provide deps holds the logger itself',
    code: withLayer(
      'const logged = Effect.provide(p, Layer.merge(okStore, Logger.layer([collectLogs(lines)])));',
    ),
    errors: [reportAt('autoLogger', 2, 55)],
    output: withLayer(
      'const logged = Effect.provide(p, Layer.merge(okStore, { log: collectLogs(lines) }));',
    ),
  },
  {
    name: '[migrate-logging] the pipe form with a data-last Effect.provide holds the logger itself, with or without a merge',
    code: withLayer(
      lines(
        'const logged = p.pipe(Effect.provide(Layer.merge(okStore, Logger.layer([collectLogs(lines)]))));',
        'const quiet = p.pipe(Effect.provide(Logger.layer([collectLogs(lines)])));',
      ),
    ),
    errors: [report('autoLogger'), report('autoLogger')],
    output: withLayer(
      lines(
        'const logged = p.pipe(Effect.provide(Layer.merge(okStore, { log: collectLogs(lines) })));',
        'const quiet = p.pipe(Effect.provide({ log: collectLogs(lines) }));',
      ),
    ),
  },
  {
    name: '[migrate-logging] a nested merge and a mergeAll that are the provide deps hold the logger itself',
    code: withLayer(
      lines(
        'const nested = Effect.provide(p, Layer.merge(a, Layer.merge(b, Logger.layer([collectLogs(lines)]))));',
        'const all = Effect.provide(p, Layer.mergeAll(a, b, Logger.layer([collectLogs(lines)])));',
      ),
    ),
    errors: [report('autoLogger'), report('autoLogger')],
    output: withLayer(
      lines(
        'const nested = Effect.provide(p, Layer.merge(a, Layer.merge(b, { log: collectLogs(lines) })));',
        'const all = Effect.provide(p, Layer.mergeAll(a, b, { log: collectLogs(lines) }));',
      ),
    ),
  },
  {
    name: '[migrate-logging] a custom Logger.make layer inside a provided merge holds the logger itself',
    code: withLayer(
      'const logged = Effect.provide(p, Layer.merge(okStore, Logger.layer([Logger.make(({ message }) => console.log(String(message)))])));',
    ),
    errors: [report('autoLogger')],
    output: withLayer(
      lines(
        'const logged = Effect.provide(p, Layer.merge(okStore, {',
        '  log: (() => {',
        '    const write = (message: string) => console.log(String(message));',
        '    return { ...consoleLogger(), debug: write, info: write, warn: write, error: write };',
        '  })(),',
        '}));',
      ),
    ),
  },
  {
    name: '[migrate-logging] a merge that is not the provide deps keeps the factory entry',
    code: withLayer(
      lines(
        'const live = Layer.merge(okStore, Logger.layer([collectLogs(lines)]));',
        'const odd = Effect.provide(Layer.merge(okStore, Logger.layer([collectLogs(lines)])), deps);',
        'const wrapped = Effect.provide(p, withTracing(Logger.layer([collectLogs(lines)])));',
      ),
    ),
    errors: [report('autoLogger'), report('autoLogger'), report('autoLogger')],
    output: withLayer(
      lines(
        'const live = Layer.merge(okStore, { log: () => collectLogs(lines) });',
        'const odd = Effect.provide(Layer.merge(okStore, { log: () => collectLogs(lines) }), deps);',
        'const wrapped = Effect.provide(p, withTracing({ log: () => collectLogs(lines) }));',
      ),
    ),
  },
  {
    name: '[migrate-logging] a local Layer object is not an effect merge',
    code: withHeader(
      lines(
        'const Layer = { merge: (a: unknown, b: unknown) => [a, b] };',
        'const logged = Effect.provide(p, Layer.merge(okStore, Logger.layer([collectLogs(lines)])));',
      ),
    ),
    errors: [report('autoLogger')],
    output: withHeader(
      lines(
        'const Layer = { merge: (a: unknown, b: unknown) => [a, b] };',
        'const logged = Effect.provide(p, Layer.merge(okStore, { log: () => collectLogs(lines) }));',
      ),
    ),
  },
];

runRuleCases(
  'migrate-logging',
  migrateLoggingRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
