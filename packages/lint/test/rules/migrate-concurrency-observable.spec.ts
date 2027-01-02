import { migrateConcurrencyRule } from '../../src/rules/migrate-concurrency.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';

const OP = "import { op } from '@better-effect/core';";
const REF = "import { Effect, Stream, SubscriptionRef } from 'effect';";
const TOPIC = "import { topic } from '@better-effect/sync';";
const MARKER =
  '/** @deprecated kept for Effect behaviour; remove when no longer needed (compat: unbounded-capacity) */';
const MAKE = 'const c = Effect.runSync(SubscriptionRef.make(0));';
const MAKE_JOB = 'const c = Effect.runSync(SubscriptionRef.make<Job | null>(null));';
const AS_VALUE = 'it is used as a value';
const NO_CONST = 'no plain `const` in a block holds it';
const NO_ARROW = 'its updater is not an inline arrow';
const UNDEFINED_VALUE = 'its value can be `undefined`, which a topic does not carry';
const CALLBACK = 'the callback of `Stream.runForEach` is not an arrow that returns a plain op';
const NARROWED =
  'one function uses it more than once, and the compiler would narrow its type between the uses';

const inOp = (body: string): string => `const work = op()(async ({ use }) => { ${body} });`;
const held = (initial: string, type = '', local = 'topic', name = 'cChanges'): string =>
  [
    `const c${type} = { current: ${initial} };`,
    `const ${name} = ${local}<typeof c.current>(${MARKER} Number.MAX_SAFE_INTEGER, { replay: 1 });`,
    `${name}.tryPublish(c.current);`,
  ].join('\n');
const subscriber = (called: string): readonly string[] => [
  held('0'),
  "const w = op('cChanges')(async (ctx) => {",
  '  using updates = cChanges.subscribe();',
  '  for (;;) {',
  '    const value = await updates.receive({ signal: ctx.signal });',
  '    if (value === undefined) return;',
  `    await ctx.use(${called});`,
  '  }',
  '});',
];

