import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { betterEffectNamespaces, betterEffectNames } from '../../src/kit/better-effect-imports.ts';
import { FAILURE_TAG_KEYS, isTagRead, taggedClasses } from '../../src/kit/failure-tag.ts';
import type { TaggedClass } from '../../src/kit/failure-tag.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { findAll, parse } from '../support/parse.ts';
import { asRecord } from '../../src/kit/ast.ts';

function classesOf(code: string): readonly TaggedClass[] {
  const { program } = parse(code);
  return taggedClasses(program, betterEffectNames(program), betterEffectNamespaces(program));
}

const IMPORT = `import { NamedError } from '@better-effect/core';\n`;

function memberOf(code: string): NodeRecord {
  const { program } = parse(code);
  const [member] = findAll(program, (node) => asRecord(node)['type'] === 'MemberExpression');
  assert(member !== undefined, 'no member');
  return asRecord(member);
}

describe('FAILURE_TAG_KEYS', () => {
  it('is the H7 name key first and the legacy _tag key second (DL-58, D-H7-04)', () => {
    expect(FAILURE_TAG_KEYS).toStrictEqual(['name', '_tag']);
  });
});

describe('taggedClasses', () => {
  it('finds a class declaration', () => {
    const [found, ...rest] = classesOf(
      `${IMPORT}class NotFound extends NamedError('NotFound')<{ id: string }>() {}`,
    );
    expect(rest).toStrictEqual([]);
    expect(found?.className).toBe('NotFound');
    expect(found?.tag).toBe('NotFound');
    expect(found?.node['type']).toBe('ClassDeclaration');
    expect(found?.tagNode?.['type']).toBe('Literal');
  });

  it('finds a class expression bound to a const', () => {
    const [found] = classesOf(`${IMPORT}const Gone = class extends NamedError('Gone')() {};`);
    expect(found?.className).toBe('Gone');
    expect(found?.tag).toBe('Gone');
  });

  it('follows an aliased import', () => {
    const [found] = classesOf(
      `import { NamedError as T } from '@better-effect/core';\nclass A extends T('A')() {}`,
    );
    expect(found?.tag).toBe('A');
  });

  it('follows the kit subpath and a namespace member', () => {
    const [viaKit] = classesOf(
      `import { NamedError } from '@better-effect/kit/core';\nclass A extends NamedError('A')() {}`,
    );
    expect(viaKit?.tag).toBe('A');
    const [viaNamespace] = classesOf(
      `import * as be from '@better-effect/core';\nclass B extends be.NamedError('B')() {}`,
    );
    expect(viaNamespace?.tag).toBe('B');
  });

  it('[DL-123] still reads the old export name Tagged for one release', () => {
    const [found] = classesOf(
      `import { Tagged } from '@better-effect/core';\nclass A extends Tagged('A')() {}`,
    );
    expect(found?.className).toBe('A');
    expect(found?.tag).toBe('A');
  });

  it('reports an undefined tag when it is not a string literal', () => {
    const found = classesOf(
      `${IMPORT}class A extends NamedError(name)() {}\nclass B extends NamedError(\`x\${y}\`)() {}`,
    );
    expect(found.map((entry) => entry.className)).toStrictEqual(['A', 'B']);
    expect(found.map((entry) => entry.tag)).toStrictEqual([undefined, undefined]);
    expect(found[0]?.tagNode).toBeDefined();
  });

  it('ignores a NamedError from another library', () => {
    expect(
      classesOf(`import { NamedError } from 'other-lib';\nclass A extends NamedError('A')() {}`),
    ).toStrictEqual([]);
  });

  it('ignores classes that are not tagged', () => {
    expect(classesOf(`${IMPORT}class A {}\nclass B extends Base {}`)).toStrictEqual([]);
    expect(classesOf(`class A extends NamedError('A')() {}`)).toStrictEqual([]);
  });

  it("finds the no-call form `extends NamedError('T')<F> {}`", () => {
    const [found, ...rest] = classesOf(
      `${IMPORT}class X extends NamedError('T')<{ id: string }> {}`,
    );
    expect(rest).toStrictEqual([]);
    expect(found?.className).toBe('X');
    expect(found?.tag).toBe('T');
    expect(found?.tagNode?.['type']).toBe('Literal');
  });

  it('finds the no-call form in the const class expression, aliased and namespace forms', () => {
    const [expression] = classesOf(`${IMPORT}const G = class extends NamedError('G')<{}> {};`);
    expect(expression?.className).toBe('G');
    expect(expression?.tag).toBe('G');
    const [aliased] = classesOf(
      `import { NamedError as T } from '@better-effect/core';\nclass A extends T('A')<{}> {}`,
    );
    expect(aliased?.tag).toBe('A');
    const [viaNamespace] = classesOf(
      `import * as be from '@better-effect/core';\nclass B extends be.NamedError('B')<{}> {}`,
    );
    expect(viaNamespace?.tag).toBe('B');
  });

  it('reports an undefined tag for the no-call form with a dynamic tag', () => {
    const [found] = classesOf(`${IMPORT}class A extends NamedError(name)<{}> {}`);
    expect(found?.className).toBe('A');
    expect(found?.tag).toBeUndefined();
    expect(found?.tagNode).toBeDefined();
  });

  it('ignores the no-call form of another library and a bare NamedError reference', () => {
    expect(
      classesOf(`import { NamedError } from 'other-lib';\nclass A extends NamedError('A')<{}> {}`),
    ).toStrictEqual([]);
    expect(classesOf(`${IMPORT}class A extends NamedError {}`)).toStrictEqual([]);
  });

  it('returns both forms in source order', () => {
    const found = classesOf(
      `${IMPORT}class A extends NamedError('A')<{}>() {}\nclass B extends NamedError('B')<{}> {}`,
    );
    expect(found.map((entry) => entry.className)).toStrictEqual(['A', 'B']);
  });

  it('returns several classes in source order', () => {
    const found = classesOf(
      `${IMPORT}class A extends NamedError('A')() {}\nclass B extends NamedError('B')() {}`,
    );
    expect(found.map((entry) => entry.className)).toStrictEqual(['A', 'B']);
  });
});

describe('isTagRead', () => {
  it('[DL-58] is true for a dot read and a string-computed read of the name key', () => {
    expect(isTagRead(memberOf('e.name;'))).toBe(true);
    expect(isTagRead(memberOf("e['name'];"))).toBe(true);
  });

  it('[DL-58] is true for the name key as a switch discriminant', () => {
    expect(isTagRead(memberOf('switch (e.name) { default: break; }'))).toBe(true);
  });

  it('[DL-58] is still true for a dot read and a string-computed read of the legacy _tag key', () => {
    expect(isTagRead(memberOf('e._tag;'))).toBe(true);
    expect(isTagRead(memberOf("e['_tag'];"))).toBe(true);
    expect(isTagRead(memberOf('switch (e._tag) { default: break; }'))).toBe(true);
  });

  it('[DL-58] is false for other keys, a dynamic key and a template key', () => {
    expect(isTagRead(memberOf('e.tag;'))).toBe(false);
    expect(isTagRead(memberOf('e[key];'))).toBe(false);
    expect(isTagRead(memberOf('e[`name`];'))).toBe(false);
    expect(isTagRead(memberOf('e[0];'))).toBe(false);
  });

  it('[DL-58] is false for a node that is not a member expression', () => {
    const { program } = parse('e.name;');
    expect(isTagRead(asRecord(program))).toBe(false);
  });

  it('[D-H7-04] only judges the member key, leaving the receiver to the rule', () => {
    expect(isTagRead(memberOf('config.name;'))).toBe(true);
  });
});
