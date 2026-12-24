import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { claimForFreeSlots } from '../src/candidates.ts';
import { STALE_FINDING_MS } from '../src/candidate-gate-start.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const WAIT = 301_000;
const REFUSAL = 'gate preflight: the program pnpm is not found';

function refusing(): (state: string) => Op<string | undefined> {
  return () => op('refuse')(async () => Promise.resolve(REFUSAL));
}

function clean(): (state: string) => Op<string | undefined> {
  return () => op('clean')(async () => Promise.resolve(undefined));
}

async function tick(
  r: CandidateRig,
  startRefusal: (state: string) => Op<string | undefined>,
): Promise<ClaimTick> {
  const ports = { ...r.ports, startRefusal };
  const result = await claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok') return panic(new Error(`no answer: ${result.kind}`));
  return result.value;
}

describe('stale start finding: unit tests generated from this BDD description: Given a refusal of the gate check that was seen long ago, When the next refusal comes after a long quiet time, Then it starts a new episode and is not fatal, and When refusals follow each other within the quiet time, Then the second one stays fatal', () => {
  it('[ADGT-01] a refusal two days after the first is a new episode and is not fatal (valid)', async () => {
    const r = candidateRig({ issues: [redIssue(7)] });
    await tick(r, refusing());
    await r.clock.advance(2 * 86_400_000);
    const later = await tick(r, refusing());
    expect(later.fatal).toBeUndefined();
    expect(r.ports.startFinding.at()).toBe(r.clock.now());
  });

  it('[ADGT-02] the second refusal of the new episode, five minutes after it, is fatal (valid)', async () => {
    const r = candidateRig({ issues: [redIssue(7)] });
    await tick(r, refusing());
    await r.clock.advance(2 * 86_400_000);
    await tick(r, refusing());
    await r.clock.advance(WAIT);
    const third = await tick(r, refusing());
    expect(third.fatal).toBe('runner-fault');
  });

  it('[ADGT-03] a refusal just inside the quiet time stays in the old episode and is fatal (invalid)', async () => {
    const r = candidateRig({ issues: [redIssue(7)] });
    await tick(r, refusing());
    await r.clock.advance(STALE_FINDING_MS - 1_000);
    const next = await tick(r, refusing());
    expect(next.fatal).toBe('runner-fault');
  });

  it('[ADGT-04] a refusal just after the quiet time is a new episode (exceptional)', async () => {
    const r = candidateRig({ issues: [redIssue(7)] });
    await tick(r, refusing());
    await r.clock.advance(STALE_FINDING_MS + 1_000);
    const next = await tick(r, refusing());
    expect(next.fatal).toBeUndefined();
  });

  it('[ADGT-05] a passing check forgets the first finding and the time of the last refusal (exceptional)', async () => {
    const r = candidateRig({ issues: [redIssue(7)] });
    await tick(r, refusing());
    expect(r.memory.startLast.at).toBe(r.clock.now());
    await r.clock.advance(WAIT);
    await tick(r, clean());
    expect(r.memory.startLast.at).toBeUndefined();
    expect(r.ports.startFinding.at()).toBeUndefined();
  });
});
