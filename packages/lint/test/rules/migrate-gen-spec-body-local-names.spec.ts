import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCombinatorsRule } from '../../src/rules/migrate-combinators.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEADER = lines(
  "import { Effect } from 'effect';",
  "import { all, recover, settle } from '@better-effect/core';",
  "import { deliver, fanOut, lookup, onBoom, onMissing } from './deps';",
);
const q = (name: string): string => `ReturnType<typeof ${name}>`;
const entries = (query: string): string => `<{ errors: ErrorOf<${query}>; deps: Deps<${query}> }>`;
const mapped = (query: string): string => entries(`Op<unknown, ErrorOf<${query}>, Deps<${query}>>`);
const operandOnly = `<{ deps: Deps<${q('fanOut')}> }>`;

/** A body line as written in the generator and as migrated (`yield*` becomes `await use(...)`). */
type BodyLine = readonly [source: string, migrated: string];

/** `  return yield* <operand>;` and its migrated form. */
function returns(operand: string, indent = '  '): BodyLine {
  return [`${indent}return yield* ${operand};`, `${indent}return await use(${operand});`];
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

const recoveredMissing = [
  `<{ errors: Exclude<ErrorOf<${q('fanOut')}>, { readonly name: 'Missing' }> | ErrorOf<${q('onMissing')}>;`,
  `deps: Deps<${q('fanOut')}> & ReturnedDeps<${q('onMissing')}> }>`,
].join(' ');

const genInvalid: InvalidCase[] = [
  genCase(
    'a forEach over an imported callback keeps its entries',
    'alpha',
    [returns('Effect.forEach(xs, deliver)')],
    mapped(q('deliver')),
  ),
  {
    name: '[migrate-gen] a parameter of the function around the generator is in scope at the op spec',
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      'export function make(svc) {',
      '  return Effect.gen(function* () {',
      '    return yield* svc.load();',
      '  });',
      '}',
    ),
    errors: [report('autoGen')],
    output: lines(
      HEADER,
      'export function make(svc) {',
      `  return op${entries(q('svc.load'))}('sample_L5')(async ({ use }) => {`,
      '    return await use(svc.load());',
      '  });',
      '}',
    ),
  },
  {
    name: '[migrate-gen] a parameter of Effect.fn stays on the arrow around the op and is written',
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      "const bravo = Effect.fn('bravo')(function* (send) {",
      '  return yield* all(xs.map(send));',
      '});',
    ),
    errors: [report('autoGen')],
    output: lines(
      HEADER,
      `const bravo = (send) => op${mapped(q('send'))}('bravo')(async ({ use }) => {`,
      '  return await use(all(xs.map(send)));',
      '});',
    ),
  },
  genCase(
    'a recover by an imported named handler keeps the recovered entries',
    'charlie',
    [returns('recover(fanOut(e), { Missing: onMissing })')],
    recoveredMissing,
  ),
  genCase(
    'a forEach over a body-local callback adds no entry (invalid)',
    'delta',
    [kept('  const send = (t) => lookup(t);'), returns('Effect.forEach(xs, send)')],
    '',
  ),
  genCase(
    'an all over a list mapped by a body-local callback adds no entry (invalid)',
    'echo',
    [kept('  const send = (t) => lookup(t);'), returns('all(xs.map(send))')],
    '',
  ),
  genCase(
    'a recover by a body-local named handler keeps the operand deps only (invalid)',
    'foxtrot',
    [
      kept("  const onMissing = () => lookup('k');"),
      returns('recover(fanOut(e), { Missing: onMissing })'),
    ],
    operandOnly,
  ),
  genCase(
    'an Effect.catchTag with a body-local handler keeps the operand deps only (invalid)',
    'golf',
    [
      kept("  const onBoom = () => lookup('k');"),
      returns("Effect.catchTag(fanOut(e), 'Boom', onBoom)"),
    ],
    operandOnly,
  ),
  genCase(
    'a body-local operand adds no entry (invalid)',
    'hotel',
    [kept("  const job = lookup('k');"), returns('job')],
    '',
  ),
  genCase(
    'a call of a body-local function adds no entry (invalid)',
    'india',
    [kept("  const run = () => lookup('k');"), returns('run()')],
    '',
  ),
  genCase(
    'a settle of a body-local operand adds no entry (invalid)',
    'juliet',
    [kept("  const job = lookup('k');"), returns('settle(job)')],
    '',
  ),
  genCase(
    'a forEach callback reading a member of its parameter adds no entry (invalid)',
    'kilo',
    [returns('Effect.forEach(xs, (x) => x.load())')],
    '',
  ),
  genCase(
    'a forEach callback parameter that shadows an import adds no entry (invalid)',
    'lima',
    [returns('Effect.forEach(xs, (deliver) => deliver())')],
    '',
  ),
  genCase(
    'a body local that shadows an import adds no entry (invalid)',
    'mike',
    [kept('  const lookup = (k) => fanOut(k);'), returns("lookup('k')")],
    '',
  ),
  genCase(
    'a block local that shadows an import adds no entry (invalid)',
    'november',
    [
      kept('  if (e) {'),
      kept('    const lookup = (k) => fanOut(k);'),
      returns("lookup('k')", '    '),
      kept('  }'),
      kept('  return 0;'),
    ],
    '',
  ),
  genCase(
    'a recover of a body-local operand adds no entry at all (invalid)',
    'oscar',
    [kept("  const job = lookup('k');"), returns('recover(job, { Boom: onBoom })')],
    '',
  ),
  genCase(
    'an all with one body-local member adds no entry for the whole call (exceptional)',
    'papa',
    [kept("  const run = () => lookup('k');"), returns("all([lookup('a'), run()])")],
    '',
  ),
  genCase(
    'a name declared only by an unrelated callback parameter still counts as a body name (exceptional)',
    'quebec',
    [kept('  const names = xs.map((lookup) => lookup);'), returns("lookup('k')")],
    '',
  ),
  genCase(
    'a name declared nowhere in the module keeps its entry (exceptional)',
    'romeo',
    [returns('undeclared()')],
    entries(q('undeclared')),
  ),
];

