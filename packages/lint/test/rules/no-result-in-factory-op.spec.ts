import { noResultInFactoryRule } from '../../src/rules/no-result-in-factory.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';

const NAME = 'no-result-in-factory';
const FILE = 'src/deps.ts';
const WIRE = "import { wire } from '@better-effect/wire';";
const PING = 'declare const ping: unknown;';
const NAMESPACE = "import * as be from '@better-effect/core';";

const HEAD: readonly string[] = [
  WIRE,
  "import { airlock, all, op, timeout } from '@better-effect/core';",
  PING,
];

const CORE_MAKERS = [
  'all',
  'allSettled',
  'any',
  'asResult',
  'idempotent',
  'map',
  'mapError',
  'orElse',
  'provide',
  'race',
  'recover',
  'resource',
  'settle',
  'shield',
  'tap',
  'timeout',
] as const;

const BEHAVIOURS = {
  'RO-01': 'an op built with op and returned by an arrow factory is reported',
  'RO-02': 'an op made by a core combinator and returned by a statement is reported',
  'RO-03': 'every op maker of core, and retry of schedule, is recognised',
  'RO-04': 'a renamed import and a namespace member are followed, with the kit subpath',
  'RO-05': 'a module const bound to an op is reported where it is returned',
  'RO-06': 'an airlock applied to a call is an op',
  'RO-07': 'an async factory and a method factory are judged alike',
  'RO-08': '[regression] fail of the factory context is fine',
  'RO-09': '[regression] a value got with use of the factory context is fine',
  'RO-10': '[regression] a returned plain function or a builder alone is fine',
  'RO-11': '[regression] a function of that name from elsewhere is fine',
  'RO-12': '[regression] an op returned by a function nested in the factory is fine',
  'RO-13': '[regression] a name that is not a const bound to an op is fine',
  'RO-14': '[regression] a wrapped op is not recognised',
  'RO-15': 'an op and a Result in one factory each get their own message',
  'RO-16': '[regression] a local that shadows an imported maker or constructor is fine',
  'RO-17': '[regression] a local that shadows a namespace import is fine',
  'RO-18': '[regression] an op returned under a local wire is fine',
  'RO-19': '[regression] a generator factory is not judged for ops',
  'RO-20': '[regression] an accessor property is not judged for ops',
  'RO-21': '[regression] a prototype initializer is not judged for ops',
  'RO-22': 'a computed prototype key and a prototype method are judged as factories',
  'RO-23': '[regression] an entry that a later key overwrites is not judged',
  'RO-24': '[regression] an entry under a computed key that is no literal is not judged',
  'RO-25': 'the entry that wiring keeps is judged',
  'RO-26': '[regression] an op factory in a literal spread is judged',
  'RO-27': '[regression] an op factory in a nested literal spread is judged',
  'RO-28': '[regression] a spread entry that a later property overwrites is not judged',
  'RO-29': '[regression] a spread entry that a later literal spread overwrites is not judged',
  'RO-30': '[regression] a prototype initializer in a literal spread is not judged for ops',
  'RO-31': '[regression] a generator factory in a literal spread is not judged for ops',
  'RO-32': '[regression] an accessor in a literal spread is not judged for ops',
  'RO-33': '[regression] an unresolved spread after a literal spread keeps the entry judged',
} as const;

type Behaviour = keyof typeof BEHAVIOURS;

interface Source {
  readonly head?: readonly string[];
  readonly body: readonly string[];
}

const sourceOf = (id: Behaviour, validity: string, { head = HEAD, body }: Source): ValidCase => ({
  name: `[${id}] ${BEHAVIOURS[id]} (${validity}): ${body.join(' ')}`,
  filename: FILE,
  code: [...head, ...body].join('\n'),
});

const allowed = (id: Behaviour, source: Source): ValidCase => sourceOf(id, 'valid', source);

const reported = (id: Behaviour, source: Source, errors: InvalidCase['errors']): InvalidCase => ({
  ...sourceOf(id, 'invalid', source),
  errors,
});

const hit = (line: number, column: number) => reportAt('opInFactory', line, column);

const everyMaker: Source = {
  head: [
    WIRE,
    "import * as core from '@better-effect/core';",
    "import { retry } from '@better-effect/schedule';",
    PING,
  ],
  body: [
    'wire({',
    ...CORE_MAKERS.map((maker, index) => `  k${String(index)}: () => core.${maker}(ping),`),
    '  retried: () => retry(ping, { times: 1 }),',
    '});',
  ],
};

