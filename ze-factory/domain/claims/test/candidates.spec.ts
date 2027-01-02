import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { GhRateLimitError, OWN_HINT, PickError } from '@better-effect/tools-pick';
import type { Pick } from '@better-effect/tools-pick';
import { checkLine } from '../src/candidate-check.ts';
import type { CheckInput } from '../src/candidate-check.ts';
import { cheapSkip, holdOf, isFree, missingFirst, orderLines } from '../src/candidate-order.ts';
import {
  eligibilityView,
  readSnapshot,
  snapshotBoard,
  snapshotDetails,
} from '../src/candidate-snapshot.ts';
import { claimForFreeSlots } from '../src/candidates.ts';
import { ITEM_FAILURE_WINDOW_MS, PICK_WAIT_MS, gapUsage, isoOf } from '@better-effect/zf-model';
import { limitOf, releasedLine, traceText } from '@better-effect/zf-process-rules';
import { SAMPLE_RECORD } from '@better-effect/zf-process-rules/testkit';
import type { Cooldown } from '@better-effect/zf-model';
import type { ClaimTick } from '../src/claim-types.ts';
import {
  EXPIRED_LEASE,
  BEAT_AT,
  LIVE_LEASE,
  OTHER_AGENT,
  OTHER_RUN,
  comment,
  claimBody,
} from '../src/testkit/claim-rig.ts';
import {
  OLD_ISO,
  WIP_TEXT,
  candidateRig,
  redIssue,
  twoSlots,
} from '../src/testkit/candidate-rig.ts';
import type { CandidateRig, CandidateSeed } from '../src/testkit/candidate-rig.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  SAMPLE_SLOT,
  SAMPLE_TIME,
  sampleRun,
  sampleSlot,
  sampleSnapshot,
  sampleState,
  sampleVendorPolicy,
  SAMPLE_REPOSITORY,
  samplePull,
} from '@better-effect/zf-testkit';

const WINDOW = Object.freeze({ now: SAMPLE_TIME, ms: ITEM_FAILURE_WINDOW_MS });
const REF = 'claim/red-7';
const LEASE_PAST_AT = '2026-12-18T08:30:00Z';

async function tick(r: CandidateRig, exclude: readonly string[] = []): Promise<ClaimTick> {
  const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude })({});
  if (result.kind !== 'ok')
    return panic(new Error(`claimForFreeSlots did not return: ${result.kind}`));
  return result.value;
}

function nextPick(r: CandidateRig, slot = SAMPLE_SLOT): string | null | undefined {
  return r.cell.get().slots.find((each) => each.slot === slot)?.nextPickAt;
}

function skipsOf(r: CandidateRig): readonly unknown[] {
  return r.log.events.filter((e) => e.event === 'line-skipped').map((e) => e.detail?.['why']);
}

function methods(r: CandidateRig): readonly string[] {
  return r.tracker.calls.map((call) => call.method);
}

function line(patch: Partial<Pick> = {}): Pick {
  return {
    number: 7,
    state: 'red',
    priority: 'priority:P2',
    pull: undefined,
    title: 'item',
    hint: '',
    ...patch,
  };
}

function two(seed: CandidateSeed = {}): CandidateRig {
  return candidateRig({ state: twoSlots(), ...seed });
}

