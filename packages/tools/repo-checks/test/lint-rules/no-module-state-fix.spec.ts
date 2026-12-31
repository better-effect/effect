import { describe, expect, it } from '@rstest/core';
import type { Linter } from 'eslint';
import {
  SAMPLE_FILE,
  lint as lintPublished,
  reportsOf as reportsOfPublished,
} from './support/module-state-lint.ts';
import type { Report } from './support/module-state-lint.ts';

const PUBLISHED: readonly string[] = [
  'A',
  'B',
  'DEFAULTS',
  'Holder',
  'LIMITS',
  'NAMES',
  'RUNNER_SPECS',
  'SHAPE',
  'TABLE',
  'WORD',
  'X',
  'a',
  'default',
  'first',
  'word',
];

const lint = (code: string, filename: string = SAMPLE_FILE): readonly Linter.LintMessage[] =>
  lintPublished(code, filename, PUBLISHED);

const reportsOf = (code: string, filename: string = SAMPLE_FILE): readonly Report[] =>
  reportsOfPublished(code, filename, PUBLISHED);

const LITERAL_MESSAGE =
  'Any caller can change this module-level object or array. Fix: wrap it in `Object.freeze`, and each nested literal too';
const REGEX_MESSAGE =
  'Any caller can change this module-level regular expression. Fix: wrap it in `Object.freeze`';
const ERROR_BASE_MESSAGE =
  'A module-level error base class can change. Fix: wrap the call in `Object.freeze`, keep the `NamedErrorConstructor` type on the const, and extend the const';
const CORE_IMPORT = "import { NamedError } from '@better-effect/core';\n";
const KERNEL_IMPORT = "import { NamedError } from '@better-effect/kernel';\n";
const KERNEL_FILE = 'packages/kernel/src/named-error.ts';
const LOCAL_FACTORY =
  "function NamedError(tag: string): string {\n  return tag;\n}\nconst B = NamedError('B');";
const FIX_COMMAND = '. For a mechanical fix, run pnpm nx run tools:module-state -- --fix <file>';
const HAND_REPAIR =
  '. No mechanical fix applies here. If nothing changes the value, wrap it by hand. If this module changes it, create it inside the function, op or scope that changes it';

type Rewrite = readonly [source: string, expected: string];

type Carried = readonly [label: string, literal: string, rest: string];