const everyMakerHits = [
  ...CORE_MAKERS.map((_maker, index) => hit(6 + index, 12 + String(index).length)),
  hit(22, 18),
];

const renamed: Source = {
  head: [WIRE, "import { shield as guard } from '@better-effect/kit/core';", NAMESPACE, PING, ''],
  body: ['wire({', '  a: () => guard(ping),', '  b: () => be.settle(ping),', '});'],
};

const mixed: Source = {
  head: [WIRE, "import { all, ok } from '@better-effect/core';", PING, ''],
  body: [
    'wire({',
    '  a: () => {',
    '    if (ping) return ok(ping);',
    '    return all([ping]);',
    '  },',
    '});',
  ],
};

const invalid: readonly InvalidCase[] = [
  reported('RO-01', { body: ['wire({', "  mailer: () => op('send')(async () => 1),", '});'] }, [
    hit(5, 17),
  ]),
  reported(
    'RO-02',
    { body: ['wire({', '  pinger: () => {', '    return timeout(ping, 1000);', '  },', '});'] },
    [hit(6, 12)],
  ),
  reported('RO-03', everyMaker, everyMakerHits),
  reported('RO-04', renamed, [hit(7, 12), hit(8, 12)]),
  reported(
    'RO-05',
    {
      body: [
        "export const loadUser = op('load')(async () => 1);",
        'wire({ user: () => loadUser });',
      ],
    },
    [hit(5, 20)],
  ),
  reported(
    'RO-06',
    { body: ["wire({ store: () => airlock({ classify: () => 'defect' })(() => 'value') });"] },
    [hit(4, 21)],
  ),
  reported(
    'RO-07',
    {
      body: [
        'wire({',
        '  a: async () => all([ping]),',
        '  b() {',
        '    return all([ping]);',
        '  },',
        '});',
      ],
    },
    [hit(5, 18), hit(7, 12)],
  ),
  reported('RO-15', mixed, [reportAt('resultInFactory', 7, 22), hit(8, 12)]),
  reported(
    'RO-22',
    {
      body: [
        "wire({ ['__proto__']: () => all([ping]) });",
        'wire({ __proto__() { return all([ping]); } });',
      ],
    },
    [hit(4, 29), hit(5, 29)],
  ),
  reported(
    'RO-25',
    {
      body: ['wire({', '  value: () => all([ping]),', '  value: () => timeout(ping, 1),', '});'],
    },
    [hit(6, 16)],
  ),
  reported(
    'RO-25',
    {
      body: [
        'declare const overrides: object;',
        'wire({ value: () => all([ping]), ...overrides });',
      ],
    },
    [hit(5, 21)],
  ),
  reported('RO-25', { body: ["wire({ ['__proto__']: () => all([ping]), __proto__: null });"] }, [
    hit(4, 29),
  ]),
  reported('RO-25', { body: ['wire({ value: () => all([ping]), ...{ other: () => 42 } });'] }, [
    hit(4, 21),
  ]),
  reported('RO-26', { body: ['wire({ ...{ value: () => all([ping]) } });'] }, [hit(4, 26)]),
  reported('RO-27', { body: ['wire({ ...{ ...{ value: () => all([ping]) } } });'] }, [hit(4, 31)]),
  reported(
    'RO-33',
    {
      body: [
        'declare const overrides: object;',
        'wire({ ...{ value: () => all([ping]) }, ...overrides });',
      ],
    },
    [hit(5, 26)],
  ),
];

const OVERWRITTEN: readonly string[] = [
  'wire({ value: () => all([ping]), ...{ value: () => 42 } });',
  'wire({ value: () => all([ping]), ...{ ...{ value: () => 42 } } });',
  "wire({ value: () => all([ping]), 'value': () => 42 });",
  'wire({ 1: () => all([ping]), [1]: () => 42 });',
  'wire({ value: () => all([ping]), ...{ get value() { return () => 42; } } });',
];

const UNJUDGED_SPREADS: readonly (readonly [Behaviour, string])[] = [
  ['RO-28', 'wire({ ...{ value: () => all([ping]) }, value: () => 42 });'],
  ['RO-29', 'wire({ ...{ value: () => all([ping]) }, ...{ value: () => 42 } });'],
  ['RO-30', 'wire({ ...{ __proto__: () => all([ping]) } });'],
  ['RO-31', 'wire({ ...{ *value() { yield 1; return all([ping]); } } });'],
  ['RO-32', 'wire({ ...{ get value() { return all([ping]); } } });'],
];

