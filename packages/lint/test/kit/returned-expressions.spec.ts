import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

type ReturnedExpressions = (fn: NodeRecord) => readonly NodeRecord[];

const isReturnedExpressions = (value: unknown): value is ReturnedExpressions =>
  typeof value === 'function';

async function load(): Promise<ReturnedExpressions> {
  const found: unknown = Reflect.get(await import('../../src/kit/scan.ts'), 'returnedExpressions');
  if (!isReturnedExpressions(found)) {
    throw new Error('src/kit/scan.ts exports no returnedExpressions');
  }
  return found;
}

/** The source texts of what the function of `type` and `text` in `code` returns. */
async function returnedBy(code: string, type: string, text: string): Promise<readonly string[]> {
  const returnedExpressions = await load();
  const parsed = parse(code);
  return returnedExpressions(asRecord(nodeOf(parsed, type, text))).map((found) => {
    const range = found['range'] as readonly [number, number];
    return parsed.text.slice(range[0], range[1]);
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
  it('[RX-01] an expression body is what the function returns, also when it is itself a function', async () => {
    await expect(
      returnedBy('() => 1;', 'ArrowFunctionExpression', '() => 1'),
    ).resolves.toStrictEqual(['1']);
    await expect(
      returnedBy('() => () => 2;', 'ArrowFunctionExpression', '() => () => 2'),
    ).resolves.toStrictEqual(['() => 2']);
  });

  it('[RX-02] the returns inside statements come in source order and a bare return adds nothing', async () => {
    await expect(returnedBy(BRANCHES, 'FunctionDeclaration', BRANCHES)).resolves.toStrictEqual([
      "'in if'",
      'item',
      "'in case'",
      "'in try'",
      "'in finally'",
    ]);
  });

  it('[RX-03] the returns of nested functions are skipped', async () => {
    await expect(returnedBy(NESTED, 'FunctionDeclaration', NESTED)).resolves.toStrictEqual(['4']);
  });

  it('[RX-04] a function without a return and records without a body give nothing', async () => {
    await expect(
      returnedBy('function empty() {}', 'FunctionDeclaration', 'function empty() {}'),
    ).resolves.toStrictEqual([]);
    const returnedExpressions = await load();
    expect(returnedExpressions({})).toStrictEqual([]);
    expect(returnedExpressions({ body: null })).toStrictEqual([]);
  });
});
