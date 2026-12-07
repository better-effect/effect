import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const HEADER = "import { Clock, Duration, Effect } from 'effect';\n";

const withHeader = (code: string): string => `${HEADER}${code}`;

const lines = (...rows: string[]): string => rows.join('\n');

const invalid: InvalidCase[] = [
  {
    name: '[migrate-gen] a generator run only by runSync becomes a plain function that throws the tagged error',
    code: withHeader(
      lines(
        "const requireTestModeKey = Effect.fn('requireTestModeKey')(function* (k: string) {",
        "  if (!k.startsWith('sk_test_')) return yield* new KeyRejected();",
        '  return k;',
        '});',
        'expect(() => Effect.runSync(requireTestModeKey(k))).toThrow(/x/);',
      ),
    ),
    errors: [report('autoSyncFunction')],
    output: withHeader(
      lines(
        'const requireTestModeKey = (k: string) => {',
        "  if (!k.startsWith('sk_test_')) throw new KeyRejected();",
        '  return k;',
        '};',
        'expect(() => Effect.runSync(requireTestModeKey(k))).toThrow(/x/);',
      ),
    ),
  },
  {
    name: '[migrate-gen] sync leaves and calls of other sync-proven functions are plain expressions',
    code: withHeader(
      lines(
        "const parseKey = Effect.fn('parseKey')(function* (k: string) { return k.trim(); });",
        "const readKey = Effect.fn('readKey')(function* (k: string) {",
        '  const a = yield* parseKey(k);',
        '  const b = yield* Effect.sync(() => lookup(a));',
        '  const c = yield* Effect.succeed(b);',
        '  return c;',
        '});',
        'const v = Effect.runSync(readKey(k));',
      ),
    ),
    errors: [report('autoSyncFunction'), report('autoSyncFunction')],
    output: withHeader(
      lines(
        'const parseKey = (k: string) => { return k.trim(); };',
        'const readKey = (k: string) => {',
        '  const a = parseKey(k);',
        '  const b = lookup(a);',
        '  const c = b;',
        '  return c;',
        '};',
        'const v = Effect.runSync(readKey(k));',
      ),
    ),
  },
  {
    name: '[migrate-gen] a generator also run asynchronously stays an op',
    code: withHeader(
      lines(
        "const f = Effect.fn('f')(function* (n: number) { return n; });",
        'const a = Effect.runSync(f(1));',
        'const b = await Effect.runPromise(f(2));',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "const f = (n: number) => op('f')(async () => { return n; });",
        'const a = Effect.runSync(f(1));',
        'const b = await Effect.runPromise(f(2));',
      ),
    ),
  },
  {
    name: '[migrate-gen] a runSync generator that yields a service stays an op',
    code: withHeader(
      lines(
        "const g = Effect.fn('g')(function* () {",
        '  const cfg = yield* RouterConfig;',
        '  return cfg.port;',
        '});',
        'const p = Effect.runSync(g());',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "const g = () => op<{ deps: { routerConfig: RouterConfig } }>('g')(async ({ deps }) => {",
        '  const cfg = deps.routerConfig;',
        '  return cfg.port;',
        '});',
        'const p = Effect.runSync(g());',
      ),
    ),
  },
  {
    name: '[migrate-gen] a sync generator that no runSync refers to stays an op',
    code: withHeader(
      lines(
        "const h = Effect.fn('h')(function* (n: number) { return n + 1; });",
        'export const out = h(1);',
      ),
    ),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        "const h = (n: number) => op('h')(async () => { return n + 1; });",
        'export const out = h(1);',
      ),
    ),
  },
  {
    name: '[migrate-gen] Effect.fn with pipeable extra arguments',
    code: withHeader(
      "const x = Effect.fn('x')(function* () { return 1; }, Effect.catchTag('A', h));",
    ),
    errors: [reportAt('fallbackGenShape', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-gen] this inside the generator',
    code: withHeader(
      'class S { run() { return Effect.gen(function* () { return this.v; }.bind(this)); } }',
    ),
    errors: [report('fallbackYield')],
    output: null,
  },
  {
    name: '[migrate-gen] yield without a star and yield in an unsupported position',
    code: withHeader('Effect.gen(function* () { const v = yield x; return foo(yield* a); });'),
    errors: [report('fallbackYield')],
    output: null,
  },
  {
    name: '[migrate-gen] yield star inside a nested arrow function stays and is reported',
    code: withHeader(
      'Effect.gen(function* () { items.forEach((i) => { void (function* () { yield* step(i); })(); }); });',
    ),
    errors: [report('fallbackYield')],
    output: null,
  },
  {
    name: '[migrate-gen] async generator function',
    code: withHeader('Effect.gen(async function* () { return 1; });'),
    errors: [report('fallbackYield')],
    output: null,
  },
  {
    name: '[migrate-gen] an options object as first argument',
    code: withHeader('Effect.gen({ self: this }, function* () { return 1; });'),
    errors: [report('fallbackGenShape')],
    output: null,
  },
  {
    name: '[migrate-gen] a pending inner generator is converted first (pass 1)',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.gen(function* () { const a = yield* Effect.gen(function* () { return 1; }); });',
    ),
    errors: [report('pendingInner'), report('autoGen')],
    output: withHeader(
      "Effect.gen(function* () { const a = yield* op('sample_L2')(async () => { return 1; }); });",
    ),
    followUp: true,
  },
  {
    name: '[migrate-gen] a pending inner generator is converted first (pass 2)',
    filename: 'src/sample.ts',
    code: withHeader(
      "Effect.gen(function* () { const a = yield* op('sample_L2')(async () => { return 1; }); });",
    ),
    errors: [report('autoGen')],
    output: withHeader(
      "op('sample_L2Op')(async ({ use }) => { const a = await use(op('sample_L2')(async () => { return 1; })); });",
    ),
  },
];

runRuleCases(
  'migrate-gen',
  migrateGenRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