runRuleCases(
  'migrate-gen-spec-body-local-names',
  migrateGenRule,
  { valid: [], invalid: genInvalid },
  { hosts: ['eslint', 'oxlint'] },
);

const COMBINATOR_HEADER = lines(
  "import { Effect } from 'effect';",
  "import { load, notify } from './deps';",
);

/** `Effect.flatMap(load(), <callback>)` rewritten to an op that binds `user` and awaits `<used>`. */
function flatMapCase(title: string, callback: string, used: string, spec: string): InvalidCase {
  return {
    name: `[migrate-combinators] ${title}`,
    filename: 'src/sample.ts',
    code: lines(COMBINATOR_HEADER, `export const sierra = Effect.flatMap(load(), ${callback});`),
    errors: [report('autoBody')],
    output: lines(
      COMBINATOR_HEADER,
      `export const sierra = op${spec}('sierra')(async ({ use }) => {`,
      '  const user = await use(load());',
      `  return await use(${used});`,
      '});',
    ),
  };
}

const LOAD = q('load');
const NOTIFY = q('notify');

runRuleCases(
  'migrate-combinators-spec-body-local-names',
  migrateCombinatorsRule,
  {
    valid: [],
    invalid: [
      flatMapCase(
        'a callback calling an imported function states the entries of both steps',
        '(user) => notify(user)',
        'notify(user)',
        `<{ errors: ErrorOf<${LOAD}> | ErrorOf<${NOTIFY}>; deps: Deps<${LOAD}> & Deps<${NOTIFY}> }>`,
      ),
      flatMapCase(
        'a callback reading a member of its parameter states the entries of the source only (invalid)',
        '(user) => user.notify()',
        'user.notify()',
        entries(LOAD),
      ),
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
