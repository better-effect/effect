import { describe, expect, it } from '@rstest/core';
import type { TrackerComment, WorkState } from '@better-effect/zf-model';
import { comment, itemOf, markersFor, pullOf } from '@better-effect/zf-process-rules/testkit';
import { isSwapRepair } from '../src/swap-repair.ts';

const HEAD = 'a'.repeat(40);
const TESTS = comment(1, 'RED READY round=1 worker=a sha=abc1234', 1);
const verdict = (id: number, word: string, stage: string): TrackerComment =>
  comment(id, `VERDICT: ${word}\nROUND: 1\nstage=${stage} reviewer=octo sha=${HEAD}`, id);
const READY = comment(3, `GREEN READY round=1 worker=a sha=${HEAD}`, 3);

function repairs(state: WorkState, comments: readonly TrackerComment[], headSha = HEAD): boolean {
  const snapshot = itemOf({
    labels: [`stage:${state}`],
    issueComments: comments,
    pull: pullOf({ number: 41, headSha }),
  });
  return isSwapRepair(state, snapshot, markersFor(snapshot));
}

describe('missed label swap: unit tests generated from this BDD description: Given the markers of an item, When the newest one is the finished hand-off or the approval of its own state, Then the run only repairs the label and its head must not move, and each other newest marker is normal work', () => {
  it('[SWR-01] tests ready or an approval of the tests in red, and green ready on the head or an approval of the code in green, are repairs (valid)', () => {
    expect(repairs('red', [TESTS])).toBe(true);
    expect(repairs('red', [TESTS, verdict(2, 'APPROVED', 'red-review')])).toBe(true);
    expect(repairs('green', [TESTS, READY])).toBe(true);
    expect(repairs('green', [TESTS, READY, verdict(4, 'APPROVED', 'code-review')])).toBe(true);
  });

  it('[SWR-02] the approval that starts red or green, a request for changes and a green ready on an old head are normal work (invalid)', () => {
    expect(repairs('red', [verdict(2, 'APPROVED', 'plan-review')])).toBe(false);
    expect(repairs('green', [TESTS, verdict(2, 'APPROVED', 'red-review')])).toBe(false);
    expect(repairs('green', [TESTS, READY, verdict(4, 'CHANGES_REQUESTED', 'code-review')])).toBe(
      false,
    );
    expect(repairs('green', [TESTS, READY], 'b'.repeat(40))).toBe(false);
  });

  it('[SWR-03] an item with no marker, and a state that pushes nothing, are no repair (exceptional)', () => {
    expect(repairs('red', [])).toBe(false);
    expect(repairs('code-review', [TESTS, READY])).toBe(false);
  });
});
