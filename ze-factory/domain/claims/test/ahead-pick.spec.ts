import { describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import type { Details } from '@better-effect/tools-pick';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { aheadLines } from '../src/ahead-pick.ts';
import type { AheadPickInput } from '../src/ahead-pick.ts';
import { WIP_TEXT, candidateRig, redIssue, twoSlots } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import { boardPull } from './support/stage-rebuild-world.ts';

const BOTH = ['red', 'green'];
const NO_SKIP: ReadonlySet<number> = new Set();

async function inputOf(
  r: CandidateRig,
  patch: Partial<AheadPickInput> = {},
): Promise<AheadPickInput> {
  const now = r.clock.now();
  const read = valueOf(await run(r.ports.source.board(now)));
  return {
    board: read.board,
    details: read.details,
    now,
    states: BOTH,
    want: 5,
    skip: NO_SKIP,
    ...patch,
  };
}

async function numbersOf(
  r: CandidateRig,
  patch: Partial<AheadPickInput> = {},
  ports = r.ports,
): Promise<readonly number[]> {
  const lines = valueOf(await run(aheadLines(ports, await inputOf(r, patch))));
  return lines.map((line) => line.number);
}

function threeRed(patch: Parameters<typeof candidateRig>[0] = {}): CandidateRig {
  return candidateRig({
    state: twoSlots(),
    numbers: [7, 8, 9],
    issues: [redIssue(7), redIssue(8), redIssue(9)],
    ...patch,
  });
}

describe('ahead pick: unit tests generated from this BDD description: Given a candidate rig with a board of red and green items, free and busy slots and a fake tracker, When the ahead pass asks for the items to prepare, Then the list holds the first lines of the same pick as the claim in claim order with the first list honoured, an item that a slot runs, a claim ref holds, a cooldown, the only list, the max PRs or a work in progress limit holds back is left out, plan and review states and states outside the config are left out, a pull request of an untrusted author is left out, the branch of a fork is never used, the branch comes from the pull or from the item number, two workers of two vendors give one merged list with no duplicate, a pick that fails gives an empty list and an event and never throws, the sort uses the WIP limits of the limits file, and the tracker records no write', () => {
  it('[ADAK-01] the top lines come in claim order with the first list honoured, and the want cuts the list (valid)', async () => {
    const r = threeRed();
    expect(await numbersOf(r)).toStrictEqual([7, 8, 9]);
    expect(await numbersOf(r, { want: 2 })).toStrictEqual([7, 8]);
    expect(await numbersOf(r, {}, { ...r.ports, first: [9] })).toStrictEqual([9, 7, 8]);
    expect(await numbersOf(r, { want: 0 })).toStrictEqual([]);
  });

  it('[ADAK-02] a line is left out when a slot runs it, the worker slot too, a claim ref holds it, it is in cooldown, it is not on --only, the max PRs is reached or the work in progress limit holds it (invalid)', async () => {
    const busy = threeRed({
      state: sampleState({
        slots: [
          sampleSlot({ phase: 'running', run: sampleRun({ issue: 7 }) }),
          sampleSlot({ slot: 'mbp-worker-2', agentId: 'octo/mbp/mbp-worker-2' }),
        ],
      }),
    });
    expect(await numbersOf(busy)).toStrictEqual([8, 9]);
    const claimed = threeRed();
    const input = await inputOf(claimed);
    const withRef = { ...input, board: { ...input.board, claimRefs: new Set(['claim/red-8']) } };
    const listed = valueOf(await run(aheadLines(claimed.ports, withRef)));
    expect(listed.map((line) => line.number)).toStrictEqual([7, 9]);
    const cooling = threeRed({
      state: sampleState({
        slots: twoSlots().slots,
        cooldowns: [{ issue: 9, until: '2099-01-01T00:00:00Z', why: 'failed', failures: 1 }],
      }),
    });
    expect(await numbersOf(cooling)).toStrictEqual([7, 8]);
    const only = threeRed({
      state: sampleState({
        slots: twoSlots().slots,
        caps: { only: [8], maxItems: null, maxItemsPerSlot: null, maxMinutes: null, maxPrs: null },
      }),
    });
    expect(await numbersOf(only)).toStrictEqual([8]);
    const maxed = threeRed({
      state: sampleState({
        slots: twoSlots().slots,
        caps: { only: null, maxItems: null, maxItemsPerSlot: null, maxMinutes: null, maxPrs: 0 },
      }),
    });
    expect(await numbersOf(maxed)).toStrictEqual([]);
    const held = candidateRig({
      state: twoSlots(),
      numbers: [7, 8],
      issues: [redIssue(7), redIssue(8, ['stage:green'])],
      limitsText: WIP_TEXT.replace('`wip-code`: 10', '`wip-code`: 1'),
    });
    expect(await numbersOf(held)).toStrictEqual([8]);
  });

  it('[ADAK-03] plan and review states, and a state outside the wanted list or the config, are left out (invalid)', async () => {
    const r = candidateRig({
      state: twoSlots(),
      numbers: [7, 8, 9],
      issues: [redIssue(7, ['stage:plan']), redIssue(8), redIssue(9, ['stage:green'])],
    });
    expect(await numbersOf(r)).toStrictEqual([9, 8]);
    expect(await numbersOf(r, { states: ['green'] })).toStrictEqual([9]);
    expect(await numbersOf(r, {}, { ...r.ports, states: ['red'] })).toStrictEqual([8]);
    expect(await numbersOf(r, { states: ['plan'] })).toStrictEqual([]);
  });

  it('[ADAK-04] a pull of an untrusted author leaves the line out, a pull of a fork never gives its branch, and the branch comes from the pull or from the item number (valid, invalid)', async () => {
    const r = candidateRig({
      state: twoSlots(),
      numbers: [7, 8, 9, 10],
      issues: [redIssue(7), redIssue(8), redIssue(9), redIssue(10)],
      boardPulls: [
        boardPull(61, 8, { branch: 'feature-x' }),
        boardPull(62, 9, { sameRepository: false }),
        boardPull(63, 10, { trusted: false }),
      ],
    });
    const lines = valueOf(await run(aheadLines(r.ports, await inputOf(r))));
    expect(lines.map((line) => [line.number, line.branch, line.pull?.number])).toStrictEqual([
      [8, 'feature-x', 61],
      [7, 'issue-7', undefined],
      [9, 'issue-9', undefined],
    ]);
  });

  it('[ADAK-05] two workers of two vendors give one merged list with no duplicate in a stable order (valid)', async () => {
    const r = candidateRig({
      state: sampleState({
        slots: [
          sampleSlot(),
          sampleSlot({
            slot: 'mbp-worker-2',
            agentId: 'octo/mbp/mbp-worker-2',
            model: 'gpt-5-5',
            vendor: 'gpt',
          }),
          sampleSlot({ slot: 'mbp-worker-3', agentId: 'octo/mbp/mbp-worker-3' }),
        ],
      }),
      numbers: [7, 8, 9],
      issues: [redIssue(7), redIssue(8), redIssue(9)],
    });
    const first = await numbersOf(r);
    expect(first).toStrictEqual([7, 8, 9]);
    expect(await numbersOf(r)).toStrictEqual(first);
  });

  it('[ADAK-06] a pick that fails gives an empty list and an event, and does not throw (exceptional)', async () => {
    const r = threeRed();
    const input = await inputOf(r);
    const boom = (): never => panic(new Error('boom'));
    const details: Details = {
      comments: () => op('boom-comments')(async () => Promise.resolve(boom())),
      checksDone: () => op('boom-checks')(async () => Promise.resolve(boom())),
      blockers: () => op('boom-blockers')(async () => Promise.resolve(boom())),
    };
    const lines = valueOf(await run(aheadLines(r.ports, { ...input, details })));
    expect(lines).toStrictEqual([]);
    expect(r.log.events.some((event) => event.event === 'ahead-pick-failed')).toBe(true);
  });

  it('[ADAK-07] the pick writes nothing to the tracker: no comment, label or ref (valid, the safety rule)', async () => {
    const r = threeRed();
    await numbersOf(r);
    const writes = r.tracker.calls.filter((call) =>
      ['postComment', 'addLabel', 'removeLabel', 'createRef', 'deleteRef', 'editComment'].includes(
        call.method,
      ),
    );
    expect(writes).toStrictEqual([]);
    expect(r.tracker.refs()).toStrictEqual([]);
  });

  it('[ADAK-08] reviews that fill the first page of the pick do not hide the red items behind them (valid)', async () => {
    const reviews = Array.from({ length: 25 }, (_, index) => 100 + index);
    const r = candidateRig({
      numbers: [...reviews, 7],
      issues: [
        ...reviews.map((number) => redIssue(number, ['stage:plan-review', 'priority:P1'])),
        redIssue(7),
      ],
    });
    expect(await numbersOf(r)).toStrictEqual([7]);
  });

  it('[ADAK-09] with the WIP limits off a red of a higher priority is not sorted behind a page of greens by the copy of the limits in the pick tool (valid, invalid)', async () => {
    const greens = Array.from({ length: 25 }, (_, index) => 100 + index);
    const board = {
      numbers: [...greens, 7],
      issues: [
        ...greens.map((number) => redIssue(number, ['stage:green', 'priority:P2'])),
        redIssue(7, ['stage:red', 'priority:P1']),
      ],
    };
    const off = candidateRig({
      ...board,
      limitsText: '- `wip-plan`: off. x\n- `wip-code`: off. x\n',
    });
    expect((await numbersOf(off))[0]).toBe(7);
    expect(await numbersOf(candidateRig(board))).not.toContain(7);
  });
});
