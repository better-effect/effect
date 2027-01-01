import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const FILENAME = 'src/sample.test.ts';
const IMPORT = "import { it } from '@effect/vitest';";
const lines = (...rows: readonly string[]): string => rows.join('\n');

const clocked = (program: string, clock = 'clock', runner = 'run', parameter = ''): string => {
  const option = clock === 'clock' ? clock : `clock: ${clock}`;
  return lines(
    `async (${parameter}) => {`,
    `const ${clock} = fakeClock();`,
    `assertOk(await ${runner}(${program}, {}, { ${option} }));`,
    '}',
  );
};

const written = (program: string): string =>
  lines(
    'async () => {',
    'const clock = fakeClock();',
    `assertOk(await run(${program}, {}, { clock }));`,
    '}',
  );

function rewrite(name: string, from: string, to: string, header = IMPORT): InvalidCase {
  return {
    name: `[migrate-run] ${name}`,
    filename: FILENAME,
    code: lines(header, from),
    errors: [report('autoPluginTest')],
    output: lines(header, to),
    followUp: true,
  };
}

function manual(name: string, form: string, code: string, header = IMPORT): InvalidCase {
  return {
    name: `[migrate-run] ${name}`,
    filename: FILENAME,
    code: lines(header, code),
    errors: [report('fallbackPluginTest', { form })],
    output: null,
  };
}

const valid: ValidCase[] = [
  {
    name: '[migrate-run] [VTR-01] [regression] the same name from another runner is left alone',
    filename: FILENAME,
    code: lines("import { it } from 'other-runner';", "it.effect('a', () => program);"),
  },
  {
    name: '[migrate-run] [VTR-02] [regression] the plugin in a string and a comment is left alone',
    filename: FILENAME,
    code: lines(
      "const text = \"import { it } from '@effect/vitest'; it.effect('a', () => p)\";",
      "// it.effect('b', () => program);",
    ),
  },
];

