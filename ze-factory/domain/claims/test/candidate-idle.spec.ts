import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { Board, Worker } from '@better-effect/tools-pick';
import { isoOf } from '@better-effect/zf-model';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import { IDLE_REASON_LIMIT, slotIdleEvent } from '../src/pick-counts.ts';
import { PICK_STATES } from '../src/pick-states.ts';
import { OTHER_AGENT, comment } from '../src/testkit/claim-rig.ts';
import { OLD_ISO, candidateRig, redIssue, twoSlots } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import { SAMPLE_SLOT, SAMPLE_TIME, sampleSlot, sampleState } from '@better-effect/zf-testkit';

const PLAN_AT = '2026-12-18T08:30:00Z';
const SHARED = 'Author and reviewer share a vendor';

async function tick(r: CandidateRig): Promise<ClaimTick> {
  const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok')
    return panic(new Error(`claimForFreeSlots did not return: ${result.kind}`));
  return result.value;
}

function events(r: CandidateRig, name: string): readonly unknown[] {
  return r.log.events.filter((e) => e.event === name).map((e) => ({ slot: e.slot, ...e.detail }));
}

function reviewOnly(r: CandidateRig): CandidateRig {
  return { ...r, ports: { ...r.ports, slotStates: () => ['plan-review'] } };
}

function planReady(model: string): ReturnType<typeof comment> {
  return comment(400, PLAN_AT, `PLAN READY round=1 planner=${OTHER_AGENT} model=${model}`);
}

describe('candidate idle: unit tests generated from this BDD description: Given a claim pass that reads the board and serves the free slots, When the board is read and when the walk of a slot ends with no line to take, Then the event board-read holds the count of the open and the listed items of each stage and of each group of free slots, and one event slot-idle for the slot holds the count of each reason for which the pick left an item of its stages out of the list', () => {
  it('[ADCA-105] the event board-read counts the open items and the listed items of each stage, and the listed items of each group of free slots (valid)', async () => {
    const r = candidateRig({
      issues: [
        redIssue(7),
        redIssue(8, ['stage:red', 'wait:owner']),
        redIssue(9, ['stage:plan-review']),
        redIssue(10, ['stage:plan']),
        redIssue(11, []),
      ],
      numbers: [7, 8, 9, 10, 11],
      state: twoSlots(),
    });
    await tick(r);
    expect(events(r, 'board-read')).toStrictEqual([
      {
        slot: undefined,
        open: { plan: 1, 'plan-review': 1, red: 2 },
        listed: { plan: 1, 'plan-review': 1, red: 1 },
        groups: [{ slots: 2, stages: PICK_STATES.join(','), listed: 3 }],
      },
    ]);
  });

  it('[ADCA-106] a slot that the pick gives no line writes one slot-idle event with the count of each reason of its own stages, and an item of another stage is not counted (invalid)', async () => {
    const r = reviewOnly(
      candidateRig({
        issues: [
          redIssue(7, ['stage:plan-review']),
          redIssue(8, ['stage:plan-review']),
          redIssue(9, ['stage:plan-review', 'wait:owner']),
          redIssue(10),
        ],
        numbers: [7, 8, 9, 10],
        comments: { 7: [planReady('claude-opus-5-5')], 8: [planReady('claude-opus-5-5')] },
      }),
    );
    expect((await tick(r)).claimed).toStrictEqual([]);
    expect(events(r, 'slot-idle')).toStrictEqual([
      {
        slot: SAMPLE_SLOT,
        stages: 'plan-review',
        open: 3,
        lines: 0,
        reasons: { [SHARED]: 2, 'Waiting for owner': 1 },
        more: 0,
        walk: { 'empty-list': 1 },
      },
    ]);
    expect(events(r, 'line-skipped')).toStrictEqual([]);
  });

  it('[ADCA-107] a slot that takes a line writes no slot-idle event, and a slot whose only line is skipped in the walk names the code of the walk (valid, invalid)', async () => {
    const claiming = candidateRig();
    expect((await tick(claiming)).claimed).toHaveLength(1);
    expect(events(claiming, 'slot-idle')).toStrictEqual([]);
    const cooling = candidateRig({
      state: sampleState({
        cooldowns: [{ issue: 7, until: isoOf(SAMPLE_TIME + 600_000), why: 'failed', failures: 1 }],
        slots: [sampleSlot()],
      }),
    });
    await tick(cooling);
    expect(events(cooling, 'slot-idle')).toStrictEqual([
      {
        slot: SAMPLE_SLOT,
        stages: PICK_STATES.join(','),
        open: 1,
        lines: 1,
        reasons: {},
        more: 0,
        walk: { cooldown: 1 },
      },
    ]);
  });

  it('[ADCA-108] the event keeps the reasons with the highest counts up to the limit and says how many more reasons it left out (exceptional)', () => {
    const r = candidateRig();
    const issues = Array.from({ length: IDLE_REASON_LIMIT + 3 }, (_, at) => ({
      number: at + 1,
      title: 'item',
      labels: ['stage:red'],
      createdAt: OLD_ISO,
      body: '',
      blockedBy: 0,
      blocking: 0,
    }));
    const board: Board = { issues, pulls: [], claimRefs: new Set(), now: SAMPLE_TIME };
    const worker: Worker = { id: 'w', model: 'm', vendor: 'v', states: ['red'] };
    const skipped = new Map(
      issues.map((issue) => [issue.number, `reason ${String(Math.min(issue.number, 10))}`]),
    );
    slotIdleEvent(r.ports, {
      slot: sampleSlot(),
      worker,
      board,
      skipped: new Map([...skipped, [99, 'not on the board']]),
      lines: 0,
      walk: undefined,
    });
    const [event] = r.log.events.filter((e) => e.event === 'slot-idle');
    expect(event?.detail).toStrictEqual({
      stages: 'red',
      open: IDLE_REASON_LIMIT + 3,
      lines: 0,
      reasons: {
        'reason 10': 2,
        'reason 1': 1,
        'reason 2': 1,
        'reason 3': 1,
        'reason 4': 1,
        'reason 5': 1,
        'reason 6': 1,
        'reason 7': 1,
      },
      more: 2,
      walk: {},
    });
  });
});
