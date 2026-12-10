import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import { paramsText } from '../../src/kit/text.ts';
import { nodeOf, parse } from '../support/parse.ts';

function ofFunction(type: string, code: string): string {
  return paramsText(code, asRecord(nodeOf(parse(code), type)));
}

const arrow = (code: string): string => ofFunction('ArrowFunctionExpression', code);

describe('paramsText', () => {
  it('[PT-01] the source from the first parameter to the last comes back, in parentheses', () => {
    expect(arrow('(one: number, { two }: T, ...rest: number[]) => 0')).toBe(
      '(one: number, { two }: T, ...rest: number[])',
    );
    expect(arrow('x => x')).toBe('(x)');
    expect(
      arrow('(/* leading */ input: number, /* between */ other: number, /* trailing */) => 0'),
    ).toBe('(input: number, /* between */ other: number)');
  });

  it('[PT-02] a function without parameters gives empty parentheses (invalid)', () => {
    expect(ofFunction('FunctionDeclaration', 'function none() {}')).toBe('()');
  });

  it('[PT-03] a record without a parameter list gives empty parentheses (exceptional)', () => {
    expect(paramsText('', {})).toBe('()');
  });
});
