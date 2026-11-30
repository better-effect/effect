/*
Feature: import tidy (merge same-module imports, one statement per line)
  As a developer reading a migrated file
  I want one value import and one `import type` per module, each on its own line
  So that the codemod output is stable, has no duplicate imports and survives a second run unchanged

  Scenario: imports of one module with the same kind merge into one declaration (T-1004)
    Given two `import type` declarations from the same module
    When the imports are tidied
    Then one `import type` declaration lists both names
    And the value imports of that module are merged separately from the type imports

  Scenario: several imports on one line get one line each (T-1004)
    Given `import type { Op } from './a.ts'; import type { ErrorOf } from './b.ts';` on a single line
    When the imports are tidied
    Then every declaration sits on its own line, in the original order

  Scenario: default and named value imports of one module merge
    Given `import d from 'm'` and `import { a } from 'm'`
    When the imports are tidied
    Then one declaration `import d, { a } from 'm'` remains

  Scenario: a name imported twice is listed once, aliases and inline type modifiers are kept
    Given two imports of one module that both name `a`, one with `b as c` and one with `type T`
    When the imports are tidied
    Then `a` is listed once and `b as c` and `type T` are kept

  Scenario: tidying twice equals tidying once
    Given a tidied text
    When it is tidied again
    Then the text is identical

  Scenario: declarations that cannot merge safely are left alone
    Given a namespace import, a side-effect import and an import with attributes
    When the imports are tidied
    Then each of them is unchanged and none is dropped

  Scenario: comments next to imports and the body survive
    Given a comment above an import that gets merged away and a body after the imports
    When the imports are tidied
    Then the comment and the body are still in the text

  Scenario: text that is not an import-bearing module is returned as is
    Given an empty text, a text without imports, and text that does not parse
    When the imports are tidied
    Then the same text comes back and nothing throws

Unit tests are generated from this BDD description.
*/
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
