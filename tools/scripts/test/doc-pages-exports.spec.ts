import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { readPageSpecs } from '../doc-pages-exports.ts';
import type { PageSpec } from '../doc-pages-model.ts';

type Files = Readonly<Record<string, string>>;
type Flags = Readonly<Record<string, boolean>>;

interface StarCase {
  readonly label: string;
  readonly files: Files;
  readonly flags: Flags;
}

const SOURCE =
  'export class Public {}\nexport interface Shape { readonly side: number }\nexport const val = 1;\n';
const TYPE_STAR = "export type * from './source.js';\n";
const NAMED_BARREL = "export { Public, val } from './source.js';\n";
const IMPORT_BARREL = "import { Public } from './source.js';\nexport { Public };\n";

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

const specsOf = (files: Files): readonly PageSpec[] => readPageSpecs(entryOf(files));

const specNamed = (specs: readonly PageSpec[], name: string): PageSpec => {
  const found = specs.find((spec) => spec.name === name);
  if (found === undefined) throw new Error(`no page named ${name}`);
  return found;
};

const flagsOf = (specs: readonly PageSpec[]): Flags =>
  Object.fromEntries(
    specs.flatMap((spec) =>
      [spec, ...spec.others].map((entry): [string, boolean] => [entry.name, entry.typeOnly]),
    ),
  );

const namesOf = (specs: readonly PageSpec[]) =>
  specs.map(({ name, typeOnly, others }) => ({ name, typeOnly, others }));

