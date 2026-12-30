import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report, reportWithSuggestions } from '../support/cases.ts';
import { BINDING_ROWS, CLASS_ROWS, rewrittenRow } from '../support/builder-rows.ts';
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

const around = (open: string, statement: string): string =>
  `function build${open} ${statement} return outer; }`;

const writtenOuter = `const outer = () => op<${SPEC}>('outer')(async ({ use }) => { return await use(${inner('op')}); });`;

const convertedInside = (id: string, title: string, open: string): InvalidCase => ({
  name: `[migrate-gen][T-5241-${id}] ${title}`,
  filename: 'src/sample.ts',
  code: source(CORE, around(open, outer())),
  errors: [report('autoGen')],
  output: source(CORE, around(open, writtenOuter)),
});

const renamed = (name: string): string => `import { op as ${name} } from '@better-effect/core';`;
const MAKE = renamed('make');
const TWO = "import { op as other, op as make } from '@better-effect/core';";
const TYPE_FIRST = "import type { op as TypeOp } from '@better-effect/core';";
const TYPE_OP = "import type { op } from '@better-effect/core';";
const KIT_MAKE = "import { op as make } from '@better-effect/kit/core';";

const rewrite = (id: string, title: string, code: string, output: string): InvalidCase => ({
  name: `[migrate-gen][T-5241-${id}] ${title}`,
  filename: 'src/sample.ts',
  code,
  errors: [report('autoGen')],
  output,
});

const written = (builder: string, context: string, body: string): string =>
  `const outer = () => ${builder}<${SPEC}>('outer')(async ({ ${context} }) => { ${body} });`;

function collision(
  id: string,
  builder: string,
  local: string,
  alias: string,
  header = renamed(builder),
): InvalidCase {
  const before = `${local}return yield* ${inner(builder)};`;
  const after = `${local}return await ${alias}(${inner(builder)});`;
  return rewrite(
    id,
    `the context uses ${alias} beside the builder ${builder}`,
    source(header, `const outer = Effect.fn('outer')(function* () { ${before} });`),
    source(header, written(builder, `use: ${alias}`, after)),
  );
}

const made = written('make', 'use', `return await use(${inner('make')});`);

function hidden(id: string, open: string): InvalidCase {
  return rewrite(
    id,
    `the first import is hidden in ${open}`,
    source(TWO, around(open, outer('make'))),
    source(TWO, around(open, made)),
  );
}

const CLOCK = lines("import { Clock, Effect } from 'effect';", renamed('now'));
const PAIR = "import { op as use, op as ctxUse } from '@better-effect/core';";

