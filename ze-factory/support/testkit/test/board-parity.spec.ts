import { describe, expect, it } from '@rstest/core';
import type {
  Blocker as PickBlocker,
  Board as PickBoard,
  Comment as PickComment,
  Details as PickDetails,
  Issue as PickIssue,
  PullRequest as PickPullRequest,
} from '@better-effect/tools-pick';
import type { GhFailure } from '@better-effect/tools-pick';
import type {
  Blocker,
  Board,
  BoardComment,
  BoardFailure,
  BoardIssue,
  BoardPull,
  Details,
} from '@better-effect/zf-model';

type Mutual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Same<A, B> = Mutual<A, B> extends true ? Mutual<keyof A, keyof B> : false;

function holds<Check extends true>(...proof: readonly Check[]): readonly Check[] {
  return proof;
}

const SAME_SHAPES = holds<Same<Blocker, PickBlocker>>(true);
const SAME_ISSUES = holds<Same<BoardIssue, PickIssue>>(true);
const SAME_PULLS = holds<Same<BoardPull, PickPullRequest>>(true);
const SAME_COMMENTS = holds<Same<BoardComment, PickComment>>(true);
const SAME_BOARDS = holds<Same<Board, PickBoard>>(true);
const SAME_DETAILS = holds<Same<Details, PickDetails>>(true);
const SAME_FAILURES = holds<Mutual<BoardFailure, GhFailure>>(true);

describe('board contract parity: unit tests generated from this BDD description: Given the board types of the model contract and the board types of the pick tool, When this file is type-checked, Then it compiles only while each pair is structurally identical, so the copy in the contract cannot drift from the pick tool (the compile is the test: a drift is a type error in this file)', () => {
  it('[ADBP-01] the blocker, issue, pull, comment, board and details types of the model contract are identical to those of pick (valid)', () => {
    expect([
      SAME_SHAPES,
      SAME_ISSUES,
      SAME_PULLS,
      SAME_COMMENTS,
      SAME_BOARDS,
      SAME_DETAILS,
    ]).toStrictEqual([[true], [true], [true], [true], [true], [true]]);
  });

  it('[ADBP-02] the failure type of the model contract and the failures of pick accept each other (valid)', () => {
    expect(SAME_FAILURES).toStrictEqual([true]);
  });

  it('[ADBP-03] an optional field that exists on one side only makes the check report false, not true (invalid)', () => {
    interface Drifted extends PickIssue {
      readonly priority?: string;
    }
    const proof = holds<Same<Drifted, PickIssue> extends false ? true : never>(true);
    expect(proof).toStrictEqual([true]);
  });

  it('[ADBP-04] a field that one side lacks makes the check report false (exceptional)', () => {
    interface Missing {
      readonly number: number;
      readonly open: boolean;
    }
    const proof = holds<Same<Missing, PickBlocker> extends false ? true : never>(true);
    expect(proof).toStrictEqual([true]);
  });
});
