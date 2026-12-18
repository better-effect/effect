import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ESC_WAIT_MS } from './stop-policy.ts';
import type { StateError } from './errors.ts';
import { releaseLease } from './job-beat.ts';
import { leaseMemory, leaseSelfOf } from './job-lease.ts';
import { abandonPass } from './job-pass.ts';
import type { JobName, SlotRecord } from './model.ts';
import type { StopPorts } from './stop-ports.ts';

const ESC_TRIES = 2;

export interface LeaseLeft {
  readonly job: JobName;
  readonly leaseUntil: string;
}

export function leaseLeftLine(left: LeaseLeft): string {
  return `contribute: the lease of ${left.job} stays until ${left.leaseUntil}. A standby then takes it over.`;
}

export function pressEscape(ports: StopPorts, slot: SlotRecord): Op<void> {
  return op('stop-press-escape')(async (ctx) => {
    for (let attempt = 0; attempt < ESC_TRIES; attempt += 1) {
      const found = await ctx.use(settle(ports.herdr.agent(slot.slot)));
      if (found.kind !== 'ok' || found.value?.status !== 'working') return;
      const sent = await ctx.use(settle(ports.herdr.sendKeys(slot.slot, ['esc'])));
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
