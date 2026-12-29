import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const SPEC = '{ errors: Boom; deps: { db: Db } }';
const CORE = "import { op } from '@better-effect/core';";

const lines = (...rows: string[]): string => rows.join('\n');

const inner = (builder: string): string => `${builder}<${SPEC}>('inner')(async () => 1)`;

const site = (builder: string): string =>
  `Effect.fn('outer')(function* () { return yield* ${inner(builder)}; })`;

const outer = (builder = 'op'): string => `const outer = ${site(builder)};`;

const source = (...rows: string[]): string => lines("import { Effect } from 'effect';", ...rows);

const lookAlike = (id: string, title: string, ...rows: string[]): InvalidCase => ({
  name: `[migrate-gen][T-5241-${id}] ${title}`,
  filename: 'src/sample.ts',
  code: source(...rows),
  errors: [report('fallbackYield')],
  output: null,
});

const converted = (
  id: string,
  title: string,
  [builder, written]: readonly [string, string],
  ...rows: string[]
): InvalidCase => ({
  name: `[migrate-gen][T-5241-${id}] ${title}`,
  filename: 'src/sample.ts',
  code: source(...rows, outer(builder)),
  errors: [report('autoGen')],
  output: source(
    ...rows,
    `const outer = () => ${written}<${SPEC}>('outer')(async ({ use }) => { return await use(${inner(builder)}); });`,
  ),
});

const realAndLookAlike = `const outer = Effect.fn('outer')(function* () { yield* ${inner('op')}; return yield* ${inner('opOp')}; });`;

const invalid: InvalidCase[] = [
  lookAlike(
    '1',
    'the op of a local module is reported',
    "import { op } from './foreign.ts';",
    outer(),
  ),
  lookAlike(
    '2',
    'the opOp of a local module is reported',
    "import { opOp } from './foreign.ts';",
    outer('opOp'),
  ),
  lookAlike('3', 'a parameter named op is reported', `const build = (op: Make) => ${site('op')};`),
  lookAlike(
    '4',
    'a parameter that hides the core import is reported',
    CORE,
    `const build = (op: Make) => ${site('op')};`,
  ),
  lookAlike('5', 'a const named op is reported', 'const op = make();', outer()),
  lookAlike('6', 'a function named op is reported', 'function op() { return make(); }', outer()),
  lookAlike(
    '7',
    'another core export renamed to op is reported',
    "import { airlock as op } from '@better-effect/core';",
    outer(),
  ),
  converted(
    '8',
    'a renamed import of the core op is converted',
    ['make', 'make'],
    "import { op as make } from '@better-effect/core';",
  ),
  converted('9', '[regression] the op of the core import is converted', ['op', 'op'], CORE),
  converted(
    '10',
    '[regression] the op of the kit subpath is converted',
    ['op', 'op'],
    "import { op } from '@better-effect/kit/core';",
  ),
  converted(
    '11',
    '[regression] an alias with no import yet is converted',
    ['opOp', 'opOp'],
    "const op = 'taken';",
  ),
  converted(
    '12',
    '[regression] an imported alias of the core op is converted',
    ['opOp', 'opOp'],
    "import { op as opOp } from '@better-effect/core';",
  ),
  lookAlike(
    '15',
    'a default import named op is reported',
    "import op from '@better-effect/core';",
    outer(),
  ),
  lookAlike(
    '16',
    'a var of a nested block named op is reported',
    `function build(on: boolean) { if (on) { var op = make(); } return ${site('op')}; }`,
  ),
  lookAlike(
    '17',
    'the real op beside a look-alike gives one report and no edit',
    CORE,
    "import { op as opOp } from './foreign.ts';",
    realAndLookAlike,
  ),
  lookAlike(
    '18',
    '[regression] a namespace member op is reported',
    "import * as core from '@better-effect/core';",
    outer('core.op'),
  ),
  lookAlike('19', '[regression] a wrapped builder is reported', CORE, outer('(op as Make)')),
  converted(
    '20',
    '[regression] a name hidden in another scope only is converted',
    ['op', 'op'],
    CORE,
    'const other = (op: number) => op;',
  ),
];

runRuleCases(
  'migrate-gen',
  migrateGenRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