function blockAlias(id: string, local: string): InvalidCase {
  const block = (statement: string): string => `{ ${local} return ${statement}; }`;
  const header = renamed('use');
  return rewrite(
    id,
    `a nested block holds ${local}`,
    source(
      header,
      `const outer = Effect.fn('outer')(function* () { ${block(`yield* ${inner('use')}`)} });`,
    ),
    source(header, written('use', 'use: ctxUse2', block(`await ctxUse2(${inner('use')})`))),
  );
}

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
  convertedInside('21', 'an inner type alias op does not hide it', '() { type op = string;'),
  convertedInside('22', 'an inner interface op does not hide it', '() { interface op { a: 1 }'),
  convertedInside('23', 'a type parameter op does not hide it', '<op>() {'),
  lookAlike(
    '24',
    '[regression] a catch parameter op is reported',
    CORE,
    `function build() { try { run(); } catch (op) { ${outer()} return outer; } }`,
  ),
  lookAlike(
    '25',
    '[regression] a local class op is reported',
    CORE,
    around('() { class op {}', outer()),
  ),
  lookAlike(
    '26',
    '[regression] a destructured const op is reported',
    CORE,
    around('() { const { op } = make();', outer()),
  ),
  converted('27', 'a type op with no import is converted', ['op', 'opOp'], 'type op = string;'),
  converted(
    '28',
    '[regression] an interface op after the core import is converted',
    ['op', 'op'],
    CORE,
    'interface op { a: 1 }',
  ),
  converted(
    '29',
    'an interface op before the core import is converted',
    ['op', 'op'],
    'interface op { a: 1 }',
    CORE,
  ),
  lookAlike(
    '30',
    '[regression] a type op inside a parameter op is reported',
    CORE,
    `const build = (op: Make) => { { type op = string; return ${site('op')}; } };`,
  ),
  lookAlike(
    '31',
    '[regression] an interface op merged with a const op is reported',
    CORE,
    around('() { interface op { a: 1 } const op = make();', outer()),
  ),
  collision('32', 'use', '', 'ctxUse'),
  collision('33', 'use', '', 'ctxUse', "import { op as use } from '@better-effect/kit/core';"),
  collision('34', 'ctxUse', 'const use = 1; ', 'ctxUse2'),
  rewrite(
    '35',
    'the clock read preceding the builder now gets a free name',
    lines(
      CLOCK,
      `const outer = Effect.fn('outer')(function* () { const time = yield* Clock.currentTimeMillis; return yield* ${inner('now')}; });`,
    ),
    lines(
      CLOCK,
      written(
        'now',
        'use, now: ctxNow',
        `const time = ctxNow(); return await use(${inner('now')});`,
      ),
    ),
  ),
  converted(
    '36',
    '[regression] a builder now needs no clock alias alone',
    ['now', 'now'],
    renamed('now'),
  ),
  collision('37', 'use', 'const ctxUse = 1; ', 'ctxUse2'),
  converted('38', 'a type import is skipped', ['make', 'make'], TYPE_FIRST, MAKE),
  hidden('39', '(other: unknown) {'),
  converted(
    '40',
    'an inline type specifier is skipped',
    ['make', 'make'],
    "import { type op as TypeOp, op as make } from '@better-effect/core';",
  ),
  rewrite(
    '41',
    'a parameter retained by the generated arrow hides the first builder',
    source(TWO, outer('make').replace('function* ()', 'function* (other: unknown)')),
    source(TWO, made.replace('= ()', '= (other: unknown)')),
  ),
  rewrite(
    '42',
    'two builder references in a single expression reserve both names',
    source(
      PAIR,
      `const outer = Effect.fn('outer')(function* () { return [yield* ${inner('use')}, yield* ${inner('ctxUse')}]; });`,
    ),
    source(
      PAIR,
      written(
        'use',
        'use: ctxUse2',
        `return [await ctxUse2(${inner('use')}), await ctxUse2(${inner('ctxUse')})];`,
      ),
    ),
  ),
  collision('43', 'use', 'const ctxUse = 1, ctxUse2 = 2; ', 'ctxUse3'),
  hidden('44', '() { const other = 1;'),
  hidden('45', '() { if (ok) { var other = 1; }'),
  hidden('46', '() { enum other { A }'),
  converted(
    '47',
    'no value import leaves a fresh name for the import pass',
    ['opOp', 'opOp'],
    "import type { op } from '@better-effect/core';",
  ),
  lookAlike(
    '48',
    'a direct call of a type import is reported',
    "import type { op } from '@better-effect/core';",
    outer(),
  ),
  lookAlike('49', '[regression] an asserted builder is reported', CORE, outer('op!')),
  lookAlike(
    '50',
    '[regression] a satisfies wrapper is reported',
    CORE,
    outer('(op satisfies Make)'),
  ),
  lookAlike(
    '51',
    '[regression] a computed member is reported',
    "import * as core from '@better-effect/core';",
    outer("core['op']"),
  ),
  lookAlike('52', '[regression] a local alias is reported', MAKE, 'const op = make;', outer()),
  rewrite(
    '53',
    '[regression] parentheses and comments inside the call are copied once',
    source(CORE, outer('(op)/*keep*/')),
    source(CORE, written('op', 'use', `return await use(${inner('(op)/*keep*/')});`)),
  ),
  lookAlike('54', '[regression] a local enum is reported', 'enum op { A }', outer()),
  lookAlike(
    '55',
    '[regression] a local namespace is reported',
    'namespace op { export const a = 1; }',
    outer(),
  ),
  rewrite(
    '56',
    'a context name held in the enclosing and inner scope is skipped',
    source(
      renamed('use'),
      around(
        '() { const ctxUse = 1;',
        outer('use').replace('return yield*', 'const ctxUse2 = 2; return yield*'),
      ),
    ),
    source(
      renamed('use'),
      around(
        '() { const ctxUse = 1;',
        written('use', 'use: ctxUse3', `const ctxUse2 = 2; return await ctxUse3(${inner('use')});`),
      ),
    ),
  ),
  lookAlike('57', '[regression] an optional call is reported', CORE, outer('op?.')),
  converted(
    '60',
    '[regression] a quoted string and comment cannot select another builder',
    ['make', 'make'],
    MAKE,
    "const text = \"op('use')\"; // yield* use('x')",
  ),
  rewrite(
    '61',
    '[regression] a leading union and intersection keep their spelling',
    source(CORE, outer().replace(SPEC, '{ errors: | Boom | Late; deps: & Db & Log }')),
    source(CORE, writtenOuter.replaceAll(SPEC, '{ errors: | Boom | Late; deps: & Db & Log }')),
  ),
  rewrite(
    '62',
    '[regression] a semicolonless statement keeps its continuation boundaries',
    source(CORE, outer().slice(0, -1), '(start())', '[key]', '`tag`'),
    source(
      CORE,
      `${writtenOuter.slice(0, -1).replace('= () =>', '= (() =>')})`,
      '(start())',
      '[key]',
      '`tag`',
    ),
  ),
  rewrite(
    '63',
    'a namespace hides the first import',
    source(
      TWO,
      `namespace Inside { export namespace other { export const a = 1; } ${outer('make')} }`,
    ),
    source(TWO, `namespace Inside { export namespace other { export const a = 1; } ${made} }`),
  ),
  collision('64', 'use', 'if (ok) { var ctxUse = 1; } ', 'ctxUse2'),
  collision('65', 'use', 'enum ctxUse { A } ', 'ctxUse2'),
  rewrite(
    '66',
    'a partially migrated file with a second builder keeps both bindings',
    source(renamed('use'), "const first = use('first')(async () => 1);", outer('use')),
    source(
      renamed('use'),
      "const first = use('first')(async () => 1);",
      written('use', 'use: ctxUse', `return await ctxUse(${inner('use')});`),
    ),
  ),
  blockAlias('67', 'enum ctxUse { A }'),
  blockAlias('68', 'class ctxUse {}'),
  rewrite(
    '69',
    'a retained parameter takes the first context alias',
    source(renamed('use'), outer('use').replace('function* ()', 'function* (ctxUse: unknown)')),
    source(
      renamed('use'),
      written('use', 'use: ctxUse2', `return await ctxUse2(${inner('use')});`).replace(
        '= ()',
        '= (ctxUse: unknown)',
      ),
    ),
  ),
  ...BINDING_ROWS.map((row) => rewrittenRow('[migrate-gen][T-5241-70] [regression]', row)),
  ...CLASS_ROWS.map((row) => rewrittenRow('[migrate-gen][T-5241-71]', row)),
  lookAlike(
    '72',
    '[regression] a namespace alias of a foreign op is reported',
    "import * as Foreign from './foreign.ts';",
    CORE,
    `namespace Group { import op = Foreign.op; ${outer()} }`,
  ),
  rewrite(
    '73',
    '[regression] a parameter that hides a type import leaves a fresh name',
    source(TYPE_OP, around('(op: unknown) {', outer('opOp'))),
    source(
      TYPE_OP,
      around('(op: unknown) {', written('opOp', 'use', `return await use(${inner('opOp')});`)),
    ),
  ),
  rewrite(
    '74',
    '[regression] the name of an enclosing function expression hides the import',
    source(CORE, KIT_MAKE, `const build = function op(f = ${site('make')}) { return f; };`),
    source(
      CORE,
      KIT_MAKE,
      `const build = function op(f = ${made.slice('const outer = '.length, -1)}) { return f; };`,
    ),
  ),
  {
    ...lookAlike(
      '75',
      '[regression] a hidden value import alone withholds the fix',
      CORE,
      `const build = function op(f = ${site('opOp')}) { return f; };`,
    ),
    errors: [report('autoGen')],
  },
];

