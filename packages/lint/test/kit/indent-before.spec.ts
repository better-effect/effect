import { describe, expect, it } from '@rstest/core';
import type { SourceCode } from '@oxlint/plugins';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';
import { indentBefore } from '../../src/kit/text.ts';

type Reader = (sourceCode: SourceCode, node: NodeRecord) => string;

function ofCall(read: Reader, code: string): string {
  const parsed = parse(code);
  return read(parsed.sourceCode, asRecord(nodeOf(parsed, 'CallExpression')));
}

const AFTER_SEPARATOR = 'a;     foo();';
const AFTER_NO_BREAK_SPACES = '  foo();';

describe('indentBefore', () => {
  it('[IB-01] the spaces and tabs before the first thing on a line come back', () => {
    expect(ofCall(indentBefore, '  \tfoo();')).toBe('  \t');
    expect(ofCall(indentBefore, 'a;\r\n    foo();')).toBe('    ');
  });

  it('[IB-02] a node at the start of a file or after other code gives only the blanks that start its line (invalid)', () => {
    expect(ofCall(indentBefore, 'foo();')).toBe('');
    expect(ofCall(indentBefore, 'a;  foo();')).toBe('');
    expect(ofCall(indentBefore, '  a; foo();')).toBe('  ');
  });

  it('[IB-03] only a line feed starts a line and only spaces and tabs count, and a record without a range gives an empty text (exceptional)', () => {
    expect(ofCall(indentBefore, AFTER_SEPARATOR)).toBe('');
    expect(ofCall(indentBefore, AFTER_NO_BREAK_SPACES)).toBe('');
    expect(indentBefore(parse('a;\nfoo();').sourceCode, {})).toBe('');
  });
});
