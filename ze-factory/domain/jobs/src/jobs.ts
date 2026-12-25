import { allSettled } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { HEAL_EVERY_MS, POLISH_EVERY_MS, JOB_NAMES, runnerHeld } from '@better-effect/zf-model';
import { messageOf } from '@better-effect/zf-model';
import type { StateError, DirectorState, JobName, SlotRecord } from '@better-effect/zf-model';
import { beatLease, releaseLease } from './job-beat.ts';
import {
  DRAIN_PASS_MS,
  MAX_INTERVAL_MINUTES,
  MINUTE_MS,
  holdsLease,
  isJobSlot,
  recordOf,
} from './job-kit.ts';
import type { JobIntervals, JobMemory, JobPorts, JobTraceState, OwedTrace } from './job-kit.ts';
import {
  LEASE_BEAT_MS,
  STANDBY_CHECK_MS,
  beatReset,
  dropRun,
  leaseMemory,
  leaseSelfOf,
  slotMemory,
} from './job-lease.ts';
import type { LeaseSelf, LeaseState } from './job-lease.ts';
import { failPass } from './job-pass.ts';
import { runJob } from './job-run.ts';
import { takeLease } from './job-take.ts';
import { escPass, watchPass } from './job-watch.ts';
import { noteNoLease, unblockStage } from './unblock-tick.ts';
import { limitOf } from '@better-effect/zf-process-rules';

export { isJobSlot, nextPickAfter, passLimitMs, passStartOf } from './job-kit.ts';
export type { JobIntervals, JobMemory, JobPorts, PassCause, PassView } from './job-kit.ts';
export { abandonPass } from './job-pass.ts';
export { runJob } from './job-run.ts';

export const JOB_FALLBACK_MINUTES: Readonly<Record<JobName, number>> = Object.freeze({
  sweep: 5,
  watch: 15,
  heal: HEAL_EVERY_MS / MINUTE_MS,
  polish: POLISH_EVERY_MS / MINUTE_MS,
  triage: 10,
});

type Mode = 'normal' | 'pass-only';
interface TickInput {
  readonly slot: string;
  readonly memory: JobMemory;
  readonly retiring: boolean;
}
interface StageInput {
  readonly self: LeaseSelf;
  readonly memory: JobMemory;
  readonly mode: Mode;
}

export function jobMemory(): JobMemory {
  return {
    lease: leaseMemory(),
    running: new Set<string>(),
    traces: new Map<string, JobTraceState>(),
    owed: new Map<string, OwedTrace>(),
    blocked: new Map<string, number>(),
    unblock: { doneAt: undefined, saidAt: undefined, retryAt: 0 },
  };
}

export function jobIntervalOf(limitsText: string, job: JobName): number | undefined {
  const read = limitOf(limitsText, job);
  if (read.kind !== 'valid') return undefined;
  const minutes = read.value / MINUTE_MS;
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= MAX_INTERVAL_MINUTES
    ? minutes
    : undefined;
}

export function jobIntervals(limitsText: string): JobIntervals {
  const read = (job: JobName): number =>
    jobIntervalOf(limitsText, job) ?? JOB_FALLBACK_MINUTES[job];
  return {
    minutes: {
      sweep: read('sweep'),
      watch: read('watch'),
      polish: read('polish'),
      heal: read('heal'),
      triage: read('triage'),
    },
    missing: JOB_NAMES.filter((job) => jobIntervalOf(limitsText, job) === undefined),
  };
}

function scheduled(slot: SlotRecord, now: number): boolean {
  return slot.nextPickAt === null || Date.parse(slot.nextPickAt) <= now;
}

export function dueJobs(
  state: DirectorState,
  now: number,
  unsure: ReadonlySet<string>,
): readonly string[] {
  if (state.hold !== null || runnerHeld(state.holds ?? [])) return [];
  return state.slots
    .filter(
      (slot) =>
        isJobSlot(slot) &&
        holdsLease(slot, now) &&
        !unsure.has(slot.slot) &&
        slot.phase === 'free' &&
        slot.session.state === 'cleared' &&
        scheduled(slot, now),
    )
    .map((slot) => slot.slot);
}

