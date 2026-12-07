import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';

const invalid: InvalidCase[] = [
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (op)',
    code: 'export const x = op(input);',
    errors: [report('autoAddImport', { name: 'op', source: '@better-effect/core' })],
    output: "import { op } from '@better-effect/core';\nexport const x = op(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (run)',
    code: 'export const x = run(input);',
    errors: [report('autoAddImport', { name: 'run', source: '@better-effect/core' })],
    output: "import { run } from '@better-effect/core';\nexport const x = run(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (airlock)',
    code: 'export const x = airlock(input);',
    errors: [
      report('autoAddImport', {
        name: 'airlock',
        source: '@better-effect/core',
      }),
    ],
    output: "import { airlock } from '@better-effect/core';\nexport const x = airlock(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (map)',
    code: 'export const x = map(input);',
    errors: [report('autoAddImport', { name: 'map', source: '@better-effect/core' })],
    output: "import { map } from '@better-effect/core';\nexport const x = map(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (mapError)',
    code: 'export const x = mapError(input);',
    errors: [
      report('autoAddImport', {
        name: 'mapError',
        source: '@better-effect/core',
      }),
    ],
    output: "import { mapError } from '@better-effect/core';\nexport const x = mapError(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (tap)',
    code: 'export const x = tap(input);',
    errors: [report('autoAddImport', { name: 'tap', source: '@better-effect/core' })],
    output: "import { tap } from '@better-effect/core';\nexport const x = tap(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (orElse)',
    code: 'export const x = orElse(input);',
    errors: [
      report('autoAddImport', {
        name: 'orElse',
        source: '@better-effect/core',
      }),
    ],
    output: "import { orElse } from '@better-effect/core';\nexport const x = orElse(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (recover)',
    code: 'export const x = recover(input);',
    errors: [
      report('autoAddImport', {
        name: 'recover',
        source: '@better-effect/core',
      }),
    ],
    output: "import { recover } from '@better-effect/core';\nexport const x = recover(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (provide)',
    code: 'export const x = provide(input);',
    errors: [
      report('autoAddImport', {
        name: 'provide',
        source: '@better-effect/core',
      }),
    ],
    output: "import { provide } from '@better-effect/core';\nexport const x = provide(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (settle)',
    code: 'export const x = settle(input);',
    errors: [
      report('autoAddImport', {
        name: 'settle',
        source: '@better-effect/core',
      }),
    ],
    output: "import { settle } from '@better-effect/core';\nexport const x = settle(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (idempotent)',
    code: 'export const x = idempotent(input);',
    errors: [
      report('autoAddImport', {
        name: 'idempotent',
        source: '@better-effect/core',
      }),
    ],
    output:
      "import { idempotent } from '@better-effect/core';\nexport const x = idempotent(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (asResult)',
    code: 'export const x = asResult(input);',
    errors: [
      report('autoAddImport', {
        name: 'asResult',
        source: '@better-effect/core',
      }),
    ],
    output: "import { asResult } from '@better-effect/core';\nexport const x = asResult(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (shield)',
    code: 'export const x = shield(input);',
    errors: [
      report('autoAddImport', {
        name: 'shield',
        source: '@better-effect/core',
      }),
    ],
    output: "import { shield } from '@better-effect/core';\nexport const x = shield(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (scope)',
    code: 'export const x = scope(input);',
    errors: [report('autoAddImport', { name: 'scope', source: '@better-effect/core' })],
    output: "import { scope } from '@better-effect/core';\nexport const x = scope(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (all)',
    code: 'export const x = all(input);',
    errors: [report('autoAddImport', { name: 'all', source: '@better-effect/core' })],
    output: "import { all } from '@better-effect/core';\nexport const x = all(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (allSettled)',
    code: 'export const x = allSettled(input);',
    errors: [
      report('autoAddImport', {
        name: 'allSettled',
        source: '@better-effect/core',
      }),
    ],
    output:
      "import { allSettled } from '@better-effect/core';\nexport const x = allSettled(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (race)',
    code: 'export const x = race(input);',
    errors: [report('autoAddImport', { name: 'race', source: '@better-effect/core' })],
    output: "import { race } from '@better-effect/core';\nexport const x = race(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (any)',
    code: 'export const x = any(input);',
    errors: [report('autoAddImport', { name: 'any', source: '@better-effect/core' })],
    output: "import { any } from '@better-effect/core';\nexport const x = any(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (timeout)',
    code: 'export const x = timeout(input);',
    errors: [
      report('autoAddImport', {
        name: 'timeout',
        source: '@better-effect/core',
      }),
    ],
    output: "import { timeout } from '@better-effect/core';\nexport const x = timeout(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (resource)',
    code: 'export const x = resource(input);',
    errors: [
      report('autoAddImport', {
        name: 'resource',
        source: '@better-effect/core',
      }),
    ],
    output: "import { resource } from '@better-effect/core';\nexport const x = resource(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (ok)',
    code: 'export const x = ok(input);',
    errors: [report('autoAddImport', { name: 'ok', source: '@better-effect/core' })],
    output: "import { ok } from '@better-effect/core';\nexport const x = ok(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (err)',
    code: 'export const x = err(input);',
    errors: [report('autoAddImport', { name: 'err', source: '@better-effect/core' })],
    output: "import { err } from '@better-effect/core';\nexport const x = err(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (retry)',
    code: 'export const x = retry(input);',
    errors: [
      report('autoAddImport', {
        name: 'retry',
        source: '@better-effect/schedule',
      }),
    ],
    output: "import { retry } from '@better-effect/schedule';\nexport const x = retry(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (repeat)',
    code: 'export const x = repeat(input);',
    errors: [
      report('autoAddImport', {
        name: 'repeat',
        source: '@better-effect/schedule',
      }),
    ],
    output: "import { repeat } from '@better-effect/schedule';\nexport const x = repeat(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (exponential)',
    code: 'export const x = exponential(input);',
    errors: [
      report('autoAddImport', {
        name: 'exponential',
        source: '@better-effect/schedule',
      }),
    ],
    output:
      "import { exponential } from '@better-effect/schedule';\nexport const x = exponential(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (memo)',
    code: 'export const x = memo(input);',
    errors: [report('autoAddImport', { name: 'memo', source: '@better-effect/cache' })],
    output: "import { memo } from '@better-effect/cache';\nexport const x = memo(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (wire)',
    code: 'export const x = wire(input);',
    errors: [report('autoAddImport', { name: 'wire', source: '@better-effect/wire' })],
    output: "import { wire } from '@better-effect/wire';\nexport const x = wire(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (fakeClock)',
    code: 'export const x = fakeClock(input);',
    errors: [
      report('autoAddImport', {
        name: 'fakeClock',
        source: '@better-effect/test',
      }),
    ],
    output: "import { fakeClock } from '@better-effect/test';\nexport const x = fakeClock(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (fakeDeps)',
    code: 'export const x = fakeDeps(input);',
    errors: [
      report('autoAddImport', {
        name: 'fakeDeps',
        source: '@better-effect/test',
      }),
    ],
    output: "import { fakeDeps } from '@better-effect/test';\nexport const x = fakeDeps(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (expectOk)',
    code: 'export const x = expectOk(input);',
    errors: [
      report('autoAddImport', {
        name: 'expectOk',
        source: '@better-effect/test',
      }),
    ],
    output: "import { expectOk } from '@better-effect/test';\nexport const x = expectOk(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (expectFailure)',
    code: 'export const x = expectFailure(input);',
    errors: [
      report('autoAddImport', {
        name: 'expectFailure',
        source: '@better-effect/test',
      }),
    ],
    output:
      "import { expectFailure } from '@better-effect/test';\nexport const x = expectFailure(input);",
  },
];

runRuleCases(
  'migrate-imports value names',
  migrateImportsRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
