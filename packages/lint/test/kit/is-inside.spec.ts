import { describe, expect, it } from '@rstest/core';
import { asRecord, isInside } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

const parsed = parse('function f() { run(); }\nafter();');
const FUNCTION = asRecord(nodeOf(parsed, 'FunctionDeclaration'));
const BODY = asRecord(nodeOf(parsed, 'BlockStatement'));
const INNER = asRecord(nodeOf(parsed, 'CallExpression', 'run()'));
const SIBLING = asRecord(nodeOf(parsed, 'CallExpression', 'after()'));

describe('isInside', () => {
  it('[IN-01] a node in a body, and the body itself, are inside it', () => {
    expect(isInside(INNER, BODY)).toBe(true);
    expect(isInside(BODY, BODY)).toBe(true);
  });

  it('[IN-02] a sibling and the enclosing function are not inside the body', () => {
    expect(isInside(SIBLING, BODY)).toBe(false);
    expect(isInside(FUNCTION, BODY)).toBe(false);
  });

  it('[IN-03] records without positions are inside nothing', () => {
    expect(isInside({ type: 'Identifier' }, { type: 'BlockStatement' })).toBe(false);
  });
});
