/*
Feature: Import sources and import-resolution helpers
  As a rule author of the backlog rules
  I want one place for the local-name to module map and for "this callee is imported and not shadowed"
  So that the retry, repeat, handle, duration, throwing-parse and ambient-deps rules stop repeating them

  Scenario: import sources of every specifier style
    Given named, aliased, default and namespace imports from several modules
    Then importSources maps each local name to its module specifier

  Scenario: type imports are included
    Given import type { T } from 'lib'
    Then importSources maps T to lib

  Scenario: no imports, and a program without a body
    Given a file without import declarations
    Then importSources is empty

  Scenario: imported from a better-effect package and not shadowed
    Given a callee whose name is imported from a '@better-effect/*' module
    Then isImportedFromBetterEffect is true
    But an import from another library, a name that is not imported and a name shadowed by a parameter give false

  Scenario: imported callee
    Given a call of an imported function (`f()`) or an imported namespace member (`ns.f()`)
    Then isImportedCallee is true
    But a local function, a parameter that shadows the import, a call on a non-identifier root and a literal callee give false

Unit tests are generated from this BDD description.
*/
import type { Context } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import type { NodeRecord } from '../../src/kit/ast.ts';
import {
  importSources,
  importedNames,
  isImportedCallee,
  isImportedFromBetterEffect,
} from '../../src/kit/imports.ts';
import { findAll, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

function contextOf(parsed: Parsed): Context {
  return { sourceCode: parsed.sourceCode } as unknown as Context;
}

/** The callee of the nth call whose callee text is `text`. */
function calleeOf(parsed: Parsed, text: string, nth = 0): NodeRecord {
  const calls = findAll(
    parsed.program,
    (node) =>
      (node as unknown as NodeRecord)['type'] === 'CallExpression' &&
      parsed.sourceCode.getText((node as unknown as { readonly callee: never }).callee) === text,
  );
  const callee = (calls[nth] as unknown as NodeRecord | undefined)?.['callee'];
  if (typeof callee !== 'object' || callee === null) throw new Error(`no call of ${text}`);
  return callee as NodeRecord;
}

describe('importSources', () => {
  it('maps every specifier style to its module', () => {
    const { program } = parse(
      `import def from 'a';\nimport { x, y as z } from 'b';\nimport * as ns from 'c';`,
    );
    expect([...importSources(program)]).toEqual([
      ['def', 'a'],
      ['x', 'b'],
      ['z', 'b'],
      ['ns', 'c'],
    ]);
  });

  it('includes type imports', () => {
    const { program } = parse(`import type { T } from 'lib';`);
    expect(importSources(program).get('T')).toBe('lib');
  });

  it('is empty for a file without imports (exceptional)', () => {
    expect(importSources(parse('const a = 1;').program).size).toBe(0);
  });

  it('agrees with importedNames on the module of every name', () => {
    const { program } = parse(`import a, { b as c } from 'm';\nimport * as d from 'n';`);
    const sources = importSources(program);
    for (const [local, entry] of importedNames(program)) {
      expect(sources.get(local), local).toBe(entry.source);
    }
  });
});

describe('isImportedFromBetterEffect', () => {
  const code = `import { retry } from '@better-effect/schedule';
import { other } from 'lib';
retry(1);
other(1);
missing(1);
function shadow(retry: () => void) { retry(); }
`;

  it('is true for a name imported from a better-effect module', () => {
    const parsed = parse(code);
    const imports = importedNames(parsed.program);
    expect(isImportedFromBetterEffect(contextOf(parsed), imports, calleeOf(parsed, 'retry'))).toBe(
      true,
    );
  });

  it('is false for another library, an unknown name and a shadowed name', () => {
    const parsed = parse(code);
    const imports = importedNames(parsed.program);
    const context = contextOf(parsed);
    expect(isImportedFromBetterEffect(context, imports, calleeOf(parsed, 'other'))).toBe(false);
    expect(isImportedFromBetterEffect(context, imports, calleeOf(parsed, 'missing'))).toBe(false);
    expect(isImportedFromBetterEffect(context, imports, calleeOf(parsed, 'retry', 1))).toBe(false);
  });
});

describe('isImportedCallee', () => {
  it('is true for an imported function and an imported namespace member', () => {
    const parsed = parse(`import { f } from 'lib';\nimport * as ns from 'lib';\nf();\nns.g();`);
    const context = contextOf(parsed);
    expect(isImportedCallee(context, calleeOf(parsed, 'f'))).toBe(true);
    expect(isImportedCallee(context, calleeOf(parsed, 'ns.g'))).toBe(true);
  });

  it('is false for a local function and a parameter that shadows the import', () => {
    const parsed = parse(
      `import { f } from 'lib';\nfunction local() {}\nlocal();\nfunction inner(f: () => void) { f(); }`,
    );
    const context = contextOf(parsed);
    expect(isImportedCallee(context, calleeOf(parsed, 'local'))).toBe(false);
    expect(isImportedCallee(context, calleeOf(parsed, 'f'))).toBe(false);
  });

  it('is false for callees without an identifier root (exceptional)', () => {
    const parsed = parse(`import { f } from 'lib';\nf()();\n(0, f)();\nobj.a.b();`);
    const context = contextOf(parsed);
    expect(isImportedCallee(context, calleeOf(parsed, 'f()'))).toBe(false);
    expect(isImportedCallee(context, calleeOf(parsed, '0, f'))).toBe(false);
    expect(isImportedCallee(context, calleeOf(parsed, 'obj.a.b'))).toBe(false);
  });
});
