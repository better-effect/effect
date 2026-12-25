import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import type { DirectorState } from '@better-effect/zf-model';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { claimsLive, liveUntilOf } from '../src/live-claims.ts';

const EARLY = '2026-12-24T09:30:00Z';
const LATE = '2026-12-24T09:40:00Z';

function stateOf(...leases: readonly string[]): DirectorState {
  return sampleState({
    slots: leases.map((leaseUntil, index) =>
      sampleSlot({ slot: `w-${String(index)}`, phase: 'running', run: sampleRun({ leaseUntil }) }),
    ),
  });
}

async function liveAt(at: string, state: DirectorState | undefined): Promise<unknown> {
  const read = (): ReturnType<Parameters<typeof claimsLive>[0]['state']['read']> =>
    op('fake-read')(async () => Promise.resolve(state));
  const result = await run(claimsLive({ state: { read }, now: () => Date.parse(at) })());
  return result.kind === 'ok' ? result.value : result.kind;
}

describe('live claims: unit tests generated from this BDD description: Given the state file of an earlier runner, When the supervisor asks whether a claim is live, Then the newest lease of the worker runs counts, and a released run, a run with no claim, a job slot, an old lease or a file that cannot be read counts as none', () => {
  it('[AD-LIV-01] the newest lease of all runs decides (valid)', async () => {
    const state = stateOf(LATE, EARLY);
    expect(liveUntilOf(state)).toBe(Date.parse(LATE));
    expect(await liveAt('2026-12-24T09:39:59Z', state)).toBe(true);
    expect(await liveAt(LATE, state)).toBe(false);
  });

  it('[AD-LIV-02] a released run, a run with no claim comment, a job slot, a free slot and a lease that is no time are not live (invalid)', () => {
    const run0 = sampleRun({ leaseUntil: LATE });
    const slots = [
      sampleSlot({ run: { ...run0, finish: { ...run0.finish, released: true } } }),
      sampleSlot({ run: { ...run0, claimCommentId: null } }),
      sampleSlot({ role: 'triage', run: run0 }),
      sampleSlot({ run: null }),
      sampleSlot({ run: { ...run0, leaseUntil: 'none' } }),
    ];
    expect(liveUntilOf(sampleState({ slots }))).toBeUndefined();
  });

  it('[AD-LIV-03] no state file and a state file that cannot be read give false (exceptional)', async () => {
    expect(await liveAt(EARLY, undefined)).toBe(false);
    const read = (): ReturnType<Parameters<typeof claimsLive>[0]['state']['read']> =>
      op<{ errors: StateError }>('broken-read')(async (ctx) =>
        Promise.resolve(
          ctx.fail(new StateError({ message: 'not a state', file: 'state.json', problems: [] })),
        ),
      );
    const result = await run(claimsLive({ state: { read }, now: () => 0 })());
    expect(result).toMatchObject({ kind: 'ok', value: false });
  });
});
