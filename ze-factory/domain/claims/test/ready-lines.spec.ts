import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { WORK_STATE_NAMES } from '@better-effect/zf-model';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { readyLines, sharedOut } from '../src/ahead-pick.ts';
import type { AheadLine } from '../src/ahead-pick.ts';
import type { CandidatePorts } from '../src/candidate-ports.ts';
import { candidateRig, redIssue, twoSlots } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const NO_SKIP: ReadonlySet<number> = new Set();

function line(number: number, state = 'plan'): AheadLine {
  return { number, state, branch: `issue-${String(number)}`, pull: undefined };
}

function numbers(lines: readonly AheadLine[]): readonly number[] {
  return lines.map((each) => each.number);
}

async function linesOf(
  r: CandidateRig,
  want = 10,
  ports: CandidatePorts = r.ports,
): Promise<readonly AheadLine[]> {
  const now = r.clock.now();
  const { board, details } = valueOf(await run(r.ports.source.board(now)));
  return valueOf(
    await run(
      readyLines(ports, { board, details, now, states: WORK_STATE_NAMES, want, skip: NO_SKIP }),
    ),
  );
}

describe('ready lines: unit tests generated from this BDD description: Given a team of worker slots and the board, When the ready buffer asks for the items to prepare, Then the lines come from the pick of each kind of slot for all stages in pick order, each kind of slot gets a share in the proportion of its slots, the lines of a kind with no more work go to the other kinds, a state that no slot takes is left out, an item that a slot runs or a claim ref holds is left out, and an empty team or board gives no line', () => {
  it('[RDL-01] a kind with three of four slots gets three of four lines, in the order of its pick (valid)', () => {
    const lines = sharedOut(
      [
        { weight: 3, lines: [1, 2, 3, 4, 5, 6].map((each) => line(each)) },
        { weight: 1, lines: [11, 12, 13].map((each) => line(each)) },
      ],
      4,
    );
    expect(numbers(lines).toSorted((a, b) => a - b)).toStrictEqual([1, 2, 3, 11]);
  });

  it('[RDL-02] one line in two lists is taken once, and the places of a kind with no more lines go to the others (valid)', () => {
    const lines = sharedOut(
      [
        { weight: 3, lines: [line(1)] },
        { weight: 1, lines: [line(1), line(2), line(3)] },
      ],
      3,
    );
    expect(numbers(lines)).toStrictEqual([1, 2, 3]);
  });

  it('[RDL-03] no team, no line or no want gives an empty list (exceptional)', () => {
    expect(sharedOut([], 5)).toStrictEqual([]);
    expect(sharedOut([{ weight: 2, lines: [] }], 5)).toStrictEqual([]);
    expect(sharedOut([{ weight: 2, lines: [line(1)] }], 0)).toStrictEqual([]);
  });

  it('[RDL-04] all stages are listed, the plan states too (valid)', async () => {
    const r = candidateRig({
      state: twoSlots(),
      numbers: [7, 8, 9],
      issues: [redIssue(7, ['stage:plan']), redIssue(8), redIssue(9, ['stage:green'])],
    });
    const states = (await linesOf(r)).map((each) => each.state);
    expect(states.toSorted((a, b) => a.localeCompare(b))).toStrictEqual(['green', 'plan', 'red']);
  });

  it('[RDL-05] a state that no seat of the team takes is left out (invalid)', async () => {
    const r = candidateRig({
      state: twoSlots(),
      numbers: [7, 8],
      issues: [redIssue(7, ['stage:plan']), redIssue(8)],
    });
    const seated = { ...r.ports, slotStates: () => ['plan'] };
    expect(numbers(await linesOf(r, 10, seated))).toStrictEqual([7]);
    expect(await linesOf(r, 10, { ...r.ports, slotStates: () => [] })).toStrictEqual([]);
  });

  it('[RDL-06] an item that a slot runs is left out, and the pick writes nothing to the tracker (invalid, the safety rule)', async () => {
    const r = candidateRig({
      state: sampleState({
        slots: [
          sampleSlot({ phase: 'running', run: sampleRun({ issue: 7 }) }),
          sampleSlot({ slot: 'w2' }),
        ],
      }),
      numbers: [7, 8],
      issues: [redIssue(7), redIssue(8)],
    });
    expect(numbers(await linesOf(r))).toStrictEqual([8]);
    const writes = r.tracker.calls.filter((call) =>
      /post|label|createRef|deleteRef|edit/iu.test(call.method),
    );
    expect(writes).toStrictEqual([]);
  });
});
