import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { disposalPolyfillsOf } from './support/disposal-polyfills.ts';
import type { DisposalPolyfill } from './support/disposal-polyfills.ts';
import { readJson } from './support/files.ts';
import { kernelSources } from './support/raw-sites.ts';

const PACKAGE_PATH = fileURLToPath(new URL('../package.json', import.meta.url));
const SAMPLE_FILE = 'src/sample.ts';

const INTERFACE_SYMBOL = [
  'interface Symbol { dispose: symbol }',
  'Symbol.dispose = fallback;',
].join('\n');
const DECLARE_CONST_SYMBOL = [
  'declare const Symbol: { asyncDispose: symbol };',
  'Symbol.asyncDispose = fallback;',
].join('\n');
const DECLARE_GLOBAL_SYMBOL = [
  'declare global {',
  '  const Symbol: { dispose: symbol };',
  '}',
  'Symbol.dispose = fallback;',
].join('\n');
const SHORTHAND_KEY = ['const dispose = 1;', 'Object.assign(Symbol, { dispose });'].join('\n');
const TEMPLATE_KEY = 'Object.defineProperty(Symbol, `dispose`, { value: 1 });';
const REFLECT_GET = [
  'const asyncDispose: unknown = Reflect.get(deps, Symbol.asyncDispose);',
  'const syncDispose: unknown = Reflect.get(deps, Symbol.dispose);',
].join('\n');
const DEFAULT_VALUE = [
  'const { key = Symbol.dispose } = source;',
  'const [localName = Symbol.asyncDispose] = list;',
].join('\n');
const RENAMED_IMPORT = [
  "import { registry as Symbol } from './registry.ts';",
  'Symbol.dispose = fallback;',
].join('\n');
const DEFAULT_IMPORT = [
  "import Symbol from './registry.ts';",
  'Symbol.asyncDispose = fallback;',
].join('\n');
const NAMESPACE_IMPORT = [
  "import * as Symbol from './registry.ts';",
  'Symbol.dispose = fallback;',
].join('\n');
const PARAMETER_SYMBOL = [
  'function hide(Symbol: { dispose: number }): number {',
  '  Symbol.dispose = 1;',
  '  return Symbol.dispose;',
  '}',
].join('\n');
const CONST_SYMBOL = ['const Symbol = { dispose: 0 };', 'Symbol.dispose = 1;'].join('\n');
const NESTED_VAR_SYMBOL = [
  'function hide(): void {',
  '  {',
  '    var Symbol = { asyncDispose: 0 };',
  '    Symbol.asyncDispose = 1;',
  '  }',
  '}',
].join('\n');
const ENUM_SYMBOL = ['enum Symbol { dispose = 1 }', 'Symbol.dispose = 2;'].join('\n');
const NAMESPACE_SYMBOL = [
  'namespace Symbol {',
  '  export const dispose = 1;',
  '}',
  'Symbol.dispose = 2;',
].join('\n');
const CLASS_SYMBOL = ['class Symbol {', '  static dispose = 1;', '}', 'Symbol.dispose = 2;'].join(
  '\n',
);
const LOCAL_OBJECT = [
  'const Object = { defineProperty(_target: object, key: string): void { return; } };',
  "Object.defineProperty(Symbol, 'dispose', { value: 1 });",
].join('\n');
const LOCAL_GLOBAL_THIS = [
  'const globalThis = { Symbol: { dispose: 0 } };',
  'globalThis.Symbol.dispose = 1;',
].join('\n');
const LINED_DISPOSE = ['const fallback = 1;', 'Symbol.dispose = fallback;'].join('\n');
const MIXED_SYMBOL = [
  'function hide(Symbol: { asyncDispose: number }): void { Symbol.asyncDispose = 1; }',
  'Symbol.asyncDispose = 2;',
].join('\n');

