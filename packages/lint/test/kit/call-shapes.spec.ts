/*
Feature: Call shape helpers (kit)
  As a rule author of migrate-run and migrate-gen
  I want one reader for `const name = callee(...)` declarators and one resolver for Effect callees
  So that the rules stop carrying their own copies of the same checks

  Scenario: a declarator that binds a name to a call (valid)
    Given `const clock = fakeClock()` and `const cache = Cache.make({})`
    Then calledDeclarator gives the bound name and the callee node

  Scenario: other declarators and nodes are not called declarators (invalid)
    Given `const a = 1`, `const { b } = make()`, `let c` and an expression statement `make()`
    Then calledDeclarator gives undefined for each

  Scenario: a callee resolves to its Effect module member (valid)
    Given `Effect.gen` and an aliased `gen` imported from `effect/Effect`
    Then effectMemberOf gives module `Effect` and member `gen`, and isMember accepts that module and member only

  Scenario: values that are not resolvable nodes give no member (exceptional)
    Given undefined, a string, a local function name and a computed member `Effect['gen']`
    Then effectMemberOf gives undefined and isMember is false

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { calledDeclarator, effectMemberOf, isMember } from '../../src/kit/call-shapes.ts';
import { collectEffectBindings } from '../../src/kit/effect-bindings.ts';
import { nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

function recordOf(parsed: Parsed, type: string, text?: string): NodeRecord {
  return nodeOf(parsed, type, text) as unknown as NodeRecord;
}

function calleeOf(parsed: Parsed, text: string): unknown {
  return recordOf(parsed, 'CallExpression', text)['callee'];
}

describe('calledDeclarator', () => {
  it('gives the bound name and the callee of a declarator that binds a name to a call', () => {
    const parsed = parse('const clock = fakeClock();\nconst cache = Cache.make({});');
    const clock = calledDeclarator(recordOf(parsed, 'VariableDeclarator', 'clock = fakeClock()'));
    expect(clock?.name).toBe('clock');
    expect(clock?.callee['type']).toBe('Identifier');
    const cache = calledDeclarator(
      recordOf(parsed, 'VariableDeclarator', 'cache = Cache.make({})'),
    );
    expect(cache?.name).toBe('cache');
    expect(cache?.callee['type']).toBe('MemberExpression');
  });

  it('gives undefined for other declarators and nodes', () => {
    const parsed = parse('const a = 1;\nconst { b } = make();\nlet c;\nmake();');
    expect(calledDeclarator(recordOf(parsed, 'VariableDeclarator', 'a = 1'))).toBeUndefined();
    expect(
      calledDeclarator(recordOf(parsed, 'VariableDeclarator', '{ b } = make()')),
    ).toBeUndefined();
    expect(calledDeclarator(recordOf(parsed, 'VariableDeclarator', 'c'))).toBeUndefined();
    expect(calledDeclarator(recordOf(parsed, 'ExpressionStatement'))).toBeUndefined();
  });
});

describe('effectMemberOf and isMember', () => {
  it('resolves a member expression and an imported name to their Effect member', () => {
    const parsed = parse(
      [
        "import { Effect } from 'effect';",
        "import { gen as g } from 'effect/Effect';",
        'Effect.gen(f);',
        'g(f);',
      ].join('\n'),
    );
    const bindings = collectEffectBindings(parsed.program);
    const member = effectMemberOf(calleeOf(parsed, 'Effect.gen(f)'), bindings);
    expect(member).toEqual({ module: 'Effect', member: 'gen' });
    expect(effectMemberOf(calleeOf(parsed, 'g(f)'), bindings)).toEqual(member);
    expect(isMember(member, 'Effect', 'gen')).toBe(true);
    expect(isMember(member, 'Effect', 'fn')).toBe(false);
    expect(isMember(member, 'Cache', 'gen')).toBe(false);
  });

  it('gives undefined for values that are not resolvable nodes', () => {
    const parsed = parse(
      ["import { Effect } from 'effect';", 'local(f);', "Effect['gen'](f);"].join('\n'),
    );
    const bindings = collectEffectBindings(parsed.program);
    expect(effectMemberOf(undefined, bindings)).toBeUndefined();
    expect(effectMemberOf('Effect.gen', bindings)).toBeUndefined();
    expect(effectMemberOf(calleeOf(parsed, 'local(f)'), bindings)).toBeUndefined();
    expect(effectMemberOf(calleeOf(parsed, "Effect['gen'](f)"), bindings)).toBeUndefined();
    expect(isMember(undefined, 'Effect', 'gen')).toBe(false);
  });
});
