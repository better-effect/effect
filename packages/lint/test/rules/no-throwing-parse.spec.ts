import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noThrowingParseRule } from '../../src/rules/no-throwing-parse.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-throwing-parse';

const DECLS = [
  ...[
    'User',
    'Order',
    'Item',
    'Payload',
    'Row',
    'Mail',
    'ConfigSchema',
    'Cart',
    'Form',
    'body',
    'input',
    'raw',
    'data',
    'payload',
    'fields',
    'file',
    'text',
  ].map((name) => `declare const ${name}: unknown;`),
  'declare const rows: readonly unknown[];',
  'declare const UserSchema: { parse(value: unknown): unknown };',
];
const OP = "import { op } from '@better-effect/core';";
const V = "import * as v from 'valibot';";
const DECODE = "import { decode } from '@better-effect/schema';";
const BASE = [OP, V, ...DECLS];
const WITH_DECODE = [OP, V, DECODE, ...DECLS];

type Hit = readonly [line: number, column: number, covering: string, fixed?: readonly string[]];

function reports(
  head: readonly string[],
  body: readonly string[],
  hits: readonly Hit[],
): ExpectedReport[] {
  return hits.map(([line, column, covering, fixed]) => {
    const row = body[line - 1] ?? '';
    if (!row.startsWith(covering, column - 1)) {
      panic(new Error(`bad position ${String(line)}:${String(column)} "${covering}"`));
    }
    const base = { messageId: 'throwingParse', line: head.length + line, column };
    if (fixed === undefined) return base;
    return { ...base, suggestions: [{ messageId: 'useDecode', output: lines(...head, ...fixed) }] };
  });
}

interface Extra {
  readonly head?: readonly string[];
  readonly options?: unknown[];
}

function invalid1(
  name: string,
  body: readonly string[],
  hits: readonly Hit[],
  extra: Extra = {},
): InvalidCase {
  const head = extra.head ?? BASE;
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...head, ...body),
    errors: reports(head, body, hits),
    output: null,
    ...(extra.options === undefined ? {} : { options: extra.options }),
  };
}

function valid1(name: string, body: readonly string[], head: readonly string[] = BASE): ValidCase {
  return { name: `[${NAME}] ${name}`, code: lines(...head, ...body) };
}

const valid: ValidCase[] = [
  valid1('safeParse and a parse outside an op are valid', [
    'const config = v.parse(ConfigSchema, process.env)',
    'op()(async () => {',
    '  const result = v.safeParse(User, body)',
    '  return result',
    '})',
  ]),
  valid1(
    'a parse of another module is valid',
    ['op()(async () => {', '  return parse(file)', '})'],
    [OP, "import { parse } from 'node:path';", ...DECLS],
  ),
  valid1('a method named parse on a value is valid', [
    'op()(async () => {',
    '  const user = UserSchema.parse(body)',
    '  const doc = JSON.parse(text)',
    '  return [user, doc]',
    '})',
  ]),
  valid1(
    'a local binding named parse shadows the import',
    ['op()(async () => {', '  const parse = (x) => x', '  return parse(body)', '})'],
    [OP, "import { parse } from 'valibot';", ...DECLS],
  ),
  valid1(
    'applying the suggestion makes a second pass clean',
    [
      'op()(async ({ use }) => {',
      '  const cart = await use(decode(Cart)(payload))',
      '  return cart',
      '})',
    ],
    WITH_DECODE,
  ),
];

const NAMED = [OP, "import { parse } from 'valibot';", DECODE, ...DECLS];
const ALIASED = [OP, "import { parse as readInput } from 'valibot';", DECODE, ...DECLS];

interface NoAwaitPlace {
  readonly name: string;
  readonly row: string;
  readonly calls: readonly string[];
  readonly head?: readonly string[];
}