const REWRITES: readonly (readonly [string, readonly string[], readonly string[]])[] = [
  ['[OBV-01] a maker alone', [MAKE], [held('0')]],
  [
    '[OBV-02] a type argument types the holder',
    [MAKE_JOB],
    [held('null', ': { current: Job | null }')],
  ],
  [
    '[OBV-03] a sequence keeps its parentheses',
    [
      'const c = Effect.runSync(SubscriptionRef.make((a, b)));',
      inOp('await use(SubscriptionRef.set(c, (a, b)));'),
    ],
    [held('(a, b)'), inOp('c.current = (a, b); cChanges.tryPublish(c.current);')],
  ],
  [
    '[OBV-04] a branch with no braces',
    [MAKE, inOp('if (ready) await use(SubscriptionRef.set(c, 1)); else stop();')],
    [held('0'), inOp('if (ready) { c.current = 1; cChanges.tryPublish(c.current); } else stop();')],
  ],
  [
    '[OBV-05] a read inside the argument of a change',
    [MAKE, inOp('await use(SubscriptionRef.set(c, (await use(SubscriptionRef.get(c))) + 1));')],
    [held('0'), inOp('c.current = (c.current) + 1; cChanges.tryPublish(c.current);')],
  ],
  [
    '[OBV-06] getUnsafe and a comment in the call',
    [MAKE, 'show(SubscriptionRef.getUnsafe(/* now */ c));'],
    [held('0'), 'show(/* now */ c.current);'],
  ],
  [
    '[OBV-07] names of the output that are taken',
    [MAKE, 'const cChanges = 1;', 'topic();'],
    [held('0', '', 'topicOp', 'cChanges2'), 'const cChanges = 1;', 'topic();'],
  ],
  [
    '[OBV-08] the changes member of the value',
    [MAKE, "const w = Stream.runForEach(c.changes, (n) => op('s')(async () => show(n)));"],
    subscriber("((n) => op('s')(async () => show(n)))(value)"),
  ],
  [
    '[OBV-90] a callback with no parameter',
    [MAKE, "const w = Stream.runForEach(c.changes, () => op('s')(async () => show()));"],
    subscriber("(() => op('s')(async () => show()))()"),
  ],
  [
    '[OBV-78] a read inside the updater of a change',
    [MAKE, inOp('await use(SubscriptionRef.update(c, (n) => n + SubscriptionRef.getUnsafe(c)));')],
    [
      held('0'),
      inOp('c.current = ((n) => n + c.current)(c.current); cChanges.tryPublish(c.current);'),
    ],
  ],
  [
    '[OBV-89] an updater with no parameter',
    [MAKE, inOp('await use(SubscriptionRef.update(c, () => 1));')],
    [held('0'), inOp('c.current = (() => 1)(); cChanges.tryPublish(c.current);')],
  ],
  [
    '[OBV-98] a number that is compared once and then set',
    [
      MAKE,
      inOp('if (SubscriptionRef.getUnsafe(c) === 0) { await use(SubscriptionRef.set(c, 1)); }'),
    ],
    [held('0'), inOp('if (c.current === 0) { c.current = 1; cChanges.tryPublish(c.current); }')],
  ],
  [
    '[OBV-83] a comment in the maker',
    ['const c = Effect.runSync(SubscriptionRef.make(/* start */ 0));'],
    [held('0').replace('= {', '= /* start */ {')],
  ],
  [
    '[OBV-84] a type argument that starts with a bar',
    ['const c = Effect.runSync(SubscriptionRef.make<| Job | null>(null));'],
    [held('null', ': { current: | Job | null }')],
  ],
  [
    '[OBV-80] a comment in the type argument',
    ['const c = Effect.runSync(SubscriptionRef.make<Job /* idle */ | null>(null));'],
    [held('null', ': { current: Job /* idle */ | null }')],
  ],
  [
    '[OBV-85] code with no semicolons before a bracket',
    ['const c = Effect.runSync(SubscriptionRef.make(0))', ';(show)(1)'],
    [`${held('0')}(show)(1)`],
  ],
  [
    '[OBV-87] an optional chain on the module',
    [MAKE, 'show(SubscriptionRef?.getUnsafe(c));'],
    [held('0'), 'show(c.current);'],
  ],
  [
    '[OBV-114] a line comment in a returned read',
    [MAKE, 'const read = () => {', '  return SubscriptionRef.getUnsafe(c // now', '  );', '};'],
    [held('0'), 'const read = () => {', '  return (// now', 'c.current);', '};'],
  ],
  [
    '[OBV-115] a block comment with a line break in a returned read',
    [MAKE, 'const read = () => {', '  return SubscriptionRef.getUnsafe(/* now', '  */ c);', '};'],
    [held('0'), 'const read = () => {', '  return (/* now', '  */ c.current);', '};'],
  ],
  [
    '[OBV-116] a line comment in a thrown read',
    [MAKE, 'const stop = () => {', '  throw SubscriptionRef.getUnsafe(c // now', '  );', '};'],
    [held('0'), 'const stop = () => {', '  throw (// now', 'c.current);', '};'],
  ],
  [
    '[OBV-117] a line comment in a returned subscriber',
    [
      MAKE,
      'const watch = () => {',
      '  return Stream.runForEach(c.changes, // each',
      "    (n) => op('s')(async () => show(n)));",
      '};',
    ],
    [
      held('0'),
      'const watch = () => {',
      '  return (// each',
      "op('cChanges')(async (ctx) => {",
      '    using updates = cChanges.subscribe();',
      '    for (;;) {',
      '      const value = await updates.receive({ signal: ctx.signal });',
      '      if (value === undefined) return;',
      "      await ctx.use(((n) => op('s')(async () => show(n)))(value));",
      '    }',
      '  }));',
      '};',
    ],
  ],
  [
    '[OBV-118] a line comment in a read that a plain generator yields',
    [MAKE, 'function* reads() {', '  yield SubscriptionRef.getUnsafe(c // now', '  );', '}'],
    [held('0'), 'function* reads() {', '  yield (// now', 'c.current);', '}'],
  ],
  [
    '[OBV-119] a line comment in a read that does not start the returned value',
    [MAKE, 'const read = () => {', '  return 1 + SubscriptionRef.getUnsafe(c // now', '  );', '};'],
    [held('0'), 'const read = () => {', '  return 1 + // now', 'c.current;', '};'],
  ],
  [
    '[OBV-121] a method of the value in a test, and a second read',
    [MAKE, 'if (SubscriptionRef.getUnsafe(c).startsWith(a)) show(SubscriptionRef.getUnsafe(c));'],
    [held('0'), 'if (c.current.startsWith(a)) show(c.current);'],
  ],
];

