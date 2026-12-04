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
    name: '[migrate-imports] an unbound Clock used as a type is still imported',
    code: 'export type Reader = Clock;',
    errors: [report('autoAddImport', { name: 'Clock', source: '@better-effect/core' })],
    output: lines(
      "import type { Clock } from '@better-effect/core';",
      'export type Reader = Clock;',
    ),
  },
  {
    name: '[migrate-imports] a namespace read next to a type use of the same unbound name imports the type once (exceptional)',
    code: lines('export type Reader = Clock;', 'export const read = Clock.currentTimeMillis;'),
    errors: [report('autoAddImport', { name: 'Clock', source: '@better-effect/core' })],
    output: lines(
      "import type { Clock } from '@better-effect/core';",
      'export type Reader = Clock;',
      'export const read = Clock.currentTimeMillis;',
    ),
  },
  {
    name: '[migrate-imports] a core name introduced by another fixer is imported and the dead effect declaration is dropped',
    code: lines("import { Effect } from 'effect';", 'export const one = op()(async () => 1);'),
    errors: [
      reportAt('autoRemoveSpecifier', 1, 10, { name: 'Effect' }),
      reportAt('autoAddImport', 2, 20, {
        name: 'op',
        source: '@better-effect/core',
      }),
    ],
    output: lines(
      "import { op } from '@better-effect/core';",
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
    name: '[migrate-imports] type-only names go to a separate top-level import type',
    code: 'const f = (): Op<number> => op()(async () => 1);',
    errors: [
      report('autoAddImport', { name: 'Op', source: '@better-effect/core' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/core' }),
    ],
    output: lines(
      "import type { Op } from '@better-effect/core';",
      "import { op } from '@better-effect/core';",
      'const f = (): Op<number> => op()(async () => 1);',
    ),
  },
  {
    name: '[migrate-imports] names are routed to their package by KNOWN_NAMES',
    code: lines(
      'export const a = retry(job, { times: 2, policy: exponential({ base: 100, factor: 2 }) });',
      'export const b = memo(load, { key: (id: string) => id });',
      'export const c = wire(factories);',
      'export const d = fakeClock();',
      'export const e = expectOk(await run(job, {}));',
      'export const f = airlock({ classify })((signal) => call(signal));',
      'export const g = any([a1, a2]);',
    ),
    errors: [
      report('autoAddImport', {
        name: 'retry',
        source: '@better-effect/schedule',
      }),
      report('autoAddImport', {
        name: 'exponential',
        source: '@better-effect/schedule',
      }),
      report('autoAddImport', { name: 'memo', source: '@better-effect/cache' }),
      report('autoAddImport', { name: 'wire', source: '@better-effect/wire' }),
      report('autoAddImport', {
        name: 'fakeClock',
        source: '@better-effect/test',
      }),
      report('autoAddImport', {
        name: 'expectOk',
        source: '@better-effect/test',
      }),
      report('autoAddImport', { name: 'run', source: '@better-effect/core' }),
      report('autoAddImport', {
        name: 'airlock',
        source: '@better-effect/core',
      }),
      report('autoAddImport', { name: 'any', source: '@better-effect/core' }),
    ],
    output: lines(
      "import { airlock, any, run } from '@better-effect/core';",
      "import { exponential, retry } from '@better-effect/schedule';",
      "import { memo } from '@better-effect/cache';",
      "import { wire } from '@better-effect/wire';",
      "import { expectOk, fakeClock } from '@better-effect/test';",
      'export const a = retry(job, { times: 2, policy: exponential({ base: 100, factor: 2 }) });',
      'export const b = memo(load, { key: (id: string) => id });',
      'export const c = wire(factories);',
      'export const d = fakeClock();',
      'export const e = expectOk(await run(job, {}));',
      'export const f = airlock({ classify })((signal) => call(signal));',
      'export const g = any([a1, a2]);',
    ),
  },
  {
    name: '[migrate-imports] a namespace import of a subpath module is removed once it is unused',
    code: lines(
      "import * as Effect from 'effect/Effect';",
      'export const z = op()(async () => 0);',
    ),
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/core' }),
    ],
    output: lines(
      "import { op } from '@better-effect/core';",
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
    name: '[migrate-imports] an aliased effect import is tracked by its local name',
    code: lines("import { Effect as E } from 'effect';", 'export const q = op()(async () => 2);'),
    errors: [
      report('autoRemoveSpecifier', { name: 'E' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/core' }),
    ],
    output: lines(
      "import { op } from '@better-effect/core';",
      'export const q = op()(async () => 2);',
    ),
  },
  {
    name: '[migrate-imports] both effect and effect/Effect are imported and both die',
    code: lines(
      "import { Duration } from 'effect';",
      "import { Effect } from 'effect/Effect';",
      'export const r = op()(async () => 3);',
    ),
    errors: [
      report('autoRemoveSpecifier', { name: 'Duration' }),
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/core' }),
    ],
    output: lines(
      "import { op } from '@better-effect/core';",
      'export const r = op()(async () => 3);',
    ),
  },
  {
    name: '[migrate-imports] a type-only effect import is removed when its type references are gone',
    code: lines("import type { Effect } from 'effect';", 'export type Job = Op<number>;'),
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'Op', source: '@better-effect/core' }),
    ],
    output: lines(
      "import type { Op } from '@better-effect/core';",
      'export type Job = Op<number>;',
    ),
  },
  {
    name: '[migrate-imports] a shebang line and a file-header comment stay first when no import exists',
    code: lines(
      '#!/usr/bin/env node',
      '// Operator tool, runs by hand.',
      '',
      'export const main = op()(async () => 4);',
    ),
    errors: [report('autoAddImport', { name: 'op', source: '@better-effect/core' })],
    output: lines(
      '#!/usr/bin/env node',
      '// Operator tool, runs by hand.',
      '',
      "import { op } from '@better-effect/core';",
      'export const main = op()(async () => 4);',
    ),
  },
  {
    name: '[migrate-imports] CRLF line endings are preserved in added and removed text',
    code: "import { Effect } from 'effect';\r\nexport const c = op()(async () => 5);\r\n",
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/core' }),
    ],
    output:
      "import { op } from '@better-effect/core';\r\nexport const c = op()(async () => 5);\r\n",
  },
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
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (Op)',
    code: 'export type T = Op<X>;',
    errors: [report('autoAddImport', { name: 'Op', source: '@better-effect/core' })],
    output: "import type { Op } from '@better-effect/core';\nexport type T = Op<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (AnyOp)',
    code: 'export type T = AnyOp<X>;',
    errors: [report('autoAddImport', { name: 'AnyOp', source: '@better-effect/core' })],
    output: "import type { AnyOp } from '@better-effect/core';\nexport type T = AnyOp<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (ValueOf)',
    code: 'export type T = ValueOf<X>;',
    errors: [
      report('autoAddImport', {
        name: 'ValueOf',
        source: '@better-effect/core',
      }),
    ],
    output: "import type { ValueOf } from '@better-effect/core';\nexport type T = ValueOf<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (ErrorOf)',
    code: 'export type T = ErrorOf<X>;',
    errors: [
      report('autoAddImport', {
        name: 'ErrorOf',
        source: '@better-effect/core',
      }),
    ],
    output: "import type { ErrorOf } from '@better-effect/core';\nexport type T = ErrorOf<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (Deps)',
    code: 'export type T = Deps<X>;',
    errors: [report('autoAddImport', { name: 'Deps', source: '@better-effect/core' })],
    output: "import type { Deps } from '@better-effect/core';\nexport type T = Deps<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (Result)',
    code: 'export type T = Result<X>;',
    errors: [
      report('autoAddImport', {
        name: 'Result',
        source: '@better-effect/core',
      }),
    ],
    output: "import type { Result } from '@better-effect/core';\nexport type T = Result<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (RunContext)',
    code: 'export type T = RunContext<X>;',
    errors: [
      report('autoAddImport', {
        name: 'RunContext',
        source: '@better-effect/core',
      }),
    ],
    output:
      "import type { RunContext } from '@better-effect/core';\nexport type T = RunContext<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (Clock)',
    code: 'export type T = Clock<X>;',
    errors: [report('autoAddImport', { name: 'Clock', source: '@better-effect/core' })],
    output: "import type { Clock } from '@better-effect/core';\nexport type T = Clock<X>;",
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
        source: '@better-effect/core',
      }),
      report('autoAddImport', {
        name: 'TimeoutLimitError',
        source: '@better-effect/core',
      }),
      report('autoAddImport', {
        name: 'DEFAULT_RELEASE_DEADLINE_MS',
        source: '@better-effect/core',
      }),
    ],
    output: lines(
      "import { DEFAULT_RELEASE_DEADLINE_MS, NamedError, TimeoutLimitError } from '@better-effect/core';",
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
      report('autoAddImport', { name: 'op', source: '@better-effect/core' }),
      report('autoAddImport', {
        name: 'resource',
        source: '@better-effect/core',
      }),
      report('autoAddImport', {
        name: 'timeout',
        source: '@better-effect/core',
      }),
      report('autoAddImport', {
        name: 'provide',
        source: '@better-effect/core',
      }),
      report('autoAddImport', { name: 'scope', source: '@better-effect/core' }),
      report('autoAddImport', { name: 'Op', source: '@better-effect/core' }),
    ],
    output: lines(
      "import type { Op } from '@better-effect/core';",
      "import { op, provide, resource, scope, timeout } from '@better-effect/core';",
      'export const job = op<{ errors: Gone }>()(async ({ use, fail }) => {',
      '  await using r = await use(resource(open, close));',
      '  const v = await use(timeout(provide(step, { r }), 1_000));',
      '  return await use(scope(async (s) => v));',
      '});',
      'export const f = (): Op<number> => job;',
    ),
  },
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
      report('autoAddImport', { name: 'op', source: '@better-effect/core' }),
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
      "import { op } from '@better-effect/core';",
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
      report('autoAddImport', { name: 'run', source: '@better-effect/kit' }),
    ],
    output: lines(
      "import { run } from '@better-effect/kit';",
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
    name: '[migrate-imports] the default style keeps separate packages',
    code: 'export const a = retry(op1, { times: 2 });',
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
    errors: [report('fallbackMember')],
    output: null,
  },
  {
    name: '[migrate-imports] a leading comment attached to the removed import is kept',
    code: lines(
      '// load helpers',
      "import { Effect } from 'effect';",
      'export const k = op()(async () => 6);',
    ),
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/core' }),
    ],
    output: lines(
      '// load helpers',
      "import { op } from '@better-effect/core';",
      'export const k = op()(async () => 6);',
    ),
  },
];

runRuleCases(
  'migrate-imports',
  migrateImportsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