const NO_AWAIT_PLACES: readonly NoAwaitPlace[] = [
  {
    name: '[SPW-67] a default, and the body declares the name',
    row: '  function read(x = parse(User, input)) { const parse = 0; return x }',
    calls: ['parse(User, input)'],
  },
  {
    name: '[SPW-68] a default of an async arrow with a renamed import',
    row: '  const read = async (x = readInput(User, input)) => { const readInput = 0; return x }',
    calls: ['readInput(User, input)'],
    head: ALIASED,
  },
  {
    name: '[SPW-69] a default with a namespace member',
    row: '  function read(x = v.parse(User, input)) { const v = 0; return x }',
    calls: ['v.parse(User, input)'],
    head: WITH_DECODE,
  },
  {
    name: '[SPW-70] a destructured default',
    row: '  function read({ x = parse(User, input) }) { const parse = 0; return x }',
    calls: ['parse(User, input)'],
  },
  {
    name: '[SPW-71] two defaults of one function',
    row: '  function read(x = parse(User, input), y = parse(Order, raw)) { const parse = 0; return [x, y] }',
    calls: ['parse(User, input)', 'parse(Order, raw)'],
  },
  {
    name: '[SPW-72] a default of an async function that hides nothing',
    row: '  const read = async (x = parse(User, input)) => x',
    calls: ['parse(User, input)'],
  },
  {
    name: '[SPW-73] a callback that is not async',
    row: '  const read = rows.map((row) => parse(Row, row))',
    calls: ['parse(Row, row)'],
  },
  {
    name: '[SPW-74] a class field',
    row: '  class read { form = parse(Form, fields) }',
    calls: ['parse(Form, fields)'],
  },
  {
    name: '[SPW-75] a static block',
    row: '  class read { static { parse(Form, fields) } }',
    calls: ['parse(Form, fields)'],
  },
];

const withoutSuggestion = (entry: InvalidCase): InvalidCase => ({
  ...entry,
  errors: entry.errors.map((error) => ({ ...error, suggestions: [] })),
});

const noAwaitCases: readonly InvalidCase[] = NO_AWAIT_PLACES.map(({ name, row, calls, head }) =>
  withoutSuggestion(
    invalid1(
      `${name} gets no suggestion`,
      ['op()(async ({ use }) => {', row, '  return read', '})'],
      calls.map((call): Hit => [2, row.indexOf(call) + 1, call]),
      { head: head ?? NAMED },
    ),
  ),
);