const checkStars = (cases: readonly StarCase[]): void => {
  for (const { label, files, flags } of cases) {
    expect(flagsOf(specsOf({ 'source.ts': SOURCE, ...files })), label).toEqual(flags);
  }
};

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
    expect(specNamed(specs, 'add').summary).toBe('Adds two numbers.');
    expect(specNamed(specs, 'old').summary).toBe('Old way');
    expect(specNamed(specs, 'bare').summary).toBe('No summary yet.');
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
    expect(specNamed(specs, 'Shape').summary).toBe('A shape.');
    expect(specNamed(specs, 'Shape').signature.join('\n')).toMatch(
      /interface Shape[\s\S]*readonly side: number/,
    );
    expect(specNamed(specs, 'make').summary).toBe('Makes one.');
    expect(specNamed(specs, 'make').signature.join('\n')).toContain('make: () => number');
    expect(specs.flatMap((spec) => spec.signature).join('\n')).not.toContain('/**');
  });

  it('[DP-03] a value and a type with one name share a page that shows both', () => {
    const specs = specsOf({
      'index.ts':
        'export type Result = { readonly ok: boolean };\nexport const Result = { empty: true };\n',
    });
    expect(specs.map((spec) => spec.name)).toEqual(['Result']);
    const { signature, typeOnly } = specNamed(specs, 'Result');
    expect(signature).toHaveLength(2);
    expect(signature.join('\n')).toContain('type Result');
    expect(signature.join('\n')).toContain('const Result');
    expect(typeOnly).toBe(false);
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
    const { signature } = specNamed(specs, 'pick');
    expect(signature).toHaveLength(3);
    expect(signature[0]).toContain('value: string');
    expect(signature[1]).toContain('value: number');
    expect(signature[2]).toContain('value: boolean');
  });

  it('[DP-05] a name exported twice gives one page titled by the declared name', () => {
    const specs = specsOf({
      'a.ts': 'export function run(): void {}\n',
      'index.ts': "export { run } from './a.js';\nexport { run as execute } from './a.js';\n",
    });
    expect(namesOf(specs)).toEqual([
      { name: 'run', typeOnly: false, others: [{ name: 'execute', typeOnly: false }] },
    ]);
  });

  it('[DP-05] without the declared name the first name in code-unit order is the title', () => {
    const specs = specsOf({
      'a.ts': 'export function run(): void {}\n',
      'index.ts': "export { run as zeta, run as execute } from './a.js';\n",
    });
    expect(namesOf(specs)).toEqual([
      { name: 'execute', typeOnly: false, others: [{ name: 'zeta', typeOnly: false }] },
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
    expect(() => readPageSpecs(path.join(root, 'packages/alpha/src/missing.ts'))).toThrow(/alpha/);
  });

  it('[DP-12] a type error in the package does not stop the read', () => {
    const specs = specsOf({ 'index.ts': "export const broken: number = 'text';\n" });
    expect(specs.map((spec) => spec.name)).toEqual(['broken']);
    expect(specNamed(specs, 'broken').signature.join('\n')).toContain('broken: number');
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
    expect(flagsOf(specs)).toEqual({ Public: true, Shape: false, val: false });
    expect(specs.map((spec) => spec.name)).toEqual(['Public', 'Shape', 'val']);
  });

  it('[DP-18] a namespace re-exported as a type is flagged', () => {
    const specs = specsOf({
      'source.ts': SOURCE,
      'index.ts': "export type * as ns from './source.js';\n",
    });
    expect(flagsOf(specs)).toEqual({ ns: true });
  });

  it('[DP-18] one class exported as a type and as a value keeps a flag for each name', () => {
    const typeThenValue = specsOf({
      'a.ts': 'export class Internal {}\n',
      'index.ts':
        "export type { Internal as Public } from './a.js';\nexport { Internal as Direct } from './a.js';\n",
    });
    expect(namesOf(typeThenValue)).toEqual([
      { name: 'Direct', typeOnly: false, others: [{ name: 'Public', typeOnly: true }] },
    ]);
    const valueThenType = specsOf({
      'a.ts': 'export class Internal {}\n',
      'index.ts':
        "export { Internal as Public } from './a.js';\nexport type { Internal as Direct } from './a.js';\n",
    });
    expect(namesOf(valueThenType)).toEqual([
      { name: 'Direct', typeOnly: true, others: [{ name: 'Public', typeOnly: false }] },
    ]);
  });

  it('[DP-18] a class that arrives through a type-only star is flagged', () => {
    const barrel = { 'barrel.ts': TYPE_STAR };
    checkStars([
      {
        label: 'type star',
        files: { 'index.ts': TYPE_STAR },
        flags: { Public: true, Shape: false, val: true },
      },
      {
        label: 'plain star over a type star',
        files: { ...barrel, 'index.ts': "export * from './barrel.js';\n" },
        flags: { Public: true, Shape: false, val: true },
      },
      {
        label: 'named from the barrel',
        files: { ...barrel, 'index.ts': "export { Public } from './barrel.js';\n" },
        flags: { Public: true },
      },
      {
        label: 'import then export',
        files: {
          ...barrel,
          'index.ts': "import { Public } from './barrel.js';\nexport { Public };\n",
        },
        flags: { Public: true },
      },
      {
        label: 'plain star control',
        files: { 'index.ts': "export * from './source.js';\n" },
        flags: { Public: false, Shape: false, val: false },
      },
      {
        label: 'type star and a value alias',
        files: { 'index.ts': `${TYPE_STAR}export { Public as Direct } from './source.js';\n` },
        flags: { Direct: false, Public: true, Shape: false, val: true },
      },
    ]);
  });

  it('[DP-18] an explicit export takes precedence over a type-only star', () => {
    const explicit = { 'barrel.ts': `${TYPE_STAR}export { Public } from './source.js';\n` };
    checkStars([
      {
        label: 'named from a barrel with an explicit export',
        files: { ...explicit, 'index.ts': "export { Public } from './barrel.js';\n" },
        flags: { Public: false },
      },
      {
        label: 'plain star over a barrel with an explicit export',
        files: { ...explicit, 'index.ts': "export * from './barrel.js';\n" },
        flags: { Public: false, Shape: false, val: true },
      },
      {
        label: 'an own class next to the star',
        files: {
          'barrel.ts': `${TYPE_STAR}export class Public {}\n`,
          'index.ts': "export { Public } from './barrel.js';\n",
        },
        flags: { Public: false },
      },
      {
        label: 'an explicit type-only export next to a value star',
        files: {
          'barrel.ts': "export * from './source.js';\nexport type { Public } from './source.js';\n",
          'index.ts': "export { Public } from './barrel.js';\n",
        },
        flags: { Public: true },
      },
      {
        label: 'an explicit export in the entry',
        files: { 'index.ts': `${TYPE_STAR}export { Public } from './source.js';\n` },
        flags: { Public: false, Shape: false, val: true },
      },
    ]);
  });

  it('[DP-18] a type-only star flags what a barrel re-exports by name', () => {
    const typeOverBarrel = "export type * from './barrel.js';\n";
    const second = {
      'barrel2.ts': "export * from './barrel.js';\n",
      'index.ts': "export type * from './barrel2.js';\n",
    };
    checkStars([
      {
        label: 'named barrel',
        files: { 'barrel.ts': NAMED_BARREL, 'index.ts': typeOverBarrel },
        flags: { Public: true, val: true },
      },
      {
        label: 'named barrel through a second barrel',
        files: { 'barrel.ts': NAMED_BARREL, ...second },
        flags: { Public: true, val: true },
      },
      {
        label: 'import barrel',
        files: { 'barrel.ts': IMPORT_BARREL, 'index.ts': typeOverBarrel },
        flags: { Public: true },
      },
      {
        label: 'import barrel through a second barrel',
        files: { 'barrel.ts': IMPORT_BARREL, ...second },
        flags: { Public: true },
      },
      {
        label: 'named barrel under a plain star',
        files: { 'barrel.ts': NAMED_BARREL, 'index.ts': "export * from './barrel.js';\n" },
        flags: { Public: false, val: false },
      },
      {
        label: 'import barrel under a plain star',
        files: { 'barrel.ts': IMPORT_BARREL, 'index.ts': "export * from './barrel.js';\n" },
        flags: { Public: false },
      },
      {
        label: 'an explicit export in the entry next to the type star',
        files: {
          'barrel.ts': NAMED_BARREL,
          'index.ts': `${typeOverBarrel}export { Public } from './source.js';\n`,
        },
        flags: { Public: false, val: true },
      },
    ]);
  });

  it('[DP-18] one plain star that exposes a binding makes it a value in either order', () => {
    const named = { 'barrel.ts': NAMED_BARREL };
    const both = "export type * from './barrel.js';\nexport * from './barrel.js';\n";
    const doubled = { ...named, 'barrel2.ts': both };
    const typeBarrel = { 'barrelT.ts': TYPE_STAR };
    checkStars([
      {
        label: 'type star first',
        files: { ...named, 'index.ts': both },
        flags: { Public: false, val: false },
      },
      {
        label: 'plain star first',
        files: {
          ...named,
          'index.ts': "export * from './barrel.js';\nexport type * from './barrel.js';\n",
        },
        flags: { Public: false, val: false },
      },
      {
        label: 'two modules that reach one class',
        files: {
          'a.ts': 'export class Public {}\n',
          'b.ts': "export { Public } from './a.js';\n",
          'index.ts': "export type * from './a.js';\nexport * from './b.js';\n",
        },
        flags: { Public: false },
      },
      {
        label: 'a barrel with both stars under a plain star',
        files: { ...doubled, 'index.ts': "export * from './barrel2.js';\n" },
        flags: { Public: false, val: false },
      },
      {
        label: 'a barrel with both stars under a type star',
        files: { ...doubled, 'index.ts': "export type * from './barrel2.js';\n" },
        flags: { Public: true, val: true },
      },
      {
        label: 'two type-only paths',
        files: { ...typeBarrel, 'index.ts': `export * from './barrelT.js';\n${TYPE_STAR}` },
        flags: { Public: true, Shape: false, val: true },
      },
      {
        label: 'a type-only path and a value path',
        files: {
          ...typeBarrel,
          'index.ts': "export * from './barrelT.js';\nexport * from './source.js';\n",
        },
        flags: { Public: false, Shape: false, val: false },
      },
    ]);
  });

  it('[DP-18] two barrels that star-export each other end with the names of both', () => {
    const cycle = {
      'one.ts': "export * from './two.js';\nexport const one = 1;\n",
      'two.ts': "export * from './one.js';\nexport const two = 2;\n",
    };
    expect(flagsOf(specsOf({ ...cycle, 'index.ts': "export * from './one.js';\n" }))).toEqual({
      one: false,
      two: false,
    });
    expect(flagsOf(specsOf({ ...cycle, 'index.ts': "export type * from './one.js';\n" }))).toEqual({
      one: true,
      two: true,
    });
  });
});
