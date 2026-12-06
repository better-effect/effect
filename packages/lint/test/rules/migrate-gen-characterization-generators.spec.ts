import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const HEADER = "import { Cache, Clock, Duration, Effect } from 'effect';\n";

const withHeader = (code: string): string => `${HEADER}${code}`;

const lines = (...rows: string[]): string => rows.join('\n');

const invalid: InvalidCase[] = [
  {
    name: '[migrate-gen][T-1251] generator call shapes',
    code: withHeader(
      lines(
        'const a = Effect.fn(function* (k: string) { return k; });',
        "const b = Effect.fn('')(function* () { return 1; });",
        "const c = Effect.fn('x', o)(function* () { return 1; });",
        "const d = other('x')(function* () { return 1; });",
        'const e = Effect.gen(function* (): Generator<never, number> { return 1; });',
        'const f = Effect.fn(notAGenerator);',
        'const g = Effect.gen(async function* () { return 1; });',
        'const h = Effect.gen(function* () { return 1; }.bind(this));',
        'const i = Effect.gen(function* () { return 1; }, extra);',
        'const j = (0, Effect.gen)(function* () { return 1; });',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('autoGen', 2, 11),
      reportAt('autoGen', 3, 11),
      reportAt('autoGen', 4, 11),
      reportAt('fallbackGenShape', 6, 11),
      reportAt('fallbackYield', 8, 11),
      reportAt('fallbackYield', 9, 11),
      reportAt('fallbackGenShape', 10, 11),
    ],
    output: withHeader(
      lines(
        "const a = (k: string) => op('a')(async () => { return k; });",
        "const b = () => op('b')(async () => { return 1; });",
        "const c = () => op('c')(async () => { return 1; });",
        "const d = other('x')(function* () { return 1; });",
        'const e = Effect.gen(function* (): Generator<never, number> { return 1; });',
        'const f = Effect.fn(notAGenerator);',
        'const g = Effect.gen(async function* () { return 1; });',
        'const h = Effect.gen(function* () { return 1; }.bind(this));',
        'const i = Effect.gen(function* () { return 1; }, extra);',
        'const j = (0, Effect.gen)(function* () { return 1; });',
      ),
    ),
    followUp: true,
  },
  {
    name: '[migrate-gen][T-1251] sync-proven generators become plain functions with every leaf shape',
    code: withHeader(
      lines(
        'const f = Effect.fn(function* (k: string) {',
        '  if (!k) return yield* Effect.fail(new Missing());',
        "  if (k === 'x') yield* new Missing();",
        "  if (k === 'y') yield* Effect.fail(new Missing());",
        '  const v = yield* Effect.sync(() => ({ a: 1 }));',
        '  const w = yield* Effect.sync(read);',
        '  const u = yield* Effect.sync(obj.read);',
        '  const z = yield* Effect.sync(() => { return 1; });',
        '  const q = yield* Effect.sync(() => (1, 2));',
        '  const s = yield* Effect.succeed((a, b));',
        '  const t = yield* Effect.succeed(k);',
        '  return yield* g(k);',
        '});',
        'const g = Effect.fn(function* (k: string) { return yield* Effect.succeed(k); });',
        'const h = Effect.fn(function* () { return 1; });',
        "export const out = Effect.runSync(f('a'));",
        'export const two = Effect.runSync(h());',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('autoSyncFunction', 2, 11),
      reportAt('autoSyncFunction', 15, 11),
      reportAt('autoSyncFunction', 16, 11),
    ],
    output: withHeader(
      lines(
        'const f = (k: string) => {',
        '  if (!k) throw new Missing();',
        "  if (k === 'x') throw new Missing();",
        "  if (k === 'y') throw new Missing();",
        '  const v = ({ a: 1 });',
        '  const w = read();',
        '  const u = obj.read();',
        '  const z = (() => { return 1; })();',
        '  const q = (1, 2);',
        '  const s = (a, b);',
        '  const t = k;',
        '  return g(k);',
        '};',
        'const g = (k: string) => { return k; };',
        'const h = () => { return 1; };',
        "export const out = Effect.runSync(f('a'));",
        'export const two = Effect.runSync(h());',
      ),
    ),
  },
  {
    name: '[migrate-gen][T-1251] generators with an unknown leaf or a non-runner reference stay ops',
    code: withHeader(
      lines(
        'const g = Effect.fn(function* () { return yield* Effect.fail(err); });',
        'const h = Effect.fn(function* () { return yield* other(); });',
        'const i = Effect.fn(function* () { return yield* Effect.succeed(1, 2); });',
        'const j = Effect.fn(function* () { return [yield* Effect.succeed(1)]; });',
        'const k = Effect.fn(function* () { return 1; });',
        'export const b = Effect.runSync(g());',
        'export const c = Effect.runSync(h());',
        'export const d = Effect.runSync(i());',
        'export const e = Effect.runSync(j());',
        'export const x = k;',
        'export const y = Effect.runPromise(k());',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('fallbackYield', 2, 43),
      reportAt('autoGen', 3, 11),
      reportAt('autoGen', 4, 11),
      reportAt('autoGen', 5, 11),
      reportAt('autoGen', 6, 11),
    ],
    output: withHeader(
      lines(
        'const g = Effect.fn(function* () { return yield* Effect.fail(err); });',
        "const h = () => op<{ errors: ErrorOf<ReturnType<typeof other>>; deps: Deps<ReturnType<typeof other>> }>('h')(async ({ use }) => { return await use(other()); });",
        "const i = () => op('i')(async ({ use }) => { return await use(Effect.succeed(1, 2)); });",
        "const j = () => op('j')(async () => { return [1]; });",
        "const k = () => op('k')(async () => { return 1; });",
        'export const b = Effect.runSync(g());',
        'export const c = Effect.runSync(h());',
        'export const d = Effect.runSync(i());',
        'export const e = Effect.runSync(j());',
        'export const x = k;',
        'export const y = Effect.runPromise(k());',
      ),
    ),
    followUp: true,
  },
];

runRuleCases(
  'migrate-gen',
  migrateGenRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