const EFFECT = "import { Effect } from 'effect';";
const ALIASED = "import { topic as topicOp } from '@better-effect/sync';";
const IMPORTS: readonly (readonly [string, readonly string[], string, readonly string[]])[] = [
  [
    '[OBV-61] a renamed import',
    ["import { Effect, SubscriptionRef as Ref } from 'effect';"],
    'const c = Effect.runSync(Ref.make(0));',
    [TOPIC, held('0')],
  ],
  [
    '[OBV-62] a namespace import',
    ["import * as E from 'effect';"],
    'const c = E.Effect.runSync(E.SubscriptionRef.make(0));',
    [TOPIC, held('0')],
  ],
  [
    '[OBV-63] a subpath namespace',
    [EFFECT, "import * as SubscriptionRef from 'effect/SubscriptionRef';"],
    MAKE,
    [TOPIC, held('0')],
  ],
  [
    '[OBV-64] a member of the subpath',
    [EFFECT, "import { make } from 'effect/SubscriptionRef';"],
    'const c = Effect.runSync(make(0));',
    [TOPIC, held('0')],
  ],
  [
    '[OBV-65] a type-only import of topic',
    [REF, "import type { topic } from '@better-effect/sync';"],
    MAKE,
    [ALIASED, held('0', '', 'topicOp')],
  ],
  ['[OBV-67] an import of topic is used again', [REF, TOPIC], MAKE, [held('0')]],
];

