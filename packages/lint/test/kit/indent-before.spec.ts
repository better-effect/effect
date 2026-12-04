/*
@lint @EA-03
Feature: indentBefore reads the blanks that start the text line of a node
  As a codemod author
  I want the spaces and tabs in front of a node, cut at line feeds
  So that inserted lines line up with it
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [IB-01] the spaces and tabs before the first thing on a line come back
    Given the call of "  \tfoo();" and the call of "a;\r\n    foo();"
    When indentBefore reads each
    Then they give two spaces with a tab, and four spaces

  Scenario: [IB-02] a node at the start of a file or after other code gives only the blanks that start its line (invalid)
    Given the call of "foo();", of "a;  foo();" and of "  a; foo();"
    When indentBefore reads each
    Then they give an empty text, an empty text and two spaces

  Scenario: [IB-03] only a line feed starts a line and only spaces and tabs count, and a record without a range gives an empty text (exceptional)
    Given a call after a U+2028 separator and four spaces, a call after two U+00A0 spaces and an empty record on the source "a;\nfoo();"
    When indentBefore reads each
    Then each gives an empty text without a throw

Unit tests are generated from this BDD description.
*/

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