function unsureOf(memory: JobMemory): ReadonlySet<string> {
  return new Set(
    [...memory.lease.slots].flatMap(([slot, mem]) =>
      mem.unknownSince === undefined ? [] : [slot],
    ),
  );
}

function release(
  ports: JobPorts,
  input: Pick<StageInput, 'self' | 'memory'>,
): Op<void, StateError> {
  return op<{ errors: StateError }>('job-release')(async (ctx) => {
    await ctx.use(
      releaseLease(ports, { self: input.self, memory: input.memory.lease, now: ports.clock.now() }),
    );
  });
}

function drainGuard(
  ports: JobPorts,
  input: StageInput,
  record: SlotRecord,
): Op<Mode | 'stop', StateError> {
  return op<{ errors: StateError }>('job-drain-guard')(async (ctx): Promise<Mode | 'stop'> => {
    if (record.phase === 'free') {
      await ctx.use(release(ports, input));
      return 'stop';
    }
    const at = Date.parse(ports.state.get().hold?.at ?? '');
    if (Number.isNaN(at) || ports.clock.now() - at < DRAIN_PASS_MS) return 'pass-only';
    await ctx.use(escPass(ports, record.slot));
    await ctx.use(failPass(ports, { slot: record.slot, memory: input.memory, cause: 'stopped' }));
    return 'stop';
  });
}

function guardOf(
  ports: JobPorts,
  input: Omit<StageInput, 'mode'> & { readonly retiring: boolean; readonly record: SlotRecord },
): Op<Mode | 'stop', StateError> {
  return op<{ errors: StateError }>('job-guard')(async (ctx): Promise<Mode | 'stop'> => {
    const { record, retiring } = input;
    const staged = { self: input.self, memory: input.memory, mode: 'normal' as const };
    if (record.session.state === 'needs-person') {
      await ctx.use(release(ports, staged));
      return 'stop';
    }
    if (retiring) {
      if (record.phase !== 'free') return 'pass-only';
      await ctx.use(release(ports, staged));
      ports.log.event({ slot: record.slot, event: 'job-retired' });
      return 'stop';
    }
    const state = ports.state.get();
    const held = state.hold !== null || runnerHeld(state.holds ?? []);
    return held ? ctx.use(drainGuard(ports, staged, record)) : 'normal';
  });
}

function loseLease(
  ports: JobPorts,
  input: StageInput & { readonly cause: 'lease-lost' | 'lease-unknown' },
): Op<'stop', StateError> {
  return op<{ errors: StateError }>('job-lose-lease')(async (ctx): Promise<'stop'> => {
    const slot = input.self.slot;
    const record = recordOf(ports, slot);
    if (record !== undefined && record.phase !== 'free' && record.phase !== 'claimed') {
      await ctx.use(escPass(ports, slot));
      await ctx.use(failPass(ports, { slot, memory: input.memory, cause: input.cause }));
    }
    await ctx.use(dropRun(ports, slot));
    const mem = slotMemory(input.memory.lease, slot);
    mem.nextCheckAt = ports.clock.now() + STANDBY_CHECK_MS;
    beatReset(mem);
    return 'stop';
  });
}

function keepLease(
  ports: JobPorts,
  input: StageInput,
  leaseUntil: string,
): Op<'go' | 'stop', StateError> {
  return op<{ errors: StateError }>('job-keep-lease')(async (ctx): Promise<'go' | 'stop'> => {
    const now = ports.clock.now();
    const mem = slotMemory(input.memory.lease, input.self.slot);
    if (mem.lastBeatAt !== undefined && now - mem.lastBeatAt < LEASE_BEAT_MS) return 'go';
    const waiting = mem.nextBeatAt !== undefined && now < mem.nextBeatAt;
    const beat: LeaseState = waiting
      ? { kind: 'unknown' }
      : await ctx.use(
          beatLease(ports, { self: input.self, memory: input.memory.lease, now, force: false }),
        );
    if (beat.kind === 'held') return 'go';
    if (beat.kind === 'lost') return ctx.use(loseLease(ports, { ...input, cause: 'lease-lost' }));
    return now >= Date.parse(leaseUntil)
      ? ctx.use(loseLease(ports, { ...input, cause: 'lease-unknown' }))
      : 'go';
  });
}

