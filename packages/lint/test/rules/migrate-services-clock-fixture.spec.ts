import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

// The scenarios omit imports; this header is prepended to code and output.
const HEADER = "import { Clock, Effect, Layer } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');
const LAYER_HELPER =
  'const fixedClock = (n: number) => Layer.succeed(Clock.Clock, { currentTimeMillis: Effect.succeed(n) });';
const FAKE_HELPER = "const fixedClock = (n: number) => fakeClock({ now: n, sleep: 'real' });";

const valid: ValidCase[] = [];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-services] [T-1333] a helper that returns a clock layer becomes a factory entry',
    code: withHeader(
      lines(
        LAYER_HELPER,
        'export const adapters = Layer.mergeAll(Layer.succeed(Store, impl), fixedClock(NOW_MS));',
      ),
    ),
    // The helper's own `Layer.succeed(Clock.Clock, ...)` is a fallback here; migrate-time owns and rewrites it.
    errors: [report('fallbackLayer'), report('autoLayerMerge')],
    followUp: true,
    output: withHeader(
      lines(
        LAYER_HELPER,
        'export const adapters = { store: () => impl, clock: () => fixedClock(NOW_MS) };',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1333] a helper that already returns fakeClock becomes a factory entry',
    code: withHeader(
      lines(
        FAKE_HELPER,
        'export const adapters = Layer.mergeAll(Layer.succeed(Store, impl), fixedClock(NOW_MS));',
      ),
    ),
    errors: [report('autoLayerMerge')],
    output: withHeader(
      lines(
        FAKE_HELPER,
        'export const adapters = { store: () => impl, clock: () => fixedClock(NOW_MS) };',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1333] a fakeClock call written in the merge becomes a factory entry',
    code: withHeader('export const adapters = Layer.mergeAll(a, fakeClock({ now: 1 }));'),
    errors: [report('autoLayerMerge')],
    output: withHeader('export const adapters = { ...a, clock: () => fakeClock({ now: 1 }) };'),
  },
  {
    name: '[migrate-services] [T-1333] a constant bound to a fake clock becomes a factory entry',
    code: withHeader(
      lines('const clock = fakeClock();', 'export const adapters = Layer.mergeAll(a, clock);'),
    ),
    errors: [report('autoLayerMerge')],
    output: withHeader(
      lines('const clock = fakeClock();', 'export const adapters = { ...a, clock: () => clock };'),
    ),
  },
  {
    name: '[migrate-services] [T-1333] a clock fixture as the operand of a pipe becomes a factory entry',
    code: withHeader(
      lines(FAKE_HELPER, 'export const live = base.pipe(Layer.provideMerge(fixedClock(1)));'),
    ),
    errors: [report('autoLayerMerge')],
    output: withHeader(
      lines(FAKE_HELPER, 'export const live = { ...base, clock: () => fixedClock(1) };'),
    ),
  },
  {
    name: '[migrate-services] [T-1333] a helper that is not a clock stays a spread',
    code: withHeader(
      lines(
        'const other = (n: number) => ({ n });',
        'export const adapters = Layer.mergeAll(a, other(1));',
      ),
    ),
    errors: [report('autoLayerMerge')],
    output: withHeader(
      lines(
        'const other = (n: number) => ({ n });',
        'export const adapters = { ...a, ...other(1) };',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1333] a helper from another file stays a spread (known limit)',
    code: lines(
      "import { Layer } from 'effect';",
      "import { fixedClock } from './fixtures.ts';",
      'export const adapters = Layer.mergeAll(a, fixedClock(1));',
    ),
    errors: [report('autoLayerMerge')],
    output: lines(
      "import { Layer } from 'effect';",
      "import { fixedClock } from './fixtures.ts';",
      'export const adapters = { ...a, ...fixedClock(1) };',
    ),
  },
];

runRuleCases(
  'migrate-services',
  migrateServicesRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
