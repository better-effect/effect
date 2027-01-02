import { migrateConcurrencyRule } from '../../src/rules/migrate-concurrency.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';

interface Rewrite {
  readonly name: string;
  readonly before: readonly string[];
  readonly after: readonly string[];
}

interface Refusal {
  readonly name: string;
  readonly code: readonly string[];
  readonly reason: string;
  readonly latch?: string;
}

const LATCH = "import { Latch } from 'effect';";
const SYNC = "import { gate } from '@better-effect/sync';";
const MADE = 'const g = Latch.makeUnsafe();';
const GATE = 'const g = gate();';
const AS_VALUE = 'it is used as a value';
const NO_CONST = 'no plain `const` holds it';
const STRAY = 'the call that makes it cannot be followed';
const TYPED = 'the context at its wait has a type';
const NOT_SIGNAL = '`signal` is not the signal of the op at its wait';
const needsUse = (member: string): string =>
  `\`${member}\` needs the \`await use(...)\` of an op body around it`;

const inOp = (body: string, context = '{ use }', name = 'work'): string =>
  `const ${name} = op()(async (${context}) => { ${body} });`;

const REWRITES: readonly Rewrite[] = [
  {
    name: '[LTG-120] local undefined is a value',
    before: [LATCH, 'function make(undefined: boolean) { const g = Latch.makeUnsafe(undefined); }'],
    after: [
      LATCH,
      'function make(undefined: boolean) { const g = gate({ startOpen: (undefined) === true }); }',
    ],
  },
  {
    name: '[LTG-121] a void expression runs before the closed default',
    before: [LATCH, 'const g = Latch.makeUnsafe(void observe());'],
    after: [LATCH, 'const g = gate({ startOpen: (void observe(), false) });'],
  },
  {
    name: '[LTG-117] a maker reuses an existing alias',
    before: [LATCH, "import { gate as build } from '@better-effect/sync';", MADE],
    after: [LATCH, "import { gate as build } from '@better-effect/sync';", 'const g = build();'],
  },
  {
    name: '[LTG-71] explicit undefined still gives a closed gate',
    before: [LATCH, 'const g = Latch.makeUnsafe(undefined);'],
    after: [LATCH, GATE],
  },
  {
    name: '[LTG-72] an optional initial state is evaluated once',
    before: [LATCH, 'const g = Latch.makeUnsafe(next());'],
    after: [LATCH, 'const g = gate({ startOpen: !!(next()) });'],
  },
  {
    name: '[LTG-73] a nested free signal read keeps its binding',
    before: [LATCH, MADE, inOp('await use(g.await); return () => signal.toUpperCase();')],
    after: [
      LATCH,
      GATE,
      inOp(
        'await g.wait({ signal: gateSignal }); return () => signal.toUpperCase();',
        '{ use, signal: gateSignal }',
      ),
    ],
  },
  {
    name: '[LTG-74] both gate and gateOp have unresolved reads',
    before: [LATCH, MADE, 'gate(); gateOp();'],
    after: [LATCH, 'const g = gateOp2();', 'gate(); gateOp();'],
  },
  {
    name: '[LTG-75] a provided signal',
    before: [LATCH, MADE, inOp('await use(g.await);', '{ use, signal }')],
    after: [LATCH, GATE, inOp('await g.wait({ signal });', '{ use, signal }')],
  },
  {
    name: '[LTG-76] existing kit style',
    before: [LATCH, "import { op } from '@better-effect/kit/core';", MADE],
    after: [LATCH, "import { op } from '@better-effect/kit/core';", GATE],
  },
  {
    name: '[LTG-77] a parenthesized module and a computed literal',
    before: [LATCH, "const g = (Latch)['makeUnsafe']();"],
    after: [LATCH, GATE],
  },
  {
    name: '[LTG-78] a release before a statement starting with a parenthesis',
    before: [LATCH, MADE, inOp('await use(g.release);\n(job)()')],
    after: [LATCH, GATE, inOp('if (g.closed) g.pulse();\n(job)()')],
  },
  {
    name: '[LTG-03] each method form in an op body',
    before: [
      LATCH,
      'const g = Latch.makeUnsafe(true);',
      inOp(
        'await use(g.open); g.openUnsafe(); g.unsafeOpen(); await use(g.close); g.closeUnsafe(); g.unsafeClose(); await use(g.release); await use(g.await);',
      ),
    ],
    after: [
      LATCH,
      'const g = gate({ startOpen: true });',
      inOp(
        'g.open(); g.open(); g.open(); g.close(); g.close(); g.close(); if (g.closed) g.pulse(); await g.wait({ signal });',
        '{ use, signal }',
      ),
    ],
  },
  {
    name: '[LTG-04] the module functions, a renamed signal and a branch with no braces',
    before: [
      LATCH,
      MADE,
      inOp(
        'await use(Latch.open(g)); await use(Latch.close(g)); Latch.closeUnsafe(g); if (ready) await use(Latch.release(g)); else await use(Latch.await(g));',
        '{ use, signal: stop }',
      ),
    ],
    after: [
      LATCH,
      GATE,
      inOp(
        'g.open(); g.close(); g.close(); if (ready) { if (g.closed) g.pulse(); } else await g.wait({ signal: stop });',
        '{ use, signal: stop }',
      ),
    ],
  },
  {
    name: '[LTG-05] Effect.unsafeMakeLatch with false',
    before: [
      "import { Effect } from 'effect';",
      'const g = Effect.unsafeMakeLatch(false);',
      'g.unsafeOpen();',
    ],
    after: ["import { Effect } from 'effect';", GATE, 'g.open();'],
  },
  {
    name: '[LTG-06] an awaited Effect.makeLatch',
    before: [
      "import { Effect } from 'effect';",
      inOp('const g = await use(Effect.makeLatch(isReady)); g.openUnsafe();'),
    ],
    after: [
      "import { Effect } from 'effect';",
      inOp('const g = gate({ startOpen: !!(isReady) }); g.open();'),
    ],
  },
  {
    name: '[LTG-07] a sequence as the argument and a member of isOpen',
    before: [
      LATCH,
      'const g = Latch.makeUnsafe((a, b));',
      'export const isReady = Latch.isOpen(g).valueOf();',
    ],
    after: [
      LATCH,
      'const g = gate({ startOpen: !!(a, b) });',
      'export const isReady = (!g.closed).valueOf();',
    ],
  },
  {
    name: '[LTG-08] a renamed import',
    before: ["import { Latch as Door } from 'effect';", 'const g = Door.makeUnsafe();'],
    after: ["import { Latch as Door } from 'effect';", GATE],
  },
  {
    name: '[LTG-09] a namespace of the subpath',
    before: ["import * as Door from 'effect/Latch';", 'const g = Door.makeUnsafe();'],
    after: ["import * as Door from 'effect/Latch';", GATE],
  },
  {
    name: '[LTG-10] a namespace of the root',
    before: ["import * as Fx from 'effect';", 'const g = Fx.Latch.makeUnsafe();'],
    after: ["import * as Fx from 'effect';", GATE],
  },
  {
    name: '[LTG-11] two op bodies get the signal once each, before an unused rest',
    before: [
      LATCH,
      MADE,
      inOp('await use(g.await); await use(g.await);'),
      inOp('await use(g.await);', '{ use, ...others }', 'rest'),
    ],
    after: [
      LATCH,
      GATE,
      inOp('await g.wait({ signal }); await g.wait({ signal });', '{ use, signal }'),
      inOp('await g.wait({ signal });', '{ use, signal, ...others }', 'rest'),
    ],
  },
  {
    name: '[LTG-12] a local gate',
    before: [LATCH, 'const gate = 1;', MADE],
    after: [LATCH, 'const gate = 1;', 'const g = gateOp();'],
  },
  {
    name: '[LTG-13] a type-only import of gate',
    before: [LATCH, "import type { gate } from '@better-effect/sync';", MADE],
    after: [LATCH, "import type { gate } from '@better-effect/sync';", 'const g = gateOp();'],
  },
  {
    name: '[LTG-14] a file that is converted in part',
    before: [LATCH, SYNC, 'const first = gate();', MADE],
    after: [LATCH, SYNC, 'const first = gate();', GATE],
  },
  {
    name: '[LTG-15] a wait in a function inside an op body',
    before: [
      LATCH,
      MADE,
      inOp('const later = async () => { await use(g.await); }; await later();'),
    ],
    after: [
      LATCH,
      GATE,
      inOp(
        'const later = async () => { await g.wait({ signal }); }; await later();',
        '{ use, signal }',
      ),
    ],
  },
  {
    name: '[LTG-48] named imports of the subpath',
    before: [
      "import { makeUnsafe, openUnsafe } from 'effect/Latch';",
      'const g = makeUnsafe();',
      'openUnsafe(g);',
    ],
    after: ["import { makeUnsafe, openUnsafe } from 'effect/Latch';", GATE, 'g.open();'],
  },
  {
    name: '[LTG-54] a renamed use that a nested function captures',
    before: [
      LATCH,
      MADE,
      inOp('const later = async () => { await run(g.open); }; await later();', '{ use: run }'),
    ],
    after: [
      LATCH,
      GATE,
      inOp('const later = async () => { g.open(); }; await later();', '{ use: run }'),
    ],
  },
  {
    name: '[LTG-55] a member of isOpen behind a non-null mark',
    before: [LATCH, MADE, 'export const isReady = Latch.isOpen(g)!.toString();'],
    after: [LATCH, GATE, 'export const isReady = (!g.closed)!.toString();'],
  },
];

