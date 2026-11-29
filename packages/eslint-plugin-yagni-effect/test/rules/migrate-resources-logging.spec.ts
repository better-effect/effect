/*
# Feature: yagni-effect/migrate-resources-logging (packages/eslint-plugin-yagni-effect, src/rules/migrate-resources-logging.ts)

Task T-343. Rule kind: migration. Mode: syntax. Fix: suggest and manual only: resource and logging code changes shape, so the reader accepts each rewrite. Targets (core.d.ts section 8): `resource(acquire, release, options?)` which yields a `Resource<T>` (`{ value }` plus async disposal) used with `await using`; plain `try/finally`; and an injected log port instead of Effect's logger.

Facts:
- `resource` release receives only the value, never the exit (D-39 reading), so a release callback that reads an `exit` parameter is manual.
- The log port is the dependency `log: (message: string) => void` (D-YE-03). Effect's level-specific functions (`logInfo`, `logWarning`, `logError`, `logDebug`) all become the same port call; the level is dropped and the guide says so (a leveled port is the application's choice).
- `Effect.log(x)` as a whole call is owned here. Inside a generator it appears as `yield* Effect.log(x)` or, after migrate-gen, `await use(Effect.log(x))`; as a statement, the suggestion replaces the entire statement by `deps.log(x);` and adds `log` to the enclosing op's spec `deps` when that spec is a literal object type. Standalone, it becomes a small op.
- `Effect.sync(console.log)`-style code is not Effect logging and is not touched; migrate-combinators handles it (the router keeps EMF lines top-level).
- Inner-first (D-YE-05): the arguments of an `acquireUseRelease` (acquire, use, release) are rewritten by their own rules before this suggestion applies.

Message ids: `suggestResource` (suggestion id `toResource`, guide `#resources`), `suggestEnsuring` (suggestion id `toTryFinally`), `suggestLog` (suggestion id `toLogPort`, guide `#logging`), `suggestLogger` (suggestion id `toLogDep`), `manualResource`, `manualLogging`, `manualReleaseExit` (no fix). Imports are not edited here (D-YE-06). How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/migrate-resources-logging` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect`, `Logger` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Suggest

```gherkin
@rule:migrate-resources-logging @fix:suggest @map:Effect.acquireUseRelease @D-YE-05 @pr55:src/cli/aws-secrets.ts:48
Scenario: acquireUseRelease
  Given the temp-directory pattern with a release that removes the directory
  When the rule runs with suggestions applied
  Then it reports `suggestResource` at 1:1 with link `#resources`, the autofix output equals the input
  And suggestion `toResource` wraps acquire in `resource(...)` with the release callback, binds it with `await using`, and uses `dir.value`
  And the spec errors union the errors of acquire and use through type queries
```
```ts
Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => Effect.sync(() => rm(dir)));
```
```ts
op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> }>()(async ({ use }) => {
  await using dir = await use(resource(makeTemp, (d) => { rm(d); }));
  return await use(write(dir.value));
});
```

```gherkin
@rule:migrate-resources-logging @fix:suggest @map:Effect.acquireUseRelease @D-YE-05
Scenario: a release that returns a promise-yielding sync effect
  Given a release `(dir) => Effect.sync(() => rm(dir))`
  When the rule runs with suggestions applied
  Then the `Effect.sync` wrapper is removed and the body becomes the callback body
```
```ts
Effect.acquireUseRelease(open, (f) => read(f), (f) => Effect.sync(() => f.close()));
```
```ts
op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>()(async ({ use }) => {
  await using f = await use(resource(open, (x) => { x.close(); }));
  return await use(read(f.value));
});
```

```gherkin
@rule:migrate-resources-logging @fix:suggest @map:Effect.ensuring @D-YE-05
Scenario: ensuring
  Given `Effect.ensuring(x, cleanup)`
  When the rule runs with suggestions applied
  Then it reports `suggestEnsuring` and the suggestion is a try/finally body that runs the cleanup call
```
```ts
Effect.ensuring(x, cleanup);
```
```ts
op<{ errors: ErrorOf<typeof x>; deps: Deps<typeof x> }>()(async ({ use }) => {
  try { return await use(x); } finally { await use(cleanup); }
});
```

```gherkin
@rule:migrate-resources-logging @fix:suggest @map:Effect.acquireRelease @D-YE-05
Scenario: acquireRelease inside a scoped body
  Given `Effect.acquireRelease(open, close)` bound inside a scoped generator
  When the rule runs with suggestions applied
  Then the suggestion binds it with `await using` over `resource(...)`
```
```ts
const conn = yield* Effect.acquireRelease(open, (c) => Effect.sync(() => c.end()));
```
```ts
await using conn = await use(resource(open, (c) => { c.end(); }));
```

```gherkin
@rule:migrate-resources-logging @fix:suggest @map:Effect.log @D-YE-03 @pr55:src/cli/endpoint.ts:138
Scenario: Effect.log inside a generator body
  Given a statement `yield* Effect.log(...)` in a generator, with an op spec already known after migrate-gen
  When the rule runs with suggestions applied
  Then it reports `suggestLog` with link `#logging`, the autofix output equals the input
  And suggestion `toLogPort` replaces the statement by `deps.log(...)` and adds `log: (message: string) => void` to the enclosing spec deps
```
```ts
const made = op<{ deps: { stripe: Stripe } }>()(async ({ use, deps }) => {
  await use(Effect.log(`created ${id}`));
});
```
```ts
const made = op<{ deps: { stripe: Stripe; log: (message: string) => void } }>()(async ({ deps }) => {
  deps.log(`created ${id}`);
});
```

```gherkin
@rule:migrate-resources-logging @fix:suggest @map:Effect.logInfo @D-YE-03
Scenario: level-specific log functions
  Given `Effect.logWarning`, `Effect.logError` and `Effect.logDebug` calls
  When the rule runs with suggestions applied
  Then each becomes the same `deps.log(...)` call and the report says the level is dropped
```
```ts
const a = op<{ deps: { x: X } }>()(async ({ use, deps }) => {
  await use(Effect.logWarning('slow'));
  await use(Effect.logError(`failed ${id}`));
});
```
```ts
const a = op<{ deps: { x: X; log: (message: string) => void } }>()(async ({ deps }) => {
  deps.log('slow');
  deps.log(`failed ${id}`);
});
```

```gherkin
@rule:migrate-resources-logging @fix:suggest @map:Effect.log @D-YE-03
Scenario: Effect.log outside an op body
  Given `const note = Effect.log('hello')` at module level
  When the rule runs with suggestions applied
  Then the suggestion is a small op that takes the log port
```
```ts
const note = Effect.log('hello');
```
```ts
const note = op<{ deps: { log: (message: string) => void } }>()(async ({ deps }) => { deps.log('hello'); });
```

```gherkin
@rule:migrate-resources-logging @fix:suggest @map:Logger.layer @D-YE-03 @pr55:src/cli/ensure-endpoint.ts:88
Scenario: Logger.layer with a custom logger
  Given the plain operator logger
  When the rule runs with suggestions applied
  Then it reports `suggestLogger` and the suggestion is the dependency entry `{ log: (message: string) => console.log(message) }`
```
```ts
Logger.layer([Logger.make(({ message }) => console.log(String(message)))]);
```
```ts
{ log: (message: string) => console.log(message) };
```

## Manual

```gherkin
@rule:migrate-resources-logging @fix:manual @map:Effect.addFinalizer @D-YE-05
Scenario: addFinalizer, scoped, annotateLogs and withLogSpan
  Given one call of each
  When the rule runs
  Then the first two report `manualResource` and the last two report `manualLogging`, each with the guide link, and offer no fix
```
```ts
Effect.addFinalizer(() => x);
Effect.scoped(body);
Effect.annotateLogs(body, { k: 'v' });
Effect.withLogSpan(body, 'span');
```

```gherkin
@rule:migrate-resources-logging @fix:manual @map:Effect.acquireUseRelease @D-YE-05
Scenario: a release that reads the exit argument
  Given `(dir, exit) => ...` as the release callback
  When the rule runs
  Then it reports `manualReleaseExit` with the hint "release receives only the value" and offers no suggestion
```
```ts
Effect.acquireUseRelease(open, use, (dir, exit) => Exit.isFailure(exit) ? keep(dir) : rm(dir));
```

```gherkin
@rule:migrate-resources-logging @fix:manual @map:Effect.log @D-YE-03
Scenario: a log call with structured arguments
  Given `Effect.log('a', 'b', { id })`
  When the rule runs
  Then it reports `manualLogging` because the port takes one message string
```
```ts
Effect.log('a', 'b', { id });
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-resources-logging @fix:none @D-YE-05
Scenario: already migrated
  Given `await using r = await use(resource(open, close))`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
const f = op()(async ({ use }) => { await using r = await use(resource(open, close)); return r.value; });
```

```gherkin
@rule:migrate-resources-logging @fix:none @D-YE-05
Scenario: console logging that is not Effect logging
  Given `Effect.sync(() => console.log(line))`
  When the rule runs
  Then there is no report (migrate-combinators owns the sync call, and EMF lines stay top-level)
```
```ts
const emit = Effect.sync(() => console.log(line));
```

```gherkin
@rule:migrate-resources-logging @fix:none @D-YE-05
Scenario: Idempotent second pass
  Given the accepted suggestion outputs above
  When the rule runs a second time
  Then it reports 0 diagnostics for them
```

```gherkin
@rule:migrate-resources-logging @fix:suggest @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `Effect.ensuring(x, cleanup)`
  When the first suggestion is applied in <host>
  Then the output is the try/finally op of the `ensuring` scenario byte for byte
  Examples:
    | host   |
    | oxlint |
    | eslint |
    | rslint |
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { migrateResourcesLoggingRule } from '../../src/rules/migrate-resources-logging.ts';

// The scenarios omit imports; the Background says `Effect`, `Logger` are imported from effect.
// This header is prepended to code and output of every case (reports then sit on line 2).
// Imports are not edited by this rule (D-YE-06), so the header is identical in the output.
// A report offers one suggestion that rewrites only its own call; the "level-specific log functions"
// scenario therefore has two reports, each suggestion replacing its own line and adding the `log` dependency.
const HEADER = "import { Effect, Logger } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-resources-logging] already migrated',
    code: withHeader(
      'const f = op()(async ({ use }) => { await using r = await use(resource(open, close)); return r.value; });',
    ),
  },
  {
    name: '[migrate-resources-logging] console logging that is not Effect logging',
    code: withHeader('const emit = Effect.sync(() => console.log(line));'),
  },
];

/** A report with one suggestion, optionally at a 1-based position. */
function suggestion(
  messageId: string,
  suggestionId: string,
  output: string,
  position?: readonly [number, number],
): ExpectedReport {
  return {
    messageId,
    suggestions: [{ messageId: suggestionId, output: withHeader(output) }],
    ...(position === undefined ? {} : { line: position[0], column: position[1] }),
  };
}

