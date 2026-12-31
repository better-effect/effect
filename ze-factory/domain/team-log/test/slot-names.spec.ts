import { describe, expect, it } from '@rstest/core';
import { SAMPLE_SWEEP_LOG, sampleAnswer } from '@better-effect/zf-testkit';
import { drive, sessionRig } from '@better-effect/zf-sessions/testkit';
import { ensureSlots } from '@better-effect/zf-sessions';
import { checkSlotNames } from '../src/sweep-log.ts';

const SONNET = 'claude-sonnet-5-5';
const FIRST = 'mbp-worker-1';

describe('slot names: unit tests generated from this BDD description: Given a session rig whose name check is the sweep-log check of the team-log package, When ensureSlots starts a plan, Then a slot name that another machine holds fails before any herdr-core call (ADSE-11)', () => {
  it('[ADSE-11] a slot name that another machine holds fails before any herdr-core call', async () => {
    const rig = sessionRig();
    const deps = {
      ...rig.deps,
      checkNames: (input: Parameters<typeof rig.deps.checkNames>[0]) =>
        checkSlotNames(
          { tracker: rig.tracker, book: rig.cell, clock: rig.clock, log: rig.log },
          input,
        ),
    };
    const at = new Date(Date.UTC(2026, 11, 17, 10)).toISOString();
    rig.tracker.addComment(SAMPLE_SWEEP_LOG, {
      id: 1,
      url: 'https://example.test/1',
      author: 'ann',
      createdAt: at,
      updatedAt: at,
      body: `CONTRIBUTE START 2026-12-17T10:00:00Z start=ann/box@20261217T100000Z login=ann machine=box prefix=mbp slots=${FIRST}:claude:${SONNET}`,
      trusted: true,
    });
    const answer = sampleAnswer({ lines: [{ harness: 'claude', model: SONNET, workers: 1 }] });
    const result = await drive(ensureSlots(deps, { answer, coreId: 'server-1' })({}), rig.clock);
    expect(result.kind === 'failure' ? result.error.name : 'none').toBe('CheckFailed');
    expect(rig.core.calls).toHaveLength(0);
  });
});
