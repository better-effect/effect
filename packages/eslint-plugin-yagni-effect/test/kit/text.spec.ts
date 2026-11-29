/*
Feature: Text helpers
  As a migration rule author
  I want small text helpers shared by all fixers
  So that generated code is formatted identically in every rule and host

  Scenario: source text
    Given a node in a file
    Then textOf returns exactly its source slice

  Scenario: context destructuring
    Given a set of used context members
    Then the pattern lists them in the fixed order use, fail, deps, signal, now, sleep, random
    And an empty set gives an empty pattern

  Scenario: class super type arguments
    Given a class extending a generic base under typescript-eslint or oxc naming
    Then superTypeArgs returns the type argument nodes, and none when absent

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import type { Node } from '@oxlint/plugins';
import { contextDestructuring, superTypeArgs, textOf } from '../../src/kit/text.ts';
import type { ContextMember } from '../../src/kit/text.ts';
import { nodeOf, parse } from '../support/parse.ts';

describe('textOf', () => {
  it('returns the source slice of a node', () => {
    const parsed = parse('const a = foo(1, 2);');
    expect(textOf(parsed.sourceCode, nodeOf(parsed, 'CallExpression'))).toBe('foo(1, 2)');
  });
});

describe('contextDestructuring', () => {
  it('orders members as use, fail, deps, signal, now, sleep, random', () => {
    const used = new Set<ContextMember>(['random', 'sleep', 'use', 'deps']);
    expect(contextDestructuring(used)).toBe('{ use, deps, sleep, random }');
  });

  it('lists a single member', () => {
    expect(contextDestructuring(new Set<ContextMember>(['signal']))).toBe('{ signal }');
  });

  it('gives an empty pattern for no members', () => {
    expect(contextDestructuring(new Set<ContextMember>())).toBe('{}');
  });
});

describe('superTypeArgs', () => {
  it('returns the type arguments of the extends clause', () => {
    const parsed = parse('class A extends B<string, number> {}');
    const result = superTypeArgs(nodeOf(parsed, 'ClassDeclaration'));
    expect(result.map((node) => parsed.sourceCode.getText(node))).toEqual(['string', 'number']);
  });

  it('returns nothing when the base has no type arguments', () => {
    const parsed = parse('class A extends B {}');
    expect(superTypeArgs(nodeOf(parsed, 'ClassDeclaration'))).toEqual([]);
  });

  it('understands the older superTypeParameters naming', () => {
    const argument = { type: 'TSStringKeyword' } as unknown as Node;
    const legacy = {
      type: 'ClassDeclaration',
      superTypeParameters: { params: [argument] },
    } as unknown as Node;
    expect(superTypeArgs(legacy)).toEqual([argument]);
  });
});