const invalid: InvalidCase[] = [
  rewrite(
    '[VTR-03] an effect test becomes a plain test with its own fake clock',
    "it.effect('adds', () => addOne(1));",
    `it('adds', ${written('addOne(1)')});`,
  ),
  rewrite(
    '[VTR-04] a live test keeps the real clock',
    "it.live('reads', () => read);",
    lines("it('reads', async () => {", 'assertOk(await run(read, {}));', '});'),
  ),
  rewrite(
    '[VTR-05] a member read with a literal key',
    "it['effect']('a', () => program);",
    `it('a', ${written('program')});`,
  ),
  rewrite(
    '[VTR-06] a program in parentheses',
    "it.effect('a', () => (program));",
    `it('a', ${written('program')});`,
  ),
  rewrite(
    '[VTR-07] the clock takes a name that the file does not use',
    lines(
      'const clock = 1;',
      'const testClock = 2;',
      "it.effect('a', () => use(clock, testClock));",
    ),
    lines(
      'const clock = 1;',
      'const testClock = 2;',
      `it('a', ${clocked('use(clock, testClock)', 'testClock2')});`,
    ),
  ),
  rewrite(
    '[VTR-08] a block body and a file that already uses the name run',
    lines('const run = 1;', "it.effect('a', () => { return program; });"),
    lines('const run = 1;', `it('a', ${clocked('program', 'clock', 'runOp')});`),
  ),
  rewrite(
    '[VTR-09] skip stays',
    "it.effect.skip('a', () => program);",
    `it.skip('a', ${written('program')});`,
  ),
  rewrite(
    '[VTR-10] only stays',
    "it.effect.only('a', () => program);",
    `it.only('a', ${written('program')});`,
  ),
  rewrite(
    '[VTR-11] fails stays',
    "it.effect.fails('a', () => program);",
    `it.fails('a', ${written('program')});`,
  ),
  rewrite(
    '[VTR-12] skipIf keeps its condition',
    "it.effect.skipIf(isCI)('a', () => program);",
    `it.skipIf(isCI)('a', ${written('program')});`,
  ),
  rewrite(
    '[VTR-13] runIf keeps its condition',
    "it.effect.runIf(isLinux)('a', () => program);",
    `it.runIf(isLinux)('a', ${written('program')});`,
  ),
  rewrite(
    '[VTR-14] each becomes for and keeps the parameter',
    "it.effect.each([1, 2])('adds %s', (value) => add(value));",
    `it.for([1, 2])('adds %s', ${clocked('add(value)', 'clock', 'run', 'value')});`,
  ),
  rewrite(
    '[VTR-15] a timeout number stays last',
    "it.effect('a', () => program, 5000);",
    `it('a', ${written('program')}, 5000);`,
  ),
  rewrite(
    '[VTR-16] an options object moves in front of the body',
    "it.effect('a', () => program, { timeout: 5000 });",
    `it('a', { timeout: 5000 }, ${written('program')});`,
  ),
  rewrite(
    '[VTR-17] comments around and in the program stay',
    lines(
      'it.effect(',
      '// keeps the ledger',
      "'a', /* body */ () => build(/* id */ 1), /* end */);",
    ),
    lines(
      'it(',
      '// keeps the ledger',
      `'a', /* body */ ${written('build(/* id */ 1)')}, /* end */);`,
    ),
  ),
  rewrite(
    '[VTR-18] a renamed import keeps its local name',
    "check.effect('a', () => program);",
    `check('a', ${written('program')});`,
    "import { it as check } from '@effect/vitest';",
  ),
  {
    name: '[migrate-run] [VTR-19] the import with no plugin form left comes from vitest, in its quotes',
    filename: FILENAME,
    code: lines(
      'import { expect, it, type TestContext } from "@effect/vitest";',
      "it('a', () => {});",
    ),
    errors: [report('autoPluginImport')],
    output: lines('import { expect, it, type TestContext } from "vitest";', "it('a', () => {});"),
  },
  {
    name: '[migrate-run] [VTR-20] a parameter that hides the import keeps its call',
    filename: FILENAME,
    code: lines(IMPORT, "function suite(it) { it.effect('a', () => program); }"),
    errors: [report('autoPluginImport')],
    output: lines(
      "import { it } from 'vitest';",
      "function suite(it) { it.effect('a', () => program); }",
    ),
  },
  manual(
    '[VTR-21] a layer suite of it is reported',
    'it.layer',
    "it.layer(live)('suite', (it) => { it.effect('b', () => program); });",
  ),
  manual('[VTR-22] a property test is reported', 'it.prop', "it.prop('a', [count], holds);"),
  manual(
    '[VTR-23] a flaky test of it is reported',
    'it.flakyTest',
    "it.flakyTest(program, '5 seconds');",
  ),
  manual(
    '[VTR-24] an effect property test is reported',
    'it.effect.prop',
    "it.effect.prop('a', [count], ([value]) => check(value));",
  ),
  manual('[VTR-25] a body that is a name is reported', 'it.effect', "it.effect('a', body);"),
  manual(
    '[VTR-26] a limit that is a name is reported',
    'it.effect',
    "it.effect('a', () => program, limit);",
  ),
  manual(
    '[VTR-27] a body with two returns is reported',
    'it.effect',
    "it.effect('a', () => { if (ready) return first; return second; });",
  ),
  manual(
    '[VTR-28] a body with a return type is reported',
    'it.effect',
    "it.effect('a', (): Program => program);",
  ),
  manual(
    '[VTR-29] a call with type arguments is reported',
    'it.effect',
    "it.effect<Context>('a', () => program);",
  ),
  manual(
    '[VTR-30] each with two case values is reported',
    'it.effect.each',
    "it.effect.each(cases)('a', (first, second) => add(first, second));",
  ),
  manual('[VTR-31] it used as a value is reported', 'it', 'const runner = it;'),
  manual('[VTR-32] a computed member of it is reported', 'it', "it[kind]('a', () => program);"),
  {
    name: '[migrate-run] [VTR-33] a namespace import is reported',
    filename: FILENAME,
    code: lines(
      "import * as plugin from '@effect/vitest';",
      "plugin.it.effect('a', () => program);",
    ),
    errors: [report('fallbackPluginTest', { form: 'import *' })],
    output: null,
  },
  {
    name: '[migrate-run] [VTR-34] each name that only the plugin has is reported once',
    filename: FILENAME,
    code: lines(
      "import { layer, flakyTest, makeMethods } from '@effect/vitest';",
      "layer(live)('suite', () => {});",
      "flakyTest(program, '5 seconds');",
      'makeMethods(base);',
    ),
    errors: [
      report('fallbackPluginTest', { form: 'layer' }),
      report('fallbackPluginTest', { form: 'flakyTest' }),
      report('fallbackPluginTest', { form: 'makeMethods' }),
    ],
    output: null,
  },
  manual('[VTR-35] a re-export is reported', 'it', "export { it } from '@effect/vitest';", ''),
  manual(
    '[VTR-36] a hook that gives back a program is reported and an async hook is not',
    'afterAll',
    lines(
      'beforeAll(async () => { await start(); });',
      'afterAll(() => Effect.sync(() => stop()));',
    ),
    lines(
      "import { Effect } from 'effect';",
      "import { afterAll, beforeAll } from '@effect/vitest';",
    ),
  ),
  {
    name: '[migrate-run] [VTR-37] a program that is a sequence stays one argument',
    filename: FILENAME,
    code: lines(
      IMPORT,
      "it.effect('a', () => { return first(), second(); });",
      "it.effect('b', () => (third(), fourth()));",
    ),
    errors: [report('autoPluginTest'), report('autoPluginTest')],
    output: lines(
      IMPORT,
      `it('a', ${written('(first(), second())')});`,
      `it('b', ${written('(third(), fourth())')});`,
    ),
    followUp: true,
  },
  manual(
    '[VTR-38] a hook that gives back a value is reported and keeps the plugin import',
    'afterAll',
    'afterAll(() => server.close());',
    "import { afterAll } from '@effect/vitest';",
  ),
  rewrite(
    '[VTR-39] a live test keeps its modifier',
    "it.live.skip('reads', () => read);",
    lines("it.skip('reads', async () => {", 'assertOk(await run(read, {}));', '});'),
  ),
];

runRuleCases(
  'migrate-run-plugin-tests',
  migrateRunRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