/** One suggest scenario: the autofix output equals the input (`output: null`). */
function suggest(title: string, code: string, ...errors: ExpectedReport[]): InvalidCase {
  return {
    name: `[migrate-resources-logging] ${title}`,
    code: withHeader(code),
    errors,
    output: null,
  };
}

/** One manual scenario: reports without a fix or suggestion. */
function manual(title: string, code: string, ...messageIds: string[]): InvalidCase {
  return {
    name: `[migrate-resources-logging] ${title}`,
    code: withHeader(code),
    errors: messageIds.map((messageId) => report(messageId)),
    output: null,
  };
}

const LOG_DEPS = 'log: (message: string) => void';

const invalid: InvalidCase[] = [
  suggest(
    'acquireUseRelease',
    'Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => Effect.sync(() => rm(dir)));',
    suggestion(
      'suggestResource',
      'toResource',
      lines(
        'op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> }>()(async ({ use }) => {',
        '  await using dir = await use(resource(makeTemp, (d) => { rm(d); }));',
        '  return await use(write(dir.value));',
        '});',
      ),
      [2, 1],
    ),
  ),
  suggest(
    'a release that returns a promise-yielding sync effect',
    'Effect.acquireUseRelease(open, (f) => read(f), (f) => Effect.sync(() => f.close()));',
    suggestion(
      'suggestResource',
      'toResource',
      lines(
        'op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>()(async ({ use }) => {',
        '  await using f = await use(resource(open, (x) => { x.close(); }));',
        '  return await use(read(f.value));',
        '});',
      ),
    ),
  ),
  suggest(
    'ensuring',
    'Effect.ensuring(x, cleanup);',
    suggestion(
      'suggestEnsuring',
      'toTryFinally',
      lines(
        'op<{ errors: ErrorOf<typeof x>; deps: Deps<typeof x> }>()(async ({ use }) => {',
        '  try { return await use(x); } finally { await use(cleanup); }',
        '});',
      ),
    ),
  ),
  suggest(
    'acquireRelease inside a scoped body',
    lines(
      'function* scoped() {',
      '  const conn = yield* Effect.acquireRelease(open, (c) => Effect.sync(() => c.end()));',
      '}',
    ),
    suggestion(
      'suggestResource',
      'toResource',
      lines(
        'function* scoped() {',
        '  await using conn = await use(resource(open, (c) => { c.end(); }));',
        '}',
      ),
    ),
  ),
  suggest(
    'Effect.log inside a generator body',
    lines(
      'const made = op<{ deps: { stripe: Stripe } }>()(async ({ use, deps }) => {',
      '  await use(Effect.log(`created ${id}`));',
      '});',
    ),
    suggestion(
      'suggestLog',
      'toLogPort',
      lines(
        `const made = op<{ deps: { stripe: Stripe; ${LOG_DEPS} } }>()(async ({ deps }) => {`,
        '  deps.log(`created ${id}`);',
        '});',
      ),
    ),
  ),
  suggest(
    'level-specific log functions',
    lines(
      'const a = op<{ deps: { x: X } }>()(async ({ use, deps }) => {',
      "  await use(Effect.logWarning('slow'));",
      '  await use(Effect.logError(`failed ${id}`));',
      '});',
    ),
    suggestion(
      'suggestLog',
      'toLogPort',
      lines(
        `const a = op<{ deps: { x: X; ${LOG_DEPS} } }>()(async ({ use, deps }) => {`,
        "  deps.log('slow');",
        '  await use(Effect.logError(`failed ${id}`));',
        '});',
      ),
    ),
    suggestion(
      'suggestLog',
      'toLogPort',
      lines(
        `const a = op<{ deps: { x: X; ${LOG_DEPS} } }>()(async ({ use, deps }) => {`,
        "  await use(Effect.logWarning('slow'));",
        '  deps.log(`failed ${id}`);',
        '});',
      ),
    ),
  ),
  suggest(
    'Effect.log outside an op body',
    "const note = Effect.log('hello');",
    suggestion(
      'suggestLog',
      'toLogPort',
      `const note = op<{ deps: { ${LOG_DEPS} } }>()(async ({ deps }) => { deps.log('hello'); });`,
    ),
  ),
  suggest(
    'Logger.layer with a custom logger',
    'Logger.layer([Logger.make(({ message }) => console.log(String(message)))]);',
    suggestion('suggestLogger', 'toLogDep', '{ log: (message: string) => console.log(message) };'),
  ),
  manual(
    'addFinalizer, scoped, annotateLogs and withLogSpan',
    lines(
      'Effect.addFinalizer(() => x);',
      'Effect.scoped(body);',
      "Effect.annotateLogs(body, { k: 'v' });",
      "Effect.withLogSpan(body, 'span');",
    ),
    'manualResource',
    'manualResource',
    'manualLogging',
    'manualLogging',
  ),
  manual(
    'a release that reads the exit argument',
    'Effect.acquireUseRelease(open, use, (dir, exit) => Exit.isFailure(exit) ? keep(dir) : rm(dir));',
    'manualReleaseExit',
  ),
  manual('a log call with structured arguments', "Effect.log('a', 'b', { id });", 'manualLogging'),
];

runRuleCases(
  'migrate-resources-logging',
  migrateResourcesLoggingRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
