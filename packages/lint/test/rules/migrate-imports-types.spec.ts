import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
const lines = (...rows: string[]): string => rows.join('\n');

const invalid: InvalidCase[] = [
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (Op)',
    code: 'export type T = Op<X>;',
    errors: [report('autoAddImport', { name: 'Op', source: '@better-effect/kit/core' })],
    output: "import type { Op } from '@better-effect/kit/core';\nexport type T = Op<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (AnyOp)',
    code: 'export type T = AnyOp<X>;',
    errors: [report('autoAddImport', { name: 'AnyOp', source: '@better-effect/kit/core' })],
    output: "import type { AnyOp } from '@better-effect/kit/core';\nexport type T = AnyOp<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (ValueOf)',
    code: 'export type T = ValueOf<X>;',
    errors: [
      report('autoAddImport', {
        name: 'ValueOf',
        source: '@better-effect/kit/core',
      }),
    ],
    output: "import type { ValueOf } from '@better-effect/kit/core';\nexport type T = ValueOf<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (ErrorOf)',
    code: 'export type T = ErrorOf<X>;',
    errors: [
      report('autoAddImport', {
        name: 'ErrorOf',
        source: '@better-effect/kit/core',
      }),
    ],
    output: "import type { ErrorOf } from '@better-effect/kit/core';\nexport type T = ErrorOf<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (Deps)',
    code: 'export type T = Deps<X>;',
    errors: [report('autoAddImport', { name: 'Deps', source: '@better-effect/kit/core' })],
    output: "import type { Deps } from '@better-effect/kit/core';\nexport type T = Deps<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (Result)',
    code: 'export type T = Result<X>;',
    errors: [
      report('autoAddImport', {
        name: 'Result',
        source: '@better-effect/kit/core',
      }),
    ],
    output: "import type { Result } from '@better-effect/kit/core';\nexport type T = Result<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (RunContext)',
    code: 'export type T = RunContext<X>;',
    errors: [
      report('autoAddImport', {
        name: 'RunContext',
        source: '@better-effect/kit/core',
      }),
    ],
    output:
      "import type { RunContext } from '@better-effect/kit/core';\nexport type T = RunContext<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (Clock)',
    code: 'export type T = Clock<X>;',
    errors: [report('autoAddImport', { name: 'Clock', source: '@better-effect/kit/core' })],
    output: "import type { Clock } from '@better-effect/kit/core';\nexport type T = Clock<X>;",
  },
  {
    name: '[migrate-imports] NamedError, TimeoutLimitError and the release deadline constant are value imports from core',
    code: lines(
      "export class X extends NamedError('X') {}",
      'export const isLate = (e: unknown) => e instanceof TimeoutLimitError;',
      'export const bound = DEFAULT_RELEASE_DEADLINE_MS;',
    ),
    errors: [
      report('autoAddImport', {
        name: 'NamedError',
        source: '@better-effect/kit/core',
      }),
      report('autoAddImport', {
        name: 'TimeoutLimitError',
        source: '@better-effect/kit/core',
      }),
      report('autoAddImport', {
        name: 'DEFAULT_RELEASE_DEADLINE_MS',
        source: '@better-effect/kit/core',
      }),
    ],
    output: lines(
      "import { DEFAULT_RELEASE_DEADLINE_MS, NamedError, TimeoutLimitError } from '@better-effect/kit/core';",
      "export class X extends NamedError('X') {}",
      'export const isLate = (e: unknown) => e instanceof TimeoutLimitError;',
      'export const bound = DEFAULT_RELEASE_DEADLINE_MS;',
    ),
  },
  {
    name: '[migrate-imports] a typical migrated op file gets one core declaration with value and type names split',
    code: lines(
      'export const job = op<{ errors: Gone }>()(async ({ use, fail }) => {',
      '  await using r = await use(resource(open, close));',
      '  const v = await use(timeout(provide(step, { r }), 1_000));',
      '  return await use(scope(async (s) => v));',
      '});',
      'export const f = (): Op<number> => job;',
    ),
    errors: [
      report('autoAddImport', { name: 'op', source: '@better-effect/kit/core' }),
      report('autoAddImport', {
        name: 'resource',
        source: '@better-effect/kit/core',
      }),
      report('autoAddImport', {
        name: 'timeout',
        source: '@better-effect/kit/core',
      }),
      report('autoAddImport', {
        name: 'provide',
        source: '@better-effect/kit/core',
      }),
      report('autoAddImport', { name: 'scope', source: '@better-effect/kit/core' }),
      report('autoAddImport', { name: 'Op', source: '@better-effect/kit/core' }),
    ],
    output: lines(
      "import type { Op } from '@better-effect/kit/core';",
      "import { op, provide, resource, scope, timeout } from '@better-effect/kit/core';",
      'export const job = op<{ errors: Gone }>()(async ({ use, fail }) => {',
      '  await using r = await use(resource(open, close));',
      '  const v = await use(timeout(provide(step, { r }), 1_000));',
      '  return await use(scope(async (s) => v));',
      '});',
      'export const f = (): Op<number> => job;',
    ),
  },
];

runRuleCases(
  'migrate-imports type names',
  migrateImportsRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
