import { describe, expect, it } from '@rstest/core';
import { err, op, run } from '@better-effect/kernel';
import { PickError } from '@better-effect/tools-pick';
import type { Agent } from '@better-effect/zf-session-host-contract';
import { PROBE_WIDTH, claimForFreeSlots } from '../src/candidates.ts';
import type { BoardSource, CandidatePorts } from '../src/candidates.ts';
import { recoverAll } from '../src/recover.ts';
import {
  candidateRig,
  claimBody,
  comment,
  redIssue,
  twoSlots,
} from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import { EXPIRED_LEASE, OTHER_RUN } from '../src/testkit/claim-rig.ts';
import { opMeter } from '@better-effect/zf-model';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { recoverWorld, slotName, slotWith } from './support/recover-world.ts';

const FIRST = Object.freeze({ boardAgeMs: 900_000 });

function asked(r: CandidateRig): { readonly ports: CandidatePorts; readonly asks: unknown[] } {
  const asks: unknown[] = [];
  const source: BoardSource = {
    board: (now, ask) => {
      asks.push(ask);
      return r.ports.source.board(now, ask);
    },
  };
  return { ports: { ...r.ports, source }, asks };
}

describe('first claim walk of a resume: unit tests generated from this BDD description: Given a runner that has just restarted, When its first claim walk runs, Then it asks for a board of the last minutes, claims before the repair of issues with no stage label (CLF-20), a later walk asks for the normal board and repairs (CLF-21), a board that cannot be read claims nothing (CLF-22), the free slots are probed at the same time up to the width (CLF-23), a recovery that is given the slots with a run leaves a free slot alone (CLF-24), an item that a recovered run of this runner holds is never claimed or taken over (CLF-25), and an item that moved on after an old board was read is not claimed (CLF-26)', () => {
  it('[CLF-20] the first walk takes an old board and claims with no read of an unstaged issue (valid)', async () => {
    const r = candidateRig({ numbers: [7, 8], issues: [redIssue(7), redIssue(8, [])] });
    const { ports, asks } = asked(r);
    const done = await run(
      claimForFreeSlots(ports, { now: r.clock.now(), exclude: [], first: FIRST }),
    );
    expect(done.kind === 'ok' ? done.value.claimed.map((each) => each.issue) : []).toStrictEqual([
      7,
    ]);
    expect(asks).toStrictEqual([{ maxAgeMs: FIRST.boardAgeMs }]);
    expect(ports.memory.issueStageChecks.size).toBe(0);
  });

  it('[CLF-21] a later walk asks for the normal board and checks the unstaged issue (valid)', async () => {
    const r = candidateRig({ numbers: [7, 8], issues: [redIssue(7), redIssue(8, [])] });
    const { ports, asks } = asked(r);
    await run(claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] }));
    expect(asks).toStrictEqual([undefined]);
    expect([...ports.memory.issueStageChecks.keys()]).toStrictEqual([8]);
  });

  it('[CLF-22] a first walk whose board cannot be read claims nothing and names the failure (exceptional)', async () => {
    const r = candidateRig({ numbers: [7] });
    const source: BoardSource = {
      board: () => async () => Promise.resolve(err(new PickError({ message: 'no board' }))),
    };
    const done = await run(
      claimForFreeSlots({ ...r.ports, source }, { now: r.clock.now(), exclude: [], first: FIRST }),
    );
    expect(done.kind === 'ok' ? done.value : undefined).toMatchObject({
      claimed: [],
      boardFailure: 'pick',
    });
  });

  it('[CLF-23] two free slots are probed at the same time (valid)', async () => {
    const r = candidateRig({ numbers: [], state: twoSlots() });
    let inflight = 0;
    let peak = 0;
    const agent = (name: string) =>
      op<{ errors: never }>('slow-agent')(async (ctx): Promise<Agent | undefined> => {
        inflight += 1;
        peak = Math.max(peak, inflight);
        await ctx.sleep(1);
        inflight -= 1;
        const found = await r.core.agent(name)({});
        return found.kind === 'ok' ? found.value : undefined;
      });
    await run(
      claimForFreeSlots(
        { ...r.ports, core: { ...r.core, agent } },
        { now: r.clock.now(), exclude: [] },
      ),
    );
    expect(peak).toBe(2);
    expect(PROBE_WIDTH).toBeGreaterThan(1);
  });

  it('[CLF-24] the recovery reads only the named slots (invalid)', async () => {
    const world = recoverWorld({ slots: [slotWith(1, 'claimed'), slotWith(2, 'claimed')] });
    const done = await run(
      recoverAll(world.ports, {
        now: world.r.clock.now(),
        held: new Set([slotName(1), slotName(2)]),
        only: new Set([slotName(1)]),
      }),
    );
    expect(done.kind === 'ok' ? done.value.map((action) => action.slot) : []).toStrictEqual([
      slotName(1),
    ]);
  });

  it('[CLF-25] a free slot never takes an item that a recovered run of another slot holds, also when the claim marker has expired; with no such run it is taken over (valid, invalid)', async () => {
    const claimOf = (holds: boolean) => {
      const busy = sampleSlot({ phase: 'running', run: sampleRun({ issue: 7 }) });
      const free = sampleSlot({ slot: 'mbp-worker-2', agentId: 'octo/mbp/mbp-worker-2' });
      return candidateRig({
        state: sampleState({ slots: holds ? [busy, free] : [free] }),
        comments: {
          7: [
            comment(
              500,
              '2026-12-18T08:30:00Z',
              claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: EXPIRED_LEASE }),
            ),
          ],
        },
        refs: ['claim/red-7'],
      });
    };
    const walk = async (r: CandidateRig) => {
      const done = await run(
        claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [], first: FIRST }),
      );
      return done.kind === 'ok' ? done.value.claimed.map((each) => each.issue) : undefined;
    };
    const held = claimOf(true);
    expect(await walk(held)).toStrictEqual([]);
    expect(held.tracker.refs()).toContain('claim/red-7');
    expect(held.tracker.commentsOf(7)).toHaveLength(1);
    expect(await walk(claimOf(false))).toStrictEqual([7]);
  });

  it('[CLF-26] an old board still names an item whose stage moved on: the claim check reads the issue again and claims nothing (exceptional)', async () => {
    const r = candidateRig({ numbers: [7] });
    const old = await run(r.ports.source.board(r.clock.now()));
    const moved = candidateRig({ numbers: [7], issues: [redIssue(7, ['stage:red-review'])] });
    const source: BoardSource = {
      board: () => async () => Promise.resolve(old),
    };
    const done = await run(
      claimForFreeSlots(
        { ...moved.ports, source },
        { now: moved.clock.now(), exclude: [], first: FIRST },
      ),
    );
    expect(done.kind === 'ok' ? done.value.claimed : undefined).toStrictEqual([]);
    expect(moved.tracker.refs()).toStrictEqual([]);
    expect(moved.tracker.calls.some((call) => call.method === 'issue')).toBe(true);
  });

  it('[CLF-27] a walk with a meter has a time for each step and tells the end of each one, and the claim is the same (valid)', async () => {
    const r = candidateRig({ numbers: [7], issues: [redIssue(7)] });
    const meter = opMeter(() => r.clock.now());
    const told: string[] = [];
    const done = await run(
      claimForFreeSlots(r.ports, {
        now: r.clock.now(),
        exclude: [],
        meter,
        onStep: (step) => told.push(step),
      }),
    );
    expect(done.kind === 'ok' ? done.value.claimed.map((each) => each.issue) : []).toStrictEqual([
      7,
    ]);
    const steps = [
      'claim:notes',
      'claim:slots',
      'claim:board',
      'claim:stages',
      'claim:serve',
      'claim:rebuild',
    ];
    expect(told).toStrictEqual(steps);
    expect(meter.spans().map(([name]) => name)).toStrictEqual(steps);
  });

  it('[CLF-28] a board that fails ends the timed walk after its step (exceptional)', async () => {
    const r = candidateRig({ numbers: [7] });
    const source: BoardSource = {
      board: () => async () => Promise.resolve(err(new PickError({ message: 'no board' }))),
    };
    const meter = opMeter(() => r.clock.now());
    await run(
      claimForFreeSlots({ ...r.ports, source }, { now: r.clock.now(), exclude: [], meter }),
    );
    expect(meter.spans().at(-1)?.[0]).toBe('claim:board');
  });
});
