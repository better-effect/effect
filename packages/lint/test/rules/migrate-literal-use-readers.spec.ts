/*
Feature: rules that read the op context `use` by name find it under the name the body binds it to (T-1413)
  As the migrate-time, migrate-logging, migrate-cache, migrate-error-handling and migrate-run rules and the handle matcher of require-using
  I want to recognise a `use(...)` call, and to decide whether `use` is still referenced, by the local name the enclosing body's context parameter binds `use` to
  So that a body that aliases the member (`{ use: step }`) or that migrate-gen renamed (`{ use: use2 }`, T-1391) is rewritten like a plain `{ use }` body, instead of being skipped or losing a `use` binding that is still in use

  Background:
    Given op bodies written as `op(...)(async ({ ... }) => { ... })` whose first parameter destructures `use` under some local name
    And an unaliased `{ use }` body, a plain `ctx` parameter and a body without parameters keep their output byte for byte

  Rule migrate-time

  Scenario: a TestClock move awaited through an aliased use becomes a fake clock call
    Given a file with `const clock = fakeClock(...)` and `async ({ use: step }) => { await step(TestClock.adjust('1 second')); }`
    When the rule runs with --fix
    Then the body is `async () => { await clock.advance(1_000); }` (the alias is dropped with its last reference)

  Scenario: the alias stays while the body still calls it
    Given `async ({ use: step }) => { await step(TestClock.setTime(new Date(5))); await step(other); }`
    When the rule runs with --fix
    Then the body is `async ({ use: step }) => { await clock.set(5); await step(other); }`

  Scenario: a move in a nested op that renamed use to use2 is rewritten and the outer use is left alone
    Given an outer op `async ({ use })` that calls `await use(inner)` where `inner` is `async ({ use: use2 }) => { await use2(TestClock.adjust('1 second')); }`
    When the rule runs with --fix
    Then the nested body is `async () => { await clock.advance(1_000); }` and the outer `use` call stays

  Scenario: the outer use inside a nested op that renamed its own is not a mover site (exceptional)
    Given a nested op `async ({ use: use2 })` that calls `await use(TestClock.adjust('1 second'))` of the outer op
    When the rule runs
    Then it reports `fallbackClock` and changes nothing (the outer `use` is not this body's context)

  Scenario: an unaliased use is unchanged (characterization)
    Given `async ({ use }) => { await use(TestClock.adjust('1 second')); }`
    When the rule runs with --fix
    Then the body is `async () => { await clock.advance(1_000); }`

  Rule migrate-logging

  Scenario: a log statement awaited through an aliased use becomes a logger call
    Given `op<{ deps: { stripe: Stripe } }>()(async ({ use: step, deps }) => { await step(Effect.log(...)); })`
    When the rule runs with --fix
    Then the statement is `deps.log.info(...)`, the spec gains `log: MigratedLogger` and the unused alias leaves the destructuring

  Scenario: the alias stays while another statement still calls it
    Given an aliased body that also runs `await step(load)`
    When the rule runs with --fix
    Then `use: step` stays in the destructuring and only the log statement is rewritten

  Scenario: a log statement in a nested op that renamed use to use2 is grouped in that op
    Given a nested op `async ({ use: use2, deps })` with `await use2(Effect.log('hi'))`
    When the rule runs with --fix
    Then the nested body logs through `deps.log` and loses `use: use2`; the outer op is unchanged

  Rule migrate-cache

  Scenario: a cache construction awaited through an aliased use is hoisted
    Given `async ({ use: step }) => { const cache = await step(Cache.make(...)); return cache('a'); }`
    When the rule runs with --fix
    Then the construction becomes a module level `memo(...)` in front of the op and the declaration leaves the body

  Scenario: a cache construction in a nested op that renamed use to use2 is hoisted
    Given a nested op `async ({ use: use2 })` with `const cache = await use2(Cache.make(...))`
    When the rule runs with --fix
    Then the `memo(...)` is hoisted in front of the statement of the outer op body that holds the nested op

  Scenario: a listed memo awaited through an aliased use is the memo itself
    Given `memoExports: ['makeItemCache']` and `await step(makeItemCache)` in a body that aliases use
    When the rule runs with --fix
    Then the expression becomes `makeItemCache`

  Scenario: a construction handed to the outer use inside a nested op is not rewritten in place (invalid)
    Given a nested op `async ({ use: use2 })` that runs `await use(Cache.make(...))` of the outer op
    When the rule runs
    Then nothing is rewritten (a memo would reach the outer `use`, which runs ops)

  Rule migrate-error-handling

  Scenario: exit awaited through an aliased use keeps its declarator for the kind checks
    Given `async ({ use: step }) => { const exit = await step(Effect.exit(x)); if (Exit.isFailure(exit)) report(Cause.squash(exit.cause)); }`
    When the rule runs with --fix
    Then the exit becomes `step(settle(x))` and the checks read `kind`

  Scenario: exit in a nested op that renamed use to use2 reads the declarator the same way
    Given a nested op `async ({ use: use2 })` with the same exit and checks
    When the rule runs with --fix
    Then the exit becomes `use2(settle(x))` and the checks read `kind`

  Rule migrate-run

  Scenario: a provide wrapper handed to an aliased use extends the enclosing op spec
    Given `op('main')(async ({ use: step }) => step(provide(job, { store: () => impl })))`
    When the rule runs with --fix
    Then the enclosing op gains `<{ errors: ...; deps: ... }>` like the unaliased op does

  Scenario: the outer use inside a nested op that renamed its own does not extend the nested spec (exceptional)
    Given a nested op `async ({ use: use2 })` that calls the outer `use(provide(job, { store: () => impl }))`
    When the rule runs with --fix
    Then the wrapper states its own spec and the nested op spec is not changed

  Rule require-using (handle matcher)

  Scenario: a resource acquired through an aliased use must be bound with await using
    Given `async ({ use: step }) => { const dir = await step(resource(makeDir, removeDir)); }`
    When the rule runs with --fix
    Then `const` becomes `await using`

  Scenario: a resource acquired through the outer use inside a nested op that renamed its own is still an acquisition (characterization)
    Given a nested op `async ({ use: use2 })` that binds `const dir = await use(resource(makeDir, removeDir))`
    When the rule runs with --fix
    Then `const` becomes `await using` (the handle leaks whichever `use` made it, so the checker accepts the local name and the literal `use`)

Unit tests are generated from this BDD description.
*/
import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';
import { migrateErrorHandlingRule } from '../../src/rules/migrate-error-handling.ts';
import { migrateLoggingRule } from '../../src/rules/migrate-logging.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';
import { requireUsingRule } from '../../src/rules/require-using.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const header = (head: string) => (code: string) => `${head}\n${code}`;