const REFUSALS: readonly Refusal[] = [
  {
    name: '[LTG-79] the function isLatch',
    code: [LATCH, MADE, 'Latch.isLatch(g);'],
    reason: '`isLatch` has no automatic rewrite',
  },
  {
    name: '[LTG-80] namespace op is not a proven wrapper',
    code: [LATCH, MADE, 'core.op()(async ({ use }) => { await use(g.await); });'],
    reason: needsUse('await'),
  },
  {
    name: '[LTG-81] optional read',
    code: [LATCH, MADE, inOp('await use(g?.open);')],
    reason: needsUse('open'),
  },
  {
    name: '[LTG-82] the first bad use explains the refusal',
    code: [LATCH, MADE, 'start(g); Latch.isLatch(g);'],
    reason: AS_VALUE,
  },
  {
    name: '[LTG-83] a satisfies expression',
    code: [LATCH, MADE, '(g satisfies Door).openUnsafe();'],
    reason: AS_VALUE,
  },
  { name: '[LTG-20] passed on', code: [LATCH, MADE, 'start(g);'], reason: AS_VALUE },
  {
    name: '[LTG-21] a read result of open',
    code: [LATCH, MADE, inOp('const x = await use(g.open);')],
    reason: 'the result of `open` is read',
  },
  {
    name: '[LTG-22] a returned result of release',
    code: [LATCH, MADE, inOp('return await use(g.release);')],
    reason: 'the result of `release` is read',
  },
  {
    name: '[LTG-23] whenOpen',
    code: [LATCH, MADE, inOp('await use(g.whenOpen(job));')],
    reason: '`whenOpen` has no automatic rewrite',
  },
  {
    name: '[LTG-24] await as a value',
    code: [LATCH, MADE, 'const x = g.await;'],
    reason: needsUse('await'),
  },
  {
    name: '[LTG-25] a hidden signal',
    code: [LATCH, MADE, inOp('const signal = 1; await use(g.await);')],
    reason: NOT_SIGNAL,
  },
  {
    name: '[LTG-26] a wait in a function that is no op body',
    code: [LATCH, MADE, 'const wait = async () => { await use(g.await); };'],
    reason: needsUse('await'),
  },
  {
    name: '[LTG-27] an exported const',
    code: [LATCH, 'export const g = Latch.makeUnsafe();'],
    reason: 'it is exported',
  },
  { name: '[LTG-28] exported later', code: [LATCH, MADE, 'export { g };'], reason: AS_VALUE },
  { name: '[LTG-29] a second name', code: [LATCH, MADE, 'const h = g;'], reason: AS_VALUE },
  {
    name: '[LTG-30] a computed member',
    code: [LATCH, MADE, "g['openUnsafe']();"],
    reason: AS_VALUE,
  },
  { name: '[LTG-31] a non-null mark', code: [LATCH, MADE, 'g!.openUnsafe();'], reason: AS_VALUE },
  {
    name: '[LTG-32] typeof in a type',
    code: [LATCH, MADE, 'type Door = typeof g;'],
    reason: AS_VALUE,
  },
  {
    name: '[LTG-33] spread arguments',
    code: [LATCH, 'const g = Latch.makeUnsafe(...args);'],
    reason: 'its arguments are spread',
  },
  {
    name: '[LTG-34] a hidden import of gate',
    code: [
      LATCH,
      SYNC,
      'const make = (gate: number) => { const g = Latch.makeUnsafe(); return gate; };',
    ],
    reason: 'the name `gate` is hidden',
  },
  { name: '[LTG-35] a let', code: [LATCH, 'let g = Latch.makeUnsafe();'], reason: NO_CONST },
  {
    name: '[LTG-36] a typed const',
    code: [LATCH, 'const g: Latch.Latch = Latch.makeUnsafe();'],
    reason: NO_CONST,
  },
  {
    name: '[LTG-37] no name',
    code: [LATCH, 'start(Latch.makeUnsafe());'],
    reason: NO_CONST,
    latch: 'latch',
  },
  {
    name: '[LTG-38] use read from the context',
    code: [LATCH, MADE, inOp('await ctx.use(g.open);', 'ctx')],
    reason: needsUse('open'),
  },
  {
    name: '[LTG-39] the function whenOpen',
    code: [LATCH, MADE, inOp('await use(Latch.whenOpen(g, job));')],
    reason: '`whenOpen` has no automatic rewrite',
  },
  {
    name: '[LTG-41] an imported latch',
    code: [LATCH, "import { door } from './door.ts';", 'Latch.openUnsafe(door);'],
    reason: STRAY,
    latch: 'door',
  },
  {
    name: '[LTG-42] a latch parameter',
    code: [LATCH, 'const enter = (door: Door) => { Latch.openUnsafe(door); };'],
    reason: STRAY,
    latch: 'door',
  },
  {
    name: '[LTG-43] a latch property',
    code: [LATCH, 'class Door { latch = make(); enter() { Latch.openUnsafe(this.latch); } }'],
    reason: STRAY,
    latch: 'this.latch',
  },
  {
    name: '[LTG-44] a followed latch keeps one report',
    code: [LATCH, MADE, 'start(g);', 'Latch.openUnsafe(g);'],
    reason: AS_VALUE,
  },
  {
    name: '[LTG-45] a typed helper with no signal',
    code: [LATCH, MADE, 'const helper = async ({ use }: { use: Use }) => { await use(g.await); };'],
    reason: needsUse('await'),
  },
  {
    name: '[LTG-46] an op body with a typed context',
    code: [LATCH, MADE, inOp('await use(g.await);', '{ use }: Ctx')],
    reason: TYPED,
  },
  {
    name: '[LTG-47] a typed helper that takes a signal',
    code: [LATCH, MADE, 'const wait = async ({ use, signal }: Ctx) => { await use(g.await); };'],
    reason: needsUse('await'),
  },
  {
    name: '[LTG-49] a callback of another function',
    code: [LATCH, MADE, 'const work = helper(async ({ use }) => { await use(g.await); });'],
    reason: needsUse('await'),
  },
  {
    name: '[LTG-53] a read result of openUnsafe',
    code: [LATCH, MADE, 'if (g.openUnsafe()) start();'],
    reason: 'the result of `openUnsafe` is read',
  },
  {
    name: '[LTG-56] a const that hides a renamed use',
    code: [LATCH, MADE, inOp('{ const run = audit; await run(g.close); }', '{ use: run }')],
    reason: needsUse('close'),
  },
  {
    name: '[LTG-57] an inner parameter that hides use',
    code: [
      LATCH,
      MADE,
      inOp('const later = async (use) => { await use(g.open); }; await later(audit);'),
    ],
    reason: needsUse('open'),
  },
  {
    name: '[LTG-58] a helper parameter around release',
    code: [LATCH, MADE, 'const helper = async (use) => { await use(g.release); };'],
    reason: needsUse('release'),
  },
  {
    name: '[LTG-59] a helper parameter around make',
    code: [
      LATCH,
      'const helper = async (use) => { const g = await use(Latch.make()); Latch.openUnsafe(g); };',
    ],
    reason: needsUse('make'),
  },
  {
    name: '[LTG-60] a use that is written again',
    code: [LATCH, MADE, inOp('use = audit; await use(g.open);')],
    reason: needsUse('open'),
  },
  {
    name: '[LTG-61] a rest of the context that is read',
    code: [LATCH, MADE, inOp('await use(g.await); return ctx.signal.aborted;', '{ use, ...ctx }')],
    reason: 'the rest of the context at its wait is read',
  },
  {
    name: '[LTG-62] a helper with a signal of another type',
    code: [
      LATCH,
      MADE,
      'const wait = async ({ use, signal }: { use: Use; signal: string }) => { await use(g.await); };',
    ],
    reason: needsUse('await'),
  },
  {
    name: '[LTG-63] an op body with a typed context and a signal',
    code: [LATCH, MADE, inOp('await use(g.await);', '{ use, signal }: Ctx')],
    reason: TYPED,
  },
  {
    name: '[LTG-64] a member of isOpen that starts a statement',
    code: [LATCH, MADE, 'const count = 1', 'Latch.isOpen(g).valueOf()'],
    reason: 'the result of `isOpen` starts a statement',
  },
  {
    name: '[LTG-65] a type assertion',
    code: [LATCH, 'const g = <Latch.Latch>Latch.makeUnsafe();', 'Latch.openUnsafe(g);'],
    reason: NO_CONST,
  },
  {
    name: '[LTG-66] a maker in a conditional',
    code: [LATCH, 'const g = ready ? Latch.makeUnsafe() : other;', 'Latch.openUnsafe(g);'],
    reason: NO_CONST,
  },
  {
    name: '[LTG-67] a maker that is assigned later',
    code: [LATCH, 'let g;', 'g = Latch.makeUnsafe();', 'Latch.openUnsafe(g);'],
    reason: NO_CONST,
  },
  {
    name: '[LTG-68] a maker that fills a property',
    code: [LATCH, 'class Door { latch; constructor() { this.latch = Latch.makeUnsafe(); } }'],
    reason: NO_CONST,
    latch: 'this.latch',
  },
  {
    name: '[LTG-69] a signal with a default',
    code: [LATCH, MADE, inOp('await use(g.await);', '{ use, signal = other }')],
    reason: NOT_SIGNAL,
  },
];

