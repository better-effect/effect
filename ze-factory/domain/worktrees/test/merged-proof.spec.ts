import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { fakeGit } from '@better-effect/zf-testkit';
import { mergedProof } from '../src/merged-proof.ts';
import type { BranchPull } from '../src/merged-proof.ts';

const TREE = '/main/.worktrees/scratch/run/plan-1';
const MAIN = 'b'.repeat(40);
const HEAD = 'd'.repeat(40);
const MERGED: BranchPull = { kind: 'merged', number: 9, mergedAt: '2026-12-20T10:00:00Z' };

async function proofOf(attached: boolean, pull: BranchPull = MERGED): Promise<string | undefined> {
  const git = fakeGit({
    remote: { 'origin/main': MAIN },
    mergeBases: { [`${TREE}|${MAIN}`]: 'c'.repeat(40) },
  });
  const pullOf = () => op('pull')(async () => Promise.resolve(pull));
  const ask = { path: TREE, head: HEAD, branch: 'issue-7', attached };
  const done = await run(mergedProof(git, { pullOf }, ask));
  return done.kind === 'ok' ? done.value : done.kind;
}

describe('proof of merged work: unit tests generated from this BDD description: Given a worktree whose commits change no file in sum, When the cleanup asks for a proof, Then an attached branch with a merged pull request has one (ZMP-01), a detached worktree has none, because a commit and its revert would be lost (ZMP-02), and an unread pull request gives none (ZMP-03)', () => {
  it('[ZMP-01] an attached branch whose head changes no file is merged work when its pull request is merged (valid)', async () => {
    expect(await proofOf(true)).toBe(
      'its head changes no file against the main that it holds, and pull request #9 is merged',
    );
  });

  it('[ZMP-02] a detached worktree whose head changes no file has no proof (invalid)', async () => {
    expect(await proofOf(false)).toBeUndefined();
  });

  it('[ZMP-03] an unread pull request gives no proof (exceptional)', async () => {
    expect(await proofOf(true, { kind: 'unread' })).toBeUndefined();
  });
});
