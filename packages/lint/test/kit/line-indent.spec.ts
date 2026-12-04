import { describe, expect, it } from '@rstest/core';
import type { SourceCode } from '@oxlint/plugins';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

type Reader = (sourceCode: SourceCode, node: NodeRecord) => string;

const isReader = (value: unknown): value is Reader => typeof value === 'function';

async function load(): Promise<Reader> {
  const found: unknown = Reflect.get(await import('../../src/kit/text.ts'), 'lineIndent');
  if (!isReader(found)) throw new Error('src/kit/text.ts exports no lineIndent');
  return found;
}

/** What `read` answers for the first call of `code`. */
function ofCall(read: Reader, code: string): string {
  const parsed = parse(code);
  return read(parsed.sourceCode, asRecord(nodeOf(parsed, 'CallExpression')));
}

const AFTER_SEPARATOR = 'a;     foo();';
const AFTER_NO_BREAK_SPACES = '  foo();';

describe('lineIndent', () => {
  it('[LI-01] the leading white space of the line of the node comes back', async () => {
    const lineIndent = await load();
    expect(ofCall(lineIndent, '  \tfoo();')).toBe('  \t');
    expect(ofCall(lineIndent, 'a;\r\n    foo();')).toBe('    ');
  });

  it('[LI-02] a node at the start of a file or after other code gives only the white space that starts its line (invalid)', async () => {
    const lineIndent = await load();
    expect(ofCall(lineIndent, 'foo();')).toBe('');
    expect(ofCall(lineIndent, 'a;  foo();')).toBe('');
    expect(ofCall(lineIndent, '  a; foo();')).toBe('  ');
  });

  it('[LI-03] lines and white space are those of the parser, and a record without a position throws (exceptional)', async () => {
    const lineIndent = await load();
    expect(ofCall(lineIndent, AFTER_SEPARATOR)).toBe('    ');
    expect(ofCall(lineIndent, AFTER_NO_BREAK_SPACES)).toBe('\u00a0\u00a0');
    expect(() => lineIndent(parse('a;\nfoo();').sourceCode, {})).toThrow(TypeError);
  });
});
