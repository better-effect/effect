/*
Feature: Effect import bindings
  As a migration rule author
  I want to know which local names come from effect
  So that rules recognise Effect.gen, aliases and subpath imports and ignore look-alikes

  Scenario: import shapes are collected
    Given imports of named, aliased, namespace, subpath and default forms from effect
    Then every local name is bound with its module, source and shape

  Scenario: foreign imports are ignored
    Given an import of Effect from another package
    Then no binding is created

  Scenario: members resolve
    Given Effect.gen, the type Effect.Effect and an identifier imported from effect/Effect
    Then each resolves to its module and member

  Scenario: shadowed locals do not resolve
    Given a function parameter named Effect
    Then Effect.gen inside it does not resolve

  Scenario: generators are recognised in nested scopes
    Given a yield inside a callback inside an Effect.gen generator
    Then isInsideEffectGenerator is true, and false outside the generator

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import {
  collectEffectBindings,
  isInsideEffectGenerator,
  resolveEffectMember,
} from '../../src/kit/effect-bindings.ts';
import { nodeOf, parse } from '../support/parse.ts';

describe('collectEffectBindings', () => {
  it('collects named, aliased, namespace, subpath and default imports', () => {
    const parsed = parse(
      [
        "import { Effect, Data as D } from 'effect';",
        "import * as Fx from 'effect/Effect';",
        "import { gen } from 'effect/Effect';",
        "import Duration from 'effect/Duration';",
        "import * as E from 'effect';",
      ].join('\n'),
    );
    const bindings = collectEffectBindings(parsed.program);
    expect(bindings.get('Effect')).toEqual({
      local: 'Effect',
      module: 'Effect',
      source: 'effect',
      shape: 'named',
    });
    expect(bindings.get('D')?.module).toBe('Data');
    expect(bindings.get('Fx')).toMatchObject({ module: 'Effect', shape: 'namespace' });
    expect(bindings.get('gen')).toMatchObject({ source: 'effect/Effect', shape: 'named' });
    expect(bindings.get('Duration')).toMatchObject({ module: 'Duration', shape: 'default' });
    expect(bindings.get('E')).toMatchObject({ module: '*', shape: 'namespace' });
  });

  it('ignores imports from other packages', () => {
    const parsed = parse("import { Effect } from 'not-effect';");
    expect(collectEffectBindings(parsed.program).size).toBe(0);
  });

  it('returns an empty map for a file without imports', () => {
    expect(collectEffectBindings(parse('const a = 1;').program).size).toBe(0);
  });
});

describe('resolveEffectMember', () => {
  it('resolves member expressions, qualified type names and subpath identifiers', () => {
    const parsed = parse(
      [
        "import { Effect } from 'effect';",
        "import { gen } from 'effect/Effect';",
        'const a = Effect.gen;',
        'let b: Effect.Effect<number>;',
        'const c = gen;',
      ].join('\n'),
    );
    const bindings = collectEffectBindings(parsed.program);
    expect(resolveEffectMember(nodeOf(parsed, 'MemberExpression', 'Effect.gen'), bindings)).toEqual(
      {
        module: 'Effect',
        member: 'gen',
      },
    );
    expect(
      resolveEffectMember(nodeOf(parsed, 'TSQualifiedName', 'Effect.Effect'), bindings),
    ).toEqual({
      module: 'Effect',
      member: 'Effect',
    });
    expect(resolveEffectMember(nodeOf(parsed, 'Identifier', 'gen'), bindings)).toEqual({
      module: 'Effect',
      member: 'gen',
    });
  });

  it('does not resolve a shadowed Effect local', () => {
    const parsed = parse(
      [
        "import { Effect } from 'effect';",
        'function f(Effect: { gen: number }) { return Effect.gen; }',
      ].join('\n'),
    );
    const bindings = collectEffectBindings(parsed.program);
    const inner = nodeOf(parsed, 'MemberExpression', 'Effect.gen');
    expect(resolveEffectMember(inner, bindings)).toBeUndefined();
  });

  it('does not resolve members of non-effect objects', () => {
    const parsed = parse("import { Effect } from 'effect';\nconst a = other.gen;");
    const bindings = collectEffectBindings(parsed.program);
    expect(resolveEffectMember(nodeOf(parsed, 'MemberExpression'), bindings)).toBeUndefined();
  });
});

describe('isInsideEffectGenerator', () => {
  const source = [
    "import { Effect } from 'effect';",
    'const program = Effect.gen(function* () {',
    '  const xs = [1].map(() => inner);',
    '});',
    'const outside = other;',
  ].join('\n');

  it('is true inside nested callbacks of the generator', () => {
    const parsed = parse(source);
    const bindings = collectEffectBindings(parsed.program);
    expect(isInsideEffectGenerator(nodeOf(parsed, 'Identifier', 'inner'), bindings)).toBe(true);
  });

  it('is false outside the generator', () => {
    const parsed = parse(source);
    const bindings = collectEffectBindings(parsed.program);
    expect(isInsideEffectGenerator(nodeOf(parsed, 'Identifier', 'other'), bindings)).toBe(false);
  });

  it('is true inside an Effect.fn generator', () => {
    const parsed = parse(
      "import { Effect } from 'effect';\nconst f = Effect.fn('f')(function* () { yield* marker; });",
    );
    const bindings = collectEffectBindings(parsed.program);
    expect(isInsideEffectGenerator(nodeOf(parsed, 'Identifier', 'marker'), bindings)).toBe(true);
  });
});
