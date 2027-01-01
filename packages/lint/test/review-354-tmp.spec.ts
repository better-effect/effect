import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../src/lint.plugin.ts';
import { rulesOf } from './harness.ts';

const rules: NonNullable<ESLint.Plugin['rules']> = rulesOf(plugin);

function config(ruleSet: Linter.RulesRecord): Linter.Config[] {
  return [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { be: { rules } },
      rules: ruleSet,
    },
  ];
}

function observe(code: string, rule: string, options: readonly unknown[]) {
  const set = config({ [`be/${rule}`]: ['error', ...options] });
  const linter = new Linter();
  const ids = linter
    .verify(code, set, 'src/sample.ts')
    .map((message) => message.messageId ?? message.message)
    .join(',');
  const output = new Linter().verifyAndFix(code, set, 'src/sample.ts').output;
  const parseError = new Linter()
    .verify(output, config({}), 'src/sample.ts')
    .find((message) => message.fatal === true)?.message;
  return { ids, output, parseError };
}

const CORE = "import { ok, op } from '@better-effect/core';";
const LATCH = "import { Latch } from 'effect';";
const BOTH = "import { Effect, Latch } from 'effect';";
const MADE = 'const g = Latch.makeUnsafe();';

const file = (...rows: string[]): string => rows.join('\n');
const inOp = (body: string, context = '{ use }', name = 'op'): string =>
  `${name}('work')(async (${context}) => { ${body} });`;
const made = (...rows: string[]): string => file(CORE, LATCH, MADE, ...rows);

type Row = readonly [name: string, code: string, ids: string, output?: RegExp];

const CONCURRENCY: readonly Row[] = [
  ['make requires use', file(CORE, LATCH, 'const g = Latch.make();'), 'manualGate'],
  ['makeLatch requires use', file(CORE, BOTH, 'const g = Effect.makeLatch();'), 'manualGate'],
  [
    'sync in use',
    file(CORE, LATCH, inOp('const g = await use(Latch.makeUnsafe());')),
    'manualGate',
  ],
  [
    'unsafe effect in use',
    file(CORE, BOTH, inOp('const g = await use(Effect.unsafeMakeLatch());')),
    'manualGate',
  ],
  [
    'unrelated pairs',
    file(CORE, BOTH, 'const a = Effect.make(); const b = Latch.makeLatch();'),
    '',
  ],
  ['toString', made('g.toString();'), 'manualGate'],
  ['constructor', made('g.constructor();'), 'manualGate'],
  ['hasOwnProperty', made("g.hasOwnProperty('a');"), 'manualGate'],
  ['argument', made('g.openUnsafe(observe());'), 'manualGate'],
  ['module extra argument', made('Latch.openUnsafe(g, observe());'), 'manualGate'],
  ['module other receiver', made('Latch.closeUnsafe(other, g);'), 'manualGate'],
  ['bare open', made('g.open();'), 'manualGate'],
  ['bare close', made('g.close();'), 'manualGate'],
  ['foreign op', made(`function f(op: any) { ${inOp('await use(g.open);')} }`), 'manualGate'],
  [
    'shadowed alias',
    file(
      "import { op as start } from '@better-effect/core';",
      LATCH,
      MADE,
      `function f(start: any) { ${inOp('await use(g.await);', '{ use }', 'start')} }`,
    ),
    'manualGate',
  ],
  [
    'namespace op',
    file(
      "import * as core from '@better-effect/core';",
      LATCH,
      MADE,
      inOp('await use(g.await);', '{ use }', 'core.op'),
    ),
    'manualGate',
  ],
  [
    'kit op',
    file("import { op } from '@better-effect/kit';", LATCH, MADE, inOp('await use(g.await);')),
    'autoGate',
    /await g\.wait\(\{ signal \}\)/,
  ],
  [
    'kit alias op',
    file(
      "import { op as start } from '@better-effect/kit/core';",
      LATCH,
      MADE,
      inOp('await use(g.await);', '{ use }', 'start'),
    ),
    'autoGate',
    /await g\.wait\(\{ signal \}\)/,
  ],
  [
    'stop hidden',
    made(inOp('{ const stop = other; await use(g.await); }', '{ use, signal: stop }')),
    'manualGate',
  ],
  [
    'stop rewritten',
    made(inOp('stop = other; await use(g.await);', '{ use, signal: stop }')),
    'manualGate',
  ],
  [
    'stop parameter',
    made(inOp('const f = async (stop: any) => { await use(g.await); };', '{ use, signal: stop }')),
    'manualGate',
  ],
  [
    'signal hidden',
    made(inOp('{ const signal = other; await use(g.await); }', '{ use, signal }')),
    'manualGate',
  ],
  [
    'second wait hidden',
    made(inOp('await use(g.await); { const signal = 1; await use(g.await); }')),
    'manualGate',
  ],
  [
    'nested signal',
    made(inOp('await use(g.await);', '{ use, signal: { aborted } }')),
    'manualGate',
  ],
  ['destructured local', made(inOp('const { signal } = other; await use(g.await);')), 'manualGate'],
  [
    'signal in a string',
    made(inOp("const t = 'const signal'; await use(g.await);")),
    'autoGate',
    /wait\(\{ signal \}\)/,
  ],
  [
    'declared alias',
    made(inOp('const gateSignal = 1; await use(g.await); log(signal, gateSignal);')),
    'autoGate',
    /signal: gateSignal2 \}/,
  ],
  [
    'free alias',
    made(inOp('await use(g.await); log(signal, gateSignal);')),
    'autoGate',
    /signal: gateSignal2 \}/,
  ],
  [
    'comma comment',
    made(inOp('await use(g.await);', '{ use, /* keep */ }')),
    'autoGate',
    /\{ use, \/\* keep \*\/ signal \}/,
  ],
  [
    'no comma comment',
    made(inOp('await use(g.await);', '{ use /* keep */ }')),
    'autoGate',
    /\{ use, \/\* keep \*\/ signal \}/,
  ],
  [
    'returned wait',
    made(inOp('return await use(//keep\ng.await);')),
    'autoGate',
    /return await \/\/keep\n\s*g\.wait/,
  ],
  [
    'returned module wait',
    made(inOp('return await use(//keep\nLatch.await(g));')),
    'autoGate',
    /return await \/\/keep\n\s*g\.wait/,
  ],
  [
    'shadowed undefined',
    file(
      CORE,
      LATCH,
      'function build(undefined: boolean) { { const g = Latch.makeUnsafe(undefined); } }',
    ),
    'autoGate',
    /startOpen: \(undefined\) === true/,
  ],
  [
    'captured undefined',
    file(
      CORE,
      LATCH,
      'function build(undefined: boolean) { return () => { const g = Latch.makeUnsafe(undefined); }; }',
    ),
    'autoGate',
    /startOpen: \(undefined\) === true/,
  ],
  [
    'leak before generator',
    file(CORE, BOTH, MADE, 'leak(g);', 'Effect.gen(function* () { yield* g.await; });'),
    'pendingInner',
  ],
  [
    'spread in generator',
    file(CORE, BOTH, 'Effect.gen(function* () { const g = Latch.makeUnsafe(...args); });'),
    'pendingInner',
  ],
  [
    'yielded maker',
    file(
      CORE,
      BOTH,
      'Effect.gen(function* () { const g = yield* Latch.make(); yield* Latch.open(g); });',
    ),
    'pendingInner',
  ],
  [
    'conditional argument',
    file(CORE, LATCH, 'Latch.openUnsafe(ready ? Latch.makeUnsafe() : other);'),
    'manualGate',
  ],
  [
    'logical argument',
    file(CORE, LATCH, 'Latch.closeUnsafe(other ?? Latch.makeUnsafe());'),
    'manualGate',
  ],
  [
    'else through a loop',
    made(inOp('if (ready) while (running) await use(g.release); else fallback();')),
    'autoGate',
    /while \(running\) \{ if \(g\.closed\) g\.pulse\(\); \} else/,
  ],
  [
    'else through a label',
    made(inOp('if (ready) next: await use(g.release); else fallback();')),
    'autoGate',
    /next: \{ if \(g\.closed\) g\.pulse\(\); \} else/,
  ],
  ['leading non-null', made('const n = 1\nLatch.isOpen(g)!.valueOf();'), 'manualGate'],
  ['leading logical', made('const n = 1\nLatch.isOpen(g).valueOf() && run()'), 'manualGate'],
  [
    'type-only sync first',
    file(
      LATCH,
      "import type { Gate } from '@better-effect/sync';",
      "import { channel } from '@better-effect/sync';",
      MADE,
    ),
    'autoGate',
    /\{ channel, gate \}/,
  ],
  [
    'core before kit sync',
    file(CORE, LATCH, "import { channel } from '@better-effect/kit/sync';", MADE),
    'autoGate',
    /\{ channel, gate \} from '@better-effect\/kit\/sync'/,
  ],
  [
    'second alias visible',
    file(
      LATCH,
      "import { gate as build, gate as other } from '@better-effect/sync';",
      'function f(build: string) { const g = Latch.makeUnsafe(); }',
    ),
    'autoGate',
    /const g = other\(\)/,
  ],
];

