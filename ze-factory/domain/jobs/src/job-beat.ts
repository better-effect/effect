import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { refIsIn } from '@better-effect/zf-claims/internal/claim-io.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import {
  LEASE_BEAT_MS,
  dropRun,
  jobRef,
  leaseEnd,
  lineFor,
  newestLease,
  passStamped,
  readLeases,
  setRun,
  slotMemory,
  slotOf,
} from './job-lease.ts';
import type {
  JobLease,
  LeaseMemory,
  LeasePorts,
  LeaseSelf,
  LeaseState,
  ReleaseResult,
  SlotLeaseMemory,
} from './job-lease.ts';
import type { RunRecord } from '@better-effect/zf-model/internal/model.ts';
import { confirmLease, postLease } from './job-post.ts';
import { tried } from '@better-effect/zf-model/internal/try-op.ts';

export interface BeatInput {
  readonly self: LeaseSelf;
  readonly memory: LeaseMemory;
  readonly now: number;
  readonly run?: string | undefined;
  readonly force: boolean;
}

function unknown(ports: LeasePorts, input: BeatInput): LeaseState {
  const mem = slotMemory(input.memory, input.self.slot);
  mem.unknownSince ??= input.now;
  ports.log.event({ slot: input.self.slot, event: 'lease-unknown' });
  return { kind: 'unknown' };
}

function moveLease(
  ports: LeasePorts,
  input: BeatInput,
  moved: { readonly log: number; readonly old: number; readonly run: string | undefined },
): Op<LeaseState, StateError> {
  return op<{ errors: StateError }>('lease-move')(async (ctx) => {
    const { self, memory, now } = input;
    const id = await ctx.use(
      postLease(ports, memory, { self, issue: moved.log, now, run: moved.run }),
    );
    if (id === undefined) return unknown(ports, input);
    const verdict = await ctx.use(confirmLease(ports, memory, { self, id, issue: moved.log, now }));
    if (verdict === 'held' || verdict === 'vendor') {
      await ctx.use(tried(ports.tracker.deleteComment(id)));
      return { kind: 'lost', why: `another holder on the new log (${verdict})` };
    }
    await ctx.use(
      tried(
        ports.tracker.editComment(
          moved.old,
          lineFor(self, { leaseUntil: leaseEnd(now, 0), run: moved.run }),
        ),
      ),
    );
    const leaseUntil = leaseEnd(now);
    await ctx.use(
      setRun(ports, self.slot, (run) =>
        run === null ? null : { ...run, issue: moved.log, claimCommentId: id, leaseUntil },
      ),
    );
    slotMemory(memory, self.slot).lastBeatAt = now;
    ports.log.event({
      slot: self.slot,
      event: 'job-lease-moved',
      detail: { issue: moved.log, id },
    });
    return { kind: 'held', leaseUntil };
  });
}

function keepRef(ports: LeasePorts, self: LeaseSelf): Op<void> {
  return op('lease-keep-ref')(async (ctx) => {
    const refs = await ctx.use(tried(ports.tracker.claimRefs()));
    if (!refs.ok || refIsIn(refs.value, jobRef(self.job))) return;
    const sha = await ctx.use(tried(ports.git.remoteHead('main')));
    if (!sha.ok || sha.value === undefined) return;
    const made = await ctx.use(tried(ports.tracker.createRef(jobRef(self.job), sha.value)));
    if (!made.ok) ports.log.event({ slot: self.slot, event: 'lease-ref-failed' });
  });
}

type Seen =
  | { readonly kind: 'seen'; readonly log: number; readonly newest: JobLease | undefined }
  | { readonly kind: 'unread' };

function seeOwn(ports: LeasePorts, input: BeatInput, rec: RunRecord): Op<Seen> {
  return op('lease-see')(async (ctx): Promise<Seen> => {
    const open = await ctx.use(tried(ports.tracker.sweepLog()));
    if (!open.ok || open.value === undefined) return { kind: 'unread' };
    const log = open.value.number;
    const read = await ctx.use(tried(readLeases(ports, input.memory, [log, rec.issue], input.now)));
    return read.ok
      ? { kind: 'seen', log, newest: newestLease(read.value, input.self.job) }
      : { kind: 'unread' };
  });
}

