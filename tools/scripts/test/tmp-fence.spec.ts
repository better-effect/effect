import { describe, expect, it } from '@rstest/core';
import { approvedRedFiles } from '../red-scope-plan.ts';
import {
  ISSUE,
  REPOSITORY,
  TOKEN,
  pagesOf,
  planTextComment,
  readerOf,
  verdictComment,
} from './support/red-scope-plan.ts';

const STATING: readonly string[] = [
  '```\nRED files: none\n```',
  '```\nThis plan only renames exports. RED files: none.\n```',
  '~~~\nRED files: none\n~~~',
  '```\nRED files: none\n\n```',
  '```text\nRED files: none\n````',
  '  ```\r\nRED files: none\r\n  ```\r\n',
  '```\ncode\n```\n\nRED files: none\n\n```\ncode\n```',
  'RED files: none',
  'This plan only renames exports. RED files: none.',
  '> Old plan.\n\nThis plan only renames exports. RED files: none.',
];

const OTHER: readonly string[] = [
  '> Old plan. RED files: none.',
  '> Old plan? RED files: none.',
  '"Old plan. RED files: none."',
  '`Old plan! RED files: none. End of example.`',
  '`RED files: none`',
  '```RED files: none```',
  '```\n"Old plan. RED files: none."\n```',
  '```\n> RED files: none\n```',
  '```\n`RED files: none`\n```',
];

async function stated(text: string): Promise<unknown> {
  const reader = readerOf(pagesOf([planTextComment(text), verdictComment()], 100), []);
  const target = {
    origin: 'http://127.0.0.1:9',
    repository: REPOSITORY,
    token: TOKEN,
    issue: ISSUE,
  };
  const result = await approvedRedFiles(reader, target);
  return result.kind === 'ok' ? [text, result.value.noRedFiles] : [text, result.kind];
}

describe('temporary: fenced statements', () => {
  it('reads the statement', async () => {
    for (const text of STATING) expect(await stated(text)).toEqual([text, true]);
  });

  it('does not read a quoted statement', async () => {
    for (const text of OTHER) expect(await stated(text)).toEqual([text, false]);
  });
});
