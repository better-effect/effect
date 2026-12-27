import { fakeClock, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { BoardSource } from '@better-effect/zf-ports';
import { SAMPLE_SHA, fakeGit, fakeTracker, sampleIssue } from '@better-effect/zf-testkit';
import { dropProofsOf } from '../src/proof-upkeep.ts';
import { NO_BOARD, boardOfIssues } from './support/boards.ts';

const BOARD = boardOfIssues([{ number: 1, body: '' }]);
const branchOf = (issue: number): string => `zf-plan/issue-${String(issue)}/r1`;

async function upkeep(source: BoardSource, unread = false) {
  const git = fakeGit({
    remote: Object.fromEntries([1, 2, 3].map((issue) => [branchOf(issue), SAMPLE_SHA])),
  });
  const issues = [
    sampleIssue({ number: 1 }),
    sampleIssue({ number: 2, state: 'closed' }),
    sampleIssue({ number: 3 }),
  ];
  const tracker = fakeTracker({ repository: 'o/r', login: 'octo', issues }, fakeClock());
  if (unread) {
    tracker.failNext('issue', 'outage');
    tracker.failNext('issue', 'outage');
  }
  const made = await run(dropProofsOf({ git, source, tracker, now: () => 0 })());
  return {
    dropped: made.kind === 'ok' ? made.value : [made.kind],
    reads: tracker.calls.filter((call) => call.method === 'issue').length,
  };
}

describe('upkeep of the proof branches: unit tests generated from this BDD description: Given proof branches of an open issue on the board, of a closed issue and of an open issue that the board lacks, When the clone care runs, Then only the branch of the closed issue goes and an issue on the board costs no read (PRUP-01), with no board each issue is read (PRUP-02), and an issue that cannot be read keeps its branch (PRUP-03)', () => {
  it('[PRUP-01] only the branch of the closed issue goes, and an issue on the board costs no read (valid)', async () => {
    expect(await upkeep(BOARD)).toStrictEqual({
      dropped: [`refs/heads/${branchOf(2)}`],
      reads: 2,
    });
  });

  it('[PRUP-02] with no board each issue is read, and an open one keeps its branch (invalid)', async () => {
    expect(await upkeep(NO_BOARD)).toStrictEqual({
      dropped: [`refs/heads/${branchOf(2)}`],
      reads: 3,
    });
  });

  it('[PRUP-03] an issue that cannot be read keeps its branch (exceptional)', async () => {
    expect((await upkeep(BOARD, true)).dropped).toStrictEqual([]);
  });
});
