import { describe, expect, it } from '@rstest/core';
import { stateProblems } from '@better-effect/zf-model';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';

const FAILURE = { command: 'gen', tree: 't', base: 'b', output: 'o', why: 'w', count: 2 };

function problemsOf(patch: Record<string, unknown>): readonly string[] {
  const run = { ...sampleRun(), ...patch };
  const state = sampleState();
  return stateProblems({ ...state, slots: [{ ...sampleSlot({ phase: 'ordered' }), run }] });
}

describe('the memory of faults in a run record: unit tests generated from this BDD description: Given a director state with a run, When the state is checked against its schema, Then a run of an old file with none of the fields and a run with both are valid (RFM-01), a count or a failure of the wrong form is a problem (RFM-02), and an empty list of failures is valid (RFM-03)', () => {
  it('[RFM-01] an old run record and one with both fields have no problem (valid)', () => {
    expect(problemsOf({})).toStrictEqual([]);
    expect(problemsOf({ infraWaits: 2, generateFailures: [FAILURE] })).toStrictEqual([]);
  });

  it('[RFM-02] a text as the count of waits and a failure with no command are problems (invalid)', () => {
    const { command, ...unnamed } = FAILURE;
    expect(command).toBe('gen');
    expect(problemsOf({ infraWaits: 'two' })).toHaveLength(1);
    expect(problemsOf({ generateFailures: [unnamed] })).toHaveLength(1);
  });

  it('[RFM-03] an empty list of failures has no problem (exceptional)', () => {
    expect(problemsOf({ generateFailures: [] })).toStrictEqual([]);
  });
});
