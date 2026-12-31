import { assert, describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { SAMPLE_FILE, lint, reportsOf } from './support/module-state-lint.ts';
import type { Report } from './support/module-state-lint.ts';

type MessageId =
  | 'moduleLet'
  | 'unfrozenLiteral'
  | 'mutableCollection'
  | 'statefulRegex'
  | 'unfrozenRegex'
  | 'opaqueValue';

type Expected = readonly [id: MessageId, at: string, after?: string];

type Typed = readonly [type: string, value: string];

type Rewrite = readonly [source: string, expected: string];

const LITERAL = 'Any caller can change this module-level object or array. Fix: ';
const REGEX =
  'Any caller can change this module-level regular expression. Fix: wrap it in `Object.freeze`';
const ADD_CONST = 'add `as const`';
const WRAP = 'wrap it in `Object.freeze`, and each nested literal too';
const MOVE = 'create it inside the function that changes it';
const TYPE = 'give it a type that is `readonly` at every level';
const FIX_COMMAND = '. For a mechanical fix, run pnpm nx run tools:module-state -- --fix <file>';
const NO_FIX = '. No mechanical fix applies here';
const HAND_REPAIR =
  '. No mechanical fix applies here. If nothing changes the value, wrap it by hand. If this module changes it, create it inside the function, op or scope that changes it';
const LISTED = 'packages/a/src/index.ts';
const VIRTUAL_FILE = '/virtual/sample.ts';

function positionOf(code: string, [id, at, after]: Expected): Report {
  const from = after === undefined ? 0 : code.indexOf(after) + after.length;
  const index = code.indexOf(at, from);
  assert(index >= 0, `the source does not hold ${at}`);
  const before = code.slice(0, index).split('\n');
  return [id, before.length, (before.at(-1) ?? '').length + 1];
}

function expectReports(
  code: string,
  published: readonly string[],
  ...expected: readonly Expected[]
): void {
  expect(reportsOf(code, SAMPLE_FILE, published), code).toStrictEqual(
    expected.map((entry) => positionOf(code, entry)),
  );
}

function expectSilent(...sources: readonly string[]): void {
  for (const code of sources) expectReports(code, []);
}

function applyFixes(code: string, published: readonly string[]): string {
  const fixes = lint(code, SAMPLE_FILE, published).flatMap((message) =>
    message.fix === undefined ? [] : [message.fix],
  );
  return fixes
    .toSorted((left, right) => right.range[0] - left.range[0])
    .reduce(
      (text, { range, text: added }) => text.slice(0, range[0]) + added + text.slice(range[1]),
      code,
    );
}

function expectRewrites(table: readonly Rewrite[], published: readonly string[]): void {
  for (const [source, expected] of table) {
    expect(applyFixes(source, published), source).toBe(expected);
    expect(applyFixes(expected, published), expected).toBe(expected);
    expect(reportsOf(expected, SAMPLE_FILE, published), expected).toStrictEqual([]);
  }
}

function messagesOf(code: string, published: readonly string[] = []) {
  return lint(code, SAMPLE_FILE, published).map((message) => [
    message.messageId,
    message.fix !== undefined,
    message.message,
  ]);
}

function errorsOf(code: string): readonly number[] {
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ESNext,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const fromDisk = host.getSourceFile.bind(host);
  host.getSourceFile = (name, version) =>
    name === VIRTUAL_FILE ? ts.createSourceFile(name, code, version) : fromDisk(name, version);
  const program = ts.createProgram([VIRTUAL_FILE], options, host);
  return ts.getPreEmitDiagnostics(program).map((diagnostic) => diagnostic.code);
}

describe('no-module-state on readonly constants', () => {
  it('[MS-4590-1] a private constant with a readonly type, as const or a plain regular expression is accepted', () => {
    expectSilent(
      "const NAMES: readonly string[] = ['a'];",
      'const LIMITS = { a: 1 } as const;',
      'const WORD = /a+/u;',
      'const WORD = /a+/imsu;',
      'const TABLE = { a: { b: [1] } } as const;',
      'const A: readonly number[] = [1], B = { b: [2] } as const;',
      'class Holder { static readonly items = [1] as const; }',
      'class Holder { static readonly list: readonly number[] = [1]; }',
      'class Holder { static readonly word = /a+/u; }',
    );
  });

  it('[MS-4590-2] [regression] a published constant still needs Object.freeze, also for nested literals', () => {
    const published = ['NAMES', 'LIMITS', 'WORD'];
    expect(messagesOf("export const NAMES: readonly string[] = ['a'];", published)).toStrictEqual([
      ['unfrozenLiteral', true, `${LITERAL}${WRAP}${FIX_COMMAND}`],
    ]);
    expect(messagesOf('export const WORD = /a+/u;', published)).toStrictEqual([
      ['unfrozenRegex', true, `${REGEX}${FIX_COMMAND}`],
    ]);
    expectRewrites(
      [
        [
          "export const NAMES: readonly string[] = ['a'];",
          "export const NAMES: readonly string[] = Object.freeze(['a']);",
        ],
        [
          'export const LIMITS = { a: { b: [1] } } as const;',
          'export const LIMITS = Object.freeze({ a: Object.freeze({ b: Object.freeze([1]) }) } as const);',
        ],
        ['export const WORD = /a+/u;', 'export const WORD = Object.freeze(/a+/u);'],
      ],
      published,
    );
    expectReports(
      'export const LIMITS: Readonly<{ a: readonly number[] }> = Object.freeze({ a: [1] });',
      published,
      ['unfrozenLiteral', '[1]'],
    );
  });

  it('[MS-4590-3] a type that is readonly at every level accepts the outer and the inner literals', () => {
    const table: readonly Typed[] = [
      ['readonly string[]', "['a']"],
      ['readonly (readonly number[])[]', '[[1]]'],
      ['readonly [string, number]', "['a', 1]"],
      ['readonly []', '[]'],
      ['ReadonlyArray<string>', "['a']"],
      ['Readonly<string[]>', "['a']"],
      ['Readonly<[string, number]>', "['a', 1]"],
      ['Readonly<{ a: number }>', '{ a: 1 }'],
      ['{ readonly a: number }', '{ a: 1 }'],
      ['{ readonly a?: number }', '{ a: 1 }'],
      ['{ readonly a: { readonly b: readonly number[] } }', '{ a: { b: [1] } }'],
      ['{ readonly [key: string]: number; readonly a: number }', '{ a: 1 }'],
      ['ReadonlyArray<Readonly<{ a: number }>>', '[{ a: 1 }]'],
      ['{ readonly a: ReadonlySet<string> }', '{ a: OTHER }'],
      ['readonly ReadonlyMap<string, number>[]', '[OTHER]'],
      ['{ readonly a: number } & { readonly b: number }', '{ a: 1, b: 2 }'],
      ['readonly string[] | readonly number[]', "['a']"],
      ['Readonly<{ a: number } | { b: number }>', '{ a: 1 }'],
      ['Readonly<{ a: number } & { b: number }>', '{ a: 1, b: 2 }'],
    ];
    expectSilent(...table.map(([type, value]) => `const X: ${type} = ${value};`));
  });

  it('[MS-4590-4] [regression] a type with a mutable part at any depth reports the outer literal', () => {
    const table: readonly Typed[] = [
      ['string[]', "['a']"],
      ['string[]', '[]'],
      ['[string, number]', "['a', 1]"],
      ['Array<string>', "['a']"],
      ['readonly string[][]', "[['a']]"],
      ['Readonly<string[][]>', "[['a']]"],
      ['ReadonlyArray<string[]>', "[['a']]"],
      ['Readonly<{ a: string[] }>', "{ a: ['a'] }"],
      ['{ a: number }', '{ a: 1 }'],
      ['{ readonly a: number; b: number }', '{ a: 1, b: 2 }'],
      ['{ readonly a: number } & { b: number }', '{ a: 1, b: 2 }'],
      ['readonly string[] | string[]', "['a']"],
      ['readonly (string[] | number)[]', "[['a'], 1]"],
      ['{ readonly [key: string]: string[] }', "{ a: ['a'] }"],
    ];
    for (const [type, value] of table) {
      expectReports(`const X: ${type} = ${value};`, [], ['unfrozenLiteral', value, '= ']);
    }
  });

  it('[MS-4590-5] a type that the rule does not see protects nothing, and a declared type wins over as const', () => {
    const table: readonly Typed[] = [
      ['Table', '{ a: { b: 1 } }'],
      ['Table', '{ a: 1 } as const'],
      ['any', '[1]'],
      ['unknown', '[1]'],
      ['unknown', '[1] as const'],
      ['object', '{ a: 1 }'],
      ['{}', '{ a: 1 }'],
      ['Readonly<{}>', '{ a: 1 }'],
      ['Readonly<unknown>', '{ a: 1 }'],
      ['Readonly', '{ a: 1 }'],
      ['typeof other', '{ a: 1 }'],
      ['Lib.Readonly<{ a: number }>', '{ a: 1 }'],
      ['Record<string, number>', '{ a: 1 }'],
      ['readonly number[] | Table', '[1]'],
    ];
    for (const [type, value] of table) {
      expectReports(`const X: ${type} = ${value};`, [], ['unfrozenLiteral', value, '= ']);
    }
    expectReports('const X = { a: 1 } as Table;', [], ['unfrozenLiteral', '{']);
    expectReports('const X: readonly Row[] = [{ n: 1 }];', [], ['unfrozenLiteral', '{ n']);
    expectReports('const X: Readonly<Row> = { a: [1] };', [], ['unfrozenLiteral', '[1]']);
    expectReports(
      'const X: Readonly<{ a: unknown }> = { a: [1] };',
      [],
      ['unfrozenLiteral', '[1]'],
    );
    expectReports(
      'const X: { readonly a: unknown } = { a: { b: 1 } };',
      [],
      ['unfrozenLiteral', '{ b', '= '],
    );
    expectReports('const X: readonly unknown[] = [[1]];', [], ['unfrozenLiteral', '[1]']);
  });

  it('[MS-4590-6] [regression] a readonly name that a type, an interface, a class or an import binds does not count', () => {
    const list = "const X: ReadonlyArray<string> = ['a'];";
    const record = 'const X: Readonly<{ a: number }> = { a: 1 };';
    for (const binding of [
      'type ReadonlyArray<T> = T[];',
      'class ReadonlyArray<T> {}',
      "import type { ReadonlyArray } from './fake.ts';",
      "import type { List as ReadonlyArray } from './fake.ts';",
    ]) {
      expectReports(`${binding}\n${list}`, [], ['unfrozenLiteral', "['a']"]);
    }
    for (const binding of [
      'interface Readonly<T> { value: T }',
      "import { Readonly } from './fake.ts';",
    ]) {
      expectReports(`${binding}\n${record}`, [], ['unfrozenLiteral', '{ a: 1 }']);
    }
    expectReports(
      "const Outer = class ReadonlyArray { static readonly items: ReadonlyArray<string> = ['a']; };",
      [],
      ['unfrozenLiteral', "['a']"],
    );
  });

  it('[MS-4590-7] as const protects elements, properties and spreads, and stops at ??, a conditional, a call and satisfies', () => {
    expectSilent(
      'const X = <const>[[1]];',
      'const X = ({ a: [1] }) as const;',
      'const X = ({ a: [1] } as const) satisfies object;',
      "const X = ['a', ...['b']] as const;",
      'const X = { ...{ a: [1] } } as const;',
    );
    expectReports('const X = { a: other ?? [1] } as const;', [], ['unfrozenLiteral', '[1]']);
    expectReports(
      'const X = { a: flag ? [1] : [2] } as const;',
      [],
      ['unfrozenLiteral', '[1]'],
      ['unfrozenLiteral', '[2]'],
    );
    expectReports(
      'const X = { a: Object.freeze([{ b: 1 }]) } as const;',
      [],
      ['unfrozenLiteral', '{ b'],
    );
    expectReports(
      'const X = { a: [1] satisfies number[] } as const;',
      [],
      ['unfrozenLiteral', '[1]'],
    );
    expectReports('const X = { p: /a/g } as const;', [], ['statefulRegex', '/a/']);
  });

  it('[MS-4590-8] the fix writes as const or a freeze on a private constant, and a second run changes nothing', () => {
    expectRewrites(
      [
        [
          "const X = ['a', 'b'];\nfunction show() { return X.join('-'); }",
          "const X = ['a', 'b'] as const;\nfunction show() { return X.join('-'); }",
        ],
        [
          'const X = { a: 1 };\nfunction over(n: number) { return n > X.a && X.a * 2 + 1 >= n; }',
          'const X = { a: 1 } as const;\nfunction over(n: number) { return n > X.a && X.a * 2 + 1 >= n; }',
        ],
        [
          'const A = [[1]], B = { b: { c: 2 } };',
          'const A = [[1]] as const, B = { b: { c: 2 } } as const;',
        ],
        ["const X = 'a' + ['b'];", "const X = 'a' + (['b'] as const);"],
        ["const X = ['a'] /* kept */;", "const X = ['a'] as const /* kept */;"],
        ["const X = [\r\n  'a',\r\n];", "const X = [\r\n  'a',\r\n] as const;"],
        ['const X: Table = { a: 1 };', 'const X: Table = Object.freeze({ a: 1 });'],
        [
          'const X = { a: 1 } satisfies object;',
          'const X = Object.freeze({ a: 1 } satisfies object);',
        ],
        ['const X = Object.freeze({ a: [1] });', 'const X = Object.freeze({ a: [1] as const });'],
      ],
      [],
    );
  });

  it('[MS-4590-9] a use that the narrower type can break, a write or a mutable type gets one message and no fix', () => {
    const list = 'const X = [1];';
    const table = 'const X = { a: 1 };';
    const rows: readonly (readonly [label: string, source: string, action: string])[] = [
      ['includes', `${list}\nfunction has(n: number) { return X.includes(n); }`, TYPE],
      ['equality', `${table}\nfunction is(n: number) { return X.a === n; }`, TYPE],
      ['index', `${list}\nfunction first() { return X[0]; }`, TYPE],
      ['computed member', `${table}\nfunction next() { return X['a'] + 1; }`, TYPE],
      ['typeof', `${list}\ntype Item = typeof X;`, TYPE],
      ['export list', `${list}\nexport { X };`, TYPE],
      ['export const', 'export const X = [1];', TYPE],
      ['passed on', `${list}\nfunction send() { return use(X); }`, TYPE],
      ['new name', `${list}\nconst alias = X;`, TYPE],
      ['this', 'const X = { n: 1, get size() { return this.n; } };', TYPE],
      ['mutable list type', 'const X: number[] = [1];', TYPE],
      ['nested mutable list type', 'const X: readonly number[][] = [[1]];', TYPE],
      ['nested literal below a named type', 'const X: Table = { a: { b: 1 } };', TYPE],
      ['push', `${list}\nX.push(2);`, MOVE],
      ['member write', `${table}\nX.a = 2;`, MOVE],
    ];
    for (const [label, source, action] of rows) {
      expect(messagesOf(source), label).toStrictEqual([
        ['unfrozenLiteral', false, `${LITERAL}${action}${NO_FIX}`],
      ]);
    }
  });

  it('[MS-4590-10] each message of a private constant names one action, and the published texts stay', () => {
    expect(messagesOf('const X = [1];')).toStrictEqual([
      ['unfrozenLiteral', true, `${LITERAL}${ADD_CONST}${FIX_COMMAND}`],
    ]);
    expect(messagesOf('const X: Table = { a: 1 };')).toStrictEqual([
      ['unfrozenLiteral', true, `${LITERAL}${WRAP}${FIX_COMMAND}`],
    ]);
    expect(messagesOf('const X = [1];\nX.push(2);')).toStrictEqual([
      ['unfrozenLiteral', false, `${LITERAL}${MOVE}${NO_FIX}`],
    ]);
    expect(messagesOf('const X: number[] = [1];')).toStrictEqual([
      ['unfrozenLiteral', false, `${LITERAL}${TYPE}${NO_FIX}`],
    ]);
    expect(messagesOf('export default { a: 1 };')).toStrictEqual([
      ['unfrozenLiteral', true, `${LITERAL}${WRAP}${FIX_COMMAND}`],
    ]);
    expect(messagesOf('const X = [1];\nX.push(2);', ['X'])).toStrictEqual([
      ['unfrozenLiteral', false, `${LITERAL}${WRAP}${HAND_REPAIR}`],
    ]);
  });

  it('[MS-4590-11] [regression] a value that is frozen at every level passes, published or not', () => {
    const published = ['X', 'default'];
    for (const code of [
      'const X = Object.freeze({ a: Object.freeze([1]) });',
      'export const X = Object.freeze([Object.freeze({ n: 1 })]);',
      'const X = Object.freeze(/a+/u);',
      'export const X = Object.freeze({ word: Object.freeze(/a+/u) });',
      "const X: ReadonlySet<string> = Object.freeze(new Set(['a']));",
      'export default Object.freeze({ a: 1 });',
    ]) {
      expectReports(code, published);
    }
    expectReports('const X = Object.freeze({ word: /a+/u });', []);
  });

  it('[MS-4590-12] [regression] a stateful expression, a let or var, a bare collection and a writable static keep their findings', () => {
    expectReports('const word = /a+/g;', [], ['statefulRegex', '/a+']);
    expectReports('const word = /a+/y as const;', [], ['statefulRegex', '/a+']);
    expectReports('const word: RegExp = /a+/g;', [], ['statefulRegex', '/a+']);
    expectReports("let names: readonly string[] = ['a'];", [], ['moduleLet', 'names']);
    expectReports('var limits = { a: 1 } as const;', [], ['moduleLet', 'limits']);
    expectReports('const seen = new Set<string>();', [], ['mutableCollection', 'new']);
    expectReports('const byKey = new Map<string, number>();', [], ['mutableCollection', 'new']);
    for (const field of [
      'static items: readonly number[] = [1];',
      'static items = [1] as const;',
      'static accessor items: readonly number[] = [1];',
      'static accessor items = [1] as const;',
    ]) {
      expect(messagesOf(`class Holder { ${field} }`), field).toStrictEqual([
        ['unfrozenLiteral', false, `${LITERAL}${WRAP}${HAND_REPAIR}`],
      ]);
    }
    for (const field of ['static word = /a/u;', 'static accessor word = /a/u;']) {
      expect(messagesOf(`class Holder { ${field} }`), field).toStrictEqual([
        ['unfrozenRegex', false, `${REGEX}${HAND_REPAIR}`],
      ]);
    }
  });

  it('[MS-4590-13] a name is published only in its listed file, and a static field counts with its class', () => {
    const code = "export const NAMES: readonly string[] = ['a'];";
    const report = positionOf(code, ['unfrozenLiteral', "['a']"]);
    expect(reportsOf(code, LISTED, ['NAMES'], LISTED)).toStrictEqual([report]);
    expect(reportsOf(code, `repo/${LISTED}`, ['NAMES'], LISTED)).toStrictEqual([report]);
    expect(reportsOf(code, 'packages/b/src/index.ts', ['NAMES'], LISTED)).toStrictEqual([]);
    expect(reportsOf(code, `x${LISTED}`, ['NAMES'], LISTED)).toStrictEqual([]);
    expectReports(code, ['OTHER']);
    expectReports(
      'export const [first, second]: readonly number[] = [1, 2];',
      ['second'],
      ['unfrozenLiteral', '[1, 2]'],
    );
    const holder = 'export default class Holder { static readonly items = [1] as const; }';
    expectReports(holder, ['Holder'], ['unfrozenLiteral', '[1]']);
    expectReports(holder, ['default'], ['unfrozenLiteral', '[1]']);
    expectReports(holder, ['items']);
  });

  it('[MS-4590-14] as const counts only as an assertion, and a non-null assertion stays opaque', () => {
    expectSilent('const X = { a: 1 } as /* kept */ const;');
    expectReports('const X = { a: 1 } /* as const */;', [], ['unfrozenLiteral', '{']);
    expectReports("const X = ['as const'];", [], ['unfrozenLiteral', '[']);
    expectReports('const X = { a: 1 }!;', [], ['opaqueValue', '{']);
  });

  it('[MS-4590-15] the program that the fix writes compiles, and as const beside includes does not', () => {
    const uses = [
      'export function show(n: number): string {',
      '  const over = n > LIMITS.max || LIMITS.min * 2 >= n;',
      "  return NAMES.join('-') + String(over) + String(LIMITS.min + n);",
      '}',
    ].join('\n');
    const source = `const NAMES = ['a', 'b'];\nconst LIMITS = { min: 1, max: 9 };\n${uses}`;
    const repaired = applyFixes(source, []);
    expect(repaired).toBe(
      `const NAMES = ['a', 'b'] as const;\nconst LIMITS = { min: 1, max: 9 } as const;\n${uses}`,
    );
    expect(errorsOf(repaired)).toStrictEqual([]);
    expect(
      errorsOf(
        "const NAMES = ['a'] as const;\nexport const has = (text: string): boolean => NAMES.includes(text);",
      ),
    ).toStrictEqual([2345]);
  });

  it('[MS-4590-16] a value of a readonly name hides nothing, and a local type of that name hides a collection type', () => {
    expectSilent(
      "const ReadonlyArray = 1;\nconst X: ReadonlyArray<string> = ['a'];",
      'const Readonly = 2;\nconst X: Readonly<{ a: number }> = { a: 1 };',
    );
    expectReports(
      'type ReadonlyMap<K, V> = Map<K, V>;\nconst byKey: ReadonlyMap<string, number> = new Map();',
      [],
      ['mutableCollection', 'new Map'],
    );
    expectReports(
      'interface ReadonlySet<T> { add(value: T): void }\nconst seen: ReadonlySet<string> = new Set();',
      [],
      ['mutableCollection', 'new Set'],
    );
  });

  it('[MS-4590-17] a regular expression inside a published literal needs its own freeze', () => {
    const published = ['X'];
    expect(messagesOf('export const X = Object.freeze({ word: /a+/u });', published)).toStrictEqual(
      [['unfrozenRegex', true, `${REGEX}${FIX_COMMAND}`]],
    );
    expectReports('export const X = { word: /a+/u };', published, ['unfrozenLiteral', '{']);
    expectRewrites(
      [
        [
          'export const X = { word: /a+/u };',
          'export const X = Object.freeze({ word: Object.freeze(/a+/u) });',
        ],
        [
          'export const X = Object.freeze({ word: /a+/u });',
          'export const X = Object.freeze({ word: Object.freeze(/a+/u) });',
        ],
        ['export const X = [/a+/u];', 'export const X = Object.freeze([Object.freeze(/a+/u)]);'],
        [
          'export const X = Object.freeze([/a+/u]);',
          'export const X = Object.freeze([Object.freeze(/a+/u)]);',
        ],
      ],
      published,
    );
    expectReports('export const X = Object.freeze({ word: /a+/g });', published, [
      'statefulRegex',
      '/a+',
    ]);
    expectSilent('const X = { word: /a+/u } as const;', 'const X = Object.freeze([/a+/u]);');
  });
});