function acquireLease(
  ports: JobPorts,
  input: StageInput & { readonly orphanUntil?: string | undefined },
): Op<'go' | 'stop', StateError> {
  return op<{ errors: StateError }>('job-acquire-lease')(async (ctx): Promise<'go' | 'stop'> => {
    const now = ports.clock.now();
    const mem = slotMemory(input.memory.lease, input.self.slot);
    if (input.mode !== 'normal' || now < mem.nextCheckAt) return 'stop';
    const taken = await ctx.use(
      takeLease(ports, {
        self: input.self,
        memory: input.memory.lease,
        now,
        orphanUntil: input.orphanUntil,
      }),
    );
    return taken.kind === 'held' ? 'go' : 'stop';
  });
}

function leaseStage(ports: JobPorts, input: StageInput): Op<'go' | 'stop', StateError> {
  return op<{ errors: StateError }>('job-lease-stage')(async (ctx): Promise<'go' | 'stop'> => {
    const run = recordOf(ports, input.self.slot)?.run;
    if (run?.state === 'job' && run.claimCommentId !== null) {
      return ctx.use(keepLease(ports, input, run.leaseUntil));
    }
    if (run?.state !== 'job') return ctx.use(acquireLease(ports, input));
    await ctx.use(dropRun(ports, input.self.slot));
    return ctx.use(acquireLease(ports, { ...input, orphanUntil: run.leaseUntil }));
  });
}

function workStage(ports: JobPorts, input: StageInput): Op<void, StateError> {
  return op<{ errors: StateError }>('job-work-stage')(async (ctx) => {
    const slot = input.self.slot;
    const record = recordOf(ports, slot);
    if (record === undefined) return;
    if (record.phase !== 'free') {
      await ctx.use(watchPass(ports, { slot, memory: input.memory }));
      return;
    }
    if (record.session.state === 'used') {
      await ctx.use(ports.clear(slot, `Job order ${record.run?.runId ?? ''}`));
    }
    if (input.mode === 'normal') await ctx.use(unblockStage(ports, input));
    const due = dueJobs(ports.state.get(), ports.clock.now(), unsureOf(input.memory));
    if (input.mode === 'normal' && due.includes(slot)) {
      await ctx.use(runJob(ports, { slot, memory: input.memory }));
    }
  });
}

export function tickJob(ports: JobPorts, input: TickInput): Op<void, StateError> {
  return op<{ errors: StateError }>('job-tick')(async (ctx) => {
    const record = recordOf(ports, input.slot);
    const self = record === undefined ? undefined : leaseSelfOf(record);
    if (record === undefined || self === undefined) return;
    const mode = await ctx.use(
      guardOf(ports, { self, memory: input.memory, retiring: input.retiring, record }),
    );
    if (mode === 'stop') return;
    const staged: StageInput = { self, memory: input.memory, mode };
    if ((await ctx.use(leaseStage(ports, staged))) === 'stop') return;
    await ctx.use(workStage(ports, staged));
  });
}

function guarded(ports: JobPorts, input: TickInput): Op<void, StateError> {
  return op<{ errors: StateError }>('job-guarded')(async (ctx) => {
    try {
      await ctx.use(tickJob(ports, input));
    } finally {
      input.memory.running.delete(input.slot);
    }
  });
}

export function tickJobs(
  ports: JobPorts,
  input: { readonly memory: JobMemory; readonly retiring: ReadonlySet<string> },
): Op<void, StateError> {
  return op<{ errors: StateError }>('jobs-tick')(async (ctx) => {
    noteNoLease(ports, input.memory.unblock);
    const names = ports.state
      .get()
      .slots.filter((slot) => isJobSlot(slot) && !input.memory.running.has(slot.slot))
      .map((slot) => slot.slot);
    for (const slot of names) input.memory.running.add(slot);
    const ticks = names.map((slot) =>
      guarded(ports, { slot, memory: input.memory, retiring: input.retiring.has(slot) }),
    );
    const settled = await ctx.use(allSettled(ticks, { concurrency: 'unbounded' }));
    for (const [at, result] of settled.entries()) {
      if (result.kind === 'ok') continue;
      const slot = names[at] ?? '';
      ports.log.warn(`jobs: the tick of ${slot} failed: ${messageOf(result)}`);
      ports.log.event({ slot, event: 'job-tick-failed', detail: { why: messageOf(result) } });
    }
  });
}
