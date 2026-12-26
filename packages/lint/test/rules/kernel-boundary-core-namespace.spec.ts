import { describe, expect, it } from '@rstest/core';
import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { kernelBoundaryRule } from '../../src/rules/kernel-boundary.ts';
import { noCatchAllInOpRule } from '../../src/rules/no-catch-all-in-op.ts';
import { eslintMessages } from '../support/options.ts';

const TYPESCRIPT: Linter.LanguageOptions = { parser: tseslint.parser };

const CATCH_CLAUSE = [
  'export const read = core.op()(async ({ fail }) => {',
  '  try {',
  '    return await load();',
  '  } catch (error) {',
  '    return fail(error);',
  '  }',
  '});',
].join('\n');

const CATCH_CALL = [
  'export const read = core.op()(async ({ fail }) => {',
  '  return await load().catch((error) => fail(error));',
  '});',
].join('\n');

function messageIds(moduleName: string, body: string): readonly unknown[] {
  const code = `import * as core from '${moduleName}';\n${body}`;
  const messages = eslintMessages(
    { 'kernel-boundary': kernelBoundaryRule, 'no-catch-all-in-op': noCatchAllInOpRule },
    code,
    'src/memo.ts',
    TYPESCRIPT,
  );
  return messages.map((message) => message.messageId);
}

describe('kernel-boundary with no-catch-all-in-op through a core namespace', () => {
  it('[KCN-01] [regression] a catch clause in a core.op body is left to no-catch-all-in-op', () => {
    expect(messageIds('@better-effect/core', CATCH_CLAUSE)).toStrictEqual(['catchAllToFailure']);
  });

  it('[KCN-02] [regression] a catch call in a core.op body is left to no-catch-all-in-op', () => {
    expect(messageIds('@better-effect/core', CATCH_CALL)).toStrictEqual(['catchAllToFailure']);
  });

  it('[KCN-03] [regression] a catch clause in a foreign core.op body is a raw catch', () => {
    expect(messageIds('./other', CATCH_CLAUSE)).toStrictEqual(['rawCatch']);
  });

  it('[KCN-04] [regression] a catch call in a foreign core.op body is a promise catch', () => {
    expect(messageIds('./other', CATCH_CALL)).toStrictEqual(['promiseCatch']);
  });
});