const UNNAMED_KEYS: readonly (readonly string[])[] = [
  ["const pin = Symbol('pin');", 'wire({ value: () => 42, [pin]: () => all([ping]) });'],
  ['wire({ [Symbol.iterator]: () => all([ping]) });'],
  ['declare const name: string;', 'wire({ [name]: () => all([ping]) });'],
];

const valid: readonly ValidCase[] = [
  allowed('RO-08', {
    body: [
      "import type { FactoryContext } from '@better-effect/wire';",
      'declare class Missing {}',
      'wire({ a: (_: {}, { fail }: FactoryContext<Missing>) => fail(new Missing()) });',
    ],
  }),
  allowed('RO-09', {
    body: [
      'wire({',
      '  a: async (_: {}, { use }) => use(ping),',
      '  b: async (_: {}, { use }) => { return await use(ping); },',
      '});',
    ],
  }),
  allowed('RO-10', {
    body: [
      "wire({ a: () => (s: string) => s.trim(), b: () => op('later'), c: () => airlock({ classify: () => 'defect' }) });",
    ],
  }),
  allowed('RO-11', {
    body: [
      "import { map as listMap } from 'some-list-lib';",
      'const settle = (x: unknown) => x;',
      'wire({ a: () => listMap(ping), b: () => settle(ping) });',
    ],
  }),
  allowed('RO-12', {
    body: [
      'wire({',
      '  a: () => ({ load: () => all([ping]) }),',
      '  b: () => { const later = () => timeout(ping, 5); return later; },',
      '});',
    ],
  }),
  allowed('RO-13', {
    body: [
      "let pending = op('p')(async () => 1);",
      "const loadUser = op('load')(async () => 1);",
      'declare function makePool(): unknown;',
      'const pool = makePool();',
      'const { length } = all([ping]);',
      'wire({',
      '  a: () => pending,',
      '  b: () => pool,',
      '  c: ({ loadUser }: { loadUser: unknown }) => loadUser,',
      '  d: () => length,',
      '});',
    ],
  }),
  allowed('RO-14', {
    body: [
      'declare const ready: boolean;',
      'wire({',
      '  a: () => Promise.resolve(all([ping])),',
      '  b: () => (ready ? all([ping]) : ping),',
      '  c: async () => await all([ping]),',
      '});',
    ],
  }),
  allowed('RO-16', {
    body: [
      'wire({',
      '  a: () => {',
      '    const all = (x: unknown) => x;',
      '    return all(ping);',
      '  },',
      '  b: ({ timeout }: { timeout: (x: unknown) => unknown }) => timeout(ping),',
      "  c: ({ op }: { op: (n: string) => (x: unknown) => unknown }) => op('x')(ping),",
      '  d: ({ airlock }: { airlock: (o: unknown) => (x: unknown) => unknown }) => airlock(ping)(ping),',
      '  e: () => {',
      '    const all = (x: unknown) => x;',
      '    const made = all(ping);',
      '    return made;',
      '  },',
      '});',
    ],
  }),
  allowed('RO-17', {
    head: [WIRE, NAMESPACE, PING],
    body: [
      'wire({',
      '  a: ({ be }: { be: { settle: (x: unknown) => unknown } }) => be.settle(ping),',
      "  b: ({ be }: { be: { op: (n: string) => (x: unknown) => unknown } }) => be.op('x')(ping),",
      '});',
    ],
  }),
  allowed('RO-18', {
    body: [
      'export function build(wire: (map: object) => unknown) {',
      '  return wire({ a: () => all([ping]) });',
      '}',
    ],
  }),
  allowed('RO-19', {
    body: [
      'wire({',
      '  *items() { yield 1; return all([ping]); },',
      '  async *more() { return timeout(ping, 5); },',
      "  plain: function* () { return op('g')(async () => 1); },",
      '});',
    ],
  }),
  allowed('RO-20', {
    body: ["wire({ get value() { return op('getter')(async () => 42); } });"],
  }),
  allowed('RO-21', {
    body: [
      "wire({ __proto__: () => op('direct')(async () => 1), service: () => 42 });",
      "wire({ '__proto__': () => all([ping]) });",
    ],
  }),
  ...OVERWRITTEN.map((line) => allowed('RO-23', { body: [line] })),
  ...UNNAMED_KEYS.map((body) => allowed('RO-24', { body })),
  ...UNJUDGED_SPREADS.map(([id, line]) => allowed(id, { body: [line] })),
];

runRuleCases(NAME, noResultInFactoryRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