function applyFixes(code: string, filename: string = SAMPLE_FILE): string {
  const fixes = lint(code, filename).flatMap((message) =>
    message.fix === undefined ? [] : [message.fix],
  );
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

function errorBaseOnly(
  source: string,
  filename: string = SAMPLE_FILE,
): readonly Linter.LintMessage[] {
  return lint(source, filename).filter((message) => message.messageId !== 'moduleLet');
}

function expectRewrites(table: readonly Rewrite[]): void {
  for (const [source, expected] of table) {
    expect(applyFixes(source), source).toBe(expected);
    expect(reportsOf(expected), expected).toStrictEqual([]);
  }
}

function expectFix(table: readonly Carried[]): void {
  for (const [label, literal, rest] of table) {
    const code = `const X = ${literal};\n${rest}`;
    expect(
      firstLine(code).map((message) => message.fix !== undefined),
      label,
    ).toStrictEqual([true]);
    expect(applyFixes(code).split('\n')[0], label).toBe(`const X = Object.freeze(${literal});`);
  }
}

function expectNoFix(table: readonly Carried[]): void {
  for (const [label, literal, rest] of table) {
    const messages = firstLine(`const X = ${literal};\n${rest}`);
    expect(
      messages.map((message) => message.messageId),
      label,
    ).toStrictEqual(['unfrozenLiteral']);
    expect(
      messages.map((message) => message.fix),
      label,
    ).toStrictEqual([undefined]);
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
  ['tested', '/a+/u', 'X.test(text);'],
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

type NoFix = readonly [label: string, source: string, messageId: string, base: string];

const NO_FIX_MESSAGES: readonly NoFix[] = [
  ['a mutable array annotation', 'const X: number[] = [1];', 'unfrozenLiteral', LITERAL_MESSAGE],
  [
    'an object destructuring declarator',
    'const { a } = { a: 1 };',
    'unfrozenLiteral',
    LITERAL_MESSAGE,
  ],
  [
    'a method that uses this',
    'const X = { count: 0, bump() { return this.count; } };',
    'unfrozenLiteral',
    LITERAL_MESSAGE,
  ],
  [
    'a static class field',
    'class Holder { static items = [1]; }',
    'unfrozenLiteral',
    LITERAL_MESSAGE,
  ],
  [
    'a module that binds Object',
    "import { Object } from './fake.ts';\nconst X = [1];",
    'unfrozenLiteral',
    LITERAL_MESSAGE,
  ],
  [
    'a static regular expression field',
    'class Holder { static word = /a/u; }',
    'unfrozenRegex',
    REGEX_MESSAGE,
  ],
  [
    'a regular expression in a module that binds Object',
    "import { Object } from './fake.ts';\nconst X = /a/u;",
    'unfrozenRegex',
    REGEX_MESSAGE,
  ],
  [
    'a regular expression the module writes',
    'const X = /a/u;\nX.compile("b");',
    'unfrozenRegex',
    REGEX_MESSAGE,
  ],
];

const FROZEN_BASE_ROWS: readonly Rewrite[] = [
  [
    `${CORE_IMPORT}const ParseErrorBase: NamedErrorConstructor<'ParseError'> = NamedError('ParseError');\nexport class ParseError extends ParseErrorBase<{ readonly a: string }> {}`,
    `${CORE_IMPORT}const ParseErrorBase: NamedErrorConstructor<'ParseError'> = Object.freeze(NamedError('ParseError'));\nexport class ParseError extends ParseErrorBase<{ readonly a: string }> {}`,
  ],
  [
    `${KERNEL_IMPORT}const B = NamedError('B');\nclass One extends B {}\nclass Two extends B {}`,
    `${KERNEL_IMPORT}const B = Object.freeze(NamedError('B'));\nclass One extends B {}\nclass Two extends B {}`,
  ],
  [
    `${CORE_IMPORT}const B = NamedError('B');\nexport const C = class extends B {};`,
    `${CORE_IMPORT}const B = Object.freeze(NamedError('B'));\nexport const C = class extends B {};`,
  ],
  [
    `${KERNEL_IMPORT}const B = NamedError('B');`,
    `${KERNEL_IMPORT}const B = Object.freeze(NamedError('B'));`,
  ],
  [
    `${CORE_IMPORT}export const B: NamedErrorConstructor<'B'> = NamedError('B');`,
    `${CORE_IMPORT}export const B: NamedErrorConstructor<'B'> = Object.freeze(NamedError('B'));`,
  ],
  [
    "import { NamedError } from './named-error.ts';\nconst B = NamedError('B');",
    "import { NamedError } from './named-error.ts';\nconst B = Object.freeze(NamedError('B'));",
  ],
];

const NOT_A_SAFE_BASE: readonly string[] = [
  `${CORE_IMPORT}const B = NamedError('B');\nclass A extends B {}\nB.extra = 1;`,
  `${CORE_IMPORT}const B = NamedError(name);`,
  `${CORE_IMPORT}const B = NamedError('B', extra);`,
  `${CORE_IMPORT}const B = NamedError();`,
  `${CORE_IMPORT}const B = NamedError(1);`,
  `${CORE_IMPORT}const B = makeError('B');`,
  `${CORE_IMPORT}import { Object } from './fake.ts';\nconst B = NamedError('B');`,
  `${CORE_IMPORT}class H { static Base = NamedError('B'); }`,
  `${CORE_IMPORT}const [B] = NamedError('B');`,
  `${CORE_IMPORT}export default NamedError('B');`,
];

const UNRESOLVED_FACTORY: readonly string[] = [
  "const B = NamedError('B');",
  "import { NamedError } from './fake.ts';\nconst B = NamedError('B');",
  "import { NamedError } from 'other-package';\nconst B = NamedError('B');",
  "import { NamedError as Named } from '@better-effect/core';\nconst B = Named('B');",
  "import { makeError as NamedError } from '@better-effect/core';\nconst B = NamedError('B');",
  "import type { NamedError } from '@better-effect/core';\nconst B = NamedError('B');",
  "import NamedError from '@better-effect/core';\nconst B = NamedError('B');",
  LOCAL_FACTORY,
  "const NamedError = (tag: string): string => tag;\nconst B = NamedError('B');",
  "import { core } from './fake.ts';\nconst B = core.NamedError('B');",
];

const KERNEL_FILES_FIXED: readonly string[] = [KERNEL_FILE, `workspace/${KERNEL_FILE}`];

const KERNEL_FILES_REFUSED: readonly string[] = [
  SAMPLE_FILE,
  'packages/kernel/src/other.ts',
  'packages/lint/src/named-error.ts',
  `x${KERNEL_FILE}`,
];

describe('no-module-state autofix', () => {
  it('[MS-15] [regression] a flat literal gets one wrap, with as const and satisfies kept inside', () => {
    expectRewrites([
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

  it('[MS-16] [regression] one fix wraps the literal and every nested literal', () => {
    expectRewrites([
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
    ]);
  });

  it('[MS-17] [regression] a regular expression without g or y gets one wrap', () => {
    expectRewrites([
      ['const word = /a+/u;', 'const word = Object.freeze(/a+/u);'],
      ['export const WORD = /a+/iu;', 'export const WORD = Object.freeze(/a+/iu);'],
    ]);
  });

  it('[MS-18] [regression] a value the module writes keeps no fix, and a value it only reads keeps one', () => {
    expectNoFix(WRITTEN);
    expectFix(READ_ONLY);
  });

  it('[MS-19] [regression] no fix is offered for a form that cannot be wrapped as written', () => {
    for (const [label, source] of WITHOUT_FIX) {
      const messages = lint(source);
      expect(messages.length, label).toBeGreaterThan(0);
      expect(
        messages.map((message) => message.fix),
        label,
      ).toStrictEqual(messages.map(() => undefined));
    }
  });

  it('[MS-20] [regression] the two fixable messages name the repository command and the others stay as they were', () => {
    const [literal, regex] = lint('const SHAPE = {};\nconst word = /a/u;');
    expect(literal?.message).toBe(`${LITERAL_MESSAGE}${FIX_COMMAND}`);
    expect(regex?.message).toBe(`${REGEX_MESSAGE}${FIX_COMMAND}`);
    for (const message of lint(
      'let depth = 0;\nconst seen = new Set();\nconst word = /a/g;\nconst made = create();',
    )) {
      expect(message.message).not.toContain('--fix');
    }
  });

  it('[MS-21] [regression] a literal or regex finding with no fix names no command and says how to repair it by hand', () => {
    for (const [label, literal, rest] of WRITTEN) {
      const messages = firstLine(`const X = ${literal};\n${rest}`);
      expect(
        messages.map((message) => message.message),
        label,
      ).toStrictEqual([`${LITERAL_MESSAGE}${HAND_REPAIR}`]);
    }
    for (const [label, source, messageId, base] of NO_FIX_MESSAGES) {
      const messages = lint(source);
      expect(messages, label).toHaveLength(1);
      expect(messages[0]?.messageId, label).toBe(messageId);
      expect(messages[0]?.fix, label).toBeUndefined();
      expect(messages[0]?.message, label).toBe(`${base}${HAND_REPAIR}`);
      expect(messages[0]?.message, label).not.toContain('--fix');
    }
    const [fixable, written] = lint('const A = [1];\nconst B = [2];\nB.push(3);');
    expect(fixable?.message).toBe(`${LITERAL_MESSAGE}${FIX_COMMAND}`);
    expect(written?.message).toBe(`${LITERAL_MESSAGE}${HAND_REPAIR}`);
  });

  it('[MS-22] [regression] a NamedError base const is frozen by the fix, also when classes extend it', () => {
    expectRewrites(FROZEN_BASE_ROWS);
    const [source] = FROZEN_BASE_ROWS[0] ?? [''];
    expect(reportsOf(source)).toStrictEqual([['unfrozenErrorBase', 2, 61]]);
    expect(lint(source).map((message) => message.message)).toStrictEqual([
      `${ERROR_BASE_MESSAGE}${FIX_COMMAND}`,
    ]);
  });

  it('[MS-23] [regression] a call that is not a safe error base keeps opaqueValue and no fix', () => {
    for (const source of NOT_A_SAFE_BASE) {
      const messages = errorBaseOnly(source);
      expect(
        messages.map((message) => message.messageId),
        source,
      ).toStrictEqual(['opaqueValue']);
      expect(
        messages.map((message) => message.fix),
        source,
      ).toStrictEqual([undefined]);
      expect(messages[0]?.message, source).not.toContain('--fix');
    }
  });

  it('[MS-24] [regression] a NamedError that is not the approved binding keeps opaqueValue and no fix', () => {
    for (const source of UNRESOLVED_FACTORY) {
      const messages = errorBaseOnly(source);
      expect(
        messages.map((message) => message.messageId),
        source,
      ).toStrictEqual(['opaqueValue']);
      expect(
        messages.map((message) => message.fix),
        source,
      ).toStrictEqual([undefined]);
      expect(applyFixes(source), source).toBe(source);
    }
  });

  it('[MS-25] [regression] the kernel declaration of NamedError is the approved binding only in packages/kernel/src/named-error.ts', () => {
    const fixed = LOCAL_FACTORY.replace("NamedError('B');", "Object.freeze(NamedError('B'));");
    for (const filename of KERNEL_FILES_FIXED) {
      expect(applyFixes(LOCAL_FACTORY, filename), filename).toBe(fixed);
      expect(reportsOf(fixed, filename), filename).toStrictEqual([]);
    }
    for (const filename of KERNEL_FILES_REFUSED) {
      const messages = errorBaseOnly(LOCAL_FACTORY, filename);
      expect(
        messages.map((message) => message.messageId),
        filename,
      ).toStrictEqual(['opaqueValue']);
      expect(
        messages.map((message) => message.fix),
        filename,
      ).toStrictEqual([undefined]);
      expect(applyFixes(LOCAL_FACTORY, filename), filename).toBe(LOCAL_FACTORY);
    }
  });
});
