import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, ResultFile } from '@better-effect/zf-model';
import { checkSequence, tableOf } from '../src/transitions.ts';

const TABLE = tableOf();
const PUSH: ResultEffect = { kind: 'push' };
const QUESTION: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'question',
  bodyFile: 'bodies/0.md',
};
const NOTE: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'settled',
  bodyFile: 'bodies/0.md',
};

type Outcome = Pick<ResultFile, 'outcome'> & Partial<Pick<ResultFile, 'releaseReason'>>;

function messages(effects: readonly ResultEffect[], r: Outcome, done = 0): readonly string[] {
  return checkSequence(effects, TABLE, r, 'green', done).map((problem) => problem.message);
}

const BLOCKED: Outcome = { outcome: 'blocked', releaseReason: 'blocked' };

describe('a result that does not hand work on has no push: unit tests generated from this BDD description. Given a result with the outcome blocked, paused or failed, When the intake checks the effect list, Then a push that still waits is refused with one message that says the worktree is kept, for each of the three outcomes, a push that is already done and kept in the list is not refused, and a result with no push, or a push in a result that hands work on, passes.', () => {
  it('[BNP-01] a blocked result with a waiting push is refused with the message that names the push and says the worktree is kept (invalid)', () => {
    expect(messages([QUESTION, PUSH], BLOCKED)).toStrictEqual([
      'a blocked result has no push: remove it; the worktree is kept',
    ]);
  });

  it('[BNP-02] a paused result and a failed result with a waiting push are refused the same way (invalid)', () => {
    expect(messages([PUSH], { outcome: 'paused' })).toStrictEqual([
      'a paused result has no push: remove it; the worktree is kept',
    ]);
    expect(messages([PUSH], { outcome: 'failed', releaseReason: 'stopped' })).toStrictEqual([
      'a failed result has no push: remove it; the worktree is kept',
    ]);
  });

  it('[BNP-03] a blocked result with a push that is already done and kept in the list passes (valid)', () => {
    expect(messages([PUSH, QUESTION], BLOCKED, 1)).toStrictEqual([]);
  });

  it('[BNP-04] a blocked result with no push and a handed-off result with a push pass (valid)', () => {
    expect(messages([QUESTION, NOTE], BLOCKED)).toStrictEqual([]);
    expect(messages([PUSH, NOTE], { outcome: 'completed', releaseReason: 'done' })).not.toContain(
      'a completed result has no push: remove it; the worktree is kept',
    );
  });

  it('[BNP-05] the refusal points at the index of the push when the push comes after other effects (exceptional)', () => {
    const problems = checkSequence([QUESTION, NOTE, PUSH], TABLE, BLOCKED, 'green', 1);
    expect(problems.map((problem) => problem.path)).toStrictEqual(['/effects/2']);
  });
});
