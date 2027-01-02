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
  readonly binding?: string;
}

interface Acquired {
  readonly work?: string;
  readonly options?: string;
  readonly guarded?: string;
  readonly permit?: string;
  readonly use?: string;
}

const CORE = "import { op } from '@better-effect/core';";
const SEM = "import { Semaphore } from 'effect';";
const EFFECT = "import { Effect } from 'effect';";
const BOTH = "import { Effect, Semaphore } from 'effect';";
const SYNC = "import { semaphore } from '@better-effect/sync';";
const MADE = 'const sem = Semaphore.makeUnsafe(2);';
const NEW = 'const sem = semaphore(2);';
const OUTSIDE = 'it is used outside a supported guard';
const COUNT = 'a permit count is not a positive whole number literal';
const ABOVE = 'a guard asks for more permits than the capacity';
const MIXED = 'different permit counts can change waiter order';
const WORK = 'the guarded work is not one plain name';
const REASSIGNED = 'the guarded work is a variable that is assigned again';
const NO_CONST = 'no plain `const` holds it';
const STRAY = 'the call that makes it cannot be followed';
const NOT_SIGNAL = '`signal` is not the signal of the op at its wait';
const HIDES_SIGNAL = 'the constructor could hide the signal';
const NEEDS_USE = 'the maker needs the awaited use of an op body';

const inOp = (body: string, context = '{ use }', name = 'work'): string =>
  `const ${name} = op()(async (${context}) => { ${body} });`;

const signalled = (body: string, context = '{ use, signal }', name = 'work'): string =>
  inOp(body, context, name);

const inGenerator = (body: string): string =>
  `export const task = Effect.gen(function* () { ${body} });`;

const block = ({
  work = 'job',
  options = 'signal',
  guarded = 'guarded',
  permit = 'permit',
  use = 'use',
}: Acquired = {}): string =>
  `(async () => { const ${guarded} = ${work}; using ${permit} = await sem.acquire({ ${options} }); return await ${use}(${guarded}); })()`;

const held = (acquired: Acquired = {}): string => `await ${block(acquired)}`;

const two = held({ options: 'permits: 2, signal' });

const oneGuard = inOp('await use(sem.withPermit(job));');
const oneHeld = signalled(`${held()};`);