function withStyle(rows: readonly string[]): readonly string[] {
  return rows.some((row) => row.includes('@better-effect/'))
    ? rows
    : ["import { op } from '@better-effect/core';", ...rows];
}

function expected(rows: readonly string[]): string {
  const result = [...rows];
  if (!result.includes(SYNC) && !result.some((row) => row.includes('gate as build'))) {
    const local = result.some((row) => row.includes(' = gateOp2()')) ? 'gateOp2' : 'gateOp';
    const name = result.some((row) => row.includes(` = ${local}()`)) ? `gate as ${local}` : 'gate';
    const kit = result.some((row) => row.includes('@better-effect/kit/'));
    const source = kit ? '@better-effect/kit/sync' : '@better-effect/sync';
    const last = result.findLastIndex((row) => row.startsWith('import '));
    result.splice(last + 1, 0, `import { ${name} } from '${source}';`);
  }
  return result.join('\n');
}

runRuleCases(
  'migrate-concurrency',
  migrateConcurrencyRule,
  {
    valid: [
      {
        name: '[LTG-84] [regression] a hoisted var hides Latch',
        code: [LATCH, 'function test() { if (ok) { var Latch = own; } Latch.makeUnsafe(); }'].join(
          '\n',
        ),
      },
      {
        name: '[LTG-85] [regression] a block name hides Latch',
        code: [LATCH, '{ const Latch = own; Latch.makeUnsafe(); }'].join('\n'),
      },
      {
        name: '[LTG-86] [regression] a local enum hides Latch',
        code: [LATCH, '{ enum Latch { makeUnsafe } Latch.makeUnsafe(); }'].join('\n'),
      },
      {
        name: '[LTG-87] [regression] source text in a string and a comment',
        code: [LATCH, 'const text = "Latch.makeUnsafe(\'\')"; // Latch.makeUnsafe()'].join('\n'),
      },
      {
        name: '[LTG-01] [regression] a Latch of another module',
        code: ["import { Latch } from './door.ts';", MADE].join('\n'),
      },
      {
        name: '[LTG-02] [regression] a parameter hides the import',
        code: [
          LATCH,
          'const make = (Latch: Door) => { const g = Latch.makeUnsafe(); return g; };',
        ].join('\n'),
      },
    ],
    invalid: [
      {
        name: '[LTG-122] root kit selects the sync subpath',
        code: ["import { op } from '@better-effect/kit';", LATCH, MADE].join('\n'),
        errors: [report('autoGate')],
        output: [
          "import { op } from '@better-effect/kit';",
          LATCH,
          "import { gate } from '@better-effect/kit/sync';",
          GATE,
        ].join('\n'),
      },
      {
        name: '[LTG-123] append to a named sync declaration without losing comments',
        code: [
          LATCH,
          "import { channel, /* keep */ topic } from '@better-effect/sync';",
          MADE,
        ].join('\n'),
        errors: [report('autoGate')],
        output: [
          LATCH,
          "import { channel, /* keep */ topic, gate } from '@better-effect/sync';",
          GATE,
        ].join('\n'),
      },
      {
        name: '[LTG-128] a similar package name does not select kit',
        code: [LATCH, "import { item } from '@better-effect/kitten';", MADE].join('\n'),
        errors: [report('pendingGateImport')],
        output: null,
      },
      {
        name: '[LTG-129] type-only kit declarations select style without taking values',
        code: [LATCH, "import type { Gate } from '@better-effect/kit/sync';", MADE].join('\n'),
        errors: [report('autoGate')],
        output: [
          LATCH,
          "import type { Gate } from '@better-effect/kit/sync';",
          "import { gate } from '@better-effect/kit/sync';",
          GATE,
        ].join('\n'),
      },
      {
        name: '[LTG-130] a namespace cannot take a named specifier',
        code: [LATCH, "import * as Sync from '@better-effect/kit/sync';", MADE].join('\n'),
        errors: [report('autoGate')],
        output: [
          LATCH,
          "import * as Sync from '@better-effect/kit/sync';",
          "import { gate } from '@better-effect/kit/sync';",
          GATE,
        ].join('\n'),
      },
      {
        name: '[LTG-131] a fresh alias joins a named kit import',
        code: [LATCH, "import { channel } from '@better-effect/kit/sync';", MADE, 'gate();'].join(
          '\n',
        ),
        errors: [report('autoGate')],
        output: [
          LATCH,
          "import { channel, gate as gateOp } from '@better-effect/kit/sync';",
          'const g = gateOp();',
          'gate();',
        ].join('\n'),
      },
      {
        name: '[LTG-132] a file with no import style waits for the import pass',
        code: [LATCH, MADE].join('\n'),
        errors: [report('pendingGateImport')],
        output: null,
      },
      {
        name: '[LTG-40] a wait in an Effect generator is pending',
        code: [
          "import { Effect, Latch } from 'effect';",
          MADE,
          'const program = Effect.gen(function* () { yield* g.await; });',
        ].join('\n'),
        errors: [report('pendingInner')],
        output: null,
      },
      ...REWRITES.map(({ name, before, after }) => ({
        name,
        code: withStyle(before).join('\n'),
        errors: [report('autoGate')],
        output: expected(withStyle(after)),
      })),
      ...REFUSALS.map(({ name, code, reason, latch }) => ({
        name,
        code: withStyle(code).join('\n'),
        errors: [report('manualGate', { name: latch ?? 'g', reason })],
        output: null,
      })),
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

const KIT_IMPORTED = [LATCH, "import { gate } from '@better-effect/kit/sync';", MADE].join('\n');
const ALIAS_IMPORTED = [
  LATCH,
  "import { gate as gateOp2 } from '@better-effect/sync';",
  MADE,
  'const h = Latch.makeUnsafe();',
  'gate(); gateOp();',
].join('\n');

runRuleCases(
  'migrate-imports',
  migrateImportsRule,
  {
    valid: [
      {
        name: '[LTG-133] an escaped latch gets no import',
        code: [LATCH, MADE, 'start(g);'].join('\n'),
      },
      {
        name: '[LTG-134] free gate calls beside an imported latch get no import',
        code: [
          LATCH,
          "import { door } from './door.ts';",
          'Latch.openUnsafe(door);',
          'gate(); gateOp();',
        ].join('\n'),
      },
      {
        name: '[LTG-139] [regression] free gate calls with no imports get no diagnostic',
        code: 'gate(); gateOp();',
      },
      {
        name: '[LTG-5886-1] [regression] a file with the kit import gets no second import',
        code: KIT_IMPORTED,
        options: [{ importStyle: 'kit' }],
      },
      {
        name: '[LTG-5886-2] [regression] a file with the package alias gets no second import',
        code: ALIAS_IMPORTED,
      },
    ],
    invalid: [
      {
        name: '[LTG-135] the explicit kit style adds one kit import',
        code: [LATCH, MADE].join('\n'),
        options: [{ importStyle: 'kit' }],
        errors: [report('autoAddImport')],
        output: KIT_IMPORTED,
      },
      {
        name: '[LTG-136] two makers and two free names add one package alias',
        code: [LATCH, MADE, 'const h = Latch.makeUnsafe();', 'gate(); gateOp();'].join('\n'),
        errors: [report('autoAddImport')],
        output: ALIAS_IMPORTED,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
