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