const REWRITES: readonly Rewrite[] = [
  {
    name: '[MSEM-15] a maker and an instance guard hold a permit in a block',
    before: [CORE, SEM, MADE, oneGuard],
    after: [CORE, SEM, SYNC, NEW, oneHeld],
  },
  {
    name: '[MSEM-16] a curried instance guard asks for its weight',
    before: [CORE, SEM, MADE, inOp('await use(sem.withPermits(2)(job));')],
    after: [CORE, SEM, SYNC, NEW, signalled(`${two};`)],
  },
  {
    name: '[MSEM-17] a module guard with one permit',
    before: [CORE, SEM, MADE, inOp('await use(Semaphore.withPermit(sem, job));')],
    after: [CORE, SEM, SYNC, NEW, oneHeld],
  },
  {
    name: '[MSEM-18] a curried module guard with a weight',
    before: [CORE, SEM, MADE, inOp('await use(Semaphore.withPermits(sem, 2)(job));')],
    after: [CORE, SEM, SYNC, NEW, signalled(`${two};`)],
  },
  {
    name: '[MSEM-19] a module guard with the work as the third argument',
    before: [CORE, SEM, MADE, inOp('await use(Semaphore.withPermits(sem, 2, job));')],
    after: [CORE, SEM, SYNC, NEW, signalled(`${two};`)],
  },
  {
    name: '[MSEM-20] parentheses and literal computed members',
    before: [
      CORE,
      SEM,
      "const sem = (Semaphore)['makeUnsafe'](2);",
      inOp("await use((sem)['withPermit']((job)));"),
    ],
    after: [CORE, SEM, SYNC, NEW, oneHeld],
  },
  {
    name: '[MSEM-21] each of two statements gets its own block',
    before: [
      CORE,
      SEM,
      MADE,
      inOp('await use(sem.withPermit(first)); await use(sem.withPermit(second));'),
    ],
    after: [
      CORE,
      SEM,
      SYNC,
      NEW,
      signalled(`${held({ work: 'first' })}; ${held({ work: 'second' })};`),
    ],
  },
  {
    name: '[MSEM-22] two sites in one expression are rewritten apart',
    before: [
      CORE,
      SEM,
      MADE,
      inOp('return [await use(sem.withPermit(first)), await use(sem.withPermit(second))];'),
    ],
    after: [
      CORE,
      SEM,
      SYNC,
      NEW,
      signalled(`return [${held({ work: 'first' })}, ${held({ work: 'second' })}];`),
    ],
  },
  {
    name: '[MSEM-23] a renamed module import',
    before: [
      CORE,
      "import { Semaphore as Limit } from 'effect';",
      'const sem = Limit.makeUnsafe(2);',
      oneGuard,
    ],
    after: [CORE, "import { Semaphore as Limit } from 'effect';", SYNC, NEW, oneHeld],
  },
  {
    name: '[MSEM-24] a namespace of the root',
    before: [
      CORE,
      "import * as Fx from 'effect';",
      'const sem = Fx.Semaphore.makeUnsafe(2);',
      oneGuard,
    ],
    after: [CORE, "import * as Fx from 'effect';", SYNC, NEW, oneHeld],
  },
  {
    name: '[MSEM-25] a namespace of the subpath',
    before: [
      CORE,
      "import * as Limits from 'effect/Semaphore';",
      'const sem = Limits.makeUnsafe(2);',
      inOp('await use(Limits.withPermit(sem, job));'),
    ],
    after: [CORE, "import * as Limits from 'effect/Semaphore';", SYNC, NEW, oneHeld],
  },
  {
    name: '[MSEM-26] same spellings in other scopes are no use of the handle',
    before: [
      CORE,
      SEM,
      MADE,
      'const other = (sem: Own) => sem.resize(3);',
      'const own = (Semaphore: Own) => Semaphore.makeUnsafe(1);',
      oneGuard,
    ],
    after: [
      CORE,
      SEM,
      SYNC,
      NEW,
      'const other = (sem: Own) => sem.resize(3);',
      'const own = (Semaphore: Own) => Semaphore.makeUnsafe(1);',
      oneHeld,
    ],
  },
  {
    name: '[MSEM-27] a renamed signal of the context is used again',
    before: [CORE, SEM, MADE, inOp('await use(sem.withPermit(job));', '{ use, signal: stop }')],
    after: [
      CORE,
      SEM,
      SYNC,
      NEW,
      signalled(`${held({ options: 'signal: stop' })};`, '{ use, signal: stop }'),
    ],
  },
  {
    name: '[MSEM-28] a captured signal of the file keeps its binding',
    before: [
      CORE,
      SEM,
      MADE,
      inOp('await use(sem.withPermit(job)); return () => signal.toUpperCase();'),
    ],
    after: [
      CORE,
      SEM,
      SYNC,
      NEW,
      signalled(
        `${held({ options: 'signal: gateSignal' })}; return () => signal.toUpperCase();`,
        '{ use, signal: gateSignal }',
      ),
    ],
  },
  {
    name: '[MSEM-29] an effectful maker behind the awaited use of an op',
    before: [
      CORE,
      SEM,
      inOp('const sem = await use(Semaphore.make(2)); await use(sem.withPermit(job));'),
    ],
    after: [CORE, SEM, SYNC, signalled(`${NEW} ${held()};`)],
  },
  {
    name: '[MSEM-30] the legacy maker of the Effect module',
    before: [
      CORE,
      EFFECT,
      inOp('const sem = await use(Effect.makeSemaphore(2)); await use(sem.withPermit(job));'),
    ],
    after: [CORE, EFFECT, SYNC, signalled(`${NEW} ${held()};`)],
  },
  {
    name: '[MSEM-45] a weight equal to the capacity at every site',
    before: [
      CORE,
      SEM,
      MADE,
      inOp(
        'await use(sem.withPermits(2)(first)); await use(Semaphore.withPermits(sem, 2, second));',
      ),
    ],
    after: [
      CORE,
      SEM,
      SYNC,
      NEW,
      signalled(
        `${held({ work: 'first', options: 'permits: 2, signal' })}; ${held({ work: 'second', options: 'permits: 2, signal' })};`,
      ),
    ],
  },
  {
    name: '[MSEM-46] the largest safe capacity',
    before: [CORE, SEM, 'const sem = Semaphore.makeUnsafe(9007199254740991);', oneGuard],
    after: [CORE, SEM, SYNC, 'const sem = semaphore(9007199254740991);', oneHeld],
  },
  {
    name: '[MSEM-68] CRLF lines and a comment before a statement stay',
    before: [`${CORE}\r\n${SEM}\r\n${MADE}\r\n// wait here\r\n${oneGuard}`],
    after: [`${CORE}\r\n${SEM}\r\n${SYNC}\r\n${NEW}\r\n// wait here\r\n${oneHeld}`],
  },
  {
    name: '[MSEM-69] a renamed import of the sync constructor is used again',
    before: [
      CORE,
      SEM,
      "import { semaphore as limit } from '@better-effect/sync';",
      MADE,
      oneGuard,
    ],
    after: [
      CORE,
      SEM,
      "import { semaphore as limit } from '@better-effect/sync';",
      'const sem = limit(2);',
      oneHeld,
    ],
  },
  {
    name: '[MSEM-81] a quoted member and a string that reads like a use',
    before: [
      CORE,
      SEM,
      MADE,
      "const text = 'sem.resize(2)';",
      inOp("await use(sem['withPermit'](job));"),
    ],
    after: [CORE, SEM, SYNC, NEW, "const text = 'sem.resize(2)';", oneHeld],
  },
  {
    name: '[MSEM-97] taken names for the locals and the constructor',
    before: [
      CORE,
      SEM,
      'const semaphore = 1; const guarded = 2; const permit = 3;',
      MADE,
      oneGuard,
    ],
    after: [
      CORE,
      SEM,
      "import { semaphore as semaphoreOp } from '@better-effect/sync';",
      'const semaphore = 1; const guarded = 2; const permit = 3;',
      'const sem = semaphoreOp(2);',
      signalled(`${held({ guarded: 'guardedOp', permit: 'permitOp' })};`),
    ],
  },
  {
    name: '[MSEM-98] statements with no semicolon stay apart',
    before: [CORE, SEM, MADE, inOp('const a = 1\nawait use(sem.withPermit(job))\nnext()')],
    after: [CORE, SEM, SYNC, NEW, signalled(`const a = 1\n${held()}\nnext()`)],
  },
  {
    name: '[MSEM-102] the result of a guarded call keeps its holder',
    before: [CORE, SEM, MADE, inOp('const value = await use(sem.withPermit(job));')],
    after: [CORE, SEM, SYNC, NEW, signalled(`const value = ${held()};`)],
  },
  {
    name: '[MSEM-103] a returned guarded call stays a return',
    before: [CORE, SEM, MADE, inOp('return await use(sem.withPermit(job));')],
    after: [CORE, SEM, SYNC, NEW, signalled(`return ${held()};`)],
  },
  {
    name: '[MSEM-105] a parameter that is never written is accepted as work',
    before: [
      CORE,
      SEM,
      MADE,
      `function build(work) { ${inOp('await use(sem.withPermit(work));', '{ use }', 'task')} }`,
    ],
    after: [
      CORE,
      SEM,
      SYNC,
      NEW,
      `function build(work) { ${signalled(`${held({ work: 'work' })};`, '{ use, signal }', 'task')} }`,
    ],
  },
  {
    name: '[MSEM-106] a parameter default is part of its declaration',
    before: [
      CORE,
      SEM,
      MADE,
      `function build(work = job) { ${inOp('await use(sem.withPermit(work));', '{ use }', 'task')} }`,
    ],
    after: [
      CORE,
      SEM,
      SYNC,
      NEW,
      `function build(work = job) { ${signalled(`${held({ work: 'work' })};`, '{ use, signal }', 'task')} }`,
    ],
  },
  {
    name: '[MSEM-118] named imports of the subpath',
    before: [
      CORE,
      "import { makeUnsafe as create, withPermit } from 'effect/Semaphore';",
      'const sem = create(2);',
      inOp('await use(withPermit(sem, job));'),
    ],
    after: [
      CORE,
      "import { makeUnsafe as create, withPermit } from 'effect/Semaphore';",
      SYNC,
      NEW,
      oneHeld,
    ],
  },
  {
    name: '[MSEM-119] a let that is never written again is accepted as work',
    before: [CORE, SEM, MADE, inOp('let next = job; await use(sem.withPermit(next));')],
    after: [CORE, SEM, SYNC, NEW, signalled(`let next = job; ${held({ work: 'next' })};`)],
  },
  {
    name: '[MSEM-120] a type-only sync import gets a separate value import',
    before: [CORE, SEM, "import type { semaphore } from '@better-effect/sync';", MADE, oneGuard],
    after: [
      CORE,
      SEM,
      "import type { semaphore } from '@better-effect/sync';",
      "import { semaphore as semaphoreOp } from '@better-effect/sync';",
      'const sem = semaphoreOp(2);',
      oneHeld,
    ],
  },
  {
    name: '[MSEM-125] the block calls the renamed use of the op',
    before: [CORE, SEM, MADE, inOp('await run(sem.withPermit(job));', '{ use: run }')],
    after: [CORE, SEM, SYNC, NEW, signalled(`${held({ use: 'run' })};`, '{ use: run, signal }')],
  },
  {
    name: '[MSEM-126] the block calls the renamed use of a nested op',
    before: [
      CORE,
      SEM,
      MADE,
      inOp('await use(op()(async ({ use: use2 }) => { await use2(sem.withPermit(job)); }));'),
    ],
    after: [
      CORE,
      SEM,
      SYNC,
      NEW,
      inOp(`await use(op()(async ({ use: use2, signal }) => { ${held({ use: 'use2' })}; }));`),
    ],
  },
  {
    name: '[MSEM-127] a line comment after return await stays behind the await',
    before: [CORE, SEM, MADE, inOp('return await // why\nuse(sem.withPermit(job));')],
    after: [CORE, SEM, SYNC, NEW, signalled(`return await // why\n${block()};`)],
  },
  {
    name: '[MSEM-128] a block comment of two lines after return await stays behind the await',
    before: [CORE, SEM, MADE, inOp('return await /* why\nnot */ use(sem.withPermit(job));')],
    after: [CORE, SEM, SYNC, NEW, signalled(`return await /* why\nnot */ ${block()};`)],
  },
  {
    name: '[MSEM-129] a line comment after throw await stays behind the await',
    before: [CORE, SEM, MADE, inOp('throw await // why\nuse(sem.withPermit(job));')],
    after: [CORE, SEM, SYNC, NEW, signalled(`throw await // why\n${block()};`)],
  },
  {
    name: '[MSEM-130] a guarded result is an argument of a call',
    before: [CORE, SEM, MADE, inOp('send(await use(sem.withPermit(job)));')],
    after: [CORE, SEM, SYNC, NEW, signalled(`send(${held()});`)],
  },
  {
    name: '[MSEM-131] a guarded result is read as an object',
    before: [CORE, SEM, MADE, inOp('return (await use(sem.withPermit(job))).id;')],
    after: [CORE, SEM, SYNC, NEW, signalled(`return (${held()}).id;`)],
  },
  {
    name: '[MSEM-132] a guarded result is called',
    before: [CORE, SEM, MADE, inOp('return (await use(sem.withPermit(job)))();')],
    after: [CORE, SEM, SYNC, NEW, signalled(`return (${held()})();`)],
  },
];

