/*
Feature: Failure tag recogniser
  As a rule author of the tag-family and boundary rules
  I want one recogniser for tagged failure classes and tag reads
  So that the core rename from _tag to name (DL-58) is a one-constant change

  Scenario: tag keys constant
    Given the current core
    Then FAILURE_TAG_KEYS is ['_tag']

  Scenario: class declaration
    Given class NotFound extends Tagged('NotFound')<{ id: string }>() {}
    Then taggedClasses returns one class with className NotFound, tag NotFound, the class node and the tag literal node

  Scenario: class expression bound to a const
    Given const Gone = class extends Tagged('Gone')() {}
    Then the class is found with className Gone and tag Gone

  Scenario: aliased import
    Given import { Tagged as T } from '@better-effect/core' and class A extends T('A')() {}
    Then the class is found

  Scenario: kit subpath and namespace member
    Given import { Tagged } from '@better-effect/kit/core' or be.Tagged('X') through a namespace import
    Then the class is found

  Scenario: tag is not a string literal
    Given class A extends Tagged(name)() {} and class B extends Tagged(`x${y}`)() {}
    Then both classes are found with tag undefined and a tagNode

  Scenario: another library's Tagged
    Given Tagged imported from 'other-lib'
    Then no class is returned

  Scenario: not a tagged class
    Given class A {} and class B extends Base {} and a file without imports
    Then no class is returned

  Scenario: several classes in file order
    Given two tagged classes
    Then both are returned in source order

  Scenario: no-call form
    Given class X extends Tagged('T')<F> {} with no call after the type arguments, as in the canonical core form
    Then the class is found with tag T and the tag literal node, in the declaration, const class expression, aliased and namespace forms

  Scenario: no-call form with a dynamic tag
    Given class X extends Tagged(name)<F> {}
    Then the class is found with tag undefined

  Scenario: both forms side by side
    Given one class per form
    Then both are returned in source order

  Scenario: tag reads
    Given e._tag, e['_tag'], e.tag, e[key] and e['name']
    Then isTagRead is true for the first two and false for the others

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { betterEffectNamespaces, betterEffectNames } from '../../src/kit/be-imports.ts';
import { FAILURE_TAG_KEYS, isTagRead, taggedClasses } from '../../src/kit/failure-tag.ts';
import type { TaggedClass } from '../../src/kit/failure-tag.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { findAll, parse } from '../support/parse.ts';

function classesOf(code: string): readonly TaggedClass[] {
  const { program } = parse(code);
  return taggedClasses(program, betterEffectNames(program), betterEffectNamespaces(program));
}

const IMPORT = `import { Tagged } from '@better-effect/core';\n`;

function memberOf(code: string): NodeRecord {
  const { program } = parse(code);
  const [member] = findAll(
    program,
    (node) => (node as unknown as NodeRecord)['type'] === 'MemberExpression',
  );
  if (member === undefined) throw new Error('no member');
  return member as unknown as NodeRecord;
}

describe('FAILURE_TAG_KEYS', () => {
  it('is the _tag key until the core rename (DL-58)', () => {
    expect(FAILURE_TAG_KEYS).toEqual(['_tag']);
  });
});

describe('taggedClasses', () => {
  it('finds a class declaration', () => {
    const [found, ...rest] = classesOf(
      `${IMPORT}class NotFound extends Tagged('NotFound')<{ id: string }>() {}`,
    );
    expect(rest).toEqual([]);
    expect(found?.className).toBe('NotFound');
    expect(found?.tag).toBe('NotFound');
    expect(found?.node['type']).toBe('ClassDeclaration');
    expect(found?.tagNode?.['type']).toBe('Literal');
  });

  it('finds a class expression bound to a const', () => {
    const [found] = classesOf(`${IMPORT}const Gone = class extends Tagged('Gone')() {};`);
    expect(found?.className).toBe('Gone');
    expect(found?.tag).toBe('Gone');
  });

  it('follows an aliased import', () => {
    const [found] = classesOf(
      `import { Tagged as T } from '@better-effect/core';\nclass A extends T('A')() {}`,
    );
    expect(found?.tag).toBe('A');
  });

  it('follows the kit subpath and a namespace member', () => {
    const [viaKit] = classesOf(
      `import { Tagged } from '@better-effect/kit/core';\nclass A extends Tagged('A')() {}`,
    );
    expect(viaKit?.tag).toBe('A');
    const [viaNamespace] = classesOf(
      `import * as be from '@better-effect/core';\nclass B extends be.Tagged('B')() {}`,
    );
    expect(viaNamespace?.tag).toBe('B');
  });

  it('reports an undefined tag when it is not a string literal', () => {
    const found = classesOf(
      `${IMPORT}class A extends Tagged(name)() {}\nclass B extends Tagged(\`x\${y}\`)() {}`,
    );
    expect(found.map((entry) => entry.className)).toEqual(['A', 'B']);
    expect(found.map((entry) => entry.tag)).toEqual([undefined, undefined]);
    expect(found[0]?.tagNode).toBeDefined();
  });

  it('ignores a Tagged from another library', () => {
    expect(
      classesOf(`import { Tagged } from 'other-lib';\nclass A extends Tagged('A')() {}`),
    ).toEqual([]);
  });

  it('ignores classes that are not tagged', () => {
    expect(classesOf(`${IMPORT}class A {}\nclass B extends Base {}`)).toEqual([]);
    expect(classesOf(`class A extends Tagged('A')() {}`)).toEqual([]);
  });

  it("finds the no-call form `extends Tagged('T')<F> {}`", () => {
    const [found, ...rest] = classesOf(`${IMPORT}class X extends Tagged('T')<{ id: string }> {}`);
    expect(rest).toEqual([]);
    expect(found?.className).toBe('X');
    expect(found?.tag).toBe('T');
    expect(found?.tagNode?.['type']).toBe('Literal');
  });

  it('finds the no-call form in the const class expression, aliased and namespace forms', () => {
    const [expression] = classesOf(`${IMPORT}const G = class extends Tagged('G')<{}> {};`);
    expect(expression?.className).toBe('G');
    expect(expression?.tag).toBe('G');
    const [aliased] = classesOf(
      `import { Tagged as T } from '@better-effect/core';\nclass A extends T('A')<{}> {}`,
    );
    expect(aliased?.tag).toBe('A');
    const [viaNamespace] = classesOf(
      `import * as be from '@better-effect/core';\nclass B extends be.Tagged('B')<{}> {}`,
    );
    expect(viaNamespace?.tag).toBe('B');
  });

  it('reports an undefined tag for the no-call form with a dynamic tag', () => {
    const [found] = classesOf(`${IMPORT}class A extends Tagged(name)<{}> {}`);
    expect(found?.className).toBe('A');
    expect(found?.tag).toBeUndefined();
    expect(found?.tagNode).toBeDefined();
  });

  it('ignores the no-call form of another library and a bare Tagged reference', () => {
    expect(
      classesOf(`import { Tagged } from 'other-lib';\nclass A extends Tagged('A')<{}> {}`),
    ).toEqual([]);
    expect(classesOf(`${IMPORT}class A extends Tagged {}`)).toEqual([]);
  });

  it('returns both forms in source order', () => {
    const found = classesOf(
      `${IMPORT}class A extends Tagged('A')<{}>() {}\nclass B extends Tagged('B')<{}> {}`,
    );
    expect(found.map((entry) => entry.className)).toEqual(['A', 'B']);
  });

  it('returns several classes in source order', () => {
    const found = classesOf(
      `${IMPORT}class A extends Tagged('A')() {}\nclass B extends Tagged('B')() {}`,
    );
    expect(found.map((entry) => entry.className)).toEqual(['A', 'B']);
  });
});

describe('isTagRead', () => {
  it('is true for a dot read and a string-computed read of the tag key', () => {
    expect(isTagRead(memberOf('e._tag;'))).toBe(true);
    expect(isTagRead(memberOf("e['_tag'];"))).toBe(true);
  });

  it('is false for other keys and for a dynamic key', () => {
    expect(isTagRead(memberOf('e.tag;'))).toBe(false);
    expect(isTagRead(memberOf('e[key];'))).toBe(false);
    expect(isTagRead(memberOf("e['name'];"))).toBe(false);
  });
});
