import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import { beatLease } from './job-beat.ts';
import { holdsLease } from './job-kit.ts';
import type { JobMemory, JobPorts, UnblockMemory, UnblockPolicy } from './job-kit.ts';
import type { LeaseSelf } from './job-lease.ts';
import { logUnblock, unblockPass } from './unblock-pass.ts';

export const UNBLOCK_RETRY_MS = 300_000;

type UnblockTickPorts = Pick<JobPorts, 'clock' | 'log' | 'state'> & {
  readonly unblock?: UnblockPolicy;
};

interface Due {
  readonly at: number;
  readonly perPass: number;
}

function dueOf(ports: UnblockTickPorts, memory: UnblockMemory): Due | undefined {
  const at = ports.unblock?.stalledAt();
  if (ports.unblock === undefined || at === undefined || at === memory.doneAt) return undefined;
  return ports.clock.now() < memory.retryAt ? undefined : { at, perPass: ports.unblock.perPass };
}

export function noteNoLease(ports: UnblockTickPorts, memory: UnblockMemory): void {
  const due = dueOf(ports, memory);
  if (due === undefined || due.at === memory.saidAt) return;
  const now = ports.clock.now();
  if (ports.state.get().slots.some((slot) => slot.role === 'triage' && holdsLease(slot, now))) {
    return;
  }
  memory.saidAt = due.at;
  logUnblock(ports.log, { roots: 0, taken: 0, left: [], why: 'no-lease' });
}

export function unblockStage(
  ports: JobPorts,
  input: { readonly self: LeaseSelf; readonly memory: JobMemory },
): Op<void, StateError> {
  return op<{ errors: StateError }>('job-unblock-stage')(async (ctx) => {
    if (input.self.job !== 'triage') return;
    const memory = input.memory.unblock;
    const due = dueOf(ports, memory);
    if (due === undefined) return;
    const now = ports.clock.now();
    const lease = { self: input.self, memory: input.memory.lease, now, force: true };
    const held = await ctx.use(beatLease(ports, lease));
    memory.retryAt = now + UNBLOCK_RETRY_MS;
    if (held.kind !== 'held') return;
    const { tracker, log, intake } = ports;
    const pass = unblockPass({ tracker, log, board: intake.board }, { now, perPass: due.perPass });
    if ((await ctx.use(pass)) === 'unread') return;
    memory.doneAt = due.at;
    memory.retryAt = now;
  });
}
