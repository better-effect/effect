import { describe, expect, it } from '@rstest/core';
import { stateProblems } from '@better-effect/zf-model';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';

function stateOf(targetBranch: unknown): unknown {
  const run = sampleRun();
  const slot = sampleSlot({ phase: 'ordered', run });
  const state = sampleState({ slots: [slot] });
  const withBranch: unknown =
    targetBranch === undefined
      ? state
      : { ...state, slots: [{ ...slot, run: { ...run, targetBranch } }] };
  return withBranch;
}

describe('the target branch of a run record: unit tests generated from this BDD description: Given a director state with a run, When the state is checked against its schema, Then a run with a target branch or with none is valid (ADTB-01), and a target branch that is not a string is a problem (ADTB-02)', () => {
  it('[ADTB-01] a run record with a target branch, and one with none, have no schema problem (valid)', () => {
    expect(stateProblems(stateOf('issue-12'))).toStrictEqual([]);
    expect(stateProblems(stateOf(undefined))).toStrictEqual([]);
  });

  it('[ADTB-02] a target branch that is a number is a schema problem (invalid)', () => {
    expect(stateProblems(stateOf(7))).toHaveLength(1);
  });
});
