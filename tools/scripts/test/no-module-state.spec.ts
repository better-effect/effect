import { assert, describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../../lint-local/plugin.ts';

const RULE_NAME = 'no-module-state';
const RULE_ID = `local/${RULE_NAME}`;

type MessageId =
  | 'moduleLet'
  | 'unfrozenLiteral'
  | 'mutableCollection'
  | 'statefulRegex'
  | 'unfrozenRegex'
  | 'opaqueValue';

type Expected = readonly [id: MessageId, at: string, after?: string];

type Report = readonly [id: string, line: number, column: number];

function isEslintPlugin(value: unknown): value is ESLint.Plugin {
  return typeof value === 'object' && value !== null && 'rules' in value;
}

function lint(code: string): readonly Linter.LintMessage[] {
  const rule: unknown = Reflect.get(plugin.rules, RULE_NAME);
  expect(rule, `the plugin has the rule ${RULE_NAME}`).toBeDefined();
  const registered: unknown = plugin;
  assert(isEslintPlugin(registered), 'the local plugin has no rules');
  const config: Linter.Config = {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { local: registered },
    rules: { [RULE_ID]: 'error' },
  };
  return new Linter({ configType: 'flat' }).verify(code, [config], { filename: 'sample.ts' });
}

function reportsOf(code: string): readonly Report[] {
  return lint(code).map((message): Report => {
    const id = message.ruleId === RULE_ID ? message.messageId : undefined;
    return [id ?? message.message, message.line, message.column];
  });
}

function positionOf(code: string, [id, at, after]: Expected): Report {
  const from = after === undefined ? 0 : code.indexOf(after) + after.length;
  const index = code.indexOf(at, from);
  assert(index >= 0, `the source does not hold ${at}`);
  const before = code.slice(0, index).split('\n');
  return [id, before.length, (before.at(-1) ?? '').length + 1];
}

function reports(code: string, ...expected: readonly Expected[]): void {
  expect(reportsOf(code), code).toEqual(expected.map((entry) => positionOf(code, entry)));
}

function silent(...sources: readonly string[]): void {
  for (const code of sources) reports(code);
}

const LITERAL_MESSAGE =
  'Any caller can change this module-level object or array. Fix: wrap it in `Object.freeze`, and each nested literal too';
const REGEX_MESSAGE =
  'Any caller can change this module-level regular expression. Fix: wrap it in `Object.freeze`';
const FIX_COMMAND = '. For a mechanical fix, run pnpm nx run tools:module-state -- --fix <file>';

type Rewrite = readonly [source: string, expected: string];

type Carried = readonly [label: string, literal: string, rest: string];

function applyFixes(code: string): string {
  const fixes = lint(code).flatMap((message) => (message.fix === undefined ? [] : [message.fix]));
  return fixes
    .toSorted((left, right) => right.range[0] - left.range[0])
    .reduce(
      (text, { range, text: wrap }) => text.slice(0, range[0]) + wrap + text.slice(range[1]),
      code,
    );
}

function firstLine(code: string): readonly Linter.LintMessage[] {
  return lint(code).filter((message) => message.line === 1 && message.messageId !== 'moduleLet');
}

function rewrites(table: readonly Rewrite[]): void {
  for (const [source, expected] of table) {
    expect(applyFixes(source), source).toBe(expected);
    expect(reportsOf(expected), expected).toEqual([]);
  }
}

function keepsFix(table: readonly Carried[]): void {
  for (const [label, literal, rest] of table) {
    const code = `const X = ${literal};\n${rest}`;
    expect(
      firstLine(code).map((message) => message.fix !== undefined),
      label,
    ).toEqual([true]);
    expect(applyFixes(code).split('\n')[0], label).toBe(`const X = Object.freeze(${literal});`);
  }
}

function dropsFix(table: readonly Carried[]): void {
  for (const [label, literal, rest] of table) {
    const messages = firstLine(`const X = ${literal};\n${rest}`);
    expect(
      messages.map((message) => message.messageId),
      label,
    ).toEqual(['unfrozenLiteral']);
    expect(
      messages.map((message) => message.fix),
      label,
    ).toEqual([undefined]);
  }
}

const LIST = '[{ n: 1 }]';
const TABLE = '{ a: [{ n: 1 }], count: 0 }';

const WRITTEN: readonly Carried[] = [
  ['push', LIST, 'X.push({ n: 2 });'],
  ['nested sort', TABLE, 'X.a.sort();'],
  ['member assignment', TABLE, 'X.a = [];'],
  ['compound assignment', TABLE, 'X.count += 1;'],
  ['update', TABLE, 'X.count++;'],
  ['delete', TABLE, 'delete X.count;'],
  ['array destructuring target', LIST, '[X[0]] = pair;'],
  ['object destructuring target', TABLE, '({ a: X.a } = other);'],
  ['for-of member head', TABLE, 'for (X.key of list) {}'],
  ['Object.assign', TABLE, 'Object.assign(X, other);'],
  ['Reflect.set', TABLE, "Reflect.set(X, 'count', 1);"],
  ['through as', LIST, '(X as unknown[]).push(1);'],
  ['through non-null', LIST, 'X!.push(1);'],
  ['alias', LIST, "const alias = X;\nalias.push('entry');"],
  ['alias of an alias', LIST, 'const first = X;\nconst second = first;\nsecond.push(1);'],
  ['alias in a function', LIST, 'function add() {\n  const alias = X;\n  alias.push(1);\n}'],
  ['alias behind a branch', TABLE, 'const alias = flag ? X.a : [];\nalias.push(1);'],
  ['alias behind ??', LIST, 'const alias = other ?? X;\nalias.push(1);'],
  ['destructured binding', TABLE, 'const { a } = X;\na.push(1);'],
  ['declarator default', '[]', 'const { list = X } = {};\nlist.push(1);'],
  ['parameter default', '[]', 'function add(list = X) {\n  list.push(1);\n}'],
  ['arrow parameter default', '[]', 'const add = (list = X) => {\n  list.push(1);\n};'],
  ['pattern parameter default', '[]', 'function add({ list = X } = {}) {\n  list.push(1);\n}'],
  ['typed pattern parameter', '{ a: [] }', 'function add({ a }: Table = X) {\n  a.push(1);\n}'],
  ['assigned default', '[]', 'let list;\n({ list = X } = {});\nlist.push(1);'],
  ['array pattern default', '[]', 'let list;\n[list = X] = [];\nlist.push(1);'],
  ['class field', '[]', 'class Holder {\n  items = X;\n  add() {\n    this.items.push(1);\n  }\n}'],
  ['static class field', '[]', 'class Holder {\n  static items = X;\n}'],
  ['accessor class field', '[]', 'class Holder {\n  accessor items = X;\n}'],
  [
    'member class field',
    LIST,
    'class Holder {\n  first = X[0];\n  add() {\n    this.first.n = 1;\n  }\n}',
  ],
  ['for-of over a declared head', LIST, 'let row;\nfor (row of X) row.n = 1;'],
  [
    'for-of into a member',
    LIST,
    'declare const held: { row: unknown };\nfor (held.row of X) held.row.n = 1;',
  ],
  ['sequence', LIST, '(0, X).push(1);'],
  ['await', LIST, 'async function go() {\n  (await X).push(1);\n}'],
  ['held by a literal', LIST, 'const { held } = { held: X };\nheld.push(1);'],
  ['array callback', '[]', '[X].forEach((t) => t.push(1));'],
  ['for-of variable', LIST, 'for (const row of X) row.n = 1;'],
  ['method callback', LIST, 'X.forEach((row) => {\n  row.n = 1;\n});'],
  ['shared nested value', '[]', 'const TABLE = { list: X };\nTABLE.list.push(1);'],
  [
    'shared nested value under freeze',
    '[]',
    'const TABLE = Object.freeze({ list: X });\nTABLE.list.push(1);',
  ],
  ['spread copy element', LIST, 'const copy = [...X];\ncopy[0].n = 1;'],
  ['object spread copy', '{ inner: { n: 1 } }', 'const copy = { ...X };\ncopy.inner.n = 1;'],
  ['stored in another slot', LIST, 'declare const holder: { slot: unknown };\nholder.slot = X;'],
];

const READ_ONLY: readonly Carried[] = [
  ['slice then sort', '[2, 1]', 'X.slice().sort();'],
  ['new Set', '[2, 1]', 'new Set(X);'],
  ['passed to a call', '[2, 1]', 'use(X);'],
  ['used as a key base', "{ a: 'k' }", 'other[X.a] = 1;'],
  ['copied by Object.assign', '{ a: 1 }', 'Object.assign({}, X);'],
  ['tested', '/a+/u', 'RE.test(text);'],
  ['read alias', '[1, 2]', 'const alias = X;\nuse(alias);'],
  ['spread copy written', '[1, 2]', 'const copy = [...X];\ncopy.push(1);'],
  ['literal read elsewhere', '[1, 2]', 'const holder = { list: X };\nuse(holder.other);'],
  [
    'default only read',
    '[1, 2]',
    'const { list = X, other = [] } = {};\nuse(list.length);\nother.push(1);',
  ],
  ['primitive counter', '{ n: 1 }', 'let count = X.n;\ncount += 1;'],
  ['callback only reads', '[1, 2]', 'X.forEach((n) => log(n));'],
  ['returned in a literal', '[1, 2]', 'const make = () => ({ spec: X });'],
  ['parameter default read', '[1, 2]', 'function read(options = X) {\n  return options.length;\n}'],
  ['field reads it', '[1, 2]', 'class Holder {\n  found = X.includes(1);\n}'],
  ['method reads it', '[1, 2]', 'class Holder {\n  size() {\n    return X.length;\n  }\n}'],
  ['for-in', '{ a: 1 }', 'for (const n in X) log(n);'],
  ['condition', '[1, 2]', 'if (X.includes(1)) go(X);'],
  ['for-of read', '[1, 2]', 'for (const n of X) log(n);'],
];

const WITHOUT_FIX: readonly (readonly [label: string, source: string])[] = [
  ['a mutable array annotation', 'const X: number[] = [1];'],
  ['a tuple annotation', 'const X: [number, number] = [1, 2];'],
  ['an Array annotation', 'const X: Array<number> = [1];'],
  ['an object destructuring declarator', 'const { a, b } = { a: 1, b: 2 };'],
  ['an array destructuring declarator', 'const [first] = [1];'],
  ['a method that uses this', 'const X = { count: 0, bump() { return this.count; } };'],
  ['an accessor that uses this', 'const X = { n: 1, get size() { return this.n; } };'],
  ['a static class field', 'class Holder { static items = [1]; }'],
  ['a module that binds Object', "import { Object } from './fake.ts';\nconst X = [1];"],
  ['a top-level let', 'let depth = 0;'],
  ['a collection', 'const seen = new Set();'],
  ['a stateful regular expression', 'const word = /a/g;'],
  ['a sticky regular expression', 'const word = /a/y;'],
  ['an opaque call', 'const made = create();'],
];

describe('no-module-state', () => {
  it('[MS-01] a top-level let or var is reported once, at its declarator', () => {
    reports('let depth = 0;', ['moduleLet', 'depth']);
    reports('var cache = {};', ['moduleLet', 'cache']);
    reports(
      'export let first = [], second = /a/g;',
      ['moduleLet', 'first'],
      ['moduleLet', 'second'],
    );
  });

  it('[MS-02] a module-scoped var is reported at any depth, a scoped one is not', () => {
    reports('if (ready) { var cache = new Map(); }', ['moduleLet', 'cache']);
    reports('for (var index = 0; index < 1; index += 1) {}', ['moduleLet', 'index']);
    reports('try { var handle = open(); } catch {}', ['moduleLet', 'handle']);
    reports('for (var key in {}) {}', ['moduleLet', 'key']);
    reports('for (var item of []) {}', ['moduleLet', 'item']);
    reports('while (ready) { var step = 1; }', ['moduleLet', 'step']);
    reports('do { var turn = 1; } while (ready);', ['moduleLet', 'turn']);
    reports('switch (mode) { case 1: var hit = 1; }', ['moduleLet', 'hit']);
    reports(
      'try {} catch { var caught = 1; } finally { var last = 1; }',
      ['moduleLet', 'caught'],
      ['moduleLet', 'last'],
    );
    reports('outer: { var labelled = 1; }', ['moduleLet', 'labelled']);
    reports('export var shared = 1;', ['moduleLet', 'shared']);
    silent(
      'function load() { if (ready) { var local = []; } }',
      '{ let scoped = []; }',
      'for (let index = 0; index < 1; index += 1) {}',
      'class Loader { static { var seen = []; } }',
      'declare namespace host { var flag: boolean; }',
      'declare global { var level: number; }\nexport {};',
    );
  });

  it('[MS-03] an object or array literal must be frozen, deeply', () => {
    reports('export const DEFAULTS = { retries: 3 };', ['unfrozenLiteral', '{']);
    reports("const NAMES = ['a', 'b'] as const;", ['unfrozenLiteral', '[']);
    reports('const LIMITS = Object.freeze({ inner: { a: 1 } });', ['unfrozenLiteral', '{ a: 1 }']);
    reports('const COPY = Object.freeze([...[1]]);', ['unfrozenLiteral', '[1]']);
    reports('const SHAPE = ({ a: 1 } as const) satisfies object;', ['unfrozenLiteral', '{']);
    silent(
      'const LIMITS = Object.freeze({ inner: Object.freeze({ a: 1 }), list: Object.freeze([1, 2]) });',
      'const SHAPE = Object.freeze({ a: 1 } as const);',
    );
  });

  it('[MS-04] a Map or Set needs its read-only annotation', () => {
    silent(
      "const seen: ReadonlySet<string> = new Set(['a']);",
      'const byKey: ReadonlyMap<string, number> = new Map();',
    );
    reports('const seen = new Set<string>();', ['mutableCollection', 'new Set']);
    reports('const owners = new WeakMap<object, string>();', ['mutableCollection', 'new WeakMap']);
    reports('const SHAPE = Object.freeze({ table: new Set() });', ['mutableCollection', 'new Set']);
  });

  it('[MS-05] a freeze never makes a collection acceptable', () => {
    for (const name of ['Map', 'Set', 'WeakMap', 'WeakSet']) {
      reports(`const table = Object.freeze(new ${name}());`, ['mutableCollection', 'new ']);
    }
    reports('const owners = Object.freeze(new globalThis.WeakMap<object, string>());', [
      'mutableCollection',
      'new ',
    ]);
    reports('const byKey = Object.freeze(new globalThis.Map<string, number>());', [
      'mutableCollection',
      'new ',
    ]);
    reports("const seen = globalThis.Object.freeze(new globalThis['Set']());", [
      'mutableCollection',
      'new ',
    ]);
    silent(
      'const byKey: ReadonlyMap<string, number> = Object.freeze(new Map());',
      'const byKey: ReadonlyMap<string, number> = new globalThis.Map();',
    );
    reports('const owners = Object.freeze(new registry.WeakMap());', ['opaqueValue', 'new ']);
  });

  it('[MS-06] regular expressions', () => {
    reports('const word = /a+/gu;', ['statefulRegex', '/a+']);
    reports('const word = Object.freeze(/x/y);', ['statefulRegex', '/x/']);
    reports('const SHAPE = Object.freeze({ pattern: /a+/g });', ['statefulRegex', '/a+']);
    reports('const word = /a+/u;', ['unfrozenRegex', '/a+']);
    silent('const word = Object.freeze(/a+/u);');
  });

  it('[MS-07] a call, a new or a tagged template must be frozen', () => {
    reports('export const rule = defineRule({});', ['opaqueValue', 'defineRule']);
    reports("const hash = createHash('sha256');", ['opaqueValue', 'createHash']);
    reports('const encoder = new TextEncoder();', ['opaqueValue', 'new ']);
    reports('const text = tag`value`;', ['opaqueValue', 'tag`']);
    silent(
      'const text = Object.freeze(tag`value`);',
      'const rule = Object.freeze(defineRule({}));',
      'const encoder = Object.freeze(new TextEncoder());',
      "const id = Symbol('id');",
      "const id = Symbol.for('x');",
    );
    reports('const copy = Object.freeze(...parts);', ['opaqueValue', 'Object.freeze']);
    reports('const copy = Object.freeze({}, {});', ['opaqueValue', 'Object.freeze']);
    reports('const none = Object.freeze();', ['opaqueValue', 'Object.freeze']);
  });

  it('[MS-08] a shadowed built-in name is not accepted', () => {
    const shadowed: readonly (readonly [binding: string, use: string, at: string])[] = [
      [
        "import { Object } from './fake.ts';",
        'export const LIMITS = Object.freeze({ max: 3 });',
        'Object.freeze',
      ],
      [
        'const Symbol = (name: string): string => name;',
        "export const ID = Symbol('id');",
        "Symbol('id')",
      ],
      ['class Map<K, V> {}', 'const byKey: ReadonlyMap<string, number> = new Map();', 'new Map'],
    ];
    for (const [binding, use, at] of shadowed) {
      reports(`${binding}\n${use}`, ['opaqueValue', at, binding]);
      silent(use);
    }
    const qualified = 'const owners = Object.freeze(new globalThis.WeakMap());';
    reports(`import { globalThis } from './fake.ts';\n${qualified}`, [
      'opaqueValue',
      'new globalThis',
    ]);
    reports(qualified, ['mutableCollection', 'new globalThis']);
    silent(
      "import { Object } from './fake.ts';\nexport const LIMITS = globalThis.Object.freeze({ max: 3 });",
      'const Registry = class Object { static cache = globalThis.Object.freeze({ hits: 0 }); };',
    );
    reports(
      'if (ready) { var Object = fake; }\nexport const LIMITS = Object.freeze({ max: 3 });',
      ['moduleLet', 'Object = fake'],
      ['opaqueValue', 'Object.freeze'],
    );
    reports(
      'const Registry = class Object { static freeze(value: unknown) { return value; } static cache = Object.freeze({ hits: 0 }); };',
      ['opaqueValue', 'Object.freeze'],
    );
    reports("const Outer = class Symbol { static Inner = class { static id = Symbol('id'); }; };", [
      'opaqueValue',
      "Symbol('id')",
    ]);
  });

  it('[MS-09] accepted forms, locals and static fields of module-level classes', () => {
    silent(
      "const LIMIT = 3;\nconst NAME = 'x';\nconst BIG = 1n;\nconst NONE = null;",
      'const plain = `value`;',
      'const greeting = `hello ${name}`;',
      'const ALIAS = OTHER;',
      'const sep = path.sep;',
      "const low = -1;\nconst total = 2 * 3;\nconst mode = DEBUG ? 'a' : 'b';\nconst on = DEBUG && true;",
      'const twice = (count: number) => count * 2;',
      'const load = function () {};',
      'function load() { const cache = new Map(); return cache; }',
      'class Loader { read() { const seen = []; return seen; } }',
      'export default function () {}',
      "export { byKey } from './ok.ts';",
      'class Registry { static readonly seen: ReadonlySet<string> = new Set(); }',
    );
    reports('export default { a: 1 };', ['unfrozenLiteral', '{']);
    reports('class Registry { static cache = new Map(); }', ['mutableCollection', 'new Map']);
    reports('export const Registry = class { static seen = new Set(); };', [
      'mutableCollection',
      'new Set',
    ]);
    reports('const Loader = enabled ? class { static cache = new Map(); } : undefined;', [
      'mutableCollection',
      'new Map',
    ]);
    reports('export default class { static accessor items = []; }', ['unfrozenLiteral', '[']);
  });

  it('[MS-10] a disable comment silences its line', () => {
    silent(`// eslint-disable-next-line ${RULE_ID} -- reason\nlet depth = 0;`);
    reports('// reason\nlet depth = 0;', ['moduleLet', 'depth']);
  });

  it('[MS-11] every message says what is wrong and how to fix it', () => {
    const messages = lint(
      [
        'let depth = 0;',
        'const SHAPE = {};',
        'const seen = new Set();',
        'const word = /a/g;',
        'const other = /a/;',
        'const made = create();',
      ].join('\n'),
    );
    expect(messages.map((message) => message.messageId)).toEqual([
      'moduleLet',
      'unfrozenLiteral',
      'mutableCollection',
      'statefulRegex',
      'unfrozenRegex',
      'opaqueValue',
    ]);
    for (const message of messages) expect(message.message).toContain('Fix:');
    expect(messages[0]?.message).toContain('`let`');
    expect(messages[0]?.message).toContain('`var`');
  });

  it('[MS-12] a writable static field with a read-only collection type is reported (#903)', () => {
    reports('class Registry { static seen: ReadonlySet<string> = new Set(); }', [
      'mutableCollection',
      'new Set',
    ]);
    reports('class Registry { static seen: ReadonlySet<string> = Object.freeze(new Set()); }', [
      'mutableCollection',
      'new Set',
    ]);
    reports('const Registry = class { static byKey: ReadonlyMap<string, number> = new Map(); };', [
      'mutableCollection',
      'new Map',
    ]);
  });

  it('[MS-13] a static readonly field with a read-only collection type is accepted (#903)', () => {
    silent(
      'class Registry { static readonly seen: ReadonlySet<string> = new Set(); }',
      'class Registry { static readonly seen: ReadonlySet<string> = Object.freeze(new Set()); }',
    );
  });

  it('[MS-14] a static accessor over a read-only collection has a setter and is reported (#903)', () => {
    reports('class Registry { static accessor seen: ReadonlySet<string> = new Set(); }', [
      'mutableCollection',
      'new Set',
    ]);
  });

  it('[MS-15] a flat literal gets one wrap, with as const and satisfies kept inside', () => {
    rewrites([
      ["const NAMES = ['a', 'b'];", "const NAMES = Object.freeze(['a', 'b']);"],
      [
        'export const DEFAULTS = { retries: 3 };',
        'export const DEFAULTS = Object.freeze({ retries: 3 });',
      ],
      ["const NAMES = ['a', 'b'] as const;", "const NAMES = Object.freeze(['a', 'b'] as const);"],
      [
        'const SHAPE = { a: 1 } satisfies object;',
        'const SHAPE = Object.freeze({ a: 1 } satisfies object);',
      ],
      ['export default { a: 1 };', 'export default Object.freeze({ a: 1 });'],
      [
        'const A = [1];\nconst B = { b: 1 };',
        'const A = Object.freeze([1]);\nconst B = Object.freeze({ b: 1 });',
      ],
    ]);
  });

  it('[MS-16] one fix wraps the literal and every nested literal', () => {
    rewrites([
      [
        'const TABLE = { a: { b: 1 }, c: [1, { d: 2 }] };',
        'const TABLE = Object.freeze({ a: Object.freeze({ b: 1 }), c: Object.freeze([1, Object.freeze({ d: 2 })]) });',
      ],
      [
        "export const RUNNER_SPECS = [{ name: 'a', tags: ['x'] }, { name: 'b', tags: [] }];",
        "export const RUNNER_SPECS = Object.freeze([Object.freeze({ name: 'a', tags: Object.freeze(['x']) }), Object.freeze({ name: 'b', tags: Object.freeze([]) })]);",
      ],
      [
        'const TABLE = { list: other ?? [] };',
        'const TABLE = Object.freeze({ list: other ?? Object.freeze([]) });',
      ],
      [
        'const TABLE = { inner: Object.freeze({ list: [1] }) };',
        'const TABLE = Object.freeze({ inner: Object.freeze({ list: Object.freeze([1]) }) });',
      ],
      [
        'const TABLE = { a: [1] as const };',
        'const TABLE = Object.freeze({ a: Object.freeze([1] as const) });',
      ],
      [
        'const LIMITS = Object.freeze({ inner: { a: 1 } });',
        'const LIMITS = Object.freeze({ inner: Object.freeze({ a: 1 }) });',
      ],
      ['const TABLE = { pattern: /a+/u };', 'const TABLE = Object.freeze({ pattern: /a+/u });'],
    ]);
  });

  it('[MS-17] a regular expression without g or y gets one wrap', () => {
    rewrites([
      ['const word = /a+/u;', 'const word = Object.freeze(/a+/u);'],
      ['export const WORD = /a+/iu;', 'export const WORD = Object.freeze(/a+/iu);'],
    ]);
  });

  it('[MS-18] a value the module writes keeps no fix, and a value it only reads keeps one', () => {
    dropsFix(WRITTEN);
    keepsFix(READ_ONLY);
  });

  it('[MS-19] [regression] no fix is offered for a form that cannot be wrapped as written', () => {
    for (const [label, source] of WITHOUT_FIX) {
      const messages = lint(source);
      expect(messages.length, label).toBeGreaterThan(0);
      expect(
        messages.map((message) => message.fix),
        label,
      ).toEqual(messages.map(() => undefined));
    }
  });

  it('[MS-20] the two fixable messages name the repository command and the others stay as they were', () => {
    const [literal, regex] = lint('const SHAPE = {};\nconst word = /a/u;');
    expect(literal?.message).toBe(`${LITERAL_MESSAGE}${FIX_COMMAND}`);
    expect(regex?.message).toBe(`${REGEX_MESSAGE}${FIX_COMMAND}`);
    for (const message of lint(
      'let depth = 0;\nconst seen = new Set();\nconst word = /a/g;\nconst made = create();',
    )) {
      expect(message.message).not.toContain('--fix');
    }
  });
});
