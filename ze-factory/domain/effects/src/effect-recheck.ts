import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { currentRun, ownershipGate } from './effect-own.ts';
import type { Gate } from './effect-own.ts';
import type { WriteJob } from './effect-types.ts';
import { needsFreshOwner, ownerProven } from './owner-proof.ts';

export const GATE_AGE_MS = 10_000;

function justGated(job: WriteJob): boolean {
  const at = job.backed?.verifiedAt;
  if (at === undefined || job.d.standing?.() === 'lost') return false;
  const age = job.d.clock.now() - at;
  return age >= 0 && age <= GATE_AGE_MS;
}

export function ownerNow(job: WriteJob, first: boolean): Op<Gate> {
  return op('owner-before-write')(async (ctx) => {
    const { d, backed } = job;
    const run = currentRun(d, job.i);
    const proven = !needsFreshOwner(job.effect.kind) && ownerProven(d, run, backed?.proof);
    if (proven || (first && justGated(job))) return { kind: 'verified' };
    return ctx.use(ownershipGate(d, run, backed));
  });
}
