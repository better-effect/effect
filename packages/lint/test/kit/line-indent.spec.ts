import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import { lineIndent } from '../../src/kit/text.ts';
import { nodeOf, parse } from '../support/parse.ts';

function ofCall(code: string): string {
  const parsed = parse(code);
  return lineIndent(parsed.sourceCode, asRecord(nodeOf(parsed, 'CallExpression')));
}

const AFTER_SEPARATOR = 'a;\u2028    foo();';
const AFTER_NO_BREAK_SPACES = '\u00a0\u00a0foo();';

describe('lineIndent', () => {
  it('[LI-01] the leading white space of the line of the node comes back', () => {
    expect(ofCall('  \tfoo();')).toBe('  \t');
    expect(ofCall('a;\r\n    foo();')).toBe('    ');
  });

  it('[LI-02] a node at the start of a file or after other code gives only the white space that starts its line (invalid)', () => {
    expect(ofCall('foo();')).toBe('');
    expect(ofCall('a;  foo();')).toBe('');
    expect(ofCall('  a; foo();')).toBe('  ');
  });

  it('[LI-03] lines and white space are those of the parser, and a record without a position gives an empty indent (exceptional)', () => {
    expect(ofCall(AFTER_SEPARATOR)).toBe('    ');
    expect(ofCall(AFTER_NO_BREAK_SPACES)).toBe('\u00a0\u00a0');
    expect(lineIndent(parse('a;\nfoo();').sourceCode, {})).toBe('');
  });
});
