import { describe, expect, it } from '@rstest/core';
import { err, op, run } from '@better-effect/kernel';
import { PickError } from '@better-effect/tools-pick';
import type { Agent } from '@better-effect/zf-session-host-contract';
import { PROBE_WIDTH, claimForFreeSlots } from '../src/candidates.ts';
import type { BoardSource, CandidatePorts } from '../src/candidates.ts';
import { recoverAll } from '../src/recover.ts';
import { candidateRig, redIssue, twoSlots } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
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

describe('first claim walk of a resume: unit tests generated from this BDD description: Given a runner that has just restarted, When its first claim walk runs, Then it asks for a board of the last minutes, claims before the repair of issues with no stage label (CLF-20), a later walk asks for the normal board and repairs (CLF-21), a board that cannot be read claims nothing (CLF-22), the free slots are probed at the same time up to the width (CLF-23), and a recovery that is given the slots with a run leaves a free slot alone (CLF-24)', () => {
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
});