const guarding = (expression: string, reason: string, name: string): Refusal => ({
  name,
  code: [CORE, SEM, MADE, inOp(`await use(${expression});`)],
  reason,
});

const escaping = (row: string, name: string): Refusal => ({
  name,
  code: [CORE, SEM, MADE, row],
  reason: OUTSIDE,
});

const making = (args: string, name: string): Refusal => ({
  name,
  code: [CORE, SEM, `const sem = Semaphore.makeUnsafe(${args});`, oneGuard],
  reason: COUNT,
});

const REFUSALS: readonly Refusal[] = [
  escaping('start(sem);', '[MSEM-31] a handle that is passed on'),
  escaping('void sem;', '[MSEM-32] a handle that is only read'),
  escaping('new sem.withPermit(job);', '[MSEM-33] a constructed guard'),
  escaping(inOp('await use(sem[pick()](job));'), '[MSEM-34] a member with a computed key'),
  escaping('export { sem };', '[MSEM-35] a handle in an export list'),
  {
    name: '[MSEM-36] an exported const',
    code: [CORE, SEM, 'export const sem = Semaphore.makeUnsafe(2);'],
    reason: 'it is exported',
  },
  escaping('const box = { sem };', '[MSEM-37] a handle stored in an object'),
  guarding('sem?.withPermit(job)', OUTSIDE, '[MSEM-38] an optional receiver'),
  guarding('sem.withPermit?.(job)', OUTSIDE, '[MSEM-39] an optional call of the guard'),
  guarding('sem!.withPermit(job)', OUTSIDE, '[MSEM-40] a non-null receiver'),
  guarding('(sem satisfies Door).withPermit(job)', OUTSIDE, '[MSEM-41] a satisfies receiver'),
  guarding('(sem as Door).withPermit(job)', OUTSIDE, '[MSEM-42] an asserted receiver'),
  {
    name: '[MSEM-43] one manual take vetoes the guard beside it',
    code: [CORE, SEM, MADE, oneGuard, inOp('await use(Semaphore.take(sem, 1));', '{ use }', 'b')],
    reason: OUTSIDE,
  },
  {
    name: '[MSEM-47] a weight one above the capacity',
    code: [CORE, SEM, MADE, inOp('await use(sem.withPermits(3)(job));')],
    reason: ABOVE,
  },
  guarding('sem.withPermitsIfAvailable(1)(job)', OUTSIDE, '[MSEM-48] a conditional acquisition'),
  {
    name: '[MSEM-49] a let holds the handle',
    code: [CORE, SEM, 'let sem = Semaphore.makeUnsafe(2);', oneGuard],
    reason: NO_CONST,
  },
  {
    name: '[MSEM-50] a typed const holds the handle',
    code: [CORE, SEM, 'const sem: Semaphore.Semaphore = Semaphore.makeUnsafe(2);', oneGuard],
    reason: NO_CONST,
  },
  {
    name: '[MSEM-51] a maker in a conditional',
    code: [CORE, SEM, 'const sem = ready ? Semaphore.makeUnsafe(2) : other;', oneGuard],
    reason: NO_CONST,
  },
  {
    name: '[MSEM-52] a const that hides a renamed use',
    code: [
      CORE,
      SEM,
      MADE,
      inOp('{ const run = audit; await run(sem.withPermit(job)); }', '{ use: run }'),
    ],
    reason: OUTSIDE,
  },
  {
    name: '[MSEM-53] a local named signal in the op body',
    code: [CORE, SEM, MADE, inOp('const signal = 1; await use(sem.withPermit(job));')],
    reason: NOT_SIGNAL,
  },
  making('', '[MSEM-54] an absent count'),
  making('0', '[MSEM-55] a count of zero'),
  making('-1', '[MSEM-56] a negative count'),
  making('1.5', '[MSEM-57] a fraction'),
  making('Infinity', '[MSEM-58] an infinite count'),
  making('9007199254740992', '[MSEM-59] a count above the safe maximum'),
  making("''", '[MSEM-60] an empty string as the count'),
  making('[]', '[MSEM-61] an array as the count'),
  making('{}', '[MSEM-62] an object as the count'),
  making('size', '[MSEM-63] a variable as the count'),
  making('...args', '[MSEM-64] a spread count'),
  making('2, 3', '[MSEM-65] an extra argument of the maker'),
  guarding('sem.withPermits(0)(job)', COUNT, '[MSEM-67] a weight of zero'),
  guarding('sem.withPermit(job, other)', WORK, '[MSEM-70] two work arguments'),
  guarding('sem.withPermit(...jobs)', WORK, '[MSEM-71] spread work'),
  guarding('sem.withPermit(job())', WORK, '[MSEM-72] work that is a call'),
  guarding('sem.withPermit(jobs.first)', WORK, '[MSEM-73] work that is a member'),
  escaping(inOp('sem.withPermit(job);'), '[MSEM-74] a guard that is never awaited'),
  escaping(inOp('return use(sem.withPermit(job));'), '[MSEM-75] a use that is not awaited'),
  {
    name: '[MSEM-76] two different weights',
    code: [
      CORE,
      SEM,
      MADE,
      inOp('await use(sem.withPermit(first)); await use(sem.withPermits(2)(second));'),
    ],
    reason: MIXED,
  },
  {
    name: '[MSEM-79] a module guard on a parameter with no maker',
    code: [CORE, SEM, 'const enter = (door: Door) => Semaphore.withPermits(door, 2, job);'],
    reason: STRAY,
    binding: 'door',
  },
  {
    name: '[MSEM-80] a guard through a second name of the module',
    code: [CORE, SEM, 'const Limits = Semaphore;', MADE, 'Limits.withPermit(sem, job);'],
    reason: OUTSIDE,
  },
  guarding('sem.withPermit(job!)', WORK, '[MSEM-85] non-null work'),
  guarding('sem.withPermit(job as Job)', WORK, '[MSEM-86] asserted work'),
  {
    name: '[MSEM-87] a rest of the context that is read',
    code: [
      CORE,
      SEM,
      MADE,
      inOp('await use(sem.withPermit(job)); return ctx.ready;', '{ use, ...ctx }'),
    ],
    reason: 'the rest of the context at its wait is read',
  },
  {
    name: '[MSEM-88] a parameter hides the sync constructor',
    code: [
      CORE,
      SEM,
      SYNC,
      'const make = (semaphore: number) => { const sem = Semaphore.makeUnsafe(1); return semaphore; };',
    ],
    reason: 'the name `semaphore` is hidden',
  },
  guarding('sem.resize(3)', OUTSIDE, '[MSEM-89] a resize'),
  {
    name: '[MSEM-90] a comment that reads like a guard beside a resize',
    code: [CORE, SEM, MADE, inOp('\n// sem.withPermit(job)\nawait use(sem.resize(2));')],
    reason: OUTSIDE,
  },
  guarding('sem.withPermit(sem.withPermit(job))', OUTSIDE, '[MSEM-91] a nested guard'),
  guarding('sem.withPermit()', WORK, '[MSEM-92] a guard with no work'),
  guarding('sem.withPermits(2!)(job)', COUNT, '[MSEM-93] a non-null weight'),
  guarding('Semaphore.withPermit(sem!, job)', OUTSIDE, '[MSEM-94] a non-null argument'),
  guarding('Semaphore.withPermit?.(sem, job)', OUTSIDE, '[MSEM-95] an optional module call'),
  guarding('sem.withPermit((job satisfies Job))', WORK, '[MSEM-96] satisfies work'),
  escaping(
    inOp('await use(sem.withPermit(job))\n(next)()'),
    '[MSEM-99] a next line that continues as a call',
  ),
  escaping(
    inOp('await use(sem.withPermit(job))\n[0]'),
    '[MSEM-100] a next line that continues as an index',
  ),
  escaping(
    inOp('await use(sem.withPermit(job))\n`next`'),
    '[MSEM-101] a next line that continues as a template',
  ),
  {
    name: '[MSEM-104] work that is assigned after its guard',
    code: [CORE, SEM, MADE, inOp('let next = job; await use(sem.withPermit(next)); next = other;')],
    reason: REASSIGNED,
  },
  {
    name: '[MSEM-107] a parameter that is written before its guard',
    code: [
      CORE,
      SEM,
      MADE,
      `function build(work) { work = job; ${inOp('await use(sem.withPermit(work));', '{ use }', 'task')} }`,
    ],
    reason: REASSIGNED,
  },
  {
    name: '[MSEM-108] a constructor imported as signal',
    code: [CORE, SEM, "import { semaphore as signal } from '@better-effect/sync';", MADE, oneGuard],
    reason: HIDES_SIGNAL,
  },
  {
    name: '[MSEM-109] a local named signal in a generator with a guard',
    code: [BOTH, MADE, inGenerator('const signal = 1; yield* sem.withPermit(job); return signal;')],
    reason: NOT_SIGNAL,
  },
  {
    name: '[MSEM-110] a signal in a nested block of a generator',
    code: [BOTH, MADE, inGenerator('if (x) { const signal = 1; yield* sem.withPermit(job); }')],
    reason: NOT_SIGNAL,
  },
  {
    name: '[MSEM-113] a guard in a pipe',
    code: [CORE, SEM, MADE, 'job.pipe(sem.withPermits(2));'],
    reason: OUTSIDE,
  },
  {
    name: '[MSEM-114] a guard on a second name reports the maker once',
    code: [CORE, SEM, MADE, 'const copy = sem; Semaphore.withPermit(copy, job);'],
    reason: OUTSIDE,
  },
  {
    name: '[MSEM-115] work declared with var',
    code: [CORE, SEM, MADE, inOp('var next = job; await use(sem.withPermit(next));')],
    reason: REASSIGNED,
  },
  guarding('sem.withPermitsTraced(1)(job)', OUTSIDE, '[MSEM-121] a traced acquisition'),
  escaping('sem.available;', '[MSEM-122] a read of the free permits'),
  escaping('typeof sem;', '[MSEM-123] a typeof of the handle'),
  escaping('sem = other;', '[MSEM-124] an assignment to the handle'),
];

