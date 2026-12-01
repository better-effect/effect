/*
Feature: Failure tag recogniser
  As a rule author of the tag-family and boundary rules
  I want one recogniser for tagged failure classes and tag reads
  So that the core rename from _tag to name (DL-58) is a one-constant change

  @DL-58 @D-H7-04
  Scenario: tag keys constant
    Given the H7 core discriminant name and not yet migrated code that still uses _tag
    Then FAILURE_TAG_KEYS is ['name', '_tag'], the H7 key first

  Scenario: class declaration
    Given class NotFound extends NamedError('NotFound')<{ id: string }>() {}
    Then taggedClasses returns one class with className NotFound, tag NotFound, the class node and the tag literal node

  Scenario: class expression bound to a const
    Given const Gone = class extends NamedError('Gone')() {}
    Then the class is found with className Gone and tag Gone

  Scenario: aliased import
    Given import { NamedError as T } from '@better-effect/core' and class A extends T('A')() {}
    Then the class is found

  Scenario: kit subpath and namespace member
    Given import { NamedError } from '@better-effect/kit/core' or be.NamedError('X') through a namespace import
    Then the class is found

  Scenario: tag is not a string literal
    Given class A extends NamedError(name)() {} and class B extends NamedError(`x${y}`)() {}
    Then both classes are found with tag undefined and a tagNode

  @DL-123
  Scenario: the old export name is still read for one release
    Given import { Tagged } from '@better-effect/core' and class A extends Tagged('A')() {}
    Then the class is found with tag A, exactly as with NamedError (readers accept both names until the rename has shipped)

  Scenario: another library's NamedError
    Given NamedError imported from 'other-lib'
    Then no class is returned

  Scenario: not a tagged class
    Given class A {} and class B extends Base {} and a file without imports
    Then no class is returned

  Scenario: several classes in file order
    Given two tagged classes
    Then both are returned in source order

  Scenario: no-call form
    Given class X extends NamedError('T')<F> {} with no call after the type arguments, as in the canonical core form
    Then the class is found with tag T and the tag literal node, in the declaration, const class expression, aliased and namespace forms

  Scenario: no-call form with a dynamic tag
    Given class X extends NamedError(name)<F> {}
    Then the class is found with tag undefined

  Scenario: both forms side by side
    Given one class per form
    Then both are returned in source order

  @DL-58 @D-H7-04
  Scenario: tag reads of the H7 key
    Given e.name, e['name'] and a switch discriminant switch (e.name) { ... }
    Then isTagRead is true for the member read in each

  @DL-58 @D-H7-04
  Scenario: tag reads of the legacy key
    Given e._tag, e['_tag'] and switch (e._tag) { ... } in not yet migrated code
    Then isTagRead is still true for the member read in each

  @DL-58
  Scenario: reads that are not a tag key
    Given e.tag, e[key], e[`name`] and a computed numeric e[0]
    Then isTagRead is false for each, and a non-member node is false too

  @DL-58 @D-H7-04
  Scenario: name on a value without failure evidence
    Given a plain object read such as config.name with no NamedError class or failure type behind it
    Then the kit only answers whether the member spells a tag key; deciding that the receiver is a failure stays with the rule (type or NamedError evidence), so the kit makes no claim about the receiver

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { betterEffectNamespaces, betterEffectNames } from '../../src/kit/better-effect-imports.ts';
import { FAILURE_TAG_KEYS, isTagRead, taggedClasses } from '../../src/kit/failure-tag.ts';
import type { TaggedClass } from '../../src/kit/failure-tag.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { findAll, parse } from '../support/parse.ts';

function classesOf(code: string): readonly TaggedClass[] {
  const { program } = parse(code);
  return taggedClasses(program, betterEffectNames(program), betterEffectNamespaces(program));
}

const IMPORT = `import { NamedError } from '@better-effect/core';\n`;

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
  it('is the H7 name key first and the legacy _tag key second (DL-58, D-H7-04)', () => {
    expect(FAILURE_TAG_KEYS).toEqual(['name', '_tag']);
  });
});

describe('taggedClasses', () => {
  it('finds a class declaration', () => {
    const [found, ...rest] = classesOf(
      `${IMPORT}class NotFound extends NamedError('NotFound')<{ id: string }>() {}`,
    );
    expect(rest).toEqual([]);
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
    expect(found.map((entry) => entry.className)).toEqual(['A', 'B']);
    expect(found.map((entry) => entry.tag)).toEqual([undefined, undefined]);
    expect(found[0]?.tagNode).toBeDefined();
  });

  it('ignores a NamedError from another library', () => {
    expect(
      classesOf(`import { NamedError } from 'other-lib';\nclass A extends NamedError('A')() {}`),
    ).toEqual([]);
  });

  it('ignores classes that are not tagged', () => {
    expect(classesOf(`${IMPORT}class A {}\nclass B extends Base {}`)).toEqual([]);
    expect(classesOf(`class A extends NamedError('A')() {}`)).toEqual([]);
  });

  it("finds the no-call form `extends NamedError('T')<F> {}`", () => {
    const [found, ...rest] = classesOf(
      `${IMPORT}class X extends NamedError('T')<{ id: string }> {}`,
    );
    expect(rest).toEqual([]);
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
    ).toEqual([]);
    expect(classesOf(`${IMPORT}class A extends NamedError {}`)).toEqual([]);
  });

  it('returns both forms in source order', () => {
    const found = classesOf(
      `${IMPORT}class A extends NamedError('A')<{}>() {}\nclass B extends NamedError('B')<{}> {}`,
    );
    expect(found.map((entry) => entry.className)).toEqual(['A', 'B']);
  });

  it('returns several classes in source order', () => {
    const found = classesOf(
      `${IMPORT}class A extends NamedError('A')() {}\nclass B extends NamedError('B')() {}`,
    );
    expect(found.map((entry) => entry.className)).toEqual(['A', 'B']);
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
    expect(isTagRead(program as unknown as NodeRecord)).toBe(false);
  });

  it('[D-H7-04] only judges the member key, leaving the receiver to the rule', () => {
    expect(isTagRead(memberOf('config.name;'))).toBe(true);
  });
});
