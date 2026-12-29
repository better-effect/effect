import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noAmbientClockRule } from '../../src/rules/no-ambient-clock.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-ambient-clock';

const HEAD = [
  "import { op } from '@better-effect/core';",
  'declare function save(value: unknown): unknown;',
  'declare function pick(value: unknown): unknown;',
  'declare function computeBase(): number;',
  'declare function makeClock(): { now(): number };',
  'declare function cleanup(): void;',
  'declare function tick(): void;',
  'declare function flush(): void;',
  'declare const start: number;',
  'declare const iso: string;',
  'declare const items: readonly { id: number }[];',
];

type Hit = readonly [
  line: number,
  column: number,
  covering: string,
  suggestion?: readonly [id: 'useNow' | 'useRandom', fixed: readonly string[]],
];

function messageOf(covering: string): string {
  if (covering.startsWith('Math.')) return 'ambientRandom';
  return covering.startsWith('set') ? 'ambientTimer' : 'ambientClock';
}

function reports(body: readonly string[], hits: readonly Hit[]): ExpectedReport[] {
  return hits.map(([line, column, covering, suggestion]) => {
    const row = body[line - 1] ?? '';
    if (!row.startsWith(covering, column - 1)) {
      panic(new Error(`bad position ${String(line)}:${String(column)} "${covering}"`));
    }
    const base = { messageId: messageOf(covering), line: HEAD.length + line, column };
    if (suggestion === undefined) return base;
    return {
      ...base,
      suggestions: [{ messageId: suggestion[0], output: lines(...HEAD, ...suggestion[1]) }],
    };
  });
}

function invalid1(
  name: string,
  body: readonly string[],
  hits: readonly Hit[],
  options?: unknown[],
): InvalidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...HEAD, ...body),
    errors: reports(body, hits),
    output: null,
    ...(options === undefined ? {} : { options }),
  };
}

function valid1(name: string, body: readonly string[], options?: unknown[]): ValidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...HEAD, ...body),
    ...(options === undefined ? {} : { options }),
  };
}

const valid: ValidCase[] = [
  valid1('conversions and code outside an op are valid', [
    'const stamp = Date.now()',
    'const parsed = new Date(iso)',
    'const epoch = new Date(0)',
    'const day = Date.UTC(2026, 10, 30)',
    'op()(async () => {',
    '  const when = new Date(iso)',
    '  const parsedAt = Date.parse(iso)',
    '  return [when, parsedAt]',
    '})',
  ]),
  valid1('a local Date binding is not the global', [
    'op()(async () => {',
    '  const Date = makeClock()',
    '  return Date.now()',
    '})',
  ]),
  valid1(
    'an empty sources option disables the rule',
    ['op()(async ({ use }) => {', '  return setTimeout(flush, 5)', '})'],
    [{ sources: [] }],
  ),
  valid1('applying the suggestion makes a second pass clean', [
    'op()(async ({ use, now }) => {',
    '  return now() + 1',
    '})',
  ]),
];