runRuleCases(
  'migrate-gen',
  migrateGenRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);

const typedHead = source(
  TYPE_FIRST,
  MAKE,
  'class Rejected {}',
  'class DiscoveryFailed {}',
  'declare const x: number;',
  'declare const verify: (x: number) => Effect<string, Rejected | DiscoveryFailed>;',
);
const typedOutput = (spec: string): string =>
  lines(
    typedHead,
    `make<${spec}>('file_L8')(async ({ use }) => { return await use(verify(x)); });`,
  );

const typedCase: InvalidCase = {
  name: '[migrate-gen][T-5241-58] the suggestion and fix use the same value import',
  code: lines(typedHead, 'Effect.gen(function* () { return yield* verify(x); });'),
  errors: [
    reportWithSuggestions('autoGen', [
      {
        messageId: 'inlineSpec',
        output: typedOutput('{ errors: Rejected | DiscoveryFailed }'),
      },
    ]),
  ],
  output: typedOutput(
    '{ errors: ErrorOf<ReturnType<typeof verify>>; deps: Deps<ReturnType<typeof verify>> }',
  ),
  followUp: true,
};

runRuleCases(
  'migrate-gen-inline-op-binding-typed',
  migrateGenRule,
  { valid: [], invalid: [typedCase] },
  { hosts: ['eslint'], typed: true },
);
