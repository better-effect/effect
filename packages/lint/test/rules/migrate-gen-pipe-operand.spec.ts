/*
# T-1403: a generator waits for a pipeline in a `yield*` operand and never names `pipe` in its op spec

Why: `yield* pipe(job, Effect.map(f))` and `yield* job.pipe(Effect.map(f))` have no query of their own. The op spec was built from the `pipe(...)` call before migrate-pipe unfolded it, so it read `ErrorOf<ReturnType<typeof pipe>>` (or `typeof job.pipe`), and the `pipe` import stayed referenced. The operand is only readable in its unfolded data-first form, so the generator is left for a later pass, once the pipe rule has unfolded the pipeline. A pipeline the pipe rule will never unfold has no rewrite at all. A `yield*` operand holding a flatMap with a path callback made the cache read crash.

Feature: migrate-gen leaves a pipeline operand for the pipe rule

  Background:
    Given a file that imports `Effect` and `pipe` from 'effect'
    And an op `job` and an own function `mine`

  # valid
  Scenario: a data-first pipe operand is left for a later pass
    Given `yield* pipe(job, Effect.map(f))`, also with two steps and also as `const n = yield* ...`
    When migrate-gen runs with --fix
    Then the generator reports `pendingInner` and nothing is rewritten

  # valid
  Scenario: a method pipe operand is left for a later pass
    Given `yield* job.pipe(Effect.map(f))`, also with two steps and with a call as receiver (`load(1).pipe(...)`)
    When migrate-gen runs with --fix
    Then the generator reports `pendingInner` and nothing is rewritten

  # valid
  Scenario: a pipeline nested in a combinator operand is left for a later pass
    Given `yield* Effect.all([pipe(job, Effect.map(f)), job])`
    When migrate-gen runs with --fix
    Then the generator reports `pendingInner` and nothing is rewritten

  # valid
  Scenario: the unfolded form is converted and no spec entry names `pipe`
    Given `yield* Effect.map(job, f)` and `yield* Effect.catchTag(job, 'Boom', onBoom)`, which is what the pipe rule leaves
    When migrate-gen runs with --fix
    Then the op is written, the recover entries are typed from `job` and `onBoom`, and the text has no `pipe`

  # valid
  Scenario: a pipeline that is not a yield operand does not hold the generator back
    Given `const f = pipe(job, Effect.map(g)); return yield* f` and `yield* Effect.sync(() => pipe(1, add))`
    When migrate-gen runs with --fix
    Then the generator is converted as before

  # invalid
  Scenario: a pipeline the pipe rule will not unfold has no rewrite
    Given `yield* pipe(job, mine)`, `yield* job.pipe(mine)` and `yield* pipe(job, ...steps)`
    When migrate-gen runs with --fix
    Then the generator reports `fallbackYield` for the operand and nothing is rewritten

  # exceptional
  Scenario: a flatMap with a path callback does not break the rule
    Given `yield* Effect.flatMap(load(1), handler)` with `handler` an identifier
    When migrate-gen runs with --fix
    Then the rule does not throw and the generator is converted with no entry for the call

Unit tests are generated from this BDD description.
*/
import type { InvalidCase, ValidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const IMPORTS = "import { Effect, pipe } from 'effect';";

/** A generator `main` with the given body rows. */
const generator = (...body: string[]): string =>
  lines(IMPORTS, 'const main = Effect.gen(function* () {', ...body, '});');

/** The same generator after the rewrite: an op with the given spec, the body rows already as `await use(...)`. */
const rewrittenWith = (spec: string, ...body: string[]): string =>
  lines(IMPORTS, `const main = op${spec}('main')(async ({ use }) => {`, ...body, '});');

/** A generator the rule leaves for the pipe rule: one `pendingInner` report, no fix. */
function pendingCase(name: string, ...body: string[]): InvalidCase {
  return {
    name: `[migrate-gen] ${name}`,
    filename: 'src/sample.ts',
    code: generator(...body),
    errors: [report('pendingInner')],
    output: null,
  };
}

/** A generator the rule can never rewrite: one `fallbackYield` report, no fix. */
function fallbackCase(name: string, ...body: string[]): InvalidCase {
  return {
    name: `[migrate-gen] ${name}`,
    filename: 'src/sample.ts',
    code: generator(...body),
    errors: [report('fallbackYield')],
    output: null,
  };
}

/** A generator the rule converts in this pass. */
function convertedCase(name: string, before: string[], after: string[], spec = ''): InvalidCase {
  return {
    name: `[migrate-gen] ${name}`,
    filename: 'src/sample.ts',
    code: generator(...before),
    errors: [report('autoGen')],
    output: rewrittenWith(spec, ...after),
  };
}

const STEP = '(x) => x + 1';

const dataFirst: InvalidCase[] = [
  pendingCase(
    'a data-first pipe operand waits for the pipe rule',
    `  const n = yield* pipe(job, Effect.map(${STEP}));`,
    '  return n;',
  ),
  pendingCase(
    'a data-first pipe operand with two steps waits for the pipe rule',
    `  return yield* pipe(job, Effect.map(${STEP}), Effect.map(${STEP}));`,
  ),
  pendingCase(
    'a data-first pipe operand of an expression statement waits for the pipe rule',
    `  yield* pipe(job, Effect.map(${STEP}));`,
  ),
];

const method: InvalidCase[] = [
  pendingCase(
    'a method pipe operand waits for the pipe rule',
    `  const n = yield* job.pipe(Effect.map(${STEP}));`,
    '  return n;',
  ),
  pendingCase(
    'a method pipe operand with two steps waits for the pipe rule',
    `  return yield* job.pipe(Effect.map(${STEP}), Effect.map(${STEP}));`,
  ),
  pendingCase(
    'a method pipe operand with a call as receiver waits for the pipe rule',
    `  return yield* load(1).pipe(Effect.map(${STEP}));`,
  ),
];

const nested: InvalidCase[] = [
  pendingCase(
    'a pipeline inside a combinator operand waits for the pipe rule',
    `  return yield* Effect.all([pipe(job, Effect.map(${STEP})), job]);`,
  ),
];

const unfolded: InvalidCase[] = [
  convertedCase(
    'the unfolded form of a pipeline is converted with no entry naming pipe',
    ['  const n = yield* Effect.map(job, (x) => x + 1);', '  return n;'],
    ['  const n = await use(Effect.map(job, (x) => x + 1));', '  return n;'],
    '<{ errors: ErrorOf<typeof job>; deps: Deps<typeof job> }>',
  ),
  convertedCase(
    'a pipeline that is not a yield operand does not hold the generator back',
    ['  const f = pipe(job, Effect.map((x) => x + 1));', '  return yield* f;'],
    ['  const f = pipe(job, Effect.map((x) => x + 1));', '  return await use(f);'],
  ),
  {
    name: '[migrate-gen] a pipeline inside a callback of the operand does not hold the generator back',
    filename: 'src/sample.ts',
    code: generator('  return yield* Effect.sync(() => pipe(1, (x) => x + 1));'),
    errors: [report('autoGen')],
    output: lines(
      IMPORTS,
      "const main = op('main')(async () => {",
      '  return (() => pipe(1, (x) => x + 1))();',
      '});',
    ),
  },
];

const notUnfolded: InvalidCase[] = [
  fallbackCase(
    'a data-first pipe over an own function has no rewrite',
    '  return yield* pipe(job, mine);',
  ),
  fallbackCase(
    'a method pipe over an own function has no rewrite',
    '  return yield* job.pipe(mine);',
  ),
  fallbackCase(
    'a data-first pipe with a spread step has no rewrite',
    '  return yield* pipe(job, ...steps);',
  ),
];

const exceptional: InvalidCase[] = [
  convertedCase(
    'a flatMap with a path callback does not break the rule',
    ['  return yield* Effect.flatMap(load(1), handler);'],
    ['  return await use(Effect.flatMap(load(1), handler));'],
  ),
];

const valid: ValidCase[] = [];

runRuleCases(
  'migrate-gen leaves a pipeline operand for the pipe rule (T-1403)',
  migrateGenRule,
  {
    valid,
    invalid: [...dataFirst, ...method, ...nested, ...unfolded, ...notUnfolded, ...exceptional],
  },
  { hosts: ['eslint', 'oxlint'] },
);