const ASSIGNMENTS: readonly (readonly [string, string, string])[] = [
  ['an assignment', 'Symbol.asyncDispose = fallback;', 'asyncDispose'],
  ['an assignment of dispose', 'Symbol.dispose = fallback;', 'dispose'],
  ['a plus assignment', 'Symbol.dispose += fallback;', 'dispose'],
  ['a nullish assignment', 'Symbol.asyncDispose ??= fallback;', 'asyncDispose'],
  ['an or assignment', 'Symbol.dispose ||= fallback;', 'dispose'],
  ['an and assignment', 'Symbol.asyncDispose &&= fallback;', 'asyncDispose'],
  ['a string key', "Symbol['asyncDispose'] = fallback;", 'asyncDispose'],
  ['a string key of dispose', 'Symbol["dispose"] = fallback;', 'dispose'],
  ['globalThis.Symbol', 'globalThis.Symbol.dispose = fallback;', 'dispose'],
  ['global element Symbol', "global['Symbol'].asyncDispose = fallback;", 'asyncDispose'],
  ['global.Symbol', 'global.Symbol.dispose = fallback;', 'dispose'],
  ['self.Symbol', 'self.Symbol.asyncDispose = fallback;', 'asyncDispose'],
  ['window.Symbol', 'window.Symbol.dispose = fallback;', 'dispose'],
  ['globalThis element Symbol', "globalThis['Symbol'].asyncDispose = fallback;", 'asyncDispose'],
  ['an array pattern', '[Symbol.asyncDispose] = [fallback];', 'asyncDispose'],
  ['an object pattern', '({ key: Symbol.dispose } = source);', 'dispose'],
  ['a rest pattern', '[...Symbol.asyncDispose] = list;', 'asyncDispose'],
  ['a for of target', 'for (Symbol.dispose of list) {}', 'dispose'],
  ['a for in target', 'for (Symbol.asyncDispose in source) {}', 'asyncDispose'],
  [
    'an assignment inside a function',
    'function write(): void { Symbol.dispose = fallback; }',
    'dispose',
  ],
  ['a pattern inside a pattern', '[[Symbol.asyncDispose]] = [[fallback]];', 'asyncDispose'],
  ['a default inside a pattern', '[Symbol.dispose = fallback] = list;', 'dispose'],
  ['a cast', '(Symbol as Shim).dispose = fallback;', 'dispose'],
  ['an angle assertion', '(<Shim>Symbol).asyncDispose = fallback;', 'asyncDispose'],
  ['a satisfies assertion', '(Symbol satisfies Shim)!.dispose = fallback;', 'dispose'],
  ['parentheses', '(Symbol).asyncDispose = fallback;', 'asyncDispose'],
  ['an interface named Symbol', INTERFACE_SYMBOL, 'dispose'],
  ['a declare const Symbol', DECLARE_CONST_SYMBOL, 'asyncDispose'],
  ['a declare global block', DECLARE_GLOBAL_SYMBOL, 'dispose'],
];

const DEFINITIONS: readonly (readonly [string, string, string])[] = [
  ['Object.assign', 'Object.assign(Symbol, { dispose: 1 });', 'dispose'],
  [
    'a later Object.assign source',
    'Object.assign(Symbol, { other: 1 }, { asyncDispose: 2 });',
    'asyncDispose',
  ],
  ['a shorthand key', SHORTHAND_KEY, 'dispose'],
  ['a computed string key', "Object.assign(Symbol, { ['asyncDispose']: 1 });", 'asyncDispose'],
  [
    'Object.defineProperties',
    'Object.defineProperties(Symbol, { dispose: { value: 1 } });',
    'dispose',
  ],
  [
    'Object.defineProperty',
    "Object.defineProperty(Symbol, 'asyncDispose', { value: 1 });",
    'asyncDispose',
  ],
  ['Reflect.defineProperty', "Reflect.defineProperty(Symbol, 'dispose', { value: 1 });", 'dispose'],
  ['Reflect.set', "Reflect.set(Symbol, 'asyncDispose', 1);", 'asyncDispose'],
  ['Object element assign', "Object['assign'](Symbol, { dispose: 1 });", 'dispose'],
  ['a source cast', 'Object.assign(Symbol, ({ asyncDispose: 1 } as object));', 'asyncDispose'],
  ['a source satisfies', 'Object.assign(Symbol, ({ dispose: 1 } satisfies object));', 'dispose'],
  ['a parenthesized source', 'Object.assign(Symbol, ({ asyncDispose: 1 }));', 'asyncDispose'],
  ['an angle assertion source', 'Object.assign(Symbol, (<object>{ dispose: 1 }));', 'dispose'],
  ['a non-null source', 'Object.assign(Symbol, ({ asyncDispose: 1 })!);', 'asyncDispose'],
  [
    'a cast receiver',
    "(Object as Shim).defineProperty(Symbol, 'dispose', { value: 1 });",
    'dispose',
  ],
  ['globalThis.Object', 'globalThis.Object.assign(Symbol, { dispose: 1 });', 'dispose'],
  ['globalThis.Reflect.set', "globalThis.Reflect.set(Symbol, 'asyncDispose', 1);", 'asyncDispose'],
  ['a target of globalThis.Symbol', 'Object.assign(globalThis.Symbol, { dispose: 1 });', 'dispose'],
  ['a parenthesized target', 'Object.assign((Symbol), { asyncDispose: 1 });', 'asyncDispose'],
  ['a template key', TEMPLATE_KEY, 'dispose'],
  [
    'a spread beside a key',
    'Object.assign(Symbol, { ...other, asyncDispose: 1 });',
    'asyncDispose',
  ],
];