const REFUSALS: readonly (readonly [string, readonly string[], string, string?])[] = [
  ['[OBV-20] passed on', [MAKE, 'start(c);'], AS_VALUE],
  ['[OBV-21] a second name', [MAKE, 'const d = c;'], AS_VALUE],
  ['[OBV-22] exported later', [MAKE, 'export { c };'], AS_VALUE],
  ['[OBV-23] typeof in a type', [MAKE, 'type C = typeof c;'], AS_VALUE],
  ['[OBV-24] exported', [`export ${MAKE}`], NO_CONST, 'the value'],
  ['[OBV-25] a let', ['let c = Effect.runSync(SubscriptionRef.make(0));'], NO_CONST, 'the value'],
  [
    '[OBV-26] undefined in the type argument',
    ['const c = Effect.runSync(SubscriptionRef.make<Job | undefined>(job));'],
    UNDEFINED_VALUE,
  ],
  [
    '[OBV-27] an undefined value',
    ['const c = Effect.runSync(SubscriptionRef.make(undefined));'],
    UNDEFINED_VALUE,
  ],
  [
    '[OBV-28] modify',
    [MAKE, inOp('await use(SubscriptionRef.modify(c, step));')],
    '`modify` has no automatic rewrite',
  ],
  [
    '[OBV-29] a change with no use',
    [MAKE, 'SubscriptionRef.set(c, 1);'],
    '`set` needs the `await use(...)` of an op body around it',
  ],
  [
    '[OBV-30] a result inside another expression',
    [MAKE, inOp('show(await use(SubscriptionRef.updateAndGet(c, next)));')],
    'the result of `updateAndGet` is read inside another expression',
  ],
  [
    '[OBV-31] an argument that runs code after the old value is read',
    [MAKE, inOp('const old = await use(SubscriptionRef.getAndSet(c, await next()));')],
    'the argument of `getAndSet` runs code between the read and the change',
  ],
  [
    '[OBV-32] another reader of the changes',
    [MAKE, 'const s = Stream.take(SubscriptionRef.changes(c), 2);'],
    'its changes are read by more than a plain `Stream.runForEach`',
  ],
  [
    '[OBV-33] a callback given by name',
    [MAKE, 'const w = Stream.runForEach(SubscriptionRef.changes(c), save);'],
    CALLBACK,
  ],
  [
    '[OBV-34] a callback whose op can fail',
    [MAKE, 'const w = Stream.runForEach(c.changes, (n) => op<{ errors: Bad }>()(async () => n));'],
    CALLBACK,
  ],
  [
    '[OBV-35] an imported value',
    ["import { door } from './door.ts';", 'SubscriptionRef.getUnsafe(door);'],
    'the call that makes it cannot be followed',
    'door',
  ],
  ['[OBV-71] a non-null mark', [MAKE, inOp('await use(SubscriptionRef.set(c!, 1));')], AS_VALUE],
  ['[OBV-72] a computed member', [MAKE, "const s = c['changes'];"], AS_VALUE],
  ['[OBV-73] a hidden Number', [MAKE, 'const Number = own;'], 'the name `Number` is hidden'],
  [
    '[OBV-74] a hidden import of topic',
    [TOPIC, `const f = (topic: Own) => { ${MAKE} };`],
    'the name `topic` is hidden',
  ],
  ['[OBV-75] no value', ['const c = Effect.runSync(SubscriptionRef.make());'], UNDEFINED_VALUE],
  ['[OBV-76] an assertion', [MAKE.replace(';', ' as Cell;')], NO_CONST, 'the value'],
  [
    '[OBV-77] a union that one function changes and reads',
    [
      MAKE_JOB,
      inOp('await use(SubscriptionRef.set(c, null)); show(await use(SubscriptionRef.get(c)));'),
    ],
    NARROWED,
  ],
  [
    '[OBV-79] a read in the pattern that takes a result',
    [
      MAKE,
      inOp(
        'const { x = SubscriptionRef.getUnsafe(c) } = await use(SubscriptionRef.getAndSet(c, 1));',
      ),
    ],
    'two of its uses are nested in one another',
  ],
  [
    '[OBV-86] a const with its own type',
    [MAKE.replace('c =', 'c: SubscriptionRef.SubscriptionRef<number> =')],
    NO_CONST,
    'the value',
  ],
  [
    '[OBV-91] an updater given by name',
    [MAKE, inOp('await use(SubscriptionRef.update(c, reset));')],
    NO_ARROW,
  ],
  [
    '[OBV-92] an updater that is no arrow',
    [MAKE, inOp('await use(SubscriptionRef.update(c, function () { return arguments[0]; }));')],
    NO_ARROW,
  ],
  [
    '[OBV-93] a union that one function reads twice',
    [
      MAKE_JOB,
      inOp(
        'if ((await use(SubscriptionRef.get(c))) !== null) return 0; return await use(SubscriptionRef.get(c));',
      ),
    ],
    NARROWED,
  ],
  [
    '[OBV-94] a number that is compared and read again',
    [
      MAKE,
      inOp(
        'if ((await use(SubscriptionRef.get(c))) !== 0) return 0; return await use(SubscriptionRef.get(c));',
      ),
    ],
    NARROWED,
  ],
  [
    '[OBV-95] a union that a function reads which is called at once',
    [
      MAKE_JOB,
      inOp(
        'const old = await use(SubscriptionRef.get(c)); (() => show(SubscriptionRef.getUnsafe(c)))();',
      ),
    ],
    NARROWED,
  ],
  [
    '[OBV-96] a change that takes the value last',
    [MAKE, inOp('await use(SubscriptionRef.set(1)(c));')],
    AS_VALUE,
  ],
  [
    '[OBV-97] a change in a pipe call',
    [MAKE, inOp('await use(pipe(c, SubscriptionRef.set(1)));')],
    AS_VALUE,
  ],
  [
    '[OBV-109] a switch on a property and a second read',
    [
      MAKE,
      'switch (SubscriptionRef.getUnsafe(c).kind) { default: show(SubscriptionRef.getUnsafe(c)); }',
    ],
    NARROWED,
  ],
  [
    '[OBV-110] a negated test and a second read',
    [MAKE, 'if (!SubscriptionRef.getUnsafe(c)) show(SubscriptionRef.getUnsafe(c));'],
    NARROWED,
  ],
  [
    '[OBV-120] a read that a tested call takes, and a second read',
    [MAKE, 'if (isReady(SubscriptionRef.getUnsafe(c))) show(SubscriptionRef.getUnsafe(c));'],
    NARROWED,
  ],
];

