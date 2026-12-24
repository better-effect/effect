import { describe, expect, it } from '@rstest/core';
import { sampleOrder, fakeLog } from '@better-effect/zf-testkit';
import { mergedMainLines } from '../src/merged-main-text.ts';
import { madeTreeOf } from '../src/tree-facts.ts';

const SHA = 'b'.repeat(40);
const RECORD = Object.freeze({
  path: '/main/.worktrees/green-12',
  name: 'green-12',
  branch: 'issue-12',
  detached: false,
  scratch: false,
  madeByThisRun: true,
});
const CLAIMED = Object.freeze({
  slot: 'mbp-worker-1',
  runId: 'o/mbp/mbp-worker-1@20261224T100000Z',
});

describe('merge of main in the order: unit tests generated from this BDD description: Given a worktree that the runner merged with main, When the order is made, Then the order names the merge commit and the event main-merged is logged once, and a worktree with no such merge adds no line and no event', () => {
  it('[ADMT-01] the order names the merge commit and tells the worker to keep it (valid)', () => {
    const tree = sampleOrder().worktree;
    const worktree = tree === null ? null : { ...tree, mergedMain: SHA };
    const [line, ...more] = mergedMainLines({ worktree });
    expect(more).toStrictEqual([]);
    expect(line).toContain(`the merge commit is \`${SHA}\``);
    expect(line).toContain('Keep it, and make no other merge of main.');
  });

  it('[ADMT-02] an order with no worktree or with no merge adds no line (invalid)', () => {
    expect(mergedMainLines({ worktree: null })).toStrictEqual([]);
    expect(mergedMainLines({ worktree: sampleOrder().worktree })).toStrictEqual([]);
  });

  it('[ADMT-03] the made worktree carries the sha, and the event names the path, the sha and the commits (valid)', () => {
    const log = fakeLog();
    const facts = { record: RECORD, baseSha: SHA, behindMain: 0, catchUpRefused: undefined };
    const made = madeTreeOf({ log }, CLAIMED, { ...facts, mergedMain: { sha: SHA, commits: 4 } });
    expect(made).toStrictEqual({ record: RECORD, baseSha: SHA, mergedMain: SHA });
    expect(log.events).toStrictEqual([
      { ...CLAIMED, event: 'main-merged', detail: { path: RECORD.path, sha: SHA, commits: 4 } },
    ]);
    expect(madeTreeOf({}, CLAIMED, facts)).toStrictEqual({ record: RECORD, baseSha: SHA });
  });
});