const manual = (name: string, reason: string) => report('manualSemaphore', { name, reason });

runRuleCases(
  'migrate-concurrency',
  migrateConcurrencyRule,
  {
    valid: [
      {
        name: '[MSEM-01] [regression] a parameter hides the import',
        code: [SEM, 'const make = (Semaphore: Own) => Semaphore.makeUnsafe(1);'].join('\n'),
      },
      {
        name: '[MSEM-02] [regression] a block name hides the import',
        code: [SEM, '{ const Semaphore = own; Semaphore.makeUnsafe(1); }'].join('\n'),
      },
      {
        name: '[MSEM-03] [regression] a hoisted var hides the import',
        code: [
          SEM,
          'function f() { if (ok) { var Semaphore = own; } Semaphore.makeUnsafe(1); }',
        ].join('\n'),
      },
      {
        name: '[MSEM-04] [regression] a local enum hides the import',
        code: [SEM, '{ enum Semaphore { makeUnsafe } Semaphore.makeUnsafe(1); }'].join('\n'),
      },
      {
        name: '[MSEM-05] [regression] a namespace declaration hides the import',
        code: [
          SEM,
          'namespace Own { export namespace Semaphore { export const makeUnsafe = own; } Semaphore.makeUnsafe(1); }',
        ].join('\n'),
      },
      {
        name: '[MSEM-06] [regression] source text in a string and a comment',
        code: [SEM, "const text = 'Semaphore.makeUnsafe(1)'; // Semaphore.makeUnsafe(1)"].join(
          '\n',
        ),
      },
      {
        name: '[MSEM-07] [regression] a type reference',
        code: [SEM, 'type Door = Semaphore.Semaphore;'].join('\n'),
      },
      {
        name: '[MSEM-08] [regression] an exported union with a type query',
        code: [SEM, 'export type Door = typeof Semaphore | string;'].join('\n'),
      },
      {
        name: '[MSEM-09] [regression] an empty key',
        code: [SEM, "export const none = Semaphore[''];"].join('\n'),
      },
      {
        name: '[MSEM-10] [regression] an own object with a method of the same name',
        code: [CORE, SEM, 'const own = { withPermit: (run) => run };', 'own.withPermit(job);'].join(
          '\n',
        ),
      },
      {
        name: '[MSEM-11] [regression] a migrated file stays as it is',
        code: [CORE, SYNC, NEW, oneHeld].join('\n'),
      },
      {
        name: '[MSEM-12] [regression] a Semaphore of another module',
        code: ["import { Semaphore } from './own.ts';", MADE].join('\n'),
      },
      {
        name: '[MSEM-13] [regression] a type-only import',
        code: [
          "import type { Semaphore } from 'effect';",
          'export interface Door extends Semaphore.Semaphore {}',
        ].join('\n'),
      },
      {
        name: '[MSEM-14] [regression] the partitioned and transactional semaphores',
        code: [
          "import { PartitionedSemaphore, TxSemaphore } from 'effect';",
          'const sem = PartitionedSemaphore.makeUnsafe({ permits: 2 });',
          'const tx = TxSemaphore.make(2);',
        ].join('\n'),
      },
      {
        name: '[MSEM-77] [regression] free sync names with no import',
        code: 'semaphore(2); semaphoreOp();',
      },
    ],
    invalid: [
      {
        name: '[MSEM-44] an independent maker converts beside a refused one',
        code: [
          CORE,
          SEM,
          MADE,
          'const other = Semaphore.makeUnsafe(1);',
          'start(other);',
          oneGuard,
        ].join('\n'),
        errors: [report('autoSemaphore'), manual('other', OUTSIDE)],
        output: [
          CORE,
          SEM,
          SYNC,
          NEW,
          'const other = Semaphore.makeUnsafe(1);',
          'start(other);',
          oneHeld,
        ].join('\n'),
        followUp: true,
      },
      {
        name: '[MSEM-66] a file with no import style waits for the import pass',
        code: [SEM, MADE].join('\n'),
        errors: [report('pendingSemaphoreImport')],
        output: null,
      },
      {
        name: '[MSEM-78] a module guard on an imported handle is reported',
        code: [
          CORE,
          SEM,
          "import { door } from './door.ts';",
          'Semaphore.withPermit(door, job);',
        ].join('\n'),
        errors: [manual('door', STRAY)],
        output: null,
      },
      {
        name: '[MSEM-111] a generator parameter named signal does not refuse',
        code: [BOTH, MADE, 'Effect.fn(function* (signal) { yield* sem.withPermit(job); });'].join(
          '\n',
        ),
        errors: [report('pendingInner')],
        output: null,
      },
      {
        name: '[MSEM-112] an effectful maker run at module level',
        code: [BOTH, 'const sem = Effect.runSync(Semaphore.make(1));'].join('\n'),
        errors: [manual('semaphore', NEEDS_USE)],
        output: null,
      },
      {
        name: '[MSEM-82] an asserted capacity',
        code: [CORE, SEM, 'const sem = Semaphore.makeUnsafe(2 as number);'].join('\n'),
        errors: [manual('sem', COUNT)],
        output: null,
      },
      {
        name: '[MSEM-83] a non-null capacity',
        code: [CORE, SEM, 'const sem = Semaphore.makeUnsafe(2!);'].join('\n'),
        errors: [manual('sem', COUNT)],
        output: null,
      },
      {
        name: '[MSEM-84] a satisfies capacity',
        code: [CORE, SEM, 'const sem = Semaphore.makeUnsafe(2 satisfies number);'].join('\n'),
        errors: [manual('sem', COUNT)],
        output: null,
      },
      ...REWRITES.map(({ name, before, after }) => ({
        name,
        code: before.join('\n'),
        errors: [report('autoSemaphore')],
        output: after.join('\n'),
      })),
      ...REFUSALS.map(({ name, code, reason, binding }) => ({
        name,
        code: code.join('\n'),
        errors: [manual(binding ?? 'sem', reason)],
        output: null,
      })),
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'migrate-imports',
  migrateImportsRule,
  {
    valid: [
      {
        name: '[MSEM-117] an escaped semaphore gets no import report',
        code: [SEM, MADE, 'start(sem);'].join('\n'),
      },
    ],
    invalid: [
      {
        name: '[MSEM-116] the package style adds one sync import for a maker',
        code: [SEM, MADE].join('\n'),
        options: [{ importStyle: 'packages' }],
        errors: [report('autoAddImport')],
        output: [SEM, SYNC, MADE].join('\n'),
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