runRuleCases(
  'migrate-concurrency',
  migrateConcurrencyRule,
  {
    valid: [
      {
        name: '[OBV-10] [regression] a SubscriptionRef of another module',
        code: "import { SubscriptionRef } from './own.ts';\nconst c = SubscriptionRef.make(0);",
      },
      {
        name: '[OBV-11] [regression] a parameter hides the import',
        code: [REF, 'const f = (SubscriptionRef: Own) => SubscriptionRef.make(0);'].join('\n'),
      },
      {
        name: '[OBV-12] [regression] converted code stays',
        code: [OP, TOPIC, held('0')].join('\n'),
      },
      {
        name: '[OBV-68] [regression] a type-only import',
        code: [
          "import type { SubscriptionRef } from 'effect';",
          'type C = SubscriptionRef.SubscriptionRef<number>;',
        ].join('\n'),
      },
      {
        name: '[OBV-69] [regression] the words in a string and a comment',
        code: [REF, "const s = 'SubscriptionRef.make(0)'; // SubscriptionRef.make(0)"].join('\n'),
      },
      {
        name: '[OBV-70] [regression] a const hides the import',
        code: [REF, '{ const SubscriptionRef = own; SubscriptionRef.make(0); }'].join('\n'),
      },
    ],
    invalid: [
      ...REWRITES.map(([name, before, after]) => ({
        name,
        code: [OP, REF, ...before].join('\n'),
        errors: [report('autoObservable')],
        output: [OP, REF, after.join('\n').includes('topicOp<') ? ALIASED : TOPIC, ...after].join(
          '\n',
        ),
      })),
      ...IMPORTS.map(([name, imports, maker, after]) => ({
        name,
        code: [OP, ...imports, maker].join('\n'),
        errors: [report('autoObservable')],
        output: [OP, ...imports, ...after].join('\n'),
      })),
      {
        name: '[OBV-66] an import from the sync package takes the name',
        code: [OP, REF, "import { channel } from '@better-effect/sync';", MAKE].join('\n'),
        errors: [report('autoObservable')],
        output: [OP, REF, "import { channel, topic } from '@better-effect/sync';", held('0')].join(
          '\n',
        ),
      },
      ...REFUSALS.map(([name, code, reason, subject = 'c']) => ({
        name,
        code: [OP, REF, ...code].join('\n'),
        errors: [report('manualObservable', { name: subject, reason })],
        output: null,
      })),
      {
        name: '[OBV-36] a value in a generator waits for the generator',
        code: [
          REF,
          'const p = Effect.gen(function* () { const c = yield* SubscriptionRef.make(0); });',
        ].join('\n'),
        errors: [report('pendingInner')],
        output: null,
      },
      {
        name: '[OBV-37] a file with no better-effect import',
        code: [REF, MAKE].join('\n'),
        errors: [
          report('manualObservable', {
            name: 'c',
            reason: 'the file has no better-effect import that shows the import style',
          }),
        ],
        output: null,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

const GENERIC_REFUSALS: readonly (readonly [string, string, string])[] = [
  ['[OBV-99] a type parameter with no constraint', '<T>(first: T)', 'make(first)'],
  [
    '[OBV-100] a type parameter whose constraint holds undefined',
    '<T extends string | undefined>(first: T)',
    'make(first)',
  ],
  ['[OBV-111] a type parameter as the type argument', '<T>(first: T)', 'make<T>(first)'],
  ['[OBV-113] a union that holds a type parameter', '<T>(first: T | null)', 'make(first)'],
];

runRuleCases(
  'migrate-concurrency with types',
  migrateConcurrencyRule,
  {
    valid: [],
    invalid: [
      ...GENERIC_REFUSALS.map(([name, parameters, call]) => ({
        name,
        code: [
          OP,
          REF,
          `const keep = ${parameters} => { const c = Effect.runSync(SubscriptionRef.${call}); };`,
        ].join('\n'),
        errors: [report('manualObservable', { name: 'c', reason: UNDEFINED_VALUE })],
        output: null,
      })),
      {
        name: '[OBV-112] a plain value in a file with types',
        code: [OP, REF, MAKE].join('\n'),
        errors: [report('autoObservable')],
        output: [OP, REF, TOPIC, held('0')].join('\n'),
      },
      {
        name: '[OBV-101] a type parameter that extends object',
        code: [
          OP,
          REF,
          'const keep = <T extends object>(first: T) => { const c = Effect.runSync(SubscriptionRef.make(first)); };',
        ].join('\n'),
        errors: [report('autoObservable')],
        output: [
          OP,
          REF,
          TOPIC,
          `const keep = <T extends object>(first: T) => { ${held('first')} };`,
        ].join('\n'),
      },
    ],
  },
  { hosts: ['eslint'], typed: true },
);

runRuleCases(
  'migrate-imports',
  migrateImportsRule,
  {
    valid: [
      {
        name: '[OBV-40] calls are left to their owner',
        code: [REF.replace(' Stream,', ''), MAKE, 'SubscriptionRef.modify(c, step);'].join('\n'),
      },
      { name: '[OBV-41] [regression] a free topic call gets no import', code: 'topic(1);' },
    ],
    invalid: [
      {
        name: '[OBV-42] a module alias keeps a report',
        code: "import { SubscriptionRef } from 'effect';\nexport const Cell = SubscriptionRef;",
        errors: [{ messageId: 'fallbackMemberWithReplacement' }],
        output: null,
      },
      {
        name: '[OBV-43] unused Stream and SubscriptionRef imports are removed together',
        code: "import { Stream, SubscriptionRef } from 'effect';\nexport const one = 1;",
        errors: [report('autoRemoveSpecifier'), report('autoRemoveSpecifier')],
        output: 'export const one = 1;',
      },
      {
        name: '[OBV-82] a function of the module as a value keeps a report',
        code: "import { SubscriptionRef } from 'effect';\nexport const read = SubscriptionRef.get;",
        errors: [report('fallbackMember')],
        output: null,
      },
      {
        name: '[OBV-45] [regression] an unused Stream import alone keeps its report',
        code: "import { Stream } from 'effect';\nexport const one = 1;",
        errors: [{ messageId: 'fallbackModule' }],
        output: null,
      },
      {
        name: '[OBV-44] [regression] a used Stream import keeps its report',
        code: "import { Stream } from 'effect';\nexport const one = Stream.make(1);",
        errors: [{ messageId: 'fallbackModule' }],
        output: null,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
