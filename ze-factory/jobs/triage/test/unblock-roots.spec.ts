import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { Blocker, Board, Details } from '@better-effect/zf-model';
import { readBlockerRoots } from '../src/unblock-roots.ts';
import { boardIssue, boardPull, value } from '@better-effect/zf-jobs/testkit';

function boardOf(issues: Board['issues'], pulls: Board['pulls']): Board {
  return { issues, pulls, claimRefs: new Set(), now: 0 };
}

function reader(by: Readonly<Record<number, readonly Blocker[]>>) {
  const reads: number[] = [];
  const blockers: Details['blockers'] = (issue) => async () => {
    reads.push(issue);
    return Promise.resolve(ok(by[issue] ?? []));
  };
  return { reads, blockers };
}

const open = (number: number, labels: readonly string[] = []): Blocker => ({
  number,
  open: true,
  labels,
});
const WAITS = { blockedBy: 1 };

describe('unblock roots: unit tests generated from this BDD description: Given a board and the tracker reads of the blockers, When the unblock pass looks for the root blockers, Then it reads each blocker list of the chains once, link by link, it reads none of an issue that no open PR waits for, a ring of blockers ends, and a list that the tracker could not read comes as an empty list, so its issue is the root and the take reads its dependencies again', () => {
  it('[UBR-01] each link of the chain is read once, and the end of the chain is the root (valid)', async () => {
    const board = boardOf(
      [
        boardIssue(1, ['stage:green'], WAITS),
        boardIssue(2, ['stage:green'], WAITS),
        boardIssue(3, [], WAITS),
        boardIssue(4, []),
        boardIssue(9, [], WAITS),
      ],
      [boardPull(101, 1), boardPull(102, 2)],
    );
    const r = reader({ 1: [open(3)], 2: [open(3)], 3: [open(4)], 9: [open(4)] });
    expect(await value(readBlockerRoots(board, r))).toStrictEqual([
      { issue: 4, code: 'no-stage', holds: 2 },
    ]);
    expect(r.reads).toStrictEqual([1, 2, 3]);
  });

  it('[UBR-02] an issue with a PR and no blocker is no blocker root, and an empty board has none (invalid)', async () => {
    const board = boardOf([boardIssue(1, ['stage:green'])], [boardPull(101, 1)]);
    const r = reader({});
    expect(await value(readBlockerRoots(board, r))).toStrictEqual([]);
    expect(await value(readBlockerRoots(boardOf([], []), r))).toStrictEqual([]);
    expect(r.reads).toStrictEqual([]);
  });

  it('[UBR-03] a ring ends with no root, and an issue with a blocker count and an empty list is the root (exceptional)', async () => {
    const board = boardOf(
      [boardIssue(1, ['stage:green'], WAITS), boardIssue(2, [], WAITS)],
      [boardPull(101, 1)],
    );
    const ring = reader({ 1: [open(2)], 2: [open(1, ['stage:green'])] });
    expect(await value(readBlockerRoots(board, ring))).toStrictEqual([]);
    const lost = reader({ 1: [open(2)] });
    expect(await value(readBlockerRoots(board, lost))).toStrictEqual([
      { issue: 2, code: 'no-stage', holds: 1 },
    ]);
  });
});
