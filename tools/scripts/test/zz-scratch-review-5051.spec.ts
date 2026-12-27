import { describe, expect, it } from '@rstest/core';
import { COMMENT_PAGE_SIZE, approvedRedFiles } from '../red-scope-plan.ts';
import {
  ISSUE,
  REPOSITORY,
  TOKEN,
  VERDICT_AT,
  pagesOf,
  planReadyComment,
  planTextComment,
  readerOf,
  verdictComment,
} from './support/red-scope-plan.ts';
import type { FakeComment } from './support/red-scope-plan.ts';

const TARGET = { origin: 'http://127.0.0.1:9', repository: REPOSITORY, token: TOKEN, issue: ISSUE };

async function approved(comments: readonly FakeComment[]) {
  const result = await approvedRedFiles(readerOf(pagesOf(comments, COMMENT_PAGE_SIZE), []), TARGET);
  return result.kind === 'ok'
    ? [result.value.commentId, result.value.noRedFiles]
    : [result.kind, false];
}

const QUOTED: readonly string[] = [
  '> Old plan. RED files: none.',
  '> Old plan? RED files: none.',
  '> Old plan.\nRED files: none.',
  '> Old plan. RED files: none.\r\n> Older plan. RED files: none.\r\n',
  'It said "Old plan. RED files: none. End of example."',
  'It said “Old plan. RED files: none. End of example.”',
  "It said 'Old plan. RED files: none. End of example.'",
  'It said `Old plan! RED files: none. End of example.`',
  'It said `Old plan!\nRED files: none\nEnd of example.`',
  '```\nOld plan.\n\nRED files: none\n```',
  '~~~text\nRED files: none\n~~~',
];

const STATING: readonly string[] = [
  '> Old plan.\n\nRED files: none.',
  'It said "Old plan." Now:\nRED files: none',
  '```\nan example\n```\nRED files: none',
  'It renames `op`. RED files: none.',
  "The runner's gate and the tools' specs stay. RED files: none. It's a rename.",
  'RED files: none.\n\nRED files: none.',
];

describe('scratch: code review of #5051', () => {
  it('quoted examples do not state it', async () => {
    for (const text of QUOTED) {
      expect([text, await approved([planTextComment(text), verdictComment()])]).toEqual([
        text,
        [100, false],
      ]);
    }
  });

  it('a statement outside the quotes states it', async () => {
    for (const text of STATING) {
      expect([text, await approved([planTextComment(text), verdictComment()])]).toEqual([
        text,
        [100, true],
      ]);
    }
  });

  it('a plan in the second of the verdict counts only with the lower id', async () => {
    const listed = planReadyComment(['tools/scripts/a.json'], { id: 100 });
    const verdict = verdictComment({ id: 900 });
    const later = planTextComment('RED files: none', { id: 901, createdAt: VERDICT_AT });
    const lower = planTextComment('RED files: none', { id: 899, createdAt: VERDICT_AT });
    const replacement = planReadyComment(['tools/scripts/b.json'], {
      id: 901,
      createdAt: VERDICT_AT,
    });
    const afterwards = planTextComment('RED files: none', {
      id: 902,
      createdAt: '2026-12-10T05:00:00Z',
    });
    expect(await approved([listed, verdict, later])).toEqual([100, false]);
    expect(await approved([verdict, later])).toEqual(['failure', false]);
    expect(await approved([lower, verdict, replacement])).toEqual([899, true]);
    expect(await approved([listed, lower, verdict])).toEqual([899, true]);
    expect(await approved([listed, verdict, afterwards])).toEqual([100, false]);
  });
});
