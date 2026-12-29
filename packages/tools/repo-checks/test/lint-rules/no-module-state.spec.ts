import { assert, describe, expect, it } from '@rstest/core';
import { RULE_ID, lint, reportsOf } from './support/module-state-lint.ts';
import type { Report } from './support/module-state-lint.ts';

type MessageId =
  | 'moduleLet'
  | 'unfrozenLiteral'
  | 'mutableCollection'
  | 'statefulRegex'
  | 'unfrozenRegex'
  | 'opaqueValue';

type Expected = readonly [id: MessageId, at: string, after?: string];

function positionOf(code: string, [id, at, after]: Expected): Report {
  const from = after === undefined ? 0 : code.indexOf(after) + after.length;
  const index = code.indexOf(at, from);
  assert(index >= 0, `the source does not hold ${at}`);
  const before = code.slice(0, index).split('\n');
  return [id, before.length, (before.at(-1) ?? '').length + 1];
}

function expectReports(code: string, ...expected: readonly Expected[]): void {
  expect(reportsOf(code), code).toStrictEqual(expected.map((entry) => positionOf(code, entry)));
}

function expectSilent(...sources: readonly string[]): void {
  for (const code of sources) expectReports(code);
}

describe('no-module-state', () => {
  it('[MS-01] [regression] a top-level let or var is reported once, at its declarator', () => {
    expectReports('let depth = 0;', ['moduleLet', 'depth']);
    expectReports('var cache = {};', ['moduleLet', 'cache']);
    expectReports(
      'export let first = [], second = /a/g;',
      ['moduleLet', 'first'],
      ['moduleLet', 'second'],
    );
  });

  it('[MS-02] [regression] a module-scoped var is reported at any depth, a scoped one is not', () => {
    expectReports('if (ready) { var cache = new Map(); }', ['moduleLet', 'cache']);
    expectReports('for (var index = 0; index < 1; index += 1) {}', ['moduleLet', 'index']);
    expectReports('try { var handle = open(); } catch {}', ['moduleLet', 'handle']);
    expectReports('for (var key in {}) {}', ['moduleLet', 'key']);
    expectReports('for (var item of []) {}', ['moduleLet', 'item']);
    expectReports('while (ready) { var step = 1; }', ['moduleLet', 'step']);
    expectReports('do { var turn = 1; } while (ready);', ['moduleLet', 'turn']);
    expectReports('switch (mode) { case 1: var hit = 1; }', ['moduleLet', 'hit']);
    expectReports(
      'try {} catch { var caught = 1; } finally { var last = 1; }',
      ['moduleLet', 'caught'],
      ['moduleLet', 'last'],
    );
    expectReports('outer: { var labelled = 1; }', ['moduleLet', 'labelled']);
    expectReports('export var shared = 1;', ['moduleLet', 'shared']);
    expectSilent(
      'function load() { if (ready) { var local = []; } }',
      '{ let scoped = []; }',
      'for (let index = 0; index < 1; index += 1) {}',
      'class Loader { static { var seen = []; } }',
      'declare namespace host { var flag: boolean; }',
      'declare global { var level: number; }\nexport {};',
    );
  });

  it('[MS-03] [regression] an object or array literal must be frozen, deeply', () => {
    expectReports('export const DEFAULTS = { retries: 3 };', ['unfrozenLiteral', '{']);
    expectReports("const NAMES = ['a', 'b'] as const;", ['unfrozenLiteral', '[']);
    expectReports('const LIMITS = Object.freeze({ inner: { a: 1 } });', [
      'unfrozenLiteral',
      '{ a: 1 }',
    ]);
    expectReports('const COPY = Object.freeze([...[1]]);', ['unfrozenLiteral', '[1]']);
    expectReports('const SHAPE = ({ a: 1 } as const) satisfies object;', ['unfrozenLiteral', '{']);
    expectSilent(
      'const LIMITS = Object.freeze({ inner: Object.freeze({ a: 1 }), list: Object.freeze([1, 2]) });',
      'const SHAPE = Object.freeze({ a: 1 } as const);',
    );
  });

  it('[MS-04] [regression] a Map or Set needs its read-only annotation', () => {
    expectSilent(
      "const seen: ReadonlySet<string> = new Set(['a']);",
      'const byKey: ReadonlyMap<string, number> = new Map();',
    );
    expectReports('const seen = new Set<string>();', ['mutableCollection', 'new Set']);
    expectReports('const owners = new WeakMap<object, string>();', [
      'mutableCollection',
      'new WeakMap',
    ]);
    expectReports('const SHAPE = Object.freeze({ table: new Set() });', [
      'mutableCollection',
      'new Set',
    ]);
  });

  it('[MS-05] [regression] a freeze never makes a collection acceptable', () => {
    for (const name of ['Map', 'Set', 'WeakMap', 'WeakSet']) {
      expectReports(`const table = Object.freeze(new ${name}());`, ['mutableCollection', 'new ']);
    }
    expectReports('const owners = Object.freeze(new globalThis.WeakMap<object, string>());', [
      'mutableCollection',
      'new ',
    ]);
    expectReports('const byKey = Object.freeze(new globalThis.Map<string, number>());', [
      'mutableCollection',
      'new ',
    ]);
    expectReports("const seen = globalThis.Object.freeze(new globalThis['Set']());", [
      'mutableCollection',
      'new ',
    ]);
    expectSilent(
      'const byKey: ReadonlyMap<string, number> = Object.freeze(new Map());',
      'const byKey: ReadonlyMap<string, number> = new globalThis.Map();',
    );
    expectReports('const owners = Object.freeze(new registry.WeakMap());', ['opaqueValue', 'new ']);
  });

  it('[MS-06] [regression] regular expressions', () => {
    expectReports('const word = /a+/gu;', ['statefulRegex', '/a+']);
    expectReports('const word = Object.freeze(/x/y);', ['statefulRegex', '/x/']);
    expectReports('const SHAPE = Object.freeze({ pattern: /a+/g });', ['statefulRegex', '/a+']);
    expectReports('const word = /a+/u;', ['unfrozenRegex', '/a+']);
    expectSilent('const word = Object.freeze(/a+/u);');
  });

  it('[MS-07] [regression] a call, a new or a tagged template must be frozen', () => {
    expectReports('export const rule = defineRule({});', ['opaqueValue', 'defineRule']);
    expectReports("const hash = createHash('sha256');", ['opaqueValue', 'createHash']);
    expectReports('const encoder = new TextEncoder();', ['opaqueValue', 'new ']);
    expectReports('const text = tag`value`;', ['opaqueValue', 'tag`']);
    expectSilent(
      'const text = Object.freeze(tag`value`);',
      'const rule = Object.freeze(defineRule({}));',
      'const encoder = Object.freeze(new TextEncoder());',
      "const id = Symbol('id');",
      "const id = Symbol.for('x');",
    );
    expectReports('const copy = Object.freeze(...parts);', ['opaqueValue', 'Object.freeze']);
    expectReports('const copy = Object.freeze({}, {});', ['opaqueValue', 'Object.freeze']);
    expectReports('const none = Object.freeze();', ['opaqueValue', 'Object.freeze']);
  });

  it('[MS-08] [regression] a shadowed built-in name is not accepted', () => {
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
      expectReports(`${binding}\n${use}`, ['opaqueValue', at, binding]);
      expectSilent(use);
    }
    const qualified = 'const owners = Object.freeze(new globalThis.WeakMap());';
    expectReports(`import { globalThis } from './fake.ts';\n${qualified}`, [
      'opaqueValue',
      'new globalThis',
    ]);
    expectReports(qualified, ['mutableCollection', 'new globalThis']);
    expectSilent(
      "import { Object } from './fake.ts';\nexport const LIMITS = globalThis.Object.freeze({ max: 3 });",
      'const Registry = class Object { static cache = globalThis.Object.freeze({ hits: 0 }); };',
    );
    expectReports(
      'if (ready) { var Object = fake; }\nexport const LIMITS = Object.freeze({ max: 3 });',
      ['moduleLet', 'Object = fake'],
      ['opaqueValue', 'Object.freeze'],
    );
    expectReports(
      'const Registry = class Object { static freeze(value: unknown) { return value; } static cache = Object.freeze({ hits: 0 }); };',
      ['opaqueValue', 'Object.freeze'],
    );
    expectReports(
      "const Outer = class Symbol { static Inner = class { static id = Symbol('id'); }; };",
      ['opaqueValue', "Symbol('id')"],
    );
  });

  it('[MS-09] [regression] accepted forms, locals and static fields of module-level classes', () => {
    expectSilent(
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
    expectReports('export default { a: 1 };', ['unfrozenLiteral', '{']);
    expectReports('class Registry { static cache = new Map(); }', ['mutableCollection', 'new Map']);
    expectReports('export const Registry = class { static seen = new Set(); };', [
      'mutableCollection',
      'new Set',
    ]);
    expectReports('const Loader = enabled ? class { static cache = new Map(); } : undefined;', [
      'mutableCollection',
      'new Map',
    ]);
    expectReports('export default class { static accessor items = []; }', ['unfrozenLiteral', '[']);
  });

  it('[MS-10] [regression] a disable comment silences its line', () => {
    expectSilent(`// eslint-disable-next-line ${RULE_ID} -- reason\nlet depth = 0;`);
    expectReports('// reason\nlet depth = 0;', ['moduleLet', 'depth']);
  });

  it('[MS-11] [regression] every message says what is wrong and how to fix it', () => {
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
    expect(messages.map((message) => message.messageId)).toStrictEqual([
      'moduleLet',
      'unfrozenLiteral',
      'mutableCollection',
      'statefulRegex',
      'unfrozenRegex',
      'opaqueValue',
    ]);
    expect(messages.map((message) => message.message)).toStrictEqual([
      'A module-level `let` or `var` holds state that every caller of this module shares. Fix: use `const` with an immutable value, or move the state into a function, an op or a scope',
      'Any caller can change this module-level object or array. Fix: wrap it in `Object.freeze`, and each nested literal too. For a mechanical fix, run pnpm nx run tools:module-state -- --fix <file>',
      'Any caller can change this module-level collection, and `Object.freeze` does not stop that. Fix: type a `Map` or `Set` as `ReadonlyMap` or `ReadonlySet` on a `const` or a `static readonly` field, or move the collection into a function, an op or a scope',
      'A regular expression with the `g` or `y` flag keeps `lastIndex` between calls, and a frozen one throws. Fix: create it inside the function that uses it',
      'Any caller can change this module-level regular expression. Fix: wrap it in `Object.freeze`. For a mechanical fix, run pnpm nx run tools:module-state -- --fix <file>',
      'Nothing shows that this module-level value is immutable. Fix: freeze the result with the built-in `Object.freeze`, keep the platform names unshadowed, or create the value inside a function, an op or a scope',
    ]);
  });

  it('[MS-12] [regression] a writable static field with a read-only collection type is reported (#903)', () => {
    expectReports('class Registry { static seen: ReadonlySet<string> = new Set(); }', [
      'mutableCollection',
      'new Set',
    ]);
    expectReports(
      'class Registry { static seen: ReadonlySet<string> = Object.freeze(new Set()); }',
      ['mutableCollection', 'new Set'],
    );
    expectReports(
      'const Registry = class { static byKey: ReadonlyMap<string, number> = new Map(); };',
      ['mutableCollection', 'new Map'],
    );
  });

  it('[MS-13] [regression] a static readonly field with a read-only collection type is accepted (#903)', () => {
    expectSilent(
      'class Registry { static readonly seen: ReadonlySet<string> = new Set(); }',
      'class Registry { static readonly seen: ReadonlySet<string> = Object.freeze(new Set()); }',
    );
  });

  it('[MS-14] [regression] a static accessor over a read-only collection has a setter and is reported (#903)', () => {
    expectReports('class Registry { static accessor seen: ReadonlySet<string> = new Set(); }', [
      'mutableCollection',
      'new Set',
    ]);
  });
});
