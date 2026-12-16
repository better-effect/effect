import { describe, expect, it } from '@rstest/core';
import { mergeImports } from '../src/tidy.ts';

describe('mergeImports', () => {
  it('[tidy] merges two type imports of one module', () => {
    const text = "import type { A } from 'm';\nimport type { B } from 'm';\nexport const x = 1;\n";
    expect(mergeImports(text)).toBe("import type { A, B } from 'm';\nexport const x = 1;\n");
  });

  it('[tidy] keeps the value import and the type import of one module apart', () => {
    const text =
      "import { a } from 'm';\nimport type { A } from 'm';\nimport { b } from 'm';\nimport type { B } from 'm';\n";
    expect(mergeImports(text)).toBe("import { a, b } from 'm';\nimport type { A, B } from 'm';\n");
  });

  it('[tidy] splits several imports on one line', () => {
    const text =
      "import type { Op } from './a.ts'; import type { ErrorOf } from './b.ts';\nexport {};\n";
    expect(mergeImports(text)).toBe(
      "import type { Op } from './a.ts';\nimport type { ErrorOf } from './b.ts';\nexport {};\n",
    );
  });

  it('[tidy] merges a default import with a named import', () => {
    expect(mergeImports("import d from 'm';\nimport { a } from 'm';\n")).toBe(
      "import d, { a } from 'm';\n",
    );
  });

  it('[tidy] lists a repeated name once and keeps aliases and inline type modifiers', () => {
    const text = "import { a, b as c } from 'm';\nimport { a, type T } from 'm';\n";
    expect(mergeImports(text)).toBe("import { a, b as c, type T } from 'm';\n");
  });

  it('[tidy] keeps the quote style and a missing semicolon of the first declaration', () => {
    expect(mergeImports('import { a } from "m"\nimport { b } from "m"\n')).toBe(
      'import { a, b } from "m"\n',
    );
  });

  it('[tidy] is idempotent', () => {
    const text =
      "import { a } from 'm';\nimport type { A } from 'm';\nimport { b } from 'm';\nimport type { B } from 'n'; import { z } from 'n';\n";
    const once = mergeImports(text);
    expect(mergeImports(once)).toBe(once);
  });

  it('[tidy] leaves namespace, side-effect and attribute imports alone', () => {
    const text =
      "import * as ns from 'm';\nimport { a } from 'm';\nimport 'side';\nimport 'side';\nimport j from './j.json' with { type: 'json' };\nimport k from './j.json' with { type: 'json' };\n";
    expect(mergeImports(text)).toBe(text);
  });

  it('[tidy] keeps comments and the body', () => {
    const text =
      "// leading\nimport { a } from 'm';\n// second\nimport { b } from 'm';\nexport const x = a + b;\n";
    const out = mergeImports(text);
    expect(out).toContain('// leading');
    expect(out).toContain('// second');
    expect(out).toContain('export const x = a + b;');
    expect(out.match(/from 'm'/g)).toHaveLength(1);
  });

  it('[tidy] returns empty text, import-free text and unparsable text unchanged', () => {
    expect(mergeImports('')).toBe('');
    expect(mergeImports('export const x = 1;\n')).toBe('export const x = 1;\n');
    expect(mergeImports("import { from 'm';\nimport {{{\n")).toBe(
      "import { from 'm';\nimport {{{\n",
    );
  });
});
