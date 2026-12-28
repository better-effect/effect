import assert from 'node:assert/strict';
import type { Context } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import { asNode, asRecord, isRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import {
  importSources,
  importedNames,
  isImportedCallee,
  isImportedFromBetterEffect,
} from '../../src/kit/imports.ts';
import { contextOf as fakeContextOf } from '../support/fakes.ts';
import { findAll, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

function contextOf(parsed: Parsed): Context {
  return fakeContextOf(parsed.sourceCode);
}

function calleeOf(parsed: Parsed, text: string, nth = 0): NodeRecord {
  const calls = findAll(parsed.program, (node) => {
    const callee = asRecord(node)['callee'];
    return (
      asRecord(node)['type'] === 'CallExpression' &&
      isRecord(callee) &&
      parsed.sourceCode.getText(asNode(callee)) === text
    );
  });
  const found = calls[nth];
  const callee = found === undefined ? undefined : asRecord(found)['callee'];
  assert(isRecord(callee), `no call of ${text}`);
  return callee;
}

describe('importSources', () => {
  it('maps every specifier style to its module', () => {
    const { program } = parse(
      `import def from 'a';\nimport { x, y as z } from 'b';\nimport * as ns from 'c';`,
    );
    expect([...importSources(program)]).toStrictEqual([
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
    const names = importedNames(program);
    expect(names).not.toHaveLength(0);
    for (const [local, entry] of names) {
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

  it('[SPW-64] is true for a call in a parameter default when the body declares the name', () => {
    const parsed = parse(
      `import { f } from 'lib';\nfunction inner(a = f()) { const f = 0; return [a, f]; }`,
    );
    expect(isImportedCallee(contextOf(parsed), calleeOf(parsed, 'f'))).toBe(true);
  });

  it('[SPW-65] is false for a local alias of the same name', () => {
    const parsed = parse(
      `import { f } from 'lib';\nnamespace N { export const g = () => 0; }\nnamespace M { import f = N.g; f(); }`,
    );
    expect(isImportedCallee(contextOf(parsed), calleeOf(parsed, 'f'))).toBe(false);
  });

  it('[SPW-66] [regression] is true beside a local type of the same name', () => {
    const parsed = parse(`import { f } from 'lib';\nfunction inner() { type f = string; f(); }`);
    expect(isImportedCallee(contextOf(parsed), calleeOf(parsed, 'f'))).toBe(true);
  });

  it('is false for callees without an identifier root (exceptional)', () => {
    const parsed = parse(`import { f } from 'lib';\nf()();\n(0, f)();\nobj.a.b();`);
    const context = contextOf(parsed);
    expect(isImportedCallee(context, calleeOf(parsed, 'f()'))).toBe(false);
    expect(isImportedCallee(context, calleeOf(parsed, '0, f'))).toBe(false);
    expect(isImportedCallee(context, calleeOf(parsed, 'obj.a.b'))).toBe(false);
  });
});
