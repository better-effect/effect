import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const REFUSAL = 'gate preflight: the program pnpm is not found';

function refusing(seen: string[]): (state: string) => Op<string | undefined> {
  return (state) =>
    op('refuse')(async () => {
      seen.push(state);
      return Promise.resolve(REFUSAL);
    });
}

async function tick(r: CandidateRig, startRefusal?: (state: string) => Op<string | undefined>) {
  const ports = startRefusal === undefined ? r.ports : { ...r.ports, startRefusal };
  const result = await claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok') return panic(new Error(`no answer: ${result.kind}`));
  const tickOf: ClaimTick = result.value;
  return tickOf;
}

describe('claims and the start check of the gates: unit tests generated from this BDD description: Given a free slot and a line in the state red, green or plan, When a gate command cannot start in the main clone, Then no claim is made, one event names the reason and the answer is fatal with the class runner-fault, so that the runner drains (CGS-01, CGS-02); When the line is in another state or no check is given or the check finds nothing, Then the line is claimed as before (CGS-03 to CGS-05)', () => {
  it('[CGS-01] a red line is not claimed when a gate command cannot start: the answer is fatal, no ref is made and one event names the reason (invalid)', async () => {
    const seen: string[] = [];
    const r = candidateRig({ issues: [redIssue(7)] });
    const result = await tick(r, refusing(seen));
    expect(result.claimed).toStrictEqual([]);
    expect(result.fatal).toBe('runner-fault');
    expect(seen).toStrictEqual(['red']);
    expect(r.tracker.calls.map((call) => call.method)).not.toContain('createRef');
    expect(r.log.events.filter((event) => event.event === 'gate-start-refused')).toHaveLength(1);
    expect(
      r.log.events.find((event) => event.event === 'gate-start-refused')?.detail,
    ).toMatchObject({
      issue: 7,
      state: 'red',
      why: REFUSAL,
    });
  });

  it('[CGS-02] a plan line is refused the same way, and a second tick names the event once only (invalid, exceptional)', async () => {
    const r = candidateRig({ issues: [redIssue(7, ['stage:plan'])] });
    const first = await tick(r, refusing([]));
    const second = await tick(r, refusing([]));
    expect(first.fatal).toBe('runner-fault');
    expect(second.fatal).toBe('runner-fault');
    expect(r.log.events.filter((event) => event.event === 'gate-start-refused')).toHaveLength(1);
  });

  it('[CGS-03] a line in a state that runs no gate never asks the check and makes no runner fault (valid)', async () => {
    const seen: string[] = [];
    const r = candidateRig({ issues: [redIssue(7, ['stage:plan-review'])] });
    const result = await tick(r, refusing(seen));
    expect(result.fatal).toBeUndefined();
    expect(seen).toStrictEqual([]);
  });

  it('[CGS-04] a check that finds nothing lets the red line be claimed (valid)', async () => {
    const r = candidateRig({ issues: [redIssue(7)] });
    const ok = (): Op<string | undefined> => op('ok')(async () => Promise.resolve(undefined));
    const result = await tick(r, ok);
    expect(result.claimed).toHaveLength(1);
    expect(result.fatal).toBeUndefined();
  });

  it('[CGS-05] with no check given the red line is claimed as before (valid)', async () => {
    const result = await tick(candidateRig({ issues: [redIssue(7)] }));
    expect(result.claimed).toHaveLength(1);
  });
});
