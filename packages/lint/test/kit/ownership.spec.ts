/*
Feature: Fix ownership
  As a migration rule author
  I want deterministic, non-overlapping fixes
  So that every host produces the same output regardless of how it resolves overlaps

  Scenario: inner-first
    Given a call that contains a descendant with a pending automatic mapping
    Then hasPendingAutoDescendant is true
    And it is false for a call whose descendants are only manual or unmapped

  Scenario: callback return ownership
    Given a callback argument of Effect.catchTag that returns Effect.succeed(1)
    Then the returned expression is owned by the parent combinator, with expression or block bodies
    And a callback passed to an arbitrary call is not owned

  Scenario: nodes that are not callback returns
    Given an expression that is not returned from a callback
    Then isOwnedCallbackReturn is false

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { collectEffectBindings } from '../../src/kit/effect-bindings.ts';
import { hasPendingAutoDescendant, isOwnedCallbackReturn } from '../../src/kit/ownership.ts';
import { nodeOf, parse } from '../support/parse.ts';

const header = "import { Effect } from 'effect';\n";

function setup(body: string) {
  const parsed = parse(header + body);
  return { parsed, bindings: collectEffectBindings(parsed.program) };
}

describe('hasPendingAutoDescendant', () => {
  it('is true when a descendant has an automatic mapping', () => {
    const { parsed, bindings } = setup('const a = Effect.catchTags(Effect.succeed(1), {});');
    const outer = nodeOf(parsed, 'CallExpression', 'Effect.catchTags(Effect.succeed(1), {})');
    expect(hasPendingAutoDescendant(outer, bindings)).toBe(true);
  });

  it('is false when the node has no mapped descendant', () => {
    const { parsed, bindings } = setup('const a = Effect.succeed(1);');
    expect(hasPendingAutoDescendant(nodeOf(parsed, 'CallExpression'), bindings)).toBe(false);
  });

  it('is false when descendants are only manual entries', () => {
    const { parsed, bindings } = setup('const a = wrap(Effect.runForkWith(x));');
    expect(
      hasPendingAutoDescendant(
        nodeOf(parsed, 'CallExpression', 'wrap(Effect.runForkWith(x))'),
        bindings,
      ),
    ).toBe(false);
  });

  it('is false for a file without effect imports', () => {
    const parsed = parse('const a = Effect.catchTags(Effect.succeed(1), {});');
    const bindings = collectEffectBindings(parsed.program);
    expect(hasPendingAutoDescendant(nodeOf(parsed, 'CallExpression'), bindings)).toBe(false);
  });
});

describe('isOwnedCallbackReturn', () => {
  it('is true for the expression body of a catchTag handler', () => {
    const { parsed, bindings } = setup(
      "const a = Effect.catchTag(x, 'A', () => Effect.succeed(1));",
    );
    expect(
      isOwnedCallbackReturn(nodeOf(parsed, 'CallExpression', 'Effect.succeed(1)'), bindings),
    ).toBe(true);
  });

  it('is true for a returned expression in a block body', () => {
    const { parsed, bindings } = setup(
      "const a = Effect.catchTag(x, 'A', () => { return Effect.succeed(1); });",
    );
    expect(
      isOwnedCallbackReturn(nodeOf(parsed, 'CallExpression', 'Effect.succeed(1)'), bindings),
    ).toBe(true);
  });

  it('is false for a callback passed to an arbitrary call', () => {
    const { parsed, bindings } = setup('const a = other(x, () => Effect.succeed(1));');
    expect(
      isOwnedCallbackReturn(nodeOf(parsed, 'CallExpression', 'Effect.succeed(1)'), bindings),
    ).toBe(false);
  });

  it('is false for an expression that is not a callback return', () => {
    const { parsed, bindings } = setup(
      "const a = Effect.catchTag(Effect.succeed(1), 'A', handler);",
    );
    expect(
      isOwnedCallbackReturn(nodeOf(parsed, 'CallExpression', 'Effect.succeed(1)'), bindings),
    ).toBe(false);
  });
});
