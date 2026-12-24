import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { isoOf } from '@better-effect/zf-model';
import {
  SAMPLE_AGENT,
  SAMPLE_SLOT,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import { claimBody, comment } from '../src/testkit/claim-rig.ts';
import { candidateRig, redIssue, twoSlots } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

async function tick(r: CandidateRig, keepGoing?: () => boolean): Promise<ClaimTick> {
  const result = await claimForFreeSlots(r.ports, {
    now: r.clock.now(),
    exclude: [],
    ...(keepGoing === undefined ? {} : { keepGoing }),
  })({});
  if (result.kind !== 'ok')
    return panic(new Error(`claimForFreeSlots did not return: ${result.kind}`));
  return result.value;
}

function nextPicks(r: CandidateRig): readonly (string | null | undefined)[] {
  return r.cell.get().slots.map((slot) => slot.nextPickAt);
}

describe('claim tick budget: unit tests generated from this BDD description: Given a claim tick with two free slots, an outage of the tracker, a soft budget of the loop or a pending claim of a slot, When the tick runs, Then the walk of each slot ends at its first failed read and that slot waits for the breaker, the walk takes no new line after the budget and never stops inside a claim, and a pending claim that the tick resolves to claimed is reported in resumed', () => {
  it('[ADCA-77] under an outage the walk of each slot ends at its first failed read and sets the pick time of that slot to now plus the breaker (exceptional)', async () => {
    const r = candidateRig({
      state: twoSlots(),
      numbers: [7, 8],
      issues: [redIssue(7), redIssue(8)],
    });
    for (let index = 0; index < 60; index += 1) r.tracker.failNext('issue', 'outage');
    const result = await tick(r);
    const reads = r.tracker.calls.filter((call) => call.method === 'issue').length;
    expect(result.claimed).toStrictEqual([]);
    expect(result.boardFailure).toBe('outage');
    expect(reads).toBeLessThan(20);
    expect(nextPicks(r)).toStrictEqual([
      isoOf(r.clock.now() + r.ports.limits.breaker),
      isoOf(r.clock.now() + r.ports.limits.breaker),
    ]);
  });

  it('[ADCA-105] [regression] the wait after a rate limit counts from the time the limit was seen and not from the start of the pass, so a pass that lasted minutes still leaves the whole breaker gap (exceptional)', async () => {
    const r = candidateRig({ numbers: [7], issues: [redIssue(7)] });
    const started = r.clock.now();
    const spent = { done: false };
    for (let index = 0; index < 60; index += 1) r.tracker.failNext('issue', 'rate-limited');
    r.tracker.before('issue', async () => {
      if (spent.done) return;
      spent.done = true;
      await r.clock.advance(3 * 60_000);
    });
    const result = await tick(r);
    expect(result.boardFailure).toBe('rate-limited');
    expect(r.clock.now()).toBeGreaterThanOrEqual(started + 3 * 60_000);
    expect(nextPicks(r)).toStrictEqual([isoOf(r.clock.now() + r.ports.limits.breaker)]);
  });

  it('[ADCA-78] a walk stops taking new lines after the tick budget and never inside a claim (exceptional)', async () => {
    const r = candidateRig({
      state: twoSlots(),
      numbers: [7, 8],
      issues: [redIssue(7), redIssue(8)],
    });
    let asked = 0;
    const result = await tick(r, () => {
      asked += 1;
      return asked <= 3;
    });
    expect(result.claimed.map((claimed) => claimed.issue)).toStrictEqual([7]);
    expect(result.idle).toStrictEqual([]);
    expect(nextPicks(r)[1]).toBeNull();
    expect(r.tracker.commentsOf(8)).toStrictEqual([]);
  });

  it('[ADCA-98] a budget cut inside the walk of a slot leaves the pick time of that slot as it was and serves no later slot (valid)', async () => {
    const r = candidateRig({
      state: twoSlots(),
      numbers: [7, 8],
      issues: [redIssue(7), redIssue(8)],
    });
    let asked = 0;
    const result = await tick(r, () => {
      asked += 1;
      return asked <= 2;
    });
    expect(result.claimed).toStrictEqual([]);
    expect(result.idle).toStrictEqual([]);
    expect(nextPicks(r)).toStrictEqual([null, null]);
    expect(r.tracker.commentsOf(7)).toStrictEqual([]);
  });

  it('[ADCA-79] a pending claim that the tick resolves to claimed is reported in resumed (valid)', async () => {
    const runID = `${SAMPLE_AGENT}@20261218T090000Z`;
    const pending = sampleSlot({
      phase: 'claimed',
      run: sampleRun({
        runId: runID,
        issue: 7,
        state: 'red',
        claimRef: 'claim/red-7',
        claimCommentId: null,
      }),
    });
    const r = candidateRig({
      state: sampleState({ slots: [pending] }),
      comments: {
        7: [
          comment(
            500,
            '2026-12-18T09:00:00Z',
            claimBody({
              stage: 'red',
              run: runID,
              leaseUntil: '2026-12-18T10:30:00Z',
              worker: SAMPLE_AGENT,
            }),
            'octo',
            '2026-12-18T09:50:00Z',
          ),
        ],
      },
    });
    const result = await tick(r);
    expect(result.resumed).toStrictEqual([SAMPLE_SLOT]);
  });
});
