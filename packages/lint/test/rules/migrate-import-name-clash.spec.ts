import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const EFFECT = "import { Effect } from 'effect';";
const CORE = "import { run as runOp } from '@better-effect/core';";
const KIT_CORE = "import { run as runOp } from '@better-effect/kit/core';";
const lines = (...rows: string[]): string => rows.join('\n');
const FILENAME = 'src/sample.ts';

const runValid: ValidCase[] = [
  {
    name: '[T-1337] a file that declares run and has no effect call is left alone',
    code: lines('const run = (n: number) => n;', 'export const out = run(1);'),
    filename: FILENAME,
  },
];

const runInvalid: InvalidCase[] = [
  {
    name: '[T-1337] a local run does not capture the emitted run',
    code: lines(EFFECT, 'const run = (n: number) => Effect.runPromise(double(n));'),
    errors: [reportAt('autoRun', 2, 28)],
    output: lines(EFFECT, 'const run = (n: number) => runOp(double(n), {}).then(unwrap);'),
    filename: FILENAME,
  },
  {
    name: '[T-1337] an unwrap the file declares is aliased too',
    code: lines(
      EFFECT,
      'const unwrap = (n: number) => n;',
      'const run = (n: number) => Effect.runPromise(double(n));',
    ),
    errors: [reportAt('autoRun', 3, 28)],
    output: lines(
      EFFECT,
      'const unwrap = (n: number) => n;',
      'const run = (n: number) => runOp(double(n), {}).then(unwrapOp);',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1337] an alias that is taken as well gets a counter',
    code: lines(
      EFFECT,
      'const runOp = 1;',
      'const run = (n: number) => Effect.runPromise(double(n));',
    ),
    errors: [reportAt('autoRun', 3, 28)],
    output: lines(
      EFFECT,
      'const runOp = 1;',
      'const run = (n: number) => runOp2(double(n), {}).then(unwrap);',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1337] an existing import of run under another name is reused',
    code: lines(EFFECT, CORE, 'const run = (n: number) => Effect.runPromise(double(n));'),
    errors: [reportAt('autoRun', 3, 28)],
    output: lines(EFFECT, CORE, 'const run = (n: number) => runOp(double(n), {}).then(unwrap);'),
    filename: FILENAME,
  },
  {
    name: '[T-1337] a parameter named run elsewhere in the file makes the alias file-wide',
    code: lines(
      EFFECT,
      'export const call = (run: () => void) => run();',
      'export async function load() {',
      '  return await Effect.runPromise(p);',
      '}',
    ),
    errors: [reportAt('autoRun', 4, 10)],
    output: lines(
      EFFECT,
      'export const call = (run: () => void) => run();',
      'export async function load() {',
      '  return unwrap(await runOp(p, {}));',
      '}',
    ),
    filename: FILENAME,
  },
];

const importsValid: ValidCase[] = [
  {
    name: '[T-1337] an alias that is already imported is not imported again',
    code: lines(CORE, 'const run = 1;', 'export const out = runOp(p, {});'),
    filename: FILENAME,
  },
  {
    name: '[T-1337] unbound names that only look like an alias are left alone',
    code: lines('export const a = [ResultOp, fooOp, OpOp];'),
    filename: FILENAME,
  },
];

const importsInvalid: InvalidCase[] = [
  {
    name: '[T-1337] the alias is imported as the name it stands for',
    code: lines('const run = (n: number) => n;', 'export const out = runOp(p(1), {});'),
    errors: [report('autoAddImport', { name: 'run as runOp', source: '@better-effect/kit/core' })],
    output: lines(KIT_CORE, 'const run = (n: number) => n;', 'export const out = runOp(p(1), {});'),
    filename: FILENAME,
  },
  {
    name: '[T-1337] the alias is merged into an existing core declaration',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const run = 1;',
      'export const out = runOp(p, {}).then(unwrapOp);',
    ),
    errors: [
      report('autoAddImport', { name: 'run as runOp', source: '@better-effect/core' }),
      report('autoAddImport', { name: 'unwrap as unwrapOp', source: '@better-effect/core' }),
    ],
    output: lines(
      "import { op, run as runOp, unwrap as unwrapOp } from '@better-effect/core';",
      'const run = 1;',
      'export const out = runOp(p, {}).then(unwrapOp);',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1337] a counted alias is imported as the same name',
    code: lines('const run = 1;', 'export const out = runOp2(p, {});'),
    errors: [report('autoAddImport', { name: 'run as runOp2', source: '@better-effect/kit/core' })],
    output: lines(
      "import { run as runOp2 } from '@better-effect/kit/core';",
      'const run = 1;',
      'export const out = runOp2(p, {});',
    ),
    filename: FILENAME,
  },
];

runRuleCases(
  'migrate-run',
  migrateRunRule,
  { valid: runValid, invalid: runInvalid },
  { hosts: ['eslint', 'oxlint'] },
);
runRuleCases(
  'migrate-imports',
  migrateImportsRule,
  { valid: importsValid, invalid: importsInvalid },
  { hosts: ['eslint', 'oxlint'] },
);