const FAKE = 'const clock = fakeClock({ now: 0 });';

const time = header(
  "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nimport { fakeClock, op, run } from '@better-effect/core';",
);

const timeCases: InvalidCase[] = [
  {
    name: '[migrate-time][T-1413] a TestClock move awaited through an aliased use becomes a fake clock call',
    code: time(
      lines(
        FAKE,
        "const t = op('t')(async ({ use: step }) => { await step(TestClock.adjust('1 second')); });",
      ),
    ),
    errors: [report('autoClockMover')],
    output: time(lines(FAKE, "const t = op('t')(async () => { await clock.advance(1_000); });")),
  },
  {
    name: '[migrate-time][T-1413] the alias stays while the body still calls it',
    code: time(
      lines(
        FAKE,
        "const t = op('t')(async ({ use: step }) => { await step(TestClock.setTime(new Date(5))); await step(other); });",
      ),
    ),
    errors: [report('autoClockMover')],
    output: time(
      lines(
        FAKE,
        "const t = op('t')(async ({ use: step }) => { await clock.set(5); await step(other); });",
      ),
    ),
  },
  {
    name: '[migrate-time][T-1413] a move in a nested op that renamed use to use2 is rewritten and the outer use stays',
    code: time(
      lines(
        FAKE,
        "const t = op('t')(async ({ use }) => {",
        "  await use(op('n')(async ({ use: use2 }) => { await use2(TestClock.adjust('1 second')); }));",
        '});',
      ),
    ),
    errors: [report('autoClockMover')],
    output: time(
      lines(
        FAKE,
        "const t = op('t')(async ({ use }) => {",
        "  await use(op('n')(async () => { await clock.advance(1_000); }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-time][T-1413] the outer use inside a nested op that renamed its own is not a mover site',
    code: time(
      lines(
        FAKE,
        "const t = op('t')(async ({ use }) => {",
        "  await use(op('n')(async ({ use: use2 }) => { await use2(other); await use(TestClock.adjust('1 second')); }));",
        '});',
      ),
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time][T-1413] an unaliased use is unchanged',
    code: time(
      lines(
        FAKE,
        "const t = op('t')(async ({ use }) => { await use(TestClock.adjust('1 second')); });",
      ),
    ),
    errors: [report('autoClockMover')],
    output: time(lines(FAKE, "const t = op('t')(async () => { await clock.advance(1_000); });")),
  },
];

const logging = header("import { Effect, Logger } from 'effect';");

const loggingCases: InvalidCase[] = [
  {
    name: '[migrate-logging][T-1413] a log statement awaited through an aliased use becomes a logger call',
    code: logging(
      lines(
        'const made = op<{ deps: { stripe: Stripe } }>()(async ({ use: step, deps }) => {',
        '  await step(Effect.log(`created ${id}`));',
        '});',
      ),
    ),
    errors: [report('autoLog')],
    output: logging(
      lines(
        'const made = op<{ deps: { stripe: Stripe; log: MigratedLogger } }>()(async ({ deps }) => {',
        '  deps.log.info(`created ${id}`);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging][T-1413] the alias stays while another statement still calls it',
    code: logging(
      lines(
        'const a = op<{ errors: ErrorOf<typeof load>; deps: Deps<typeof load> }>()(async ({ use: step }) => {',
        '  const v = await step(load);',
        "  await step(Effect.log('loaded'));",
        '  return v;',
        '});',
      ),
    ),
    errors: [report('autoLog')],
    output: logging(
      lines(
        'const a = op<{ errors: ErrorOf<typeof load>; deps: Deps<typeof load> & { log: MigratedLogger } }>()(async ({ use: step, deps }) => {',
        '  const v = await step(load);',
        "  deps.log.info('loaded');",
        '  return v;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging][T-1413] a log statement in a nested op that renamed use to use2 is grouped in that op',
    code: logging(
      lines(
        'const outer = op()(async ({ use }) => {',
        '  return await use(op<{ deps: { x: X } }>()(async ({ use: use2, deps }) => {',
        "    await use2(Effect.log('hi'));",
        '  }));',
        '});',
      ),
    ),
    errors: [report('autoLog')],
    output: logging(
      lines(
        'const outer = op()(async ({ use }) => {',
        '  return await use(op<{ deps: { x: X; log: MigratedLogger } }>()(async ({ deps }) => {',
        "    deps.log.info('hi');",
        '  }));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-logging][T-1413] an unaliased use is unchanged',
    code: logging(
      lines(
        'const made = op<{ deps: { stripe: Stripe } }>()(async ({ use, deps }) => {',
        '  await use(Effect.log(`created ${id}`));',
        '});',
      ),
    ),
    errors: [report('autoLog')],
    output: logging(
      lines(
        'const made = op<{ deps: { stripe: Stripe; log: MigratedLogger } }>()(async ({ deps }) => {',
        '  deps.log.info(`created ${id}`);',
        '});',
      ),
    ),
  },
];

const cache = header(
  "import { Cache, Duration, Effect, Exit } from 'effect';\nimport { op } from '@better-effect/core';",
);
const MAKE = 'Cache.make({ lookup: fetchItem, capacity: 10 })';
const MEMO =
  'memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 })';

const cacheCases: InvalidCase[] = [
  {
    name: '[migrate-cache][T-1413] a cache construction awaited through an aliased use is hoisted',
    code: cache(
      lines(
        "const load = op('load')(async ({ use: step }) => {",
        `  const cache = await step(${MAKE});`,
        "  return cache('a');",
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: cache(
      lines(
        `const cache = ${MEMO};`,
        "const load = op('load')(async ({ use: step }) => {",
        "  return cache('a');",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1413] a cache construction in a nested op that renamed use to use2 is hoisted',
    code: cache(
      lines(
        "const outer = op('outer')(async ({ use }) => {",
        "  return await use(op('inner')(async ({ use: use2 }) => {",
        `    const cache = await use2(${MAKE});`,
        "    return cache('a');",
        '  }));',
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: cache(
      lines(
        "const outer = op('outer')(async ({ use }) => {",
        `  const cache = ${MEMO};`,
        "  return await use(op('inner')(async ({ use: use2 }) => {",
        "    return cache('a');",
        '  }));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1413] a listed memo awaited through an aliased use is the memo itself',
    code: cache(
      'const g = op()(async ({ use: step }) => { const c = await step(makeItemCache); });',
    ),
    options: [{ memoExports: ['makeItemCache'] }],
    errors: [report('autoMemo')],
    output: cache('const g = op()(async ({ use: step }) => { const c = makeItemCache; });'),
  },
  {
    name: '[migrate-cache][T-1413] a construction handed to the outer use inside a nested op is not rewritten in place',
    code: cache(
      lines(
        "const outer = op('outer')(async ({ use }) => {",
        "  return await use(op('inner')(async ({ use: use2 }) => {",
        `    const cache = await use(${MAKE});`,
        "    return cache('a');",
        '  }));',
        '});',
      ),
    ),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache][T-1413] an unaliased use is hoisted as before',
    code: cache(
      lines(
        "const load = op('load')(async ({ use }) => {",
        `  const cache = await use(${MAKE});`,
        "  return cache('a');",
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: cache(
      lines(
        `const cache = ${MEMO};`,
        "const load = op('load')(async ({ use }) => {",
        "  return cache('a');",
        '});',
      ),
    ),
  },
];

const errorHandling = header("import { Cause, Effect, Exit } from 'effect';");
const EXIT_CHECK =
  "  if (exit.kind !== 'ok') report(exit.kind === 'aborted' ? exit.reason : exit.kind === 'defect' ? exit.defect : exit.error);";

const errorCases: InvalidCase[] = [
  {
    name: '[migrate-error-handling][T-1413] exit awaited through an aliased use keeps its declarator for the kind checks',
    code: errorHandling(
      lines(
        'const probe = op()(async ({ use: step }) => {',
        '  const exit = await step(Effect.exit(x));',
        '  if (Exit.isFailure(exit)) report(Cause.squash(exit.cause));',
        '});',
      ),
    ),
    errors: [report('autoSettleExit')],
    output: errorHandling(
      lines(
        'const probe = op()(async ({ use: step }) => {',
        '  const exit = await step(settle(x));',
        EXIT_CHECK,
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling][T-1413] exit in a nested op that renamed use to use2 reads the declarator the same way',
    code: errorHandling(
      lines(
        'const outer = op()(async ({ use }) => {',
        '  return await use(op()(async ({ use: use2 }) => {',
        '    const exit = await use2(Effect.exit(x));',
        '    if (Exit.isFailure(exit)) report(Cause.squash(exit.cause));',
        '  }));',
        '});',
      ),
    ),
    errors: [report('autoSettleExit')],
    output: errorHandling(
      lines(
        'const outer = op()(async ({ use }) => {',
        '  return await use(op()(async ({ use: use2 }) => {',
        '    const exit = await use2(settle(x));',
        `  ${EXIT_CHECK}`,
        '  }));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling][T-1413] an unaliased use is unchanged',
    code: errorHandling(
      lines(
        'const probe = op()(async ({ use }) => {',
        '  const exit = await use(Effect.exit(x));',
        '  if (Exit.isFailure(exit)) report(Cause.squash(exit.cause));',
        '});',
      ),
    ),
    errors: [report('autoSettleExit')],
    output: errorHandling(
      lines(
        'const probe = op()(async ({ use }) => {',
        '  const exit = await use(settle(x));',
        EXIT_CHECK,
        '});',
      ),
    ),
  },
];

const JOB_SPEC = 'ErrorOf<typeof job>';
const JOB_DEPS = "Omit<Deps<typeof job>, 'store'>";
const WRAPPER_SPEC = `op<{ errors: ${JOB_SPEC}; deps: ${JOB_DEPS} }>`;

const runCases: InvalidCase[] = [
  {
    name: '[migrate-run][T-1413] a provide wrapper handed to an aliased use extends the enclosing op spec',
    code: "export const main = op('main')(async ({ use: step }) => step(provide(job, { store: () => impl })));",
    filename: 'src/sample.ts',
    errors: [report('autoRunFactoryDeps')],
    output: `export const main = ${WRAPPER_SPEC}('main')(async ({ use: step }) => step(${WRAPPER_SPEC}('sample_L1')(async ({ use }) => use(provide(job, await use(wire({ store: () => impl }, { retryFailedBuild: false }).deps))))));`,
  },
  {
    name: '[migrate-run][T-1413] the outer use inside a nested op that renamed its own does not extend the nested spec',
    code: lines(
      "export const main = op('main')(async ({ use }) => use(op('inner')(async ({ use: use2 }) => {",
      '  await use2(other);',
      '  return use(provide(job, { store: () => impl }));',
      '})));',
    ),
    filename: 'src/sample.ts',
    errors: [report('autoRunFactoryDeps')],
    output: lines(
      "export const main = op('main')(async ({ use }) => use(op('inner')(async ({ use: use2 }) => {",
      '  await use2(other);',
      `  return use(${WRAPPER_SPEC}('sample_L3')(async ({ use }) => use(provide(job, await use(wire({ store: () => impl }, { retryFailedBuild: false }).deps)))));`,
      '})));',
    ),
  },
  {
    name: '[migrate-run][T-1413] an unaliased use extends the enclosing op spec as before',
    code: "export const main = op('main')(async ({ use }) => use(provide(job, { store: () => impl })));",
    filename: 'src/sample.ts',
    errors: [report('autoRunFactoryDeps')],
    output: `export const main = ${WRAPPER_SPEC}('main')(async ({ use }) => use(${WRAPPER_SPEC}('sample_L1')(async ({ use }) => use(provide(job, await use(wire({ store: () => impl }, { retryFailedBuild: false }).deps))))));`,
  },
];

const RES = "import { op, resource } from '@better-effect/core';";

const usingCases: InvalidCase[] = [
  {
    name: '[require-using][T-1413] a resource acquired through an aliased use must be bound with await using',
    code: lines(
      RES,
      'op()(async ({ use: step }) => {',
      '  const dir = await step(resource(makeDir, removeDir))',
      '})',
    ),
    errors: [report('requireUsing')],
    output: lines(
      RES,
      'op()(async ({ use: step }) => {',
      '  await using dir = await step(resource(makeDir, removeDir))',
      '})',
    ),
  },
  {
    name: '[require-using][T-1413] a resource acquired through the outer use inside a nested op that renamed its own is still an acquisition',
    code: lines(
      RES,
      'op()(async ({ use }) => use(op()(async ({ use: use2 }) => {',
      '  const dir = await use(resource(makeDir, removeDir))',
      '  await use2(work(dir))',
      '})))',
    ),
    errors: [report('requireUsing')],
    output: lines(
      RES,
      'op()(async ({ use }) => use(op()(async ({ use: use2 }) => {',
      '  await using dir = await use(resource(makeDir, removeDir))',
      '  await use2(work(dir))',
      '})))',
    ),
  },
  {
    name: '[require-using][T-1413] an unaliased use is unchanged',
    code: lines(
      RES,
      'op()(async ({ use }) => {',
      '  const dir = await use(resource(makeDir, removeDir))',
      '})',
    ),
    errors: [report('requireUsing')],
    output: lines(
      RES,
      'op()(async ({ use }) => {',
      '  await using dir = await use(resource(makeDir, removeDir))',
      '})',
    ),
  },
];

const both = { hosts: ['eslint', 'oxlint'] } as const;

runRuleCases('migrate-time', migrateTimeRule, { valid: [], invalid: timeCases }, both);
runRuleCases('migrate-logging', migrateLoggingRule, { valid: [], invalid: loggingCases }, both);
runRuleCases('migrate-cache', migrateCacheRule, { valid: [], invalid: cacheCases }, both);
runRuleCases(
  'migrate-error-handling',
  migrateErrorHandlingRule,
  { valid: [], invalid: errorCases },
  both,
);
runRuleCases('migrate-run', migrateRunRule, { valid: [], invalid: runCases }, both);
runRuleCases('require-using', requireUsingRule, { valid: [], invalid: usingCases }, both);
