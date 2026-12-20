import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { showsDialog } from '@better-effect/zf-sessions/internal/dialogs.ts';
import { ESC_WAIT_MS } from './stop-policy.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import { releaseLease } from '@better-effect/zf-jobs/internal/job-beat.ts';
import { leaseMemory, leaseSelfOf } from '@better-effect/zf-jobs/internal/job-lease.ts';
import { abandonPass } from '@better-effect/zf-jobs/internal/job-pass.ts';
import type { JobName, SlotRecord } from '@better-effect/zf-model/internal/model.ts';
import type { StopPorts } from './stop-ports.ts';
import { patchSlot } from '@better-effect/zf-state/internal/state-cell.ts';

const ESC_TRIES = 2;

export interface LeaseLeft {
  readonly job: JobName;
  readonly leaseUntil: string;
}

export function leaseLeftLine(left: LeaseLeft): string {
  return `contribute: the lease of ${left.job} stays until ${left.leaseUntil}. A standby then takes it over.`;
}

function needsPerson(ports: StopPorts, slot: SlotRecord, why: string): Op<void> {
  return op('stop-esc-withheld')(async (ctx) => {
    ports.log.event({ slot: slot.slot, event: 'esc-withheld', detail: { why } });
    await ctx.use(
      settle(
        patchSlot(ports.state, slot.slot, (held) => ({
          ...held,
          session: { ...held.session, state: 'needs-person' },
        })),
      ),
    );
  });
}

function mayPress(ports: StopPorts, slot: SlotRecord): Op<boolean> {
  return op('stop-may-press-escape')(async (ctx) => {
    const found = await ctx.use(settle(ports.core.agent(slot.slot)));
    if (found.kind !== 'ok' || found.value === undefined) return false;
    const read = await ctx.use(settle(ports.core.read(slot.slot)));
    const dialog = read.kind === 'ok' && showsDialog(read.value);
    if (found.value.status === 'blocked' || dialog) {
      await ctx.use(needsPerson(ports, slot, dialog ? 'dialog' : 'blocked'));
      return false;
    }
    return found.value.status === 'working' && read.kind === 'ok';
  });
}

export function pressEscape(ports: StopPorts, slot: SlotRecord): Op<void> {
  return op('stop-press-escape')(async (ctx) => {
    for (let attempt = 0; attempt < ESC_TRIES; attempt += 1) {
      if (!(await ctx.use(mayPress(ports, slot)))) return;
      const sent = await ctx.use(settle(ports.core.keys(slot.slot, ['esc'])));
      if (sent.kind !== 'ok') return;
      await ports.clock.sleep(ESC_WAIT_MS, { signal: ctx.signal });
    }
  });
}

export function jobSlotsOf(slots: readonly SlotRecord[]): readonly SlotRecord[] {
  return slots.filter((slot) => slot.role !== 'worker');
}

function endPass(ports: StopPorts, slot: SlotRecord): Op<void, StateError> {
  return op<{ errors: StateError }>('stop-end-job-pass')(async (ctx) => {
    if (slot.phase === 'free') return;
    await ctx.use(pressEscape(ports, slot));
    await ctx.use(
      abandonPass(ports.state, ports.log, {
        slot: slot.slot,
        now: ports.clock.now(),
        cause: 'stopped',
      }),
    );
  });
}

function releaseOne(
  ports: StopPorts,
  input: { readonly slot: SlotRecord; readonly escPasses: boolean },
): Op<LeaseLeft | undefined, StateError> {
  return op<{ errors: StateError }>('stop-release-job-lease')(async (ctx) => {
    const { slot } = input;
    const self = leaseSelfOf(slot);
    if (self === undefined) return undefined;
    if (input.escPasses) await ctx.use(endPass(ports, slot));
    const rec = ports.state.get().slots.find((each) => each.slot === slot.slot)?.run;
    if (rec?.state !== 'job') return undefined;
    const done = await ctx.use(
      releaseLease(ports, { self, memory: leaseMemory(), now: ports.clock.now() }),
    );
    if (done !== 'failed') return undefined;
    ports.log.event({
      slot: slot.slot,
      event: 'lease-left-live',
      detail: { job: self.job, leaseUntil: rec.leaseUntil },
    });
    return { job: self.job, leaseUntil: rec.leaseUntil };
  });
}

export function releaseJobLeases(
  ports: StopPorts,
  input: { readonly escPasses: boolean },
): Op<readonly LeaseLeft[], StateError> {
  return op<{ errors: StateError }>('stop-release-job-leases')(async (ctx) => {
    const left: LeaseLeft[] = [];
    for (const slot of jobSlotsOf(ports.state.get().slots)) {
      const one = await ctx.use(releaseOne(ports, { slot, escPasses: input.escPasses }));
      if (one !== undefined) left.push(one);
    }
    return left;
  });
}
