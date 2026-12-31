import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
const lines = (...rows: string[]): string => rows.join('\n');

const invalid: InvalidCase[] = [
  {
    name: '[migrate-imports] a generated name in src/sample.ts is imported by relative path with the .ts style',
    code: 'export const r = flip(write);',
    errors: [report('autoAddImport', { name: 'flip', source: './migrated/flip.ts' })],
    output: lines("import { flip } from './migrated/flip.ts';", 'export const r = flip(write);'),
  },
  {
    name: "[migrate-imports] the extension follows the majority style of the file's relative imports (.js)",
    code: lines(
      "import { a } from './a.js';",
      "import { b } from './b.js';",
      'export const r = flip(write);',
    ),
    errors: [report('autoAddImport', { name: 'flip', source: './migrated/flip.js' })],
    output: lines(
      "import { a } from './a.js';",
      "import { b } from './b.js';",
      "import { flip } from './migrated/flip.js';",
      'export const r = flip(write);',
    ),
  },
  {
    name: "[migrate-imports] the extension follows the majority style of the file's relative imports (.ts)",
    code: lines("import { a } from './a.ts';", 'export const r = flip(write);'),
    errors: [report('autoAddImport', { name: 'flip', source: './migrated/flip.ts' })],
    output: lines(
      "import { a } from './a.ts';",
      "import { flip } from './migrated/flip.ts';",
      'export const r = flip(write);',
    ),
  },
  {
    name: "[migrate-imports] the extension follows the majority style of the file's relative imports (extensionless)",
    code: lines(
      "import { a } from './a';",
      "import { b } from './b';",
      'export const r = flip(write);',
    ),
    errors: [report('autoAddImport', { name: 'flip', source: './migrated/flip' })],
    output: lines(
      "import { a } from './a';",
      "import { b } from './b';",
      "import { flip } from './migrated/flip';",
      'export const r = flip(write);',
    ),
  },
  {
    name: "[migrate-imports] the specifier is relative to the file's own directory (src/cli)",
    code: 'export const r = flip(write);',
    filename: 'src/cli/endpoint.ts',
    errors: [report('autoAddImport', { name: 'flip', source: '../migrated/flip.ts' })],
    output: lines("import { flip } from '../migrated/flip.ts';", 'export const r = flip(write);'),
  },
  {
    name: "[migrate-imports] the specifier is relative to the file's own directory (test)",
    code: 'export const r = flip(write);',
    filename: 'test/endpoint.test.ts',
    errors: [
      report('autoAddImport', {
        name: 'flip',
        source: '../src/migrated/flip.ts',
      }),
    ],
    output: lines(
      "import { flip } from '../src/migrated/flip.ts';",
      'export const r = flip(write);',
    ),
  },
  {
    name: '[migrate-imports] UnknownFailure comes from the generated airlock module at the project root',
    code: 'export const classify = (cause: unknown) => new UnknownFailure({ cause });',
    errors: [
      report('autoAddImport', {
        name: 'UnknownFailure',
        source: '../airlocks/unknown.ts',
      }),
    ],
    output: lines(
      "import { UnknownFailure } from '../airlocks/unknown.ts';",
      'export const classify = (cause: unknown) => new UnknownFailure({ cause });',
    ),
  },
  {
    name: '[migrate-imports] the logger helper and its type share one module and come after the package imports',
    code: lines(
      'export const log = consoleLogger();',
      "export const make = op<{ deps: { log: MigratedLogger } }>()(async ({ deps }) => { deps.log.info('x'); });",
      "export const wait = parseDurationMs('1 minute 30 seconds');",
    ),
    errors: [
      report('autoAddImport', {
        name: 'consoleLogger',
        source: './migrated/log.ts',
      }),
      report('autoAddImport', { name: 'op', source: '@better-effect/kit/core' }),
      report('autoAddImport', {
        name: 'MigratedLogger',
        source: './migrated/log.ts',
      }),
      report('autoAddImport', {
        name: 'parseDurationMs',
        source: './migrated/duration.ts',
      }),
    ],
    output: lines(
      "import { op } from '@better-effect/kit/core';",
      "import { parseDurationMs } from './migrated/duration.ts';",
      "import type { MigratedLogger } from './migrated/log.ts';",
      "import { consoleLogger } from './migrated/log.ts';",
      'export const log = consoleLogger();',
      "export const make = op<{ deps: { log: MigratedLogger } }>()(async ({ deps }) => { deps.log.info('x'); });",
      "export const wait = parseDurationMs('1 minute 30 seconds');",
    ),
  },
  {
    name: '[migrate-imports] the kit style imports every package from the umbrella package subpaths',
    code: lines(
      'export const a = retry(op1, { times: 2 });',
      'export const b = memo(load, { key: (id: string) => id });',
      'export const c = wire(factories);',
      'export const d = fakeClock();',
      'export const e = run(op1, {});',
    ),
    options: [{ importStyle: 'kit' }],
    errors: [
      report('autoAddImport', {
        name: 'retry',
        source: '@better-effect/kit/schedule',
      }),
      report('autoAddImport', {
        name: 'memo',
        source: '@better-effect/kit/cache',
      }),
      report('autoAddImport', {
        name: 'wire',
        source: '@better-effect/kit/wire',
      }),
      report('autoAddImport', {
        name: 'fakeClock',
        source: '@better-effect/kit/test',
      }),
      report('autoAddImport', { name: 'run', source: '@better-effect/kit/core' }),
    ],
    output: lines(
      "import { run } from '@better-effect/kit/core';",
      "import { retry } from '@better-effect/kit/schedule';",
      "import { memo } from '@better-effect/kit/cache';",
      "import { wire } from '@better-effect/kit/wire';",
      "import { fakeClock } from '@better-effect/kit/test';",
      'export const a = retry(op1, { times: 2 });',
      'export const b = memo(load, { key: (id: string) => id });',
      'export const c = wire(factories);',
      'export const d = fakeClock();',
      'export const e = run(op1, {});',
    ),
  },
  {
    name: '[migrate-imports] [regression] the option packages keeps separate packages',
    code: 'export const a = retry(op1, { times: 2 });',
    options: [{ importStyle: 'packages' }],
    errors: [
      report('autoAddImport', {
        name: 'retry',
        source: '@better-effect/schedule',
      }),
    ],
    output: lines(
      "import { retry } from '@better-effect/schedule';",
      'export const a = retry(op1, { times: 2 });',
    ),
  },
  {
    name: '[migrate-imports] a file never mixes styles: an existing declaration in either spelling takes the name',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const a = op()(async () => 1);',
      'export const b = run(a, {});',
    ),
    options: [{ importStyle: 'kit' }],
    errors: [report('autoAddImport', { name: 'run', source: '@better-effect/core' })],
    output: lines(
      "import { op, run } from '@better-effect/core';",
      'export const a = op()(async () => 1);',
      'export const b = run(a, {});',
    ),
  },
  {
    name: '[migrate-imports] generated-module imports do not depend on the import style',
    code: 'export const r = flip(write);',
    options: [{ importStyle: 'kit' }],
    errors: [report('autoAddImport', { name: 'flip', source: './migrated/flip.ts' })],
    output: lines("import { flip } from './migrated/flip.ts';", 'export const r = flip(write);'),
  },
  {
    name: '[migrate-imports] an unbound retired name is reported and never imported (runOrThrow)',
    code: 'export const x = runOrThrow(input);',
    errors: [reportAt('retiredName', 1, 18, { name: 'runOrThrow' })],
    output: null,
  },
  {
    name: '[migrate-imports] an unbound retired name is reported and never imported (fromPromise)',
    code: 'export const x = fromPromise(input);',
    errors: [reportAt('retiredName', 1, 18, { name: 'fromPromise' })],
    output: null,
  },
  {
    name: '[migrate-imports] an unbound retired name is reported and never imported (Outcome)',
    code: 'export const x = Outcome(input);',
    errors: [reportAt('retiredName', 1, 18, { name: 'Outcome' })],
    output: null,
  },
  {
    name: '[migrate-imports] an unbound retired name is reported and never imported (lazy)',
    code: 'export const x = lazy(input);',
    errors: [reportAt('retiredName', 1, 18, { name: 'lazy' })],
    output: null,
  },
  {
    name: '[migrate-imports] an unbound retired name is reported and never imported (OpFailure)',
    code: 'export const x = OpFailure(input);',
    errors: [reportAt('retiredName', 1, 18, { name: 'OpFailure' })],
    output: null,
  },
  {
    name: '[migrate-imports] an effect member that no rule maps is reported with its fate and guide link',
    code: 'Effect.partition(xs, f);',
    errors: [reportAt('fallbackMember', 1, 1)],
    output: null,
  },
  {
    name: '[migrate-imports] an import of a module without any automatic path is reported',
    code: "import { Stream } from 'effect';",
    errors: [reportAt('fallbackModule', 1, 10)],
    output: null,
  },
  {
    name: '[migrate-imports] a default import of effect is reported and never fixed',
    code: "import effect from 'effect';",
    errors: [reportAt('fallbackImportShape', 1, 8)],
    output: null,
  },
  {
    name: '[migrate-imports] a re-export from effect is reported without a fix',
    code: "export { Effect } from 'effect';",
    errors: [reportAt('fallbackReExport', 1, 1)],
    output: null,
  },
  {
    name: '[migrate-imports] a subpath module without a rule is reported by module name',
    code: lines(
      "import { Layer } from 'effect/Layer';",
      'export const l = Layer.scoped(Svc, build);',
    ),
    errors: [report('fallbackMemberWithReplacement')],
    output: null,
  },
];

runRuleCases(
  'migrate-imports paths and retired names',
  migrateImportsRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
