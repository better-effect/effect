/*
Feature: droppedValues lists the values a compound expression statement drops (kit)
  As a rule author of no-floating-op and no-orphan-promise
  I want one list of the values that a compound statement throws away
  So that both rules judge the same parts and no part is judged twice or skipped

  # kit: droppedValues
  Scenario: the value parts of a compound expression, in source order (valid)
    Given `ready && use(sub)`, `ready ? one() : two()`, `(one(), two(), three())`, `ready && (other ? one() : two())` and `(ready && use(sub))`
    Then droppedValues gives `use(sub)`; `one()`, `two()`; `one()`, `two()`, `three()`; `one()`, `two()`; and `use(sub)`

  Scenario: a plain expression gives itself, and a test position is never a value (invalid)
    Given `use(sub)`, `ready`, `use(sub) && ready` and `use(sub) ? one() : two()`
    Then droppedValues gives `use(sub)`; `ready`; `ready`; and `one()`, `two()`

  Scenario: a malformed node gives no value (exceptional)
    Given a hand-built record `{ type: 'LogicalExpression', operator: '&&', left: { type: 'Identifier', name: 'ready' } }` with no `right`
    Then droppedValues gives an empty list and does not throw

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { droppedValues, rangeOf } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

/** The source texts of the dropped values of the one expression statement in `source`. */
function droppedTexts(source: string): readonly string[] {
  const parsed = parse(source);
  const statement = nodeOf(parsed, 'ExpressionStatement') as unknown as {
    readonly expression: NodeRecord;
  };
  return droppedValues(statement.expression).map((value) => parsed.text.slice(...rangeOf(value)));
}

describe('droppedValues', () => {
  it('[droppedValues] the value parts of a compound expression, in source order (valid)', () => {
    expect(droppedTexts('ready && use(sub);')).toEqual(['use(sub)']);
    expect(droppedTexts('ready ? one() : two();')).toEqual(['one()', 'two()']);
    expect(droppedTexts('(one(), two(), three());')).toEqual(['one()', 'two()', 'three()']);
    expect(droppedTexts('ready && (other ? one() : two());')).toEqual(['one()', 'two()']);
    expect(droppedTexts('(ready && use(sub));')).toEqual(['use(sub)']);
  });

  it('[droppedValues] a plain expression gives itself, and a test position is never a value (invalid)', () => {
    expect(droppedTexts('use(sub);')).toEqual(['use(sub)']);
    expect(droppedTexts('ready;')).toEqual(['ready']);
    expect(droppedTexts('use(sub) && ready;')).toEqual(['ready']);
    expect(droppedTexts('use(sub) ? one() : two();')).toEqual(['one()', 'two()']);
  });

  it('[droppedValues] a malformed node gives no value (exceptional)', () => {
    const broken: NodeRecord = {
      type: 'LogicalExpression',
      operator: '&&',
      left: { type: 'Identifier', name: 'ready' },
    };
    expect(droppedValues(broken)).toEqual([]);
  });
});
