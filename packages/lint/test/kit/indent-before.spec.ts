import { describe, expect, it } from '@rstest/core';
import type { SourceCode } from '@oxlint/plugins';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

type Reader = (sourceCode: SourceCode, node: NodeRecord) => string;

const isReader = (value: unknown): value is Reader => typeof value === 'function';

async function load(): Promise<Reader> {
  const found: unknown = Reflect.get(await import('../../src/kit/text.ts'), 'indentBefore');
  if (!isReader(found)) throw new Error('src/kit/text.ts exports no indentBefore');
  return found;
}

/** What `read` answers for the first call of `code`. */
function ofCall(read: Reader, code: string): string {
  const parsed = parse(code);
  return read(parsed.sourceCode, asRecord(nodeOf(parsed, 'CallExpression')));
}

const AFTER_SEPARATOR = 'a;     foo();';
const AFTER_NO_BREAK_SPACES = '  foo();';

describe('indentBefore', () => {
  it('[IB-01] the spaces and tabs before the first thing on a line come back', async () => {
    const indentBefore = await load();
    expect(ofCall(indentBefore, '  \tfoo();')).toBe('  \t');
    expect(ofCall(indentBefore, 'a;\r\n    foo();')).toBe('    ');
  });

  it('[IB-02] a node at the start of a file or after other code gives only the blanks that start its line (invalid)', async () => {
    const indentBefore = await load();
    expect(ofCall(indentBefore, 'foo();')).toBe('');
    expect(ofCall(indentBefore, 'a;  foo();')).toBe('');
    expect(ofCall(indentBefore, '  a; foo();')).toBe('  ');
  });

  it('[IB-03] only a line feed starts a line and only spaces and tabs count, and a record without a range gives an empty text (exceptional)', async () => {
    const indentBefore = await load();
    expect(ofCall(indentBefore, AFTER_SEPARATOR)).toBe('');
    expect(ofCall(indentBefore, AFTER_NO_BREAK_SPACES)).toBe('');
    expect(indentBefore(parse('a;\nfoo();').sourceCode, {})).toBe('');
  });
});
