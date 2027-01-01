import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
import { migratePromiseInteropRule } from '../../src/rules/migrate-promise-interop.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';
import { EFFECT, FILENAME, lines } from '../support/emitted-name-aliases.ts';

const servicesInvalid: InvalidCase[] = [
  {
    name: '[T-1339] wire op provide unwrap run',
    code: lines(
      "import { ManagedRuntime } from 'effect';",
      'const wire = 1;',
      'const op = 2;',
      'const provide = 3;',
      'const unwrap = 4;',
      'const rt = ManagedRuntime.make(AppLayer);',
      'await rt.runPromise(program);',
    ),
    errors: [report('autoManagedRuntime')],
    output: lines(
      "import { ManagedRuntime } from 'effect';",
      'const wire = 1;',
      'const op = 2;',
      'const provide = 3;',
      'const unwrap = 4;',
      "const rt = wireOp(AppLayer, { onBuildFailure: 'keep' });",
      "unwrapOp(await run(opOp('sample_L7')(async ({ use }) => use(provideOp(program, await use(rt)))), {}));",
    ),
    filename: FILENAME,
  },
];

const genInvalid: InvalidCase[] = [
  {
    name: '[T-1339] op gen',
    code: lines(
      EFFECT,
      'const op = 1;',
      'export const load2 = Effect.gen(function* () {',
      '  const x = yield* load;',
      '  return x;',
      '});',
    ),
    errors: [report('autoGen')],
    output: lines(
      EFFECT,
      'const op = 1;',
      "export const load2 = opOp<{ errors: ErrorOf<typeof load>; deps: Deps<typeof load> }>('load2')(async ({ use }) => {",
      '  const x = await use(load);',
      '  return x;',
      '});',
    ),
    filename: FILENAME,
  },
];

const promiseInteropInvalid: InvalidCase[] = [
  {
    name: '[T-1339] airlock tryPromise',
    code: lines(
      EFFECT,
      'const airlock = 1;',
      'export const p = Effect.tryPromise({ try: () => fetch(u), catch: (e) => new Failed(e) });',
    ),
    errors: [report('autoAirlock'), report('noteSignal', { name: 'fetch' })],
    output: lines(
      EFFECT,
      'const airlock = 1;',
      'export const p = airlockOp({ classify: (e) => new Failed(e), retryOnError: false })(() => fetch(u));',
    ),
    filename: FILENAME,
  },
];

const importsValid: ValidCase[] = [
  {
    name: '[T-1339] an alias that is already imported is not imported again',
    code: lines(
      "import { map as mapOp } from '@better-effect/core';",
      'const map = 1;',
      'export const out = mapOp(a, f);',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] unbound names that only look like an alias are left alone',
    code: lines('export const a = [ResultOp, fooOp, OpOp, AnyOpOp, ErrorOfOp];'),
    filename: FILENAME,
  },
];

const importsInvalid: InvalidCase[] = [
  {
    name: '[T-1339] [regression] the alias of every package family is imported as the name it stands for',
    code: lines(
      'const map = 1;',
      'const retry = 2;',
      'const memo = 3;',
      'const wire = 4;',
      'const fakeClock = 5;',
      'const assertOk = 6;',
      'export const out = [mapOp(a), allOp(b), retryOp(c), memoOp(d), wireOp(e), fakeClockOp(f), assertOkOp(g), NamedErrorOp(h)];',
    ),
    errors: [
      report('autoAddImport', {
        name: 'map as mapOp',
        source: '@better-effect/kit/core',
      }),
      report('autoAddImport', {
        name: 'all as allOp',
        source: '@better-effect/kit/core',
      }),
      report('autoAddImport', {
        name: 'retry as retryOp',
        source: '@better-effect/kit/schedule',
      }),
      report('autoAddImport', {
        name: 'memo as memoOp',
        source: '@better-effect/kit/cache',
      }),
      report('autoAddImport', {
        name: 'wire as wireOp',
        source: '@better-effect/kit/wire',
      }),
      report('autoAddImport', {
        name: 'fakeClock as fakeClockOp',
        source: '@better-effect/kit/test',
      }),
      report('autoAddImport', {
        name: 'assertOk as assertOkOp',
        source: '@better-effect/kit/test',
      }),
      report('autoAddImport', {
        name: 'NamedError as NamedErrorOp',
        source: '@better-effect/kit/core',
      }),
    ],
    output: lines(
      "import { NamedError as NamedErrorOp, all as allOp, map as mapOp } from '@better-effect/kit/core';",
      "import { retry as retryOp } from '@better-effect/kit/schedule';",
      "import { memo as memoOp } from '@better-effect/kit/cache';",
      "import { wire as wireOp } from '@better-effect/kit/wire';",
      "import { assertOk as assertOkOp, fakeClock as fakeClockOp } from '@better-effect/kit/test';",
      'const map = 1;',
      'const retry = 2;',
      'const memo = 3;',
      'const wire = 4;',
      'const fakeClock = 5;',
      'const assertOk = 6;',
      'export const out = [mapOp(a), allOp(b), retryOp(c), memoOp(d), wireOp(e), fakeClockOp(f), assertOkOp(g), NamedErrorOp(h)];',
    ),
    filename: FILENAME,
  },
];

const BOTH = { hosts: ['eslint', 'oxlint'] } as const;

runRuleCases(
  'migrate-services',
  migrateServicesRule,
  { valid: [], invalid: servicesInvalid },
  BOTH,
);

runRuleCases('migrate-gen', migrateGenRule, { valid: [], invalid: genInvalid }, BOTH);

runRuleCases(
  'migrate-promise-interop',
  migratePromiseInteropRule,
  { valid: [], invalid: promiseInteropInvalid },
  BOTH,
);

runRuleCases(
  'migrate-imports',
  migrateImportsRule,
  { valid: importsValid, invalid: importsInvalid },
  BOTH,
);
