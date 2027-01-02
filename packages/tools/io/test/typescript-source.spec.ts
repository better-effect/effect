import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, assert, beforeEach, describe, expect, it } from '@rstest/core';
import { writeTree } from '@better-effect/tools-test-support/isolated-git';
import ts from 'typescript';
import {
  ambientTypeRoot,
  isObjectType,
  isTypeReference,
  parseSource,
  programOf,
  referenceTarget,
  unaliasedSymbol,
} from '../src/typescript-source.ts';

const MANIFEST = 'node_modules/@types/node/package.json';
const SCRIPT = 'src/script.ts';
const TYPES = 'node_modules/@types';

let root = '';

function expectCode(from: string, code: string): void {
  expect(() => ambientTypeRoot(from)).toThrow(expect.objectContaining({ code }));
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'typescript-source-')));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('ambientTypeRoot', () => {
  it('[ATR-01] a file path gives the @types folder nearest to that file (valid)', () => {
    writeTree(root, { [MANIFEST]: '{}' });
    expect(ambientTypeRoot(path.join(root, SCRIPT))).toBe(path.join(root, TYPES));
  });

  it('[ATR-02] a file URL gives the same folder as its path (valid)', () => {
    writeTree(root, { [MANIFEST]: '{}' });
    const from = pathToFileURL(path.join(root, SCRIPT)).href;
    expect(ambientTypeRoot(from)).toBe(path.join(root, TYPES));
  });

  it('[ATR-03] a place with no @types/node above it throws (exceptional)', () => {
    expectCode(path.join(root, SCRIPT), 'MODULE_NOT_FOUND');
  });

  it('[ATR-04] a nearest @types/node that hides its manifest throws (exceptional)', () => {
    writeTree(root, { [MANIFEST]: '{ "exports": {} }' });
    expectCode(path.join(root, SCRIPT), 'ERR_PACKAGE_PATH_NOT_EXPORTED');
  });

  it('[ATR-05] a relative path and an empty text throw (invalid)', () => {
    expectCode(SCRIPT, 'ERR_INVALID_ARG_VALUE');
    expectCode('', 'ERR_INVALID_ARG_VALUE');
  });
});

const ENTRY = 'entry.ts';
const SOURCES = {
  'origin.ts': 'export interface Box<T> { readonly value: T } export const count = 1;',
  [ENTRY]: `import type { Box } from './origin.ts';
export { count as total, gone } from './origin.ts';
export type { Box as Crate } from './origin.ts';
export const own = 2;
export interface Plain { readonly name: string }
export interface Derived extends Box<number> {}
export type Held = Box<string>;
export type Text = string;`,
};
const OPTIONS: ts.CompilerOptions = {
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  allowImportingTsExtensions: true,
  noEmit: true,
  noLib: true,
  types: [],
};

interface EntryReader {
  readonly checker: ts.TypeChecker;
  readonly symbolOf: (name: string) => ts.Symbol;
}

function entryReader(): EntryReader {
  writeTree(root, SOURCES);
  const file = path.join(root, ENTRY);
  const program = programOf([file], OPTIONS);
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file);
  const module = source === undefined ? undefined : checker.getSymbolAtLocation(source);
  assert(module !== undefined, 'the entry is no module');
  const exported = new Map(checker.getExportsOfModule(module).map((one) => [one.name, one]));
  const symbolOf = (name: string): ts.Symbol => {
    const found = exported.get(name);
    assert(found !== undefined, `the entry has no export ${name}`);
    return found;
  };
  return { checker, symbolOf };
}

describe('the TypeScript API helpers', () => {
  it('[TSR-5421-1] an alias gives its target, also a type-only alias, and another symbol gives itself (valid)', () => {
    const { checker, symbolOf } = entryReader();
    expect(unaliasedSymbol(checker, symbolOf('total')).name).toBe('count');
    expect(unaliasedSymbol(checker, symbolOf('Crate')).name).toBe('Box');
    expect(unaliasedSymbol(checker, symbolOf('own'))).toBe(symbolOf('own'));
  });

  it('[TSR-5421-2] an alias of a missing export gives a symbol with no declaration (invalid)', () => {
    const { checker, symbolOf } = entryReader();
    expect(unaliasedSymbol(checker, symbolOf('gone')).declarations).toBeUndefined();
  });

  it('[TSR-5421-3] object and reference guards follow the compiler flags (valid)', () => {
    const { checker, symbolOf } = entryReader();
    const kinds = ['Held', 'Derived', 'Plain', 'Text'].map((name) => {
      const type = checker.getDeclaredTypeOfSymbol(symbolOf(name));
      return [name, isObjectType(type), isTypeReference(type)];
    });
    expect(kinds).toStrictEqual([
      ['Held', true, true],
      ['Derived', true, true],
      ['Plain', true, false],
      ['Text', false, false],
    ]);
  });
});

function targetsIn(text: string): readonly string[] {
  const nodes: ts.Node[] = [parseSource(ENTRY, text)];
  for (const node of nodes) {
    ts.forEachChild(node, (child) => {
      nodes.push(child);
    });
  }
  return nodes.flatMap((node) => referenceTarget(node)?.getText() ?? []);
}

describe('referenceTarget', () => {
  it.each([
    ['type One = lib.Box<string>;', 'lib.Box'],
    ['interface Two extends lib.Crate<number> {}', 'lib.Crate'],
    ['type Three = typeof lib.total;', 'lib.total'],
    ["type Four = import('./origin.ts').Held;", 'Held'],
  ])('[TSR-5776-1] a reference gives its written name (valid): %s', (text, target) => {
    expect(targetsIn(text)).toStrictEqual([target]);
  });

  it.each(["type Five = import('./origin.ts');", 'type Six = string;'])(
    '[TSR-5776-2] a type that names nothing gives no target (invalid): %s',
    (text) => {
      expect(targetsIn(text)).toStrictEqual([]);
    },
  );
});
