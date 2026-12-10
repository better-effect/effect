import { describe, expect, it } from '@rstest/core';
import { asRecord, rangeOf } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';
import { returnedExpressions } from '../../src/kit/scan.ts';

function returnedBy(code: string, type: string, text: string): readonly string[] {
  const parsed = parse(code);
  return returnedExpressions(asRecord(nodeOf(parsed, type, text))).map((found) => {
    return parsed.text.slice(...rangeOf(found));
  });
}

const BRANCHES = `function branches(input) {
  if (input) { return 'in if'; }
  for (const item of input) { return item; }
  switch (input) { case 0: return 'in case'; default: break; }
  try { return 'in try'; } finally { return 'in finally'; }
  return;
}`;

const NESTED = `function outer() {
  const arrow = () => { return 1; };
  const expression = function () { return 2; };
  function declared() { return 3; }
  return 4;
}`;

describe('returnedExpressions', () => {
  it('[RX-01] an expression body is what the function returns, also when it is itself a function', () => {
    expect(returnedBy('() => 1;', 'ArrowFunctionExpression', '() => 1')).toEqual(['1']);
    expect(returnedBy('() => () => 2;', 'ArrowFunctionExpression', '() => () => 2')).toEqual([
      '() => 2',
    ]);
  });

  it('[RX-02] the returns inside statements come in source order and a bare return adds nothing', () => {
    expect(returnedBy(BRANCHES, 'FunctionDeclaration', BRANCHES)).toEqual([
      "'in if'",
      'item',
      "'in case'",
      "'in try'",
      "'in finally'",
    ]);
  });

  it('[RX-03] the returns of nested functions are skipped', () => {
    expect(returnedBy(NESTED, 'FunctionDeclaration', NESTED)).toEqual(['4']);
  });

  it('[RX-04] a function without a return and records without a body give nothing', () => {
    expect(returnedBy('function empty() {}', 'FunctionDeclaration', 'function empty() {}')).toEqual(
      [],
    );
    expect(returnedExpressions({})).toEqual([]);
    expect(returnedExpressions({ body: null })).toEqual([]);
  });
});
