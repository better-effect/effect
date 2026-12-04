import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noThrowingParseRule } from '../../src/rules/no-throwing-parse.ts';

// The rule never autofixes (`output: null`); the one editor suggestion `useDecode` is asserted per report with
// the complete suggested output (the `suggestions` key is omitted when the feature says none is offered). The
// feature shows each source without imports (stated in the Background): every case prepends a head and the
// positions below are the feature's positions shifted by the head length. Dormant branch (`decode`) uses the
// documented module name `@better-effect/schema`. Each expected report names the text it covers; `invalid1`
// checks that text at the position, so a wrong column fails at load. Syntax only, so no typed table. The harness
// adds no idempotency case for suggestions, so the second-pass scenario is a valid case with the suggested output.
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

/** One expected report: position, covered text, and the suggested body when a suggestion is offered. */
type Hit = readonly [line: number, column: number, covering: string, fixed?: readonly string[]];

function reports(
  head: readonly string[],
  body: readonly string[],
  hits: readonly Hit[],
): ExpectedReport[] {
  return hits.map(([line, column, covering, fixed]) => {
    const row = body[line - 1] ?? '';
    if (!row.startsWith(covering, column - 1)) {
      throw new Error(`bad position ${String(line)}:${String(column)} "${covering}"`);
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