const invalid: InvalidCase[] = [
  invalid1(
    'v.parse inside an op with decode imported and use destructured',
    ['op()(async ({ use }) => {', '  const user = v.parse(User, body)', '  return user', '})'],
    [
      [
        2,
        16,
        'v.parse(User, body)',
        [
          'op()(async ({ use }) => {',
          '  const user = await use(decode(User)(body))',
          '  return user',
          '})',
        ],
      ],
    ],
    { head: WITH_DECODE },
  ),
  invalid1(
    'a whole context parameter uses ctx.use',
    ['op()(async (ctx) => {', '  return v.parse(Order, input)', '})'],
    [
      [
        2,
        10,
        'v.parse(Order, input)',
        ['op()(async (ctx) => {', '  return await ctx.use(decode(Order)(input))', '})'],
      ],
    ],
    { head: WITH_DECODE },
  ),
  invalid1(
    'an aliased decode keeps its local name',
    ['op()(async ({ use }) => {', '  const item = v.parse(Item, raw)', '  return item', '})'],
    [
      [
        2,
        16,
        'v.parse(Item, raw)',
        [
          'op()(async ({ use }) => {',
          '  const item = await use(decodeWith(Item)(raw))',
          '  return item',
          '})',
        ],
      ],
    ],
    { head: [OP, V, "import { decode as decodeWith } from '@better-effect/schema';", ...DECLS] },
  ),
  invalid1(
    'a named parse import without decode is reported without a suggestion',
    ['op()(async ({ use }) => {', '  const user = parse(User, body)', '  return user', '})'],
    [[2, 16, 'parse(User, body)']],
    { head: [OP, "import { parse } from 'valibot';", ...DECLS] },
  ),
  invalid1(
    'an aliased parse import is followed by its exported name',
    ['op()(async () => {', '  return readInput(Payload, data)', '})'],
    [[2, 10, 'readInput(Payload, data)']],
    { head: [OP, "import { parse as readInput } from 'valibot';", ...DECLS] },
  ),
  invalid1(
    'decode imported but use not reachable gives no suggestion',
    ['op()(async ({ signal }) => {', '  return v.parse(User, body)', '})'],
    [[2, 10, 'v.parse(User, body)']],
    { head: WITH_DECODE },
  ),
  invalid1(
    'parseAsync and parser are reported without a suggestion',
    [
      'op()(async ({ use }) => {',
      '  const a = await v.parseAsync(User, body)',
      '  const check = v.parser(User)',
      '  return [a, check]',
      '})',
    ],
    [
      [2, 19, 'v.parseAsync(User, body)'],
      [3, 17, 'v.parser(User)'],
    ],
    { head: WITH_DECODE },
  ),
  invalid1(
    'a parse with a config argument gets no suggestion',
    ['op()(async ({ use }) => {', '  return v.parse(User, body, { abortEarly: true })', '})'],
    [[2, 10, 'v.parse(User, body, { abortEarly: true })']],
    { head: WITH_DECODE },
  ),
  invalid1(
    'a parse in a callback inside the op body is still inside the op',
    ['op()(async ({ use }) => {', '  return rows.map(async (row) => v.parse(Row, row))', '})'],
    [
      [
        2,
        34,
        'v.parse(Row, row)',
        [
          'op()(async ({ use }) => {',
          '  return rows.map(async (row) => await use(decode(Row)(row)))',
          '})',
        ],
      ],
    ],
    { head: WITH_DECODE },
  ),
  invalid1(
    'an op nested in an op reports the call once',
    [
      'op()(async ({ use }) => {',
      '  const inner = op()(async () => {',
      '    return v.parse(Mail, raw)',
      '  })',
      '  return await use(inner)',
      '})',
    ],
    [[3, 12, 'v.parse(Mail, raw)']],
  ),
  invalid1(
    'the modules option replaces the default list',
    [
      'op()(async () => {',
      '  const a = s.parse(User, body)',
      '  const b = v.parse(User, body)',
      '  return [a, b]',
      '})',
    ],
    [[2, 13, 's.parse(User, body)']],
    {
      head: [OP, V, "import * as s from './schema.ts';", ...DECLS],
      options: [{ modules: ['./schema.ts'] }],
    },
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    ['op()(async ({ use }) => {', '  const form = v.parse(Form, fields)', '  return form', '})'],
    [
      [
        2,
        16,
        'v.parse(Form, fields)',
        [
          'op()(async ({ use }) => {',
          '  const form = await use(decode(Form)(fields))',
          '  return form',
          '})',
        ],
      ],
    ],
    { head: WITH_DECODE },
  ),
  ...noAwaitCases,
  withoutSuggestion(
    invalid1(
      '[SPW-76] a default of the op body itself gets no suggestion',
      ['op()(async ({ use }, x = parse(User, input)) => x)'],
      [[1, 26, 'parse(User, input)']],
      { head: NAMED },
    ),
  ),
  invalid1(
    '[SPW-77] [regression] an async function in the op keeps the suggestion',
    [
      'op()(async ({ use }) => {',
      '  const read = async () => { return parse(User, input) }',
      '  return read',
      '})',
    ],
    [
      [
        2,
        37,
        'parse(User, input)',
        [
          'op()(async ({ use }) => {',
          '  const read = async () => { return await use(decode(User)(input)) }',
          '  return read',
          '})',
        ],
      ],
    ],
    { head: NAMED },
  ),
  invalid1(
    '[SPW-78] [regression] an async function inside a default keeps the suggestion',
    [
      'op()(async ({ use }) => {',
      '  function read(x = async () => parse(User, input)) { return x }',
      '  return read',
      '})',
    ],
    [
      [
        2,
        33,
        'parse(User, input)',
        [
          'op()(async ({ use }) => {',
          '  function read(x = async () => await use(decode(User)(input))) { return x }',
          '  return read',
          '})',
        ],
      ],
    ],
    { head: NAMED },
  ),
];

runRuleCases(NAME, noThrowingParseRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-throwing-parse options', () => {
  it('[no-throwing-parse] accepts no option and a list of module names', () => {
    expect(acceptsOptions(NAME, noThrowingParseRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noThrowingParseRule, [{ modules: ['./schema.ts'] }])).toBe(true);
  });
  it('[no-throwing-parse] rejects a string, an empty entry and an unknown key', () => {
    expect(acceptsOptions(NAME, noThrowingParseRule, [{ modules: 'valibot' }])).toBe(false);
    expect(acceptsOptions(NAME, noThrowingParseRule, [{ modules: [''] }])).toBe(false);
    expect(acceptsOptions(NAME, noThrowingParseRule, [{ packages: [] }])).toBe(false);
  });
});
