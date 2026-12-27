import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { readPageSpecs } from '../doc-pages-exports.ts';
import type { EntryRead, PageSpec } from '../doc-pages-model.ts';

type Files = Readonly<Record<string, string>>;

const SOURCE =
  'export class Public {}\nexport interface Shape { readonly side: number }\nexport const val = 1;\n';
const RUN = 'export function run(): void {}\n';
const WILDCARD_FORMS = ['*', 'type *', '* as ns', 'type * as ns'] as const;
const DEPENDENCY_ENTRY = [
  '/** Says hello. */',
  'export function greet(): Greeting { return "hi"; }',
  'export function twice(value: string): string;',
  'export function twice(value: number): number;',
  'export function twice(value: string | number): string | number { return value; }',
  'export type Greeting = string;',
  '',
].join('\n');
const DEPENDENCY_REEXPORT =
  "export { greet, twice } from '@x/beta';\nexport type { Greeting } from '@x/beta';\n";

let root = '';

const write = (file: string, content: string): string => {
  const target = path.join(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
  return target;
};

const entryOf = (files: Files): string => {
  rmSync(path.join(root, 'packages'), { recursive: true, force: true });
  write(
    'packages/alpha/package.json',
    JSON.stringify({ name: '@x/alpha', type: 'module', exports: { '.': './src/index.ts' } }),
  );
  for (const [name, content] of Object.entries(files)) {
    write(`packages/alpha/src/${name}`, content);
  }
  return path.join(root, 'packages/alpha/src/index.ts');
};

const readOf = (files: Files): EntryRead => {
  const entry = entryOf(files);
  return readPageSpecs(path.join(root, 'packages/alpha'), entry);
};

const withDependency = (files: Files, dependency: Files): EntryRead => {
  const entry = entryOf(files);
  write(
    'packages/beta/package.json',
    JSON.stringify({
      name: '@x/beta',
      type: 'module',
      exports: { '.': { '@better-effect/source': './src/index.ts' } },
    }),
  );
  for (const [name, content] of Object.entries(dependency)) {
    write(`packages/beta/src/${name}`, content);
  }
  mkdirSync(path.join(root, 'packages/alpha/node_modules/@x'), { recursive: true });
  symlinkSync(
    path.join(root, 'packages/beta'),
    path.join(root, 'packages/alpha/node_modules/@x/beta'),
  );
  return readPageSpecs(path.join(root, 'packages/alpha'), entry);
};

const specsOf = (files: Files): readonly PageSpec[] => {
  const { specs, problems } = readOf(files);
  expect(problems).toEqual([]);
  return specs;
};

const specNamed = (specs: readonly PageSpec[], name: string): PageSpec | undefined =>
  specs.find((spec) => spec.name === name);

const flagsOf = (specs: readonly PageSpec[]) => specs.map((spec) => [spec.name, spec.typeOnly]);

const second = (line: string, name: string, kept: string): string =>
  `${line} exports ${name} as a second name of ${kept}; keep one public name (DL-265)`;

const wildcard = (line: string): EntryRead => ({
  specs: [],
  problems: [`${line} re-exports with a wildcard; list the names (DL-264)`],
});

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'doc-pages-exports-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('tools/doc-pages-exports', () => {
  it('[DP-02] the summary is the first sentence of the comment without its tags', () => {
    const specs = specsOf({
      'index.ts': [
        '/**',
        ' * Adds two',
        ' * numbers. Second sentence.',
        ' * @see https://example.test/add',
        ' */',
        'export const add = 1;',
        '/**',
        ' * Old way',
        ' * @deprecated use add',
        ' */',
        'export const old = 1;',
        'export const bare = 1;',
        '',
      ].join('\n'),
    });
    expect(specNamed(specs, 'add')?.summary).toBe('Adds two numbers.');
    expect(specNamed(specs, 'old')?.summary).toBe('Old way');
    expect(specNamed(specs, 'bare')?.summary).toBe('No summary yet.');
  });

  it('[DP-02] a re-export by name shows the comment and declaration of the original', () => {
    const specs = specsOf({
      'a.ts': [
        '/** A shape. */',
        'export interface Shape { readonly side: number }',
        '/** Makes one. */',
        'export const make = (): number => 1;',
        '',
      ].join('\n'),
      'index.ts': "export { make } from './a.js';\nexport type { Shape } from './a.js';\n",
    });
    expect(specNamed(specs, 'Shape')?.summary).toBe('A shape.');
    expect(specNamed(specs, 'Shape')?.signature.join('\n')).toMatch(
      /interface Shape[\s\S]*readonly side: number/,
    );
    expect(specNamed(specs, 'make')?.summary).toBe('Makes one.');
    expect(specNamed(specs, 'make')?.signature.join('\n')).toContain('make: () => number');
    expect(specs.flatMap((spec) => spec.signature).join('\n')).not.toContain('/**');
  });

  it('[DP-02] a re-export from a dependency package shows the comment and declaration of the original', () => {
    const { specs, problems } = withDependency(
      { 'index.ts': DEPENDENCY_REEXPORT },
      { 'index.ts': DEPENDENCY_ENTRY },
    );
    expect(problems).toEqual([]);
    expect(specs.map((spec) => spec.name)).toEqual(['Greeting', 'greet', 'twice']);
    expect(specNamed(specs, 'greet')?.summary).toBe('Says hello.');
    expect(specNamed(specs, 'greet')?.signature).toEqual([
      'export declare function greet(): Greeting;',
    ]);
    expect(specNamed(specs, 'twice')?.signature).toEqual([
      'export declare function twice(value: string): string;',
      'export declare function twice(value: number): number;',
    ]);
    expect(specNamed(specs, 'Greeting')?.signature).toEqual(['export type Greeting = string;']);
  });

  it('[DP-02] a re-export inside the package and one from a dependency both show a signature', () => {
    const { specs, problems } = withDependency(
      {
        'local.ts': 'export function own(): void {}\n',
        'index.ts': `${DEPENDENCY_REEXPORT}export { own } from './local.js';\n`,
      },
      { 'index.ts': DEPENDENCY_ENTRY },
    );
    expect(problems).toEqual([]);
    expect(specNamed(specs, 'own')?.signature).toEqual(['export declare function own(): void;']);
    expect(specNamed(specs, 'greet')?.signature).toEqual([
      'export declare function greet(): Greeting;',
    ]);
  });

  it('[DP-18] [regression] a wildcard inside a dependency package is not reported against this package', () => {
    const { specs, problems } = withDependency(
      { 'index.ts': "export { greet, twice } from '@x/beta';\n" },
      {
        'index.ts': `export * from './more.ts';\n${DEPENDENCY_ENTRY}`,
        'more.ts': 'export const extra = 1;\n',
      },
    );
    expect(problems).toEqual([]);
    expect(specs.map((spec) => spec.name)).toEqual(['greet', 'twice']);
  });

  it('[DP-03] a value and a type with one name share a page that shows both', () => {
    const specs = specsOf({
      'index.ts':
        'export type Result = { readonly ok: boolean };\nexport const Result = { empty: true };\n',
    });
    expect(specs.map((spec) => spec.name)).toEqual(['Result']);
    const found = specNamed(specs, 'Result');
    expect(found?.signature).toHaveLength(2);
    expect(found?.signature.join('\n')).toContain('type Result');
    expect(found?.signature.join('\n')).toContain('const Result');
    expect(found?.typeOnly).toBe(false);
  });

  it('[DP-04] each overload of a function appears once and in source order', () => {
    const specs = specsOf({
      'index.ts': [
        'export function pick(value: string): string;',
        'export function pick(value: number): number;',
        'export function pick(value: boolean): boolean;',
        'export function pick(value: unknown): unknown {',
        '  return value;',
        '}',
        '',
      ].join('\n'),
    });
    const signature = specNamed(specs, 'pick')?.signature;
    expect(signature).toHaveLength(3);
    expect(signature?.[0]).toContain('value: string');
    expect(signature?.[1]).toContain('value: number');
    expect(signature?.[2]).toContain('value: boolean');
  });

  it('[DP-05] a second name of the declared name is a problem at its own line', () => {
    const { problems } = readOf({
      'a.ts': RUN,
      'index.ts': "export { run } from './a.js';\nexport { run as execute } from './a.js';\n",
    });
    expect(problems).toEqual([second('src/index.ts:2', 'execute', 'run')]);
  });

  it('[DP-05] without the declared name the first name in code-unit order is kept', () => {
    const { problems } = readOf({
      'a.ts': RUN,
      'index.ts': "export { run as zeta, run as execute } from './a.js';\n",
    });
    expect(problems).toEqual([second('src/index.ts:1', 'zeta', 'execute')]);
  });

  it('[DP-05] a default export next to the named one is a second name', () => {
    const { problems } = readOf({ 'index.ts': `${RUN}export default run;\n` });
    expect(problems).toEqual([second('src/index.ts:2', 'default', 'run')]);
  });

  it('[DP-05] second names through a barrel are listed by line, one for each extra name', () => {
    const { problems } = readOf({
      'a.ts': RUN,
      'barrel.ts': "export { run as execute } from './a.js';\n",
      'index.ts': [
        "export { run as zeta } from './a.js';",
        "export { execute } from './barrel.js';",
        "export { run } from './a.js';",
        '',
      ].join('\n'),
    });
    expect(problems).toEqual([
      second('src/index.ts:1', 'zeta', 'run'),
      second('src/index.ts:2', 'execute', 'run'),
    ]);
  });

  it('[DP-05] one renamed export alone is no problem and keeps the new name', () => {
    const specs = specsOf({
      'a.ts': RUN,
      'index.ts': "export { run as execute } from './a.js';\n",
    });
    expect(specs.map((spec) => spec.name)).toEqual(['execute']);
  });

  it('[DP-06] each export is a function, a type or another kind', () => {
    const specs = specsOf({
      'index.ts': [
        'export function declared(): void {}',
        'export const arrow = (): number => 1;',
        'export interface Shape { readonly side: number }',
        'export type Alias = string;',
        'export class Klass {}',
        'export const record = { side: 1 };',
        'export const Merged = (): number => 1;',
        'export type Merged = number;',
        '',
      ].join('\n'),
    });
    expect(specs.map((spec) => [spec.name, spec.kind])).toEqual([
      ['Alias', 'type'],
      ['Klass', 'other'],
      ['Merged', 'other'],
      ['Shape', 'type'],
      ['arrow', 'function'],
      ['declared', 'function'],
      ['record', 'other'],
    ]);
  });

  it('[DP-07] pages are listed by name in code-unit order', () => {
    const specs = specsOf({
      'index.ts': 'export const beta = 1;\nexport const alpha = 1;\nexport const Zed = 1;\n',
    });
    expect(specs.map((spec) => spec.name)).toEqual(['Zed', 'alpha', 'beta']);
  });

  it('[DP-12] an entry that exports nothing has no pages', () => {
    expect(specsOf({ 'index.ts': 'export {};\n' })).toEqual([]);
  });

  it('[DP-12] an entry file that does not exist is an error that names the package', () => {
    entryOf({ 'index.ts': 'export {};\n' });
    const folder = path.join(root, 'packages/alpha');
    expect(() => readPageSpecs(folder, path.join(folder, 'src/missing.ts'))).toThrow(/alpha/);
  });

  it('[DP-12] a type error in the package does not stop the read', () => {
    const specs = specsOf({ 'index.ts': "export const broken: number = 'text';\n" });
    expect(specs.map((spec) => spec.name)).toEqual(['broken']);
    expect(specNamed(specs, 'broken')?.signature.join('\n')).toContain('broken: number');
  });

  it('[DP-20] a name that cannot be a file name is still read', () => {
    const specs = specsOf({
      'a.ts': 'export function add(): void {}\n',
      'index.ts': "export { add as 'status/ready' } from './a.js';\n",
    });
    expect(specs.map((spec) => spec.name)).toEqual(['status/ready']);
  });

  it('[DP-18] a type-only re-export is flagged, a value re-export and an interface are not', () => {
    const specs = specsOf({
      'a.ts': 'export class Internal {}\n',
      'source.ts': SOURCE,
      'barrel.ts': "export type { Internal as Public } from './a.js';\n",
      'index.ts': [
        "export { Public } from './barrel.js';",
        "export { val } from './source.js';",
        "export type { Shape } from './source.js';",
        '',
      ].join('\n'),
    });
    expect(flagsOf(specs)).toEqual([
      ['Public', true],
      ['Shape', false],
      ['val', false],
    ]);
  });

  it('[DP-18] a type-only import that is exported again is flagged', () => {
    const specs = specsOf({
      'source.ts': SOURCE,
      'index.ts': "import type { Public as Shown } from './source.js';\nexport { Shown };\n",
    });
    expect(flagsOf(specs)).toEqual([['Shown', true]]);
  });

  it('[DP-18] every wildcard form in the entry is a problem and gives no specs', () => {
    for (const form of WILDCARD_FORMS) {
      const read = readOf({
        'source.ts': SOURCE,
        'index.ts': `export ${form} from './source.js';\n`,
      });
      expect(read, form).toEqual(wildcard('src/index.ts:1'));
    }
  });

  it('[DP-18] every wildcard form in a barrel that the entry names is reported at the barrel', () => {
    for (const form of WILDCARD_FORMS) {
      const read = readOf({
        'source.ts': SOURCE,
        'barrel.ts': `export const own = 1;\nexport ${form} from './source.js';\n`,
        'index.ts': "export { own } from './barrel.js';\n",
      });
      expect(read, form).toEqual(wildcard('src/barrel.ts:2'));
    }
  });

  it('[DP-18] an exported namespace import is reported at the line of the import', () => {
    const read = readOf({
      'source.ts': SOURCE,
      'index.ts': "export const own = 1;\nimport * as ns from './source.js';\nexport { ns };\n",
    });
    expect(read).toEqual(wildcard('src/index.ts:2'));
  });

  it('[DP-18] a namespace import that stays inside the package is not reported', () => {
    const specs = specsOf({
      'source.ts': SOURCE,
      'index.ts': "import * as ns from './source.js';\nexport const count = ns.val;\n",
    });
    expect(specs.map((spec) => spec.name)).toEqual(['count']);
  });
});
