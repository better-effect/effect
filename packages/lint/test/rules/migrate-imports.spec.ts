import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-imports] a generated import already written by the emitting rule is not added again',
    code: lines(
      "import { flip } from './migrated/flip.ts';",
      "import { UnknownFailure } from '../airlocks/unknown.ts';",
      'export const r = flip(write);',
      'export const c = (cause: unknown) => new UnknownFailure({ cause });',
    ),
  },
  {
    name: '[migrate-imports] a locally declared generated name is never imported',
    code: lines('const flip = (x: number) => -x;', 'flip(1);'),
  },
  {
    name: '[migrate-imports] an effect specifier that still has references is kept',
    code: lines("import { Effect } from 'effect';", 'Effect.runFork(x);'),
  },
  {
    name: '[migrate-imports] a locally declared name is never imported (collision guard)',
    code: lines('const recover = () => 0;', 'recover();'),
  },
  {
    name: '[migrate-imports] a name that is shadowed in an inner scope does not count as unbound',
    code: lines('export function apply(op: (n: number) => number) {', '  return op(1);', '}'),
  },
  {
    name: '[migrate-imports] type-only import of a better-effect name that is already present',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      'export const f = (): Op<number> => g;',
    ),
  },
  {
    name: '[migrate-imports] context members of an op body are bindings, not unbound names',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const a = op<{ errors: Gone }>()(async ({ use, fail }) => {',
      '  const v = await use(load);',
      '  return v ? v : fail(new Gone());',
      '});',
    ),
  },
  {
    name: '[migrate-imports] an unbound effect module used as a namespace is not imported as a type',
    code: 'export const read = Clock.currentTimeMillis;',
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-imports] [regression] an unbound panic and causeOf from a migrated match edge are imported from core',
    code: 'export const f = (r: unknown) => panic(causeOf(r));',
    errors: [
      report('autoAddImport', { name: 'panic', source: '@better-effect/kit/core' }),
      report('autoAddImport', { name: 'causeOf', source: '@better-effect/kit/core' }),
    ],
    output: lines(
      "import { causeOf, panic } from '@better-effect/kit/core';",
      'export const f = (r: unknown) => panic(causeOf(r));',
    ),
  },
  {
    name: '[migrate-imports] [regression] an unbound Clock used as a type is still imported',
    code: 'export type Reader = Clock;',
    errors: [report('autoAddImport', { name: 'Clock', source: '@better-effect/kit/core' })],
    output: lines(
      "import type { Clock } from '@better-effect/kit/core';",
      'export type Reader = Clock;',
    ),
  },
  {
    name: '[migrate-imports] [regression] a namespace read next to a type use of the same unbound name imports the type once (exceptional)',
    code: lines('export type Reader = Clock;', 'export const read = Clock.currentTimeMillis;'),
    errors: [report('autoAddImport', { name: 'Clock', source: '@better-effect/kit/core' })],
    output: lines(
      "import type { Clock } from '@better-effect/kit/core';",
      'export type Reader = Clock;',
      'export const read = Clock.currentTimeMillis;',
    ),
  },
  {
    name: '[migrate-imports] [regression] a core name introduced by another fixer is imported and the dead effect declaration is dropped',
    code: lines("import { Effect } from 'effect';", 'export const one = op()(async () => 1);'),
    errors: [
      reportAt('autoRemoveSpecifier', 1, 10, { name: 'Effect' }),
      reportAt('autoAddImport', 2, 20, {
        name: 'op',
        source: '@better-effect/kit/core',
      }),
    ],
    output: lines(
      "import { op } from '@better-effect/kit/core';",
      'export const one = op()(async () => 1);',
    ),
  },
  {
    name: '[migrate-imports] the name is merged into an existing better-effect import with sorted specifiers',
    code: lines(
      "import { run } from '@better-effect/core';",
      'const x = op()(async () => 1);',
      'export const y = run(x);',
    ),
    errors: [report('autoAddImport', { name: 'op', source: '@better-effect/core' })],
    output: lines(
      "import { op, run } from '@better-effect/core';",
      'const x = op()(async () => 1);',
      'export const y = run(x);',
    ),
  },
  {
    name: '[migrate-imports] [regression] type-only names go to a separate top-level import type',
    code: 'const f = (): Op<number> => op()(async () => 1);',
    errors: [
      report('autoAddImport', { name: 'Op', source: '@better-effect/kit/core' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/kit/core' }),
    ],
    output: lines(
      "import type { Op } from '@better-effect/kit/core';",
      "import { op } from '@better-effect/kit/core';",
      'const f = (): Op<number> => op()(async () => 1);',
    ),
  },
  {
    name: '[migrate-imports] [regression] names are routed to their package by KNOWN_NAMES',
    code: lines(
      'export const a = retry(job, { times: 2, policy: exponential({ base: 100, factor: 2 }) });',
      'export const b = memo(load, { key: (id: string) => id });',
      'export const c = wire(factories);',
      'export const d = fakeClock();',
      'export const e = assertOk(await run(job, {}));',
      'export const f = airlock({ classify })((signal) => call(signal));',
      'export const g = any([a1, a2]);',
    ),
    errors: [
      report('autoAddImport', {
        name: 'retry',
        source: '@better-effect/kit/schedule',
      }),
      report('autoAddImport', {
        name: 'exponential',
        source: '@better-effect/kit/schedule',
      }),
      report('autoAddImport', { name: 'memo', source: '@better-effect/kit/cache' }),
      report('autoAddImport', { name: 'wire', source: '@better-effect/kit/wire' }),
      report('autoAddImport', {
        name: 'fakeClock',
        source: '@better-effect/kit/test',
      }),
      report('autoAddImport', {
        name: 'assertOk',
        source: '@better-effect/kit/test',
      }),
      report('autoAddImport', { name: 'run', source: '@better-effect/kit/core' }),
      report('autoAddImport', {
        name: 'airlock',
        source: '@better-effect/kit/core',
      }),
      report('autoAddImport', { name: 'any', source: '@better-effect/kit/core' }),
    ],
    output: lines(
      "import { airlock, any, run } from '@better-effect/kit/core';",
      "import { exponential, retry } from '@better-effect/kit/schedule';",
      "import { memo } from '@better-effect/kit/cache';",
      "import { wire } from '@better-effect/kit/wire';",
      "import { assertOk, fakeClock } from '@better-effect/kit/test';",
      'export const a = retry(job, { times: 2, policy: exponential({ base: 100, factor: 2 }) });',
      'export const b = memo(load, { key: (id: string) => id });',
      'export const c = wire(factories);',
      'export const d = fakeClock();',
      'export const e = assertOk(await run(job, {}));',
      'export const f = airlock({ classify })((signal) => call(signal));',
      'export const g = any([a1, a2]);',
    ),
  },
  {
    name: '[migrate-imports] [regression] a namespace import of a subpath module is removed once it is unused',
    code: lines(
      "import * as Effect from 'effect/Effect';",
      'export const z = op()(async () => 0);',
    ),
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/kit/core' }),
    ],
    output: lines(
      "import { op } from '@better-effect/kit/core';",
      'export const z = op()(async () => 0);',
    ),
  },
  {
    name: '[migrate-imports] only the dead specifiers are removed from a mixed effect import',
    code: lines(
      "import { Duration, Effect } from 'effect';",
      'export const t = Effect.timeout(job, 1000);',
    ),
    errors: [report('autoRemoveSpecifier', { name: 'Duration' })],
    output: lines(
      "import { Effect } from 'effect';",
      'export const t = Effect.timeout(job, 1000);',
    ),
  },
  {
    name: '[migrate-imports] [regression] an aliased effect import is tracked by its local name',
    code: lines("import { Effect as E } from 'effect';", 'export const q = op()(async () => 2);'),
    errors: [
      report('autoRemoveSpecifier', { name: 'E' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/kit/core' }),
    ],
    output: lines(
      "import { op } from '@better-effect/kit/core';",
      'export const q = op()(async () => 2);',
    ),
  },
  {
    name: '[migrate-imports] [regression] both effect and effect/Effect are imported and both die',
    code: lines(
      "import { Duration } from 'effect';",
      "import { Effect } from 'effect/Effect';",
      'export const r = op()(async () => 3);',
    ),
    errors: [
      report('autoRemoveSpecifier', { name: 'Duration' }),
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/kit/core' }),
    ],
    output: lines(
      "import { op } from '@better-effect/kit/core';",
      'export const r = op()(async () => 3);',
    ),
  },
  {
    name: '[migrate-imports] [regression] a type-only effect import is removed when its type references are gone',
    code: lines("import type { Effect } from 'effect';", 'export type Job = Op<number>;'),
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'Op', source: '@better-effect/kit/core' }),
    ],
    output: lines(
      "import type { Op } from '@better-effect/kit/core';",
      'export type Job = Op<number>;',
    ),
  },
  {
    name: '[migrate-imports] [regression] a shebang line and a file-header comment stay first when no import exists',
    code: lines(
      '#!/usr/bin/env node',
      '// Operator tool, runs by hand.',
      '',
      'export const main = op()(async () => 4);',
    ),
    errors: [report('autoAddImport', { name: 'op', source: '@better-effect/kit/core' })],
    output: lines(
      '#!/usr/bin/env node',
      '// Operator tool, runs by hand.',
      '',
      "import { op } from '@better-effect/kit/core';",
      'export const main = op()(async () => 4);',
    ),
  },
  {
    name: '[migrate-imports] [regression] CRLF line endings are preserved in added and removed text',
    code: "import { Effect } from 'effect';\r\nexport const c = op()(async () => 5);\r\n",
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/kit/core' }),
    ],
    output:
      "import { op } from '@better-effect/kit/core';\r\nexport const c = op()(async () => 5);\r\n",
  },
  {
    name: '[migrate-imports] [regression] a leading comment attached to the removed import is kept',
    code: lines(
      '// load helpers',
      "import { Effect } from 'effect';",
      'export const k = op()(async () => 6);',
    ),
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/kit/core' }),
    ],
    output: lines(
      '// load helpers',
      "import { op } from '@better-effect/kit/core';",
      'export const k = op()(async () => 6);',
    ),
  },
  {
    name: '[migrate-imports] [FG-08] [regression] F6: a dead import between blank lines leaves one blank line',
    code: lines(
      "import { readFile } from 'node:fs/promises';",
      '',
      "import { Effect } from 'effect';",
      '',
      '',
      'export const read = readFile;',
    ),
    errors: [report('autoRemoveSpecifier', { name: 'Effect' })],
    output: lines(
      "import { readFile } from 'node:fs/promises';",
      '',
      'export const read = readFile;',
    ),
  },
];

runRuleCases(
  'migrate-imports',
  migrateImportsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