const USES: readonly (readonly [string, string])[] = [
  ['an empty source', ''],
  ['a string', 'export const text = "Symbol.asyncDispose = 1; Symbol.dispose = 1;";'],
  ['a comment', '// Symbol.dispose = 1\nexport const kept = 1;'],
  ['Reflect.get', REFLECT_GET],
  ['a destructuring read', 'const { dispose } = Symbol;'],
  ['a computed key in a literal', 'const box = { [Symbol.dispose]: 1, [Symbol.asyncDispose]: 2 };'],
  ['a computed key in a pattern', '({ [Symbol.dispose]: localName } = source);'],
  [
    'an element assignment',
    'handle[Symbol.dispose] = close;\nhandle[Symbol.asyncDispose] = close;',
  ],
  ['an element in a pattern', '[handle[Symbol.dispose]] = [close];'],
  ['a default value', DEFAULT_VALUE],
  ['a pattern default', '({ key = Symbol.dispose } = source);'],
  ['a comparison', 'const same = Symbol.dispose === other && Symbol.asyncDispose === other;'],
  ['a symbol key', 'Object.defineProperty(handle, Symbol.dispose, { value: 1 });'],
  ['a descriptor key', "Object.defineProperty(handle, 'close', { dispose: 1, asyncDispose: 2 });"],
  ['another member', 'Symbol.iterator = fallback;'],
  ['another object', 'handle.asyncDispose = close;\nother.dispose = close;'],
];

const LOCALS: readonly (readonly [string, string])[] = [
  ['a renamed import', RENAMED_IMPORT],
  ['a default import', DEFAULT_IMPORT],
  ['a namespace import', NAMESPACE_IMPORT],
  ['a parameter', PARAMETER_SYMBOL],
  ['a const', CONST_SYMBOL],
  ['a var in a nested block', NESTED_VAR_SYMBOL],
  ['an enum', ENUM_SYMBOL],
  ['a namespace', NAMESPACE_SYMBOL],
  ['a class', CLASS_SYMBOL],
  ['a local Object', LOCAL_OBJECT],
  ['a local globalThis', LOCAL_GLOBAL_THIS],
];

function exactlyOne(reports: readonly DisposalPolyfill[], member: string): boolean {
  const [only] = reports;
  return reports.length === 1 && only?.member === member;
}

function wrongLabels(samples: readonly (readonly [string, string, string])[]): readonly string[] {
  return samples.flatMap(([label, text, member]) =>
    exactlyOne(disposalPolyfillsOf(SAMPLE_FILE, text), member) ? [] : [label],
  );
}

function reportedLabels(samples: readonly (readonly [string, string])[]): readonly string[] {
  return samples.flatMap(([label, text]) =>
    disposalPolyfillsOf(SAMPLE_FILE, text).length === 0 ? [] : [label],
  );
}

describe('kernel/disposal-support', () => {
  it('[KN-01] [regression] the manifest declares engines.node >=24 @D-13 @DL-36', () => {
    expect(readJson(PACKAGE_PATH)).toHaveProperty('engines.node', '>=24');
  });

  it('[KN-02] [regression] no kernel source file defines Symbol.asyncDispose or Symbol.dispose @DL-154', () => {
    const sources = kernelSources();
    expect(sources.map((source) => source.file).includes('src/scope.ts')).toBe(true);
    const found = sources.flatMap((source) =>
      disposalPolyfillsOf(source.file, source.text).map(
        (report) => `${source.file}:${String(report.line)} ${report.member}`,
      ),
    );
    expect(found).toStrictEqual([]);
  });

  it('[KN-03] [regression] a source that assigns a disposal symbol is reported once', () => {
    expect(wrongLabels(ASSIGNMENTS)).toStrictEqual([]);
  });

  it('[KN-04] [regression] a source that defines a disposal symbol through a call is reported once', () => {
    expect(wrongLabels(DEFINITIONS)).toStrictEqual([]);
  });

  it('[KN-05] [regression] a source that only uses or names a disposal symbol is not reported', () => {
    expect(reportedLabels(USES)).toStrictEqual([]);
  });

  it('[KN-06] [regression] a report names the member and its line', () => {
    expect(disposalPolyfillsOf(SAMPLE_FILE, LINED_DISPOSE)).toStrictEqual([
      { line: 2, member: 'dispose' },
    ]);
  });

  it('[KN-07] [regression] a write to a local binding that hides a global name is not reported', () => {
    expect(reportedLabels(LOCALS)).toStrictEqual([]);
  });

  it('[KN-08] [regression] a local Symbol hides the global only inside its own scope', () => {
    expect(disposalPolyfillsOf(SAMPLE_FILE, MIXED_SYMBOL)).toStrictEqual([
      { line: 2, member: 'asyncDispose' },
    ]);
  });
});
