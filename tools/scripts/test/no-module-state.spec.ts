import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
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

/** An expected report: the id, the source text the reported node starts with, and a text it follows. */
type Expected = readonly [id: MessageId, at: string, after?: string];

type Report = readonly [id: string, line: number, column: number];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEslintPlugin(value: unknown): value is ESLint.Plugin {
  return (
    isRecord(value) &&
    isRecord(value['rules']) &&
    Object.values(value['rules']).every(
      (rule) => isRecord(rule) && typeof rule['create'] === 'function',
    )
  );
}

function lint(code: string): readonly Linter.LintMessage[] {
  const loaded: unknown = plugin;
  assert(isEslintPlugin(loaded), 'the local plugin is not an ESLint plugin of rule objects');
  const rule: unknown = Reflect.get(plugin.rules, RULE_NAME);
  expect(rule, `the plugin has the rule ${RULE_NAME}`).toBeDefined();
  const config: Linter.Config = {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { local: loaded },
    rules: { [RULE_ID]: 'error' },
  };
  return new Linter({ configType: 'flat' }).verify(code, [config], { filename: 'sample.ts' });
}

/** Every message of a run; a parse error or a foreign message keeps its text, so it fails loudly. */
function reportsOf(code: string): readonly Report[] {
  return lint(code).map((message): Report => {
    const id = message.ruleId === RULE_ID ? message.messageId : undefined;
    return [id ?? message.message, message.line, message.column];
  });
}

function positionOf(code: string, [id, at, after]: Expected): Report {
  const from = after === undefined ? 0 : code.indexOf(after) + after.length;
  const index = code.indexOf(at, from);
  if (index < 0) throw new Error(`the source does not hold ${at}`);
  const before = code.slice(0, index).split('\n');
  return [id, before.length, (before.at(-1) ?? '').length + 1];
}

function reports(code: string, ...expected: readonly Expected[]): void {
  expect(reportsOf(code), code).toEqual(expected.map((entry) => positionOf(code, entry)));
}

function silent(...sources: readonly string[]): void {
  for (const code of sources) reports(code);
}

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
});
