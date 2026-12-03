/*
@lint @EA-03
Feature: paramsText copies the parameter list of a function
  As a codemod author
  I want the parameters of a function as they are written
  So that a rewritten function keeps its signature
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [PT-01] the source from the first parameter to the last comes back, in parentheses
    Given an arrow with a typed, a destructured and a rest parameter, the arrow "x => x", and an arrow with
    block comments before its first parameter, between its two parameters and after the trailing comma
    When paramsText reads each
    Then the first gives its three parameters as written, in parentheses
    And the second gives "(x)"
    And the third gives its two parameters with only the comment between them, in parentheses

  Scenario: [PT-02] a function without parameters gives empty parentheses (invalid)
    Given the declaration "function none() {}"
    When paramsText reads it
    Then it gives "()"

  Scenario: [PT-03] a record without a parameter list throws a TypeError (exceptional)
    Given an empty record
    When paramsText reads it
    Then it throws a TypeError

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

type Copier = (source: string, fn: NodeRecord) => string;

const isCopier = (value: unknown): value is Copier => typeof value === 'function';

async function load(): Promise<Copier> {
  const found: unknown = Reflect.get(await import('../../src/kit/text.ts'), 'paramsText');
  if (!isCopier(found)) throw new Error('src/kit/text.ts exports no paramsText');
  return found;
}

/** What `copy` answers for the first function of `type` in `code`. */
function ofFunction(copy: Copier, type: string, code: string): string {
  return copy(code, asRecord(nodeOf(parse(code), type)));
}

const arrow = (copy: Copier, code: string): string =>
  ofFunction(copy, 'ArrowFunctionExpression', code);

describe('paramsText', () => {
  it('[PT-01] the source from the first parameter to the last comes back, in parentheses', async () => {
    const paramsText = await load();
    expect(arrow(paramsText, '(one: number, { two }: T, ...rest: number[]) => 0')).toBe(
      '(one: number, { two }: T, ...rest: number[])',
    );
    expect(arrow(paramsText, 'x => x')).toBe('(x)');
    expect(
      arrow(
        paramsText,
        '(/* leading */ input: number, /* between */ other: number, /* trailing */) => 0',
      ),
    ).toBe('(input: number, /* between */ other: number)');
  });

  it('[PT-02] a function without parameters gives empty parentheses (invalid)', async () => {
    const paramsText = await load();
    expect(ofFunction(paramsText, 'FunctionDeclaration', 'function none() {}')).toBe('()');
  });

  it('[PT-03] a record without a parameter list throws a TypeError (exceptional)', async () => {
    const paramsText = await load();
    expect(() => paramsText('', {})).toThrow(TypeError);
  });
});
