import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

type IsInside = (node: NodeRecord, outer: NodeRecord) => boolean;

const isIsInside = (value: unknown): value is IsInside => typeof value === 'function';

async function loadIsInside(): Promise<IsInside> {
  const specifier = new URL('../../src/kit/ast.ts', import.meta.url).pathname;
  const loaded = (await import(specifier)) as Readonly<Record<string, unknown>>;
  const found: unknown = Reflect.get(loaded, 'isInside');
  if (!isIsInside(found)) throw new Error('src/kit/ast.ts exports no isInside');
  return found;
}

const parsed = parse('function f() { run(); }\nafter();');
const FUNCTION = asRecord(nodeOf(parsed, 'FunctionDeclaration'));
const BODY = asRecord(nodeOf(parsed, 'BlockStatement'));
const INNER = asRecord(nodeOf(parsed, 'CallExpression', 'run()'));
const SIBLING = asRecord(nodeOf(parsed, 'CallExpression', 'after()'));

describe('isInside', () => {
  it('[IN-01] a node in a body, and the body itself, are inside it', async () => {
    const isInside = await loadIsInside();
    expect(isInside(INNER, BODY)).toBe(true);
    expect(isInside(BODY, BODY)).toBe(true);
  });

  it('[IN-02] a sibling and the enclosing function are not inside the body', async () => {
    const isInside = await loadIsInside();
    expect(isInside(SIBLING, BODY)).toBe(false);
    expect(isInside(FUNCTION, BODY)).toBe(false);
  });

  it('[IN-03] records without positions are inside nothing', async () => {
    const isInside = await loadIsInside();
    expect(isInside({ type: 'Identifier' }, { type: 'BlockStatement' })).toBe(false);
  });
});
