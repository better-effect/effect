import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { ITEM_COOLDOWN_MS, isoOf } from '@better-effect/zf-model';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import { candidateRig } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

async function tick(r: CandidateRig): Promise<void> {
  const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok')
    return panic(new Error(`claimForFreeSlots did not return: ${result.kind}`));
}

describe('claim tick clamp: unit tests generated from this BDD description: Given a state with a cooldown that lies far in the future or one that has ended, When the claim tick runs, Then it writes the clamped list once, and it writes nothing when the list does not change', () => {
  it('[ADCA-76] the claim tick writes the clamped list once and not when nothing changed (valid)', async () => {
    const now = candidateRig().clock.now();
    const far = { issue: 99, until: isoOf(now + 100 * ITEM_COOLDOWN_MS), why: 'x', failures: 0 };
    const gone = { issue: 98, until: isoOf(now - 1_000), why: 'x', failures: 0 };
    const r = candidateRig({
      state: sampleState({ slots: [sampleSlot()], cooldowns: [far, gone] }),
    });
    await tick(r);
    expect(r.cell.get().cooldowns).toStrictEqual([
      { ...far, until: isoOf(now + ITEM_COOLDOWN_MS) },
    ]);
    const written = r.cell.get().cooldowns;
    await tick(r);
    expect(r.cell.get().cooldowns).toBe(written);
  });

  it('[ADCA-97] the clamp keeps an until that lies inside the cooldown of the limits file, which may be longer than the default (valid)', async () => {
    const until = isoOf(candidateRig().clock.now() + 45 * 60_000);
    const r = candidateRig({
      state: sampleState({
        cooldowns: [{ issue: 7, until, why: 'failed', failures: 1 }],
        slots: [sampleSlot()],
      }),
      limitsText: '- `item-cooldown`: 60 minutes.\n',
    });
    await tick(r);
    expect(r.cell.get().cooldowns.map((each) => each.until)).toStrictEqual([until]);
  });
});
