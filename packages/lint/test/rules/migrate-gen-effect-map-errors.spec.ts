import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEADER = lines(
  "import { Effect } from 'effect';",
  "import { deliver, job, log, lookup } from './deps';",
);
const q = (name: string): string => `ReturnType<typeof ${name}>`;
const entries = (query: string): string => `<{ errors: ErrorOf<${query}>; deps: Deps<${query}> }>`;
const mapped = (query: string): string => entries(`Op<unknown, ErrorOf<${query}>, Deps<${query}>>`);

/** A body line as written in the generator and as migrated (`yield*` becomes `await use(...)`). */
type BodyLine = readonly [source: string, migrated: string];

/** `  return yield* <operand>;` and its migrated form. */
function returns(operand: string): BodyLine {
  return [`  return yield* ${operand};`, `  return await use(${operand});`];
}

/** A line the migration keeps as it is. */
function kept(line: string): BodyLine {
  return [line, line];
}

/** One generator `name` with the given body lines, rewritten to `op<spec>('<name>')` (an empty spec is `op('<name>')`). */
function genCase(
  title: string,
  name: string,
  body: readonly BodyLine[],
  spec: string,
): InvalidCase {
  return {
    name: `[migrate-gen] ${title}`,
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      `const ${name} = Effect.gen(function* () {`,
      ...body.map(([source]) => source),
      '});',
    ),
    errors: [report('autoGen')],
    output: lines(
      HEADER,
      `const ${name} = op${spec}('${name}')(async ({ use }) => {`,
      ...body.map(([, migrated]) => migrated),
      '});',
    ),
  };
}

const LOOKUP = entries(q('lookup'));

const invalid: InvalidCase[] = [
  genCase(
    'a map over a call states the entries of the call',
    'alpha',
    [returns("Effect.map(lookup('k'), (x) => x + 1)")],
    LOOKUP,
  ),
  genCase(
    'an as over a call states the entries of the call',
    'bravo',
    [returns("Effect.as(lookup('k'), 1)")],
    LOOKUP,
  ),
  genCase(
    'a map over an imported op states the entries of the path',
    'charlie',
    [returns('Effect.map(job, (x) => x + 1)')],
    entries('typeof job'),
  ),
  genCase(
    'a map of a map states the entries of the innermost call',
    'delta',
    [returns("Effect.map(Effect.map(lookup('k'), (x) => x + 1), (x) => x * 2)")],
    LOOKUP,
  ),
  genCase(
    'a map over a forEach reads through the forEach',
    'echo',
    [returns('Effect.map(Effect.forEach(xs, deliver), (x) => x.length)')],
    mapped(q('deliver')),
  ),
  genCase(
    'a map inside a forEach callback over an imported op states its entries',
    'foxtrot',
    [returns('Effect.forEach(xs, (t) => Effect.map(lookup(t), (x) => x + 1))')],
    mapped(q('lookup')),
  ),
  genCase(
    'a map over a body-local operand adds no entry (invalid)',
    'golf',
    [kept("  const local = lookup('k');"), returns('Effect.map(local, (x) => x + 1)')],
    '',
  ),
  genCase(
    'a map over a body-local function that shadows an import adds no entry (invalid)',
    'hotel',
    [kept('  const lookup = (k) => job;'), returns("Effect.map(lookup('k'), (x) => x + 1)")],
    '',
  ),
  genCase(
    'a map over a forEach callback parameter adds no entry (invalid)',
    'india',
    [returns('Effect.forEach(xs, (x) => Effect.map(x.load(), (n) => n + 1))')],
    '',
  ),
  genCase(
    'a tap keeps no entry because its callback may add errors (invalid)',
    'juliet',
    [returns("Effect.tap(lookup('k'), log)")],
    '',
  ),
  genCase(
    'a data-last map with one argument never writes typeof of its callback (exceptional)',
    'kilo',
    [returns('Effect.map((x) => x + 1)')],
    '',
  ),
  genCase(
    'a map over an operand without a query adds no entry (exceptional)',
    'lima',
    [returns('Effect.map(Effect.succeed(1), (x) => x + 1)')],
    '',
  ),
];

runRuleCases(
  'migrate-gen-effect-map-errors',
  migrateGenRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