describe('candidates: unit tests generated from this BDD description: Given the free slots of a tick and one board of the tracker, When claimForFreeSlots runs, Then one board is read for all slots, each line is ordered, filtered by cheap rules and the WIP hold, read as one snapshot, checked in the order of ze-factory/docs/runner/claims.md, and only then handed to the claim; and Given the pure helpers, When they run, Then they hold the rules of pickable.md and wip-limits.md', () => {
  it('[ADCA-01] one free slot and one pickable red issue give one claim and one board read', async () => {
    const r = candidateRig();
    const result = await tick(r);
    expect(result.claimed).toHaveLength(1);
    expect(result.claimed[0]).toMatchObject({
      slot: SAMPLE_SLOT,
      issue: 7,
      state: 'red',
      claimRef: REF,
    });
    expect(r.reads.count).toBe(1);
    expect(r.tracker.refs()).toContain(REF);
    expect(result.idle).toStrictEqual([]);
  });

  it('[ADCA-02] two free slots and two issues give each slot its own issue', async () => {
    const r = two({
      numbers: [7, 8],
      issues: [redIssue(7), redIssue(8)],
    });
    const result = await tick(r);
    expect(result.claimed.map((claimed) => claimed.issue).toSorted((a, b) => a - b)).toStrictEqual([
      7, 8,
    ]);
    expect(new Set(result.claimed.map((claimed) => claimed.slot)).size).toBe(2);
    expect(r.reads.count).toBe(1);
  });

  it('[ADCA-03] two free slots and one issue: the first slot claims it, the second is idle and waits for pick-wait', async () => {
    const r = two();
    const result = await tick(r);
    expect(result.claimed).toHaveLength(1);
    expect(result.idle).toStrictEqual(['mbp-worker-2']);
    expect(nextPick(r, 'mbp-worker-2')).toBe(isoOf(r.clock.now() + PICK_WAIT_MS));
    expect(r.memory.idleSeen.has('mbp-worker-2')).toBe(true);
  });

  it('[ADCA-90] every tick lists the resumed slots, and no slot is resumed yet, for a claim, an idle slot and a hold (valid)', async () => {
    const claimed = await tick(candidateRig({ numbers: [7], issues: [redIssue(7)] }));
    expect(claimed.claimed).toHaveLength(1);
    expect(claimed.resumed).toStrictEqual([]);
    const idle = await tick(candidateRig({ issues: [redIssue(7, ['stage:red', 'wait:owner'])] }));
    expect(idle.resumed).toStrictEqual([]);
    const hold = { at: '2026-12-18T09:00:00Z', by: 'stop-file' as const };
    const held = await tick(candidateRig({ state: sampleState({ hold, slots: [sampleSlot()] }) }));
    expect(held.resumed).toStrictEqual([]);
  });

  it('[ADCA-91] a keepGoing check that says no stops the tick before any line is taken, and one that says yes changes nothing (invalid, valid)', async () => {
    const plain = candidateRig({ numbers: [7, 8], issues: [redIssue(7), redIssue(8)] });
    const stopped = candidateRig({ numbers: [7, 8], issues: [redIssue(7), redIssue(8)] });
    const never = await claimForFreeSlots(stopped.ports, {
      now: stopped.clock.now(),
      exclude: [],
      keepGoing: () => false,
    })({});
    expect(never.kind === 'ok' ? never.value.claimed : undefined).toStrictEqual([]);
    const yes = candidateRig({ numbers: [7, 8], issues: [redIssue(7), redIssue(8)] });
    const allowed = await claimForFreeSlots(yes.ports, {
      now: yes.clock.now(),
      exclude: [],
      keepGoing: () => true,
    })({});
    expect(allowed.kind === 'ok' ? allowed.value : undefined).toStrictEqual(await tick(plain));
  });

  it('[ADCA-04] the --first issues come before the order of the tool', async () => {
    const r = candidateRig({ numbers: [7, 8], issues: [redIssue(7), redIssue(8)], first: [8] });
    const result = await tick(r);
    expect(result.claimed[0]?.issue).toBe(8);
  });

  it('[ADCA-05] a --first issue that is not pickable is said once, also after two ticks', async () => {
    const r = candidateRig({ first: [99] });
    await tick(r);
    await r.clock.advance(PICK_WAIT_MS + 1);
    await tick(r);
    const said = r.log.said.filter((text) => text.includes('#99 is not pickable'));
    expect(said).toHaveLength(1);
  });

  it('[ADCA-06] no pickable line gives idle, a pick-wait gap and no claim write', async () => {
    const r = candidateRig({ issues: [redIssue(7, ['stage:red', 'wait:owner'])] });
    const result = await tick(r);
    expect(result).toMatchObject({ claimed: [], idle: [SAMPLE_SLOT], boardFailure: undefined });
    expect(nextPick(r)).toBe(isoOf(r.clock.now() + PICK_WAIT_MS));
    expect(methods(r)).not.toContain('createRef');
  });

  it('[ADCA-07] a hold on the state returns at once with no board read', async () => {
    const hold = { at: '2026-12-18T09:00:00Z', by: 'stop-file' as const };
    const r = candidateRig({ state: sampleState({ hold, slots: [sampleSlot()] }) });
    const result = await tick(r);
    expect(result.claimed).toStrictEqual([]);
    expect(r.reads.count).toBe(0);
  });

  it('[ADCA-08] no free slot reads no board: a run, a working agent, an excluded slot, a used session', async () => {
    const busy = candidateRig({
      state: sampleState({
        slots: [sampleSlot({ phase: 'running', run: sampleRun({ issue: 9 }) })],
      }),
    });
    await tick(busy);
    expect(busy.reads.count).toBe(0);
    const working = candidateRig({ status: 'working' });
    await tick(working);
    expect(working.reads.count).toBe(0);
    const excluded = candidateRig();
    await tick(excluded, [SAMPLE_SLOT]);
    expect(excluded.reads.count).toBe(0);
    const used = candidateRig({
      state: sampleState({
        slots: [sampleSlot({ session: { ...sampleSlot().session, state: 'used' } })],
      }),
    });
    await tick(used);
    expect(used.reads.count).toBe(0);
  });

  it('[ADCA-39] a slot with no harness is free only when the host answered and the terminal holds an idle shell (valid)', async () => {
    const r = candidateRig();
    r.core.exitHarness(SAMPLE_SLOT);
    const result = await tick(r);
    expect(result.claimed).toHaveLength(1);
    expect(r.core.calls.map((call) => call.method)).toContain('foreground');
  });

  it('[ADCA-40] a failed agent call means the slot is not ready and nothing is claimed (invalid)', async () => {
    const r = candidateRig();
    r.core.failNext('agent', 'unreachable');
    const result = await tick(r);
    expect(result.claimed).toStrictEqual([]);
    expect(r.reads.count).toBe(0);
  });

  it('[ADCA-41] a missing terminal, a failed foreground read and a busy shell are not ready (exceptional)', async () => {
    const missing = candidateRig();
    missing.core.endTerminal(SAMPLE_SLOT, undefined);
    expect((await tick(missing)).claimed).toStrictEqual([]);
    expect(missing.reads.count).toBe(0);
    const broken = candidateRig();
    broken.core.exitHarness(SAMPLE_SLOT);
    broken.core.failNext('foreground', 'unreachable');
    expect((await tick(broken)).claimed).toStrictEqual([]);
    expect(broken.reads.count).toBe(0);
    const busy = candidateRig();
    busy.core.exitHarness(SAMPLE_SLOT);
    busy.core.setForeground(SAMPLE_SLOT, ['less']);
    expect((await tick(busy)).claimed).toStrictEqual([]);
    expect(busy.reads.count).toBe(0);
    const unknown = candidateRig();
    unknown.core.exitHarness(SAMPLE_SLOT);
    unknown.core.setForeground(SAMPLE_SLOT, undefined);
    expect((await tick(unknown)).claimed).toStrictEqual([]);
    expect(unknown.reads.count).toBe(0);
  });

  it('[ADCA-09] a slot with a pending run is resolved before the board is read', async () => {
    const pending = sampleSlot({
      phase: 'claimed',
      run: sampleRun({
        runId: `${SAMPLE_AGENT}@20261218T090000Z`,
        issue: 7,
        state: 'red',
        claimRef: REF,
        claimCommentId: null,
      }),
    });
    const r = candidateRig({ state: sampleState({ slots: [pending] }) });
    const result = await tick(r);
    const old = `${SAMPLE_AGENT}@20261218T090000Z`;
    expect(result.claimed[0]?.runId).not.toBe(old);
    expect(r.cell.get().slots[0]?.run?.runId).not.toBe(old);
  });

  it('[ADCA-10] a paused claim of this slot is continued with its old run, step and head', async () => {
    const paused = traceText({
      worker: SAMPLE_AGENT,
      model: SAMPLE_MODEL,
      run: OTHER_RUN,
      outcome: 'paused',
      offPath: 0,
      usage: gapUsage('no-telemetry', 'unknown'),
      record: SAMPLE_RECORD,
      steps: [],
      read: [],
      extra: [],
    });
    const r = candidateRig({
      comments: {
        7: [
          comment(
            500,
            LEASE_PAST_AT,
            claimBody({
              stage: 'red',
              run: OTHER_RUN,
              leaseUntil: LIVE_LEASE,
              worker: SAMPLE_AGENT,
              step: 'write-tests',
              head: 'abc123',
            }),
            'octo',
            BEAT_AT,
          ),
          comment(501, '2026-12-18T09:00:00Z', paused),
        ],
      },
      refs: [REF],
    });
    const result = await tick(r);
    expect(result.claimed[0]?.continues).toMatchObject({ runId: OTHER_RUN, step: 'write-tests' });
    expect(methods(r)).not.toContain('createRef');
  });

  it('[ADCA-11] an expired claim of another worker is taken over: released lease-expired, ref deleted, claim', async () => {
    const r = candidateRig({
      comments: {
        7: [
          comment(
            500,
            LEASE_PAST_AT,
            claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: EXPIRED_LEASE }),
          ),
        ],
      },
      refs: [REF],
    });
    const result = await tick(r);
    expect(result.claimed).toHaveLength(1);
    const bodies = r.tracker.commentsOf(7).map((each) => each.body);
    expect(bodies.some((body) => body.includes('reason=lease-expired'))).toBe(true);
    expect(methods(r)).toContain('deleteRef');
  });

  it('[ADCA-12] a released ref waits one minute in the first tick and is claimed in the next', async () => {
    const released = releasedLine({
      stage: 'red',
      worker: OTHER_AGENT,
      leaseUntil: 'none',
      reason: 'done',
      run: OTHER_RUN,
    });
    const r = candidateRig({
      comments: {
        7: [
          comment(
            500,
            LEASE_PAST_AT,
            claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LIVE_LEASE }),
            'octo',
            BEAT_AT,
          ),
          comment(501, '2026-12-18T08:40:00Z', released),
        ],
      },
      refs: [REF],
    });
    const first = await tick(r);
    expect(first.claimed).toStrictEqual([]);
    expect(r.memory.deferrals.get(7)?.why).toBe('released-ref');
    await r.clock.advance(61_000);
    const second = await tick(r);
    expect(second.claimed).toHaveLength(1);
    expect(methods(r)).toContain('deleteRef');
  });

  it('[ADCA-13] a hand-off released marker at the same stage waits one minute, then the line is taken', async () => {
    const released = releasedLine({
      stage: 'red',
      worker: OTHER_AGENT,
      leaseUntil: 'none',
      reason: 'handoff',
      run: OTHER_RUN,
    });
    const r = candidateRig({
      comments: {
        7: [
          comment(
            500,
            LEASE_PAST_AT,
            claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LIVE_LEASE }),
            'octo',
            BEAT_AT,
          ),
          comment(501, '2026-12-18T09:55:00Z', released),
        ],
      },
    });
    const first = await tick(r);
    expect(first.claimed).toStrictEqual([]);
    expect(r.memory.deferrals.get(7)?.why).toBe('handoff');
    await r.clock.advance(61_000);
    const second = await tick(r);
    expect(second.claimed).toHaveLength(1);
  });

  it('[ADCA-14] an issue younger than a minute with no claim waits one minute', async () => {
    const r = candidateRig({
      issues: [{ ...redIssue(7), createdAt: isoOf(SAMPLE_TIME - 10_000) }],
    });
    const first = await tick(r);
    expect(first.claimed).toStrictEqual([]);
    expect(r.memory.deferrals.get(7)?.why).toBe('young-issue');
    await r.clock.advance(61_000);
    expect((await tick(r)).claimed).toHaveLength(1);
  });

  it('[ADCA-15] cheap skips: a cooldown, two failures, a --only list and --max-prs set a line aside with no read', async () => {
    const cooldown = candidateRig({
      state: sampleState({
        cooldowns: [{ issue: 7, until: isoOf(SAMPLE_TIME + 600_000), why: 'failed', failures: 1 }],
        slots: [sampleSlot()],
      }),
    });
    expect((await tick(cooldown)).claimed).toStrictEqual([]);
    expect(methods(cooldown)).not.toContain('issue');
    const failures = candidateRig({
      state: sampleState({
        cooldowns: [
          {
            issue: 7,
            until: isoOf(SAMPLE_TIME - 1000),
            why: 'failed',
            failures: 2,
            failedAt: isoOf(SAMPLE_TIME - 3_600_000),
          },
        ],
        slots: [sampleSlot()],
      }),
    });
    expect((await tick(failures)).claimed).toStrictEqual([]);
    const only = candidateRig({
      state: sampleState({
        caps: { only: [9], maxItems: null, maxItemsPerSlot: null, maxMinutes: null, maxPrs: null },
        slots: [sampleSlot()],
      }),
    });
    expect((await tick(only)).claimed).toStrictEqual([]);
    const prs = candidateRig({
      state: sampleState({
        caps: { only: null, maxItems: null, maxItemsPerSlot: null, maxMinutes: null, maxPrs: 1 },
        counters: { runs: 0, prsOpened: 1, failedAt: [] },
        slots: [sampleSlot()],
      }),
    });
    expect((await tick(prs)).claimed).toStrictEqual([]);
  });

  it('[ADCA-15B] an item that the model failed twice is skipped with failed 2 times, and one that the agent-director failed twice is still claimed (valid, invalid)', async () => {
    const past = isoOf(SAMPLE_TIME - 1000);
    const model = candidateRig({
      state: sampleState({
        cooldowns: [
          {
            issue: 7,
            until: past,
            why: 'result-invalid',
            failures: 2,
            failedAt: isoOf(SAMPLE_TIME - 3_600_000),
          },
        ],
        slots: [sampleSlot()],
      }),
    });
    expect((await tick(model)).claimed).toStrictEqual([]);
    const director = candidateRig({
      state: sampleState({
        cooldowns: [
          {
            issue: 7,
            until: past,
            why: 'start-exited',
            failures: 0,
            director: { count: 2, cause: 'start-exited', at: isoOf(SAMPLE_TIME - 3_600_000) },
          },
        ],
        slots: [sampleSlot()],
      }),
    });
    expect((await tick(director)).claimed).toHaveLength(1);
    expect(skipsOf(model)).toStrictEqual([
      `failed 2 runs in 24 hours, pickable again at ${isoOf(SAMPLE_TIME + 82_800_000)}`,
    ]);
    expect(skipsOf(director)).toStrictEqual([]);
  });

  it('[ADCA-96] two model failures in red do not skip the line after a person moved the stage label to plan, and still skip red (valid, invalid)', () => {
    const cooldown = {
      issue: 7,
      until: isoOf(SAMPLE_TIME - 3_600_000),
      why: 'failed',
      failures: 2,
      failedAt: isoOf(SAMPLE_TIME - 3_600_000),
      stage: 'red',
    };
    const state = sampleState({ cooldowns: [cooldown], slots: [sampleSlot()] });
    expect(cheapSkip(line({ state: 'red' }), sampleSlot(), state, new Set(), WINDOW)?.code).toBe(
      'cooldown',
    );
    expect(
      cheapSkip(line({ state: 'plan' }), sampleSlot(), state, new Set(), WINDOW),
    ).toBeUndefined();
  });

  it('[ADCA-15C] one model failure and one director failure are no skip, so the item is claimed, and an item with no failure record is claimed (invalid)', async () => {
    const past = isoOf(SAMPLE_TIME - 1000);
    const cooldowns: readonly Cooldown[] = [
      {
        issue: 7,
        until: past,
        why: 'start-exited',
        failures: 1,
        director: { count: 1, cause: 'start-exited' },
      },
      { issue: 7, until: past, why: 'stopped-by-a-person', failures: 0 },
    ];
    for (const cooldown of cooldowns) {
      const r = candidateRig({
        state: sampleState({ cooldowns: [cooldown], slots: [sampleSlot()] }),
      });
      expect((await tick(r)).claimed).toHaveLength(1);
    }
  });

  it('[ADCA-15D] a cooldown that has not ended shows its end, also for director failures (exceptional)', async () => {
    const until = isoOf(SAMPLE_TIME + 600_000);
    const r = candidateRig({
      state: sampleState({
        cooldowns: [
          {
            issue: 7,
            until,
            why: 'start-exited',
            failures: 0,
            director: { count: 2, cause: 'start-exited', at: isoOf(SAMPLE_TIME - 3_600_000) },
          },
        ],
        slots: [sampleSlot()],
      }),
    });
    expect((await tick(r)).claimed).toStrictEqual([]);
    expect(skipsOf(r)).toStrictEqual([`cooldown until ${until}`]);
  });

  it('[ADCA-15F] an item that the model failed twice inside the window is skipped with a line that names the count, the window and the time it is pickable again (valid)', async () => {
    const failedAt = isoOf(SAMPLE_TIME - 3 * 3_600_000);
    const r = candidateRig({
      state: sampleState({
        cooldowns: [
          {
            issue: 7,
            until: isoOf(SAMPLE_TIME - 1000),
            why: 'gate-failed: preflight',
            failures: 2,
            failedAt,
          },
        ],
        slots: [sampleSlot()],
      }),
    });
    expect((await tick(r)).claimed).toStrictEqual([]);
    expect(skipsOf(r)).toStrictEqual([
      `failed 2 runs in 24 hours, pickable again at ${isoOf(SAMPLE_TIME + 21 * 3_600_000)}`,
    ]);
    expect(methods(r)).not.toContain('issue');
  });

  it('[ADCA-15G] the skip ends when the window passes in the same start, and an item whose newest failure is older than the window is claimed at once (valid)', async () => {
    const old = candidateRig({
      state: sampleState({
        cooldowns: [
          {
            issue: 7,
            until: isoOf(SAMPLE_TIME - 1000),
            why: 'gate',
            failures: 4,
            failedAt: isoOf(SAMPLE_TIME - 25 * 3_600_000),
          },
        ],
        slots: [sampleSlot()],
      }),
    });
    expect((await tick(old)).claimed).toHaveLength(1);
    const waiting = candidateRig({
      state: sampleState({
        cooldowns: [
          {
            issue: 7,
            until: isoOf(SAMPLE_TIME - 1000),
            why: 'gate',
            failures: 2,
            failedAt: isoOf(SAMPLE_TIME - 23 * 3_600_000),
          },
        ],
        slots: [sampleSlot()],
      }),
    });
    expect((await tick(waiting)).claimed).toStrictEqual([]);
    await waiting.clock.advance(2 * 3_600_000);
    expect((await tick(waiting)).claimed).toHaveLength(1);
  });

  it('[ADCA-15H] a window that the limits file sets shorter than 24 hours ends the skip sooner and is named in minutes or hours (invalid, exceptional)', async () => {
    const r = candidateRig({
      limitsText: `${WIP_TEXT}- \`item-failure-window\`: An item with 2 failed runs within 2 hours.\n`,
      state: sampleState({
        cooldowns: [
          {
            issue: 7,
            until: isoOf(SAMPLE_TIME - 1000),
            why: 'gate',
            failures: 2,
            failedAt: isoOf(SAMPLE_TIME - 3_600_000),
          },
        ],
        slots: [sampleSlot()],
      }),
    });
    expect((await tick(r)).claimed).toStrictEqual([]);
    expect(skipsOf(r)).toStrictEqual([
      `failed 2 runs in 2 hours, pickable again at ${isoOf(SAMPLE_TIME + 3_600_000)}`,
    ]);
  });
});

