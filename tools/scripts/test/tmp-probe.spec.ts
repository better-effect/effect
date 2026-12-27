import assert from 'node:assert/strict';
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

const TARGET = { origin: 'http://127.0.0.1:9', repository: REPOSITORY, token: TOKEN, issue: ISSUE };

const EXAMPLES: readonly string[] = [
  'Use \\` for a tick. `Old plan. RED files: none. End.`',
  '<blockquote>\nOld plan. RED files: none. End.\n</blockquote>',
  '<blockquote>Old plan. RED files: none. End.</blockquote>',
  '<code>Old plan. RED files: none. End.</code>',
  '<q>Old plan. RED files: none. End.</q>',
  "' Old plan. RED files: none. End. '",
  "'Old plan. RED files: none. End. '",
  '“See “example”. RED files: none. End.”',
  '<blockquote>\n\nOld plan. RED files: none.\n\n</blockquote>',
  '- > Old plan. RED files: none.',
  '    RED files: none',
  '<!--\nRED files: none\n-->',
];

const STATEMENTS: readonly string[] = [
  'Use \\` for a tick. RED files: none. See `x`.',
  'Use \\" for a quote. RED files: none. See "x".',
  "The plan's scope. RED files: none. It doesn't change.",
  'Use `<code>` tags.\n\nRED files: none',
  '<q>Old plan.</q>\n\nRED files: none',
  '> Old plan.\n# Current plan\nRED files: none',
  '```\n> Old plan.\n```\nRED files: none',
  '````\n```\nRED files: none\n```\n````',
];

async function statedBy(text: string): Promise<boolean> {
  const comments = [planTextComment(text), verdictComment()];
  const plan = await approvedRedFiles(readerOf(pagesOf(comments, 100), []), TARGET);
  if (plan.kind !== 'ok') assert.fail(`expected ok, got ${plan.kind}`);
  return plan.value.noRedFiles;
}

describe('temporary probe', () => {
  it('[TMP-01] examples do not state it', async () => {
    const wrong: string[] = [];
    for (const text of EXAMPLES) if (await statedBy(text)) wrong.push(text);
    expect(wrong).toEqual([]);
  });

  it('[TMP-02] statements state it', async () => {
    const wrong: string[] = [];
    for (const text of STATEMENTS) if (!(await statedBy(text))) wrong.push(text);
    expect(wrong).toEqual([]);
  });
});