const invalid: InvalidCase[] = [
  invalid1(
    'Date.now with a destructured context that lacks now adds the binding',
    ['op()(async ({ use }) => {', '  const t = Date.now()', '  return await use(save(t))', '})'],
    [
      [
        2,
        13,
        'Date.now()',
        [
          'useNow',
          [
            'op()(async ({ use, now }) => {',
            '  const t = now()',
            '  return await use(save(t))',
            '})',
          ],
        ],
      ],
    ],
  ),
  invalid1(
    'Date.now with now already destructured replaces only the call',
    ['op()(async ({ now }) => {', '  return Date.now() - start', '})'],
    [
      [
        2,
        10,
        'Date.now()',
        ['useNow', ['op()(async ({ now }) => {', '  return now() - start', '})']],
      ],
    ],
  ),
  invalid1(
    'new Date without arguments reads the context clock',
    ['op()(async ({ now }) => {', '  const d = new Date()', '  return d', '})'],
    [
      [
        2,
        13,
        'new Date()',
        [
          'useNow',
          ['op()(async ({ now }) => {', '  const d = new Date(now())', '  return d', '})'],
        ],
      ],
    ],
  ),
  invalid1(
    'new Date without parentheses is the same call',
    ['op()(async ({ now }) => {', '  const d = new Date', '  return d', '})'],
    [
      [
        2,
        13,
        'new Date',
        [
          'useNow',
          ['op()(async ({ now }) => {', '  const d = new Date(now())', '  return d', '})'],
        ],
      ],
    ],
  ),
  invalid1(
    'Math.random with a whole context parameter uses a member call',
    ['op()(async (ctx) => {', '  const jitter = Math.random() * 100', '  return jitter', '})'],
    [
      [
        2,
        18,
        'Math.random()',
        [
          'useRandom',
          ['op()(async (ctx) => {', '  const jitter = ctx.random() * 100', '  return jitter', '})'],
        ],
      ],
    ],
  ),
  invalid1(
    'Math.random with a context that lacks random adds the binding',
    ['op()(async ({ use, signal }) => {', '  return pick(Math.random())', '})'],
    [
      [
        2,
        15,
        'Math.random()',
        [
          'useRandom',
          ['op()(async ({ use, signal, random }) => {', '  return pick(random())', '})'],
        ],
      ],
    ],
  ),
  invalid1(
    'an empty context pattern gets the member as its only property',
    ['op()(async ({}) => {', '  return Date.now()', '})'],
    [[2, 10, 'Date.now()', ['useNow', ['op()(async ({ now }) => {', '  return now()', '})']]]],
  ),
  invalid1(
    'a call in a callback inside the op body uses the op context binding',
    [
      'op()(async ({ now }) => {',
      '  return items.map((item) => ({ ...item, at: Date.now() }))',
      '})',
    ],
    [
      [
        2,
        46,
        'Date.now()',
        [
          'useNow',
          [
            'op()(async ({ now }) => {',
            '  return items.map((item) => ({ ...item, at: now() }))',
            '})',
          ],
        ],
      ],
    ],
  ),
  invalid1(
    'timers are reported without a suggestion',
    ['op()(async ({ use }) => {', '  setTimeout(cleanup, 10)', '  setInterval(tick, 1_000)', '})'],
    [
      [2, 3, 'setTimeout(cleanup, 10)'],
      [3, 3, 'setInterval(tick, 1_000)'],
    ],
  ),
  invalid1(
    'an op body without a context parameter is reported without a suggestion',
    ['op()(async () => {', '  return Date.now()', '})'],
    [[2, 10, 'Date.now()']],
  ),
  invalid1(
    'a pattern with a rest element gets no suggestion',
    ['op()(async ({ use, ...rest }) => {', '  return Date.now()', '})'],
    [[2, 10, 'Date.now()']],
  ),
  invalid1(
    'a local now that is not the context member blocks the suggestion',
    ['op()(async ({ use }) => {', '  const now = computeBase()', '  return Date.now() - now', '})'],
    [[3, 10, 'Date.now()']],
  ),
  invalid1(
    'an op nested in an op reports each call once',
    [
      'op()(async ({ use }) => {',
      '  const inner = op()(async () => {',
      '    return Math.random()',
      '  })',
      '  return await use(inner)',
      '})',
    ],
    [[3, 12, 'Math.random()']],
  ),
  invalid1(
    'the sources option limits the recognised sources',
    [
      'op()(async ({ use }) => {',
      '  const t = Date.now()',
      '  const r = Math.random()',
      '  return [t, r]',
      '})',
    ],
    [
      [
        3,
        13,
        'Math.random()',
        [
          'useRandom',
          [
            'op()(async ({ use, random }) => {',
            '  const t = Date.now()',
            '  const r = random()',
            '  return [t, r]',
            '})',
          ],
        ],
      ],
    ],
    [{ sources: ['Math.random'] }],
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    ['op()(async ({ use }) => {', '  return Date.now() + 2', '})'],
    [
      [
        2,
        10,
        'Date.now()',
        ['useNow', ['op()(async ({ use, now }) => {', '  return now() + 2', '})']],
      ],
    ],
  ),
  {
    ...invalid1(
      'each ambient source gets its own id',
      [
        'op()(async () => {',
        '  const a = Date.now()',
        '  const b = new Date()',
        '  setTimeout(cleanup, 10)',
        '  setInterval(tick, 1_000)',
        '  return [a, b, Math.random()]',
        '})',
      ],
      [
        [2, 13, 'Date.now()'],
        [3, 13, 'new Date()'],
        [4, 3, 'setTimeout(cleanup, 10)'],
        [5, 3, 'setInterval(tick, 1_000)'],
        [6, 17, 'Math.random()'],
      ],
    ),
    name: '[MPL-05] each ambient source in one op gets its own id at its call',
  },
];

runRuleCases(NAME, noAmbientClockRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-ambient-clock options', () => {
  it('[no-ambient-clock] accepts no option and a list of known sources', () => {
    expect(acceptsOptions(NAME, noAmbientClockRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noAmbientClockRule, [{ sources: ['Math.random'] }])).toBe(true);
    expect(acceptsOptions(NAME, noAmbientClockRule, [{ sources: [] }])).toBe(true);
  });
  it('[no-ambient-clock] rejects an unknown source, a string and an unknown key', () => {
    expect(
      acceptsOptions(NAME, noAmbientClockRule, [{ sources: ['Date.now', 'performance.now'] }]),
    ).toBe(false);
    expect(acceptsOptions(NAME, noAmbientClockRule, [{ sources: 'Date.now' }])).toBe(false);
    expect(acceptsOptions(NAME, noAmbientClockRule, [{ sourcesOnly: [] }])).toBe(false);
  });
});