describe('candidate recovery and fresh eligibility', () => {
  it('[ADCA-15I] a stage label that moved frees the item at once: the same stage keeps the skip, another stage claims, and a record with no stage follows the window (valid)', async () => {
    const record = (patch: Partial<Cooldown>): Cooldown => ({
      issue: 7,
      until: isoOf(SAMPLE_TIME - 1000),
      why: 'gate',
      failures: 2,
      failedAt: isoOf(SAMPLE_TIME - 3_600_000),
      ...patch,
    });
    const same = candidateRig({
      state: sampleState({ cooldowns: [record({ stage: 'red' })], slots: [sampleSlot()] }),
    });
    expect((await tick(same)).claimed).toStrictEqual([]);
    expect(skipsOf(same)).toStrictEqual([
      `failed 2 runs in 24 hours, pickable again at ${isoOf(SAMPLE_TIME + 82_800_000)}`,
    ]);
    const moved = candidateRig({
      state: sampleState({ cooldowns: [record({ stage: 'green' })], slots: [sampleSlot()] }),
    });
    expect((await tick(moved)).claimed).toHaveLength(1);
    const onlyMoved = candidateRig({
      state: sampleState({
        cooldowns: [record({ stage: 'green' })],
        caps: { only: [7], maxItems: null, maxItemsPerSlot: null, maxMinutes: null, maxPrs: null },
        slots: [sampleSlot()],
      }),
    });
    expect((await tick(onlyMoved)).claimed).toHaveLength(1);
    const unstaged = candidateRig({
      state: sampleState({ cooldowns: [record({})], slots: [sampleSlot()] }),
    });
    expect((await tick(unstaged)).claimed).toStrictEqual([]);
  });

  it('[ADCA-15J] a movement of the label does not end the 30 minute cooldown, and a count with no failedAt is no skip (invalid)', async () => {
    const until = isoOf(SAMPLE_TIME + 600_000);
    const cooling = candidateRig({
      state: sampleState({
        cooldowns: [
          {
            issue: 7,
            until,
            why: 'gate',
            failures: 1,
            failedAt: isoOf(SAMPLE_TIME),
            stage: 'green',
          },
        ],
        slots: [sampleSlot()],
      }),
    });
    expect((await tick(cooling)).claimed).toStrictEqual([]);
    expect(skipsOf(cooling)).toStrictEqual([`cooldown until ${until}`]);
    const unstamped = candidateRig({
      state: sampleState({
        cooldowns: [{ issue: 7, until: isoOf(SAMPLE_TIME - 1000), why: 'gate', failures: 3 }],
        slots: [sampleSlot()],
      }),
    });
    expect((await tick(unstamped)).claimed).toHaveLength(1);
  });

  it('[ADCA-15E] an item that a drain stopped is pickable after both a TRACE with outcome=stopped and a TRACE that an older parser cannot read, with the RELEASED marker as the fallback (valid, exceptional)', async () => {
    const released = releasedLine({
      stage: 'red',
      worker: OTHER_AGENT,
      leaseUntil: 'none',
      reason: 'stopped',
      run: OTHER_RUN,
    });
    const trace = traceText({
      worker: OTHER_AGENT,
      model: SAMPLE_MODEL,
      run: OTHER_RUN,
      outcome: 'stopped',
      offPath: 0,
      usage: gapUsage('no-telemetry', 'unknown'),
      record: SAMPLE_RECORD,
      steps: [],
      read: [],
      extra: ['cause: stopped-by-a-person'],
    });
    for (const body of [trace, trace.replace('outcome=stopped', 'outcome=unknown-to-old')]) {
      const r = candidateRig({
        comments: {
          7: [
            comment(
              500,
              LEASE_PAST_AT,
              claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LIVE_LEASE }),
              'octo',
              BEAT_AT,
            ),
            comment(501, '2026-12-18T08:40:00Z', released),
            comment(502, '2026-12-18T08:41:00Z', body),
          ],
        },
      });
      expect((await tick(r)).claimed).toHaveLength(1);
    }
  });

  it('[ADCA-16] a live claim of another worker skips the line and the slot is idle', async () => {
    const r = candidateRig({
      comments: {
        7: [
          comment(
            500,
            LEASE_PAST_AT,
            claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: LIVE_LEASE }),
            'octo',
            BEAT_AT,
          ),
        ],
      },
      refs: [REF],
    });
    const result = await tick(r);
    expect(result.claimed).toStrictEqual([]);
    expect(methods(r)).not.toContain('createRef');
  });

  it('[ADCA-17] a live claim of another run of this agent: warn once, notify once, no line and no idle', async () => {
    const r = candidateRig({
      comments: {
        7: [
          comment(
            500,
            LEASE_PAST_AT,
            claimBody({
              stage: 'red',
              run: OTHER_RUN,
              leaseUntil: LIVE_LEASE,
              worker: SAMPLE_AGENT,
            }),
            'octo',
            BEAT_AT,
          ),
        ],
      },
      refs: [REF],
    });
    const first = await tick(r);
    expect(first).toMatchObject({ claimed: [], idle: [] });
    await r.clock.advance(1000);
    await tick(r);
    expect(r.log.warnings.filter((text) => text.includes('choose another prefix'))).toHaveLength(1);
  });

  it('[ADCA-18] a stage label that moved between the board and the snapshot skips the line', async () => {
    const r = candidateRig();
    r.tracker.before('issue', async () => {
      await r.tracker.swapLabel(7, 'stage:red', 'stage:green')({});
    });
    const result = await tick(r);
    expect(result.claimed).toStrictEqual([]);
    expect(r.log.events.some((e) => e.event === 'line-skipped')).toBe(true);
  });

  it('[ADCA-19] an open blocker that is no decision skips a red line', async () => {
    const r = candidateRig({
      issues: [redIssue(7), redIssue(9, ['stage:plan'])],
      blockers: { 7: [{ number: 9, open: true, labels: [] }] },
    });
    const result = await tick(r);
    expect(result.claimed).toStrictEqual([]);
    expect(methods(r)).not.toContain('createRef');
  });

  it('[ADCA-20] a Depends on gap is repaired with a dependency and the line is skipped', async () => {
    const r = candidateRig({
      issues: [{ ...redIssue(7), body: 'Depends on #9' }, redIssue(9, ['stage:plan'])],
    });
    const result = await tick(r);
    expect(result.claimed).toStrictEqual([]);
    expect(methods(r)).toContain('addDependency');
    expect(r.tracker.dependenciesOf(7)).toStrictEqual([9]);
  });

  it('[ADCA-21] a hold on new work: a free line is taken in place of a held plan line', async () => {
    const text = '- `wip-plan`: 0. The WIP limit.\n- `wip-code`: 10. The WIP limit.\n';
    const r = candidateRig({
      numbers: [8, 7],
      issues: [redIssue(8, ['stage:plan', 'priority:P1']), redIssue(7)],
      limitsText: text,
    });
    const result = await tick(r);
    expect(result.claimed[0]?.issue).toBe(7);
  });

  it('[ADCA-22] a held line is taken when nothing else is free: the hold is soft', async () => {
    const text = '- `wip-plan`: 0. The WIP limit.\n- `wip-code`: 10. The WIP limit.\n';
    const r = candidateRig({ issues: [redIssue(7, ['stage:plan'])], limitsText: text });
    const result = await tick(r);
    expect(result.claimed[0]).toMatchObject({ issue: 7, state: 'plan' });
  });

  it('[ADCA-23] an invalid limit holds the line, names the key in an event, and the line is still taken when alone', async () => {
    const r = candidateRig({
      issues: [redIssue(7, ['stage:plan'])],
      limitsText: '- `wip-plan`: many. x\n- `wip-code`: 10. x\n',
    });
    const result = await tick(r);
    expect(result.claimed).toHaveLength(1);
    expect(r.log.events.find((e) => e.event === 'limit-invalid')?.detail).toMatchObject({
      key: 'wip-plan',
    });
  });

  it('[ADCA-24] a read that fails with permission-denied is no claim and no fatal answer: the line is skipped as unknown and no ref is created', async () => {
    const r = candidateRig();
    r.tracker.failNext('comments', 'permission-denied');
    const result = await tick(r);
    expect(result.claimed).toStrictEqual([]);
    expect(methods(r)).not.toContain('createRef');
    expect(result.fatal).toBeUndefined();
    expect(skipsOf(r)).toContain('permission-denied');
  });

  it('[ADCA-25] lost credentials end the walk of every slot with a fatal answer', async () => {
    const r = two({ numbers: [7, 8], issues: [redIssue(7), redIssue(8)] });
    for (let attempt = 0; attempt < 4; attempt += 1)
      r.tracker.failNext('issue', 'credentials-lost');
    const result = await tick(r);
    expect(result.fatal).toBe('credentials-lost');
    expect(result.claimed).toStrictEqual([]);
  });

  it('[ADCA-26] a rate limit of the board sets the breaker gap and reports rate-limited', async () => {
    const r = candidateRig({
      failure: new GhRateLimitError({ message: 'slow down', transient: true }),
    });
    const result = await tick(r);
    expect(result.boardFailure).toBe('rate-limited');
    expect(nextPick(r)).toBe(isoOf(r.clock.now() + r.ports.limits.breaker));
  });

  it('[ADCA-26B] a rate limit of the board that names its reset picks again at the reset, and never later than the breaker gap (valid, exceptional)', async () => {
    const waits = [90_000, 999_999_999].map(async (retryAfter) => {
      const r = candidateRig({
        failure: new GhRateLimitError({ message: 'slow down', transient: true, retryAfter }),
      });
      await tick(r);
      return [nextPick(r), isoOf(r.clock.now() + Math.min(retryAfter, r.ports.limits.breaker))];
    });
    for (const [next, wanted] of await Promise.all(waits)) expect(next).toBe(wanted);
  });

  it('[ADCA-27] any other board failure reports pick, prints a contribute line and picks again after pick-wait', async () => {
    const r = candidateRig({ failure: new PickError({ message: 'no token' }) });
    const result = await tick(r);
    expect(result.boardFailure).toBe('pick');
    expect(r.log.warnings.some((text) => text.startsWith('contribute:'))).toBe(true);
    expect(nextPick(r)).toBe(isoOf(r.clock.now() + r.ports.limits.pickWait));
  });

  it('[ADCA-28] a lost ref race rejects the candidate and the next line is claimed with the same run id', async () => {
    const r = candidateRig({ numbers: [7, 8], issues: [redIssue(7), redIssue(8)] });
    r.tracker.before('createRef', async () => {
      await r.tracker.createRef(REF, 'x')({});
    });
    const result = await tick(r);
    expect(result.claimed).toHaveLength(1);
    expect(result.claimed[0]?.issue).toBe(8);
  });

  it('[ADCA-29] a per-slot cap of one with --once leaves a slot that did a run out of the walk', async () => {
    const done = candidateRig({
      once: true,
      state: sampleState({ slots: [sampleSlot({ runsDone: 1 })] }),
    });
    await tick(done);
    expect(done.reads.count).toBe(0);
    const capped = candidateRig({
      state: sampleState({
        caps: { only: null, maxItems: 1, maxItemsPerSlot: null, maxMinutes: null, maxPrs: null },
        counters: { runs: 1, prsOpened: 0, failedAt: [] },
        slots: [sampleSlot()],
      }),
    });
    await tick(capped);
    expect(capped.reads.count).toBe(0);
  });

  it('[ADCA-30] the --max-items cap stops the second slot of one tick after the first claim', async () => {
    const r = two({
      numbers: [7, 8],
      issues: [redIssue(7), redIssue(8)],
      state: sampleState({
        caps: { only: null, maxItems: 1, maxItemsPerSlot: null, maxMinutes: null, maxPrs: null },
        slots: twoSlots().slots,
      }),
    });
    const result = await tick(r);
    expect(result.claimed).toHaveLength(1);
  });

  it('[ADCA-31] holdOf: new work is held at the limit, a hotfix, a P0 and a line with a PR never are, an invalid limit holds', () => {
    const board = {
      issues: ['a', 'b'].map((name, index) => ({
        number: index + 1,
        title: name,
        labels: ['stage:plan-review'],
        createdAt: OLD_ISO,
        body: '',
        blockedBy: 0,
        blocking: 0,
      })),
      pulls: [],
      claimRefs: new Set<string>(),
      now: SAMPLE_TIME,
    };
    const wip = {
      'wip-plan': limitOf('- `wip-plan`: 2. x', 'wip-plan'),
      'wip-code': limitOf('- `wip-code`: many. x', 'wip-code'),
    };
    expect(holdOf(line({ state: 'plan' }), board, wip)).toMatchObject({
      kind: 'held',
      count: 2,
      limit: 2,
    });
    expect(holdOf(line({ state: 'plan', priority: 'priority:P0' }), board, wip)).toStrictEqual({
      kind: 'free',
    });
    expect(holdOf(line({ state: 'plan', priority: 'priority:hotfix' }), board, wip)).toStrictEqual({
      kind: 'free',
    });
    expect(holdOf(line({ state: 'plan', pull: 5 }), board, wip)).toStrictEqual({ kind: 'free' });
    expect(holdOf(line({ state: 'plan-review' }), board, wip)).toStrictEqual({ kind: 'free' });
    expect(holdOf(line({ state: 'red' }), board, wip)).toMatchObject({
      kind: 'held-invalid',
      guard: 'wip-code',
    });
  });

  it('[ADCA-32] holdOf does not count waiting, epic, tracking and polish issues', () => {
    const labels = ['wait:owner', 'epic', 'kind:tracking', 'kind:process-polish'];
    const board = {
      issues: labels.map((label, index) => ({
        number: index + 1,
        title: '',
        labels: ['stage:plan-review', label],
        createdAt: OLD_ISO,
        body: '',
        blockedBy: 0,
        blocking: 0,
      })),
      pulls: [],
      claimRefs: new Set<string>(),
      now: SAMPLE_TIME,
    };
    const wip = {
      'wip-plan': limitOf('- `wip-plan`: 1. x', 'wip-plan'),
      'wip-code': limitOf('- `wip-code`: 1. x', 'wip-code'),
    };
    expect(holdOf(line({ state: 'plan' }), board, wip)).toStrictEqual({ kind: 'free' });
  });

  it('[ADCA-33] orderLines puts own claims first, then the --first issues in flag order, then the rest; missingFirst names the others', () => {
    const picks = [
      line({ number: 1 }),
      line({ number: 2 }),
      line({ number: 3 }),
      line({ number: 4, hint: OWN_HINT }),
    ];
    expect(orderLines(picks, [3, 2, 99]).map((pick) => pick.number)).toStrictEqual([4, 3, 2, 1]);
    expect(missingFirst(picks, [3, 99])).toStrictEqual([99]);
  });

  it('[ADCA-34] isFree needs a worker with no run, a ready or cleared session, no harness or an idle or done one, a due pick time and room in the caps', () => {
    const state = sampleState();
    const agent = {
      name: SAMPLE_SLOT,
      address: 't1',
      kind: 'claude',
      status: 'idle' as const,
      turn: 0,
    };
    const input = { now: SAMPLE_TIME, once: false, shell: true };
    expect(isFree(sampleSlot(), agent, state, input)).toBe(true);
    expect(isFree(sampleSlot(), { ...agent, status: 'done' }, state, input)).toBe(true);
    expect(isFree(sampleSlot(), { ...agent, status: 'blocked' }, state, input)).toBe(false);
    expect(isFree(sampleSlot(), undefined, state, input)).toBe(true);
    expect(isFree(sampleSlot(), undefined, state, { ...input, shell: false })).toBe(false);
    expect(isFree(sampleSlot(), { ...agent, status: 'working' }, state, input)).toBe(false);
    expect(
      isFree(
        sampleSlot({ session: { ...sampleSlot().session, state: 'not-started' } }),
        undefined,
        state,
        input,
      ),
    ).toBe(false);
    expect(isFree(sampleSlot({ nextPickAt: isoOf(SAMPLE_TIME + 1000) }), agent, state, input)).toBe(
      false,
    );
    expect(isFree(sampleSlot({ nextPickAt: isoOf(SAMPLE_TIME - 1000) }), agent, state, input)).toBe(
      true,
    );
    expect(
      isFree(
        sampleSlot({ session: { ...sampleSlot().session, state: 'cleared' } }),
        agent,
        state,
        input,
      ),
    ).toBe(true);
    expect(isFree(sampleSlot({ phase: 'claimed' }), agent, state, input)).toBe(false);
    expect(isFree(sampleSlot({ runsDone: 1 }), agent, state, { ...input, once: true })).toBe(false);
    expect(isFree(sampleSlot({ role: 'sweep' }), agent, state, input)).toBe(false);
  });

  it('[ADCA-35] cheapSkip names a line reserved in this tick or held as a run by another slot', () => {
    const other = sampleSlot({ slot: 'mbp-worker-2', run: sampleRun({ issue: 7 }) });
    const state = sampleState({ slots: [sampleSlot(), other] });
    expect(cheapSkip(line(), sampleSlot(), state, new Set([7]), WINDOW)).toStrictEqual({
      code: 'live-claim',
      why: 'checked by another slot in this tick',
    });
    expect(cheapSkip(line(), sampleSlot(), state, new Set(), WINDOW)).toStrictEqual({
      code: 'live-claim',
      why: 'held as a run by mbp-worker-2',
    });
    expect(cheapSkip(line({ number: 8 }), sampleSlot(), state, new Set(), WINDOW)).toBeUndefined();
  });

  it('[ADCA-36] readSnapshot reads the issue, comments, pull, pull comments, dependencies and refs in order; a failure names the read and drops the rest', async () => {
    const r = candidateRig();
    const ok = await readSnapshot(r.ports, { issue: 7, pull: undefined })({});
    expect(ok.kind === 'ok' && ok.value.kind).toBe('ok');
    expect(methods(r)).toStrictEqual(['issue', 'comments', 'dependencies', 'claimRefs']);
    const failing = candidateRig();
    failing.tracker.failNext('dependencies', 'permission-denied');
    const bad = await readSnapshot(failing.ports, { issue: 7, pull: undefined })({});
    expect(bad.kind === 'ok' && bad.value).toMatchObject({ kind: 'failed', read: 'dependencies' });
  });

  it('[ADCA-94] the snapshot board marks the pull as of this repository only when its head repository is this repository (valid, invalid)', () => {
    const same = snapshotBoard(sampleSnapshot({ pull: samplePull(9) }), 0, {
      now: SAMPLE_TIME,
      repository: SAMPLE_REPOSITORY.toUpperCase(),
    });
    expect(same.pulls.map((pull) => pull.sameRepository)).toStrictEqual([true]);
    const fork = snapshotBoard(
      sampleSnapshot({ pull: samplePull(9, { headRepository: 'evil/fork' }) }),
      0,
      { now: SAMPLE_TIME, repository: SAMPLE_REPOSITORY },
    );
    expect(fork.pulls.map((pull) => pull.sameRepository)).toStrictEqual([false]);
    const none = snapshotBoard(sampleSnapshot({ pull: samplePull(9, { headRepository: '' }) }), 0, {
      now: SAMPLE_TIME,
      repository: SAMPLE_REPOSITORY,
    });
    expect(none.pulls.map((pull) => pull.sameRepository)).toStrictEqual([false]);
  });

  it('[ADCA-37] the snapshot view holds the labels, body, comments and reviews; the board holds the blockers and refs; details sort the comments', async () => {
    const snapshot = sampleSnapshot({
      issueComments: [
        comment(2, '2026-12-18T09:00:00Z', 'later'),
        comment(1, '2026-12-18T08:00:00Z', 'early'),
      ],
      blockers: [{ number: 9, open: true, labels: [] }],
      claimRefs: ['refs/heads/claim/red-3562'],
    });
    expect(eligibilityView(snapshot).issueComments).toHaveLength(2);
    const board = snapshotBoard(snapshot, 2, { now: SAMPLE_TIME, repository: SAMPLE_REPOSITORY });
    expect(board.issues[0]).toMatchObject({ blockedBy: 1, blocking: 2 });
    expect(board.claimRefs.has('claim/red-3562')).toBe(true);
    const found = await snapshotDetails(snapshot).comments(3562, undefined)({});
    expect(found.kind === 'ok' && found.value.map((each) => each.body)).toStrictEqual([
      'early',
      'later',
    ]);
    const checks = await snapshotDetails(snapshot).checksDone('x')({});
    expect(checks).toStrictEqual({ kind: 'ok', value: false });
  });

  it('[ADCA-37B] the checks of a PR are done when no check still runs: a check that ended holds its conclusion, such as success or failure, a check that runs holds a word such as in_progress, and an empty list is pending, because a new head has no check yet (valid, invalid, exceptional)', async () => {
    const head = 'd'.repeat(40);
    const withChecks = (statuses: readonly string[]) =>
      snapshotDetails(
        sampleSnapshot({
          pull: {
            number: 70,
            title: 'p',
            url: 'u',
            body: '',
            draft: false,
            state: 'open',
            mergeable: 'MERGEABLE',
            mergeState: 'blocked',
            branch: 'issue-7',
            headSha: head,
            headRepository: 'octo/repo',
            trusted: true,
            checks: statuses.map((status) => ({ name: status, status, link: '', runId: null })),
            reviews: [],
            reviewComments: [],
          },
        }),
      );
    const ended = withChecks(['success', 'failure', 'SKIPPED', 'neutral']);
    expect(await ended.checksDone(head)({})).toStrictEqual({ kind: 'ok', value: true });
    expect(await withChecks([]).checksDone(head)({})).toStrictEqual({ kind: 'ok', value: false });
    expect(await withChecks(['success', 'in_progress']).checksDone(head)({})).toStrictEqual({
      kind: 'ok',
      value: false,
    });
    expect(await withChecks(['a word that no host gives']).checksDone(head)({})).toStrictEqual({
      kind: 'ok',
      value: false,
    });
    expect(await ended.checksDone('e'.repeat(40))({})).toStrictEqual({ kind: 'ok', value: false });
  });

  it('[ADCA-38] checkLine skips a stage that moved, a polish issue, and an item that waits for the owner, before any other read', async () => {
    const r = candidateRig();
    const base: CheckInput = {
      line: line(),
      snapshot: sampleSnapshot({ issue: { ...redIssue(7), labels: ['stage:green'] } }),
      worker: { agentId: SAMPLE_AGENT, model: SAMPLE_MODEL, vendor: 'claude' },
      slotRunID: undefined,
      policy: sampleVendorPolicy(),
      deferral: undefined,
      blocking: 0,
      now: SAMPLE_TIME,
      leaseMs: 1_800_000,
      repository: SAMPLE_REPOSITORY,
    };
    const moved = await checkLine(r.ports, base)({});
    expect(moved).toStrictEqual({
      kind: 'ok',
      value: { kind: 'skip', code: 'stage-moved', why: 'stage moved' },
    });
    const polish = await checkLine(r.ports, {
      ...base,
      snapshot: sampleSnapshot({ issue: redIssue(7, ['stage:red', 'kind:process-polish']) }),
    })({});
    expect(polish.kind === 'ok' && polish.value).toStrictEqual({
      kind: 'skip',
      code: 'process-polish',
      why: 'process-polish issue',
    });
    const closed = await checkLine(r.ports, {
      ...base,
      snapshot: sampleSnapshot({ issue: { ...redIssue(7), state: 'closed' } }),
    })({});
    expect(closed.kind === 'ok' && closed.value).toMatchObject({
      kind: 'skip',
      code: 'stage-moved',
      why: 'stage moved',
    });
  });
});

it('rechecks P3 blocking at claim time even when the board reports a dependent', async () => {
  const parked = redIssue(7, ['stage:red', 'priority:P3']);
  const input: CheckInput = {
    line: line({ priority: 'priority:P3' }),
    snapshot: sampleSnapshot({ issue: parked }),
    worker: { agentId: SAMPLE_AGENT, model: SAMPLE_MODEL, vendor: 'claude' },
    slotRunID: undefined,
    policy: sampleVendorPolicy(),
    deferral: undefined,
    blocking: 1,
    now: SAMPLE_TIME,
    leaseMs: 1_800_000,
    repository: SAMPLE_REPOSITORY,
  };
  const r = candidateRig({
    issues: [parked, redIssue(8)],
    blockers: { 8: [{ number: 7, labels: [], open: true }] },
  });
  const check = async () => {
    const result = await checkLine(r.ports, input)({});
    return result.kind === 'ok' ? result.value.kind : panic(result);
  };
  r.tracker.failNext('dependents', 'outage');
  expect(await check()).toBe('skip');
  expect(await check()).toBe('pass');
  await r.tracker.closeIssue(8, 'completed')({});
  expect(await check()).toBe('skip');
});