function lastRunOf(input: BeatInput, rec: RunRecord): string | undefined {
  return input.run ?? (passStamped(rec.runId) ? rec.runId : undefined);
}

function editBeat(
  ports: LeasePorts,
  input: BeatInput,
  own: { readonly id: number; readonly run: string | undefined },
): Op<LeaseState, StateError> {
  return op<{ errors: StateError }>('lease-edit-beat')(async (ctx) => {
    const { self, memory, now } = input;
    const leaseUntil = leaseEnd(now);
    const edited = await ctx.use(
      tried(ports.tracker.editComment(own.id, lineFor(self, { leaseUntil, run: own.run }))),
    );
    if (!edited.ok) return unknown(ports, input);
    await ctx.use(keepRef(ports, self));
    await ctx.use(
      setRun(ports, self.slot, (held) => (held === null ? null : { ...held, leaseUntil })),
    );
    const mem = slotMemory(memory, self.slot);
    mem.lastBeatAt = now;
    mem.unknownSince = undefined;
    return { kind: 'held', leaseUntil };
  });
}

function notDue(input: BeatInput, mem: SlotLeaseMemory): boolean {
  return !input.force && mem.lastBeatAt !== undefined && input.now - mem.lastBeatAt < LEASE_BEAT_MS;
}

function ownedBy(seen: Seen, rec: RunRecord): JobLease | undefined {
  return seen.kind === 'seen' && seen.newest?.id === rec.claimCommentId ? seen.newest : undefined;
}

export function beatLease(ports: LeasePorts, input: BeatInput): Op<LeaseState, StateError> {
  return op<{ errors: StateError }>('lease-beat')(async (ctx) => {
    const rec = slotOf(ports.state, input.self.slot)?.run;
    if (rec?.state !== 'job') return { kind: 'lost', why: 'no lease record' };
    if (notDue(input, slotMemory(input.memory, input.self.slot))) {
      return { kind: 'held', leaseUntil: rec.leaseUntil };
    }
    const seen = await ctx.use(seeOwn(ports, input, rec));
    if (seen.kind === 'unread') return unknown(ports, input);
    const own = ownedBy(seen, rec);
    if (own === undefined) {
      return { kind: 'lost', why: `another holder: ${seen.newest?.holder ?? 'none'}` };
    }
    const run = lastRunOf(input, rec);
    if (seen.log !== rec.issue) {
      return ctx.use(moveLease(ports, input, { log: seen.log, old: own.id, run }));
    }
    return ctx.use(editBeat(ports, input, { id: own.id, run }));
  });
}

function endOwn(
  ports: LeasePorts,
  input: { readonly self: LeaseSelf; readonly now: number },
  own: { readonly id: number; readonly run: string | undefined },
): Op<ReleaseResult, StateError> {
  return op<{ errors: StateError }>('lease-end-own')(async (ctx): Promise<ReleaseResult> => {
    const { self, now } = input;
    const line = lineFor(self, { leaseUntil: leaseEnd(now, 0), run: own.run });
    const edited = await ctx.use(tried(ports.tracker.editComment(own.id, line)));
    if (!edited.ok) return 'failed';
    await ctx.use(tried(ports.tracker.deleteRef(jobRef(self.job))));
    await ctx.use(dropRun(ports, self.slot));
    ports.log.event({ slot: self.slot, event: 'job-lease-released', detail: { id: own.id } });
    return 'released';
  });
}

export function releaseLease(
  ports: LeasePorts,
  input: { readonly self: LeaseSelf; readonly memory: LeaseMemory; readonly now: number },
): Op<ReleaseResult, StateError> {
  return op<{ errors: StateError }>('lease-release')(async (ctx): Promise<ReleaseResult> => {
    const { self, memory, now } = input;
    const rec = slotOf(ports.state, self.slot)?.run;
    if (rec?.state !== 'job') return 'none';
    memory.reads = undefined;
    const read = await ctx.use(tried(readLeases(ports, memory, [rec.issue], now)));
    if (!read.ok) return 'failed';
    const newest = newestLease(read.value, self.job);
    if (newest?.id !== rec.claimCommentId) {
      await ctx.use(dropRun(ports, self.slot));
      return 'not-own';
    }
    const run = passStamped(rec.runId) ? rec.runId : undefined;
    return ctx.use(endOwn(ports, input, { id: newest.id, run }));
  });
}
