import { describe, expect, it } from '@rstest/core';
import { importExtensionStyle, relativeModuleSpecifier } from '../../src/kit/generated.ts';
import { parse } from '../support/parse.ts';

describe('relativeModuleSpecifier', () => {
  it('[kit-phase3] resolves a sibling directory from src/', () => {
    expect(relativeModuleSpecifier('src/a.ts', 'src/migrated/flip.ts', '.ts')).toBe(
      './migrated/flip.ts',
    );
  });

  it('[kit-phase3] climbs out of test/', () => {
    expect(relativeModuleSpecifier('test/x.ts', 'src/migrated/flip.ts', '.ts')).toBe(
      '../src/migrated/flip.ts',
    );
  });

  it('[kit-phase3] reaches airlocks/ at the project root', () => {
    expect(relativeModuleSpecifier('src/a.ts', 'airlocks/unknown.ts', '.ts')).toBe(
      '../airlocks/unknown.ts',
    );
  });

  it('[kit-phase3] uses ./ for the same directory', () => {
    expect(relativeModuleSpecifier('src/migrated/log.ts', 'src/migrated/flip.ts', '.ts')).toBe(
      './flip.ts',
    );
  });

  it('[kit-phase3] normalises Windows separators', () => {
    expect(relativeModuleSpecifier('src\\deep\\a.ts', 'src/migrated/duration.ts', '.ts')).toBe(
      '../migrated/duration.ts',
    );
  });

  it('[kit-phase3] swaps the extension for the .js style', () => {
    expect(relativeModuleSpecifier('src/a.ts', 'src/migrated/flip.ts', '.js')).toBe(
      './migrated/flip.js',
    );
  });

  it('[kit-phase3] omits the extension for the empty style', () => {
    expect(relativeModuleSpecifier('src/a.ts', 'src/migrated/flip.ts', '')).toBe('./migrated/flip');
  });
});

describe('importExtensionStyle', () => {
  it('[kit-phase3] picks .ts when most relative imports end in .ts', () => {
    const source = [
      "import { a } from './a.ts';",
      "import { b } from './b.ts';",
      "import { c } from './c.js';",
    ].join('\n');
    expect(importExtensionStyle(parse(source).sourceCode)).toBe('.ts');
  });

  it('[kit-phase3] picks .js when most relative imports end in .js', () => {
    const source = [
      "import { a } from './a.js';",
      "import { b } from '../b.js';",
      "import { c } from './c.ts';",
    ].join('\n');
    expect(importExtensionStyle(parse(source).sourceCode)).toBe('.js');
  });

  it('[kit-phase3] gives .js on a tie', () => {
    const source = ["import { a } from './a.ts';", "import { b } from './b.js';"].join('\n');
    expect(importExtensionStyle(parse(source).sourceCode)).toBe('.js');
  });

  it('[kit-phase3] gives .js without relative imports', () => {
    const source = "import { a } from 'package-a';\nconst b = 1;";
    expect(importExtensionStyle(parse(source).sourceCode)).toBe('.js');
  });

  it('[kit-phase3] gives the empty style when extensionless imports dominate', () => {
    const source = [
      "import { a } from './a';",
      "import { b } from './b';",
      "import { c } from './c.js';",
    ].join('\n');
    expect(importExtensionStyle(parse(source).sourceCode)).toBe('');
  });

  it('[kit-phase3] ignores package imports when counting', () => {
    const source = [
      "import { a } from 'pkg-a/index.js';",
      "import { b } from 'pkg-b/index.js';",
      "import { c } from './c.ts';",
    ].join('\n');
    expect(importExtensionStyle(parse(source).sourceCode)).toBe('.ts');
  });
});