const IMPORTS: readonly Row[] = [
  ['dynamic call', file(LATCH, 'const d = Latch[key]();'), 'fallbackMemberWithReplacement'],
  [
    'unrelated assertion',
    file(LATCH, 'const d = value as typeof Latch;'),
    'fallbackMemberWithReplacement',
  ],
  [
    'angle assertion',
    file(LATCH, 'const d = <typeof Latch>Latch;'),
    'fallbackMemberWithReplacement',
  ],
  ['race type query', file("import { Effect } from 'effect';", 'type R = typeof Effect.race;'), ''],
];

const GENERATOR: readonly Row[] = [
  'open',
  'close',
  'await',
  'release',
  'isOpen',
  'whenOpen',
  'isLatch',
].map((member): Row => [
  `job.${member}`,
  file(
    "import { job } from './job';",
    "import { Effect } from 'effect';",
    `export const p = Effect.gen(function* () { yield* job.${member}; });`,
  ),
  'autoGen',
  new RegExp(`typeof job\\.${member}`),
]);

describe.each([
  ['migrate-concurrency', CONCURRENCY],
  ['migrate-imports', IMPORTS],
  ['migrate-gen', GENERATOR],
] as const)('review 354 %s', (rule, rows) => {
  it.each(rows)('%s', (_name, code, ids, want) => {
    const seen = observe(code, rule, []);
    expect(seen.parseError).toBe(undefined);
    expect(seen.ids).toBe(ids);
    if (want !== undefined) expect(seen.output).toMatch(want);
    else if (rule === 'migrate-concurrency') expect(seen.output).toBe(code);
  });
});
