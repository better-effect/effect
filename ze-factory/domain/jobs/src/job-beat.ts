import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { refIsIn } from '@better-effect/zf-claims';
import type { StateError, RunRecord } from '@better-effect/zf-model';
import {
  LEASE_BEAT_MS,
  isLive,
  leaseMemory,
  REF_CHECK_MS,
  beatHeld,
  beatUnknown,
  dropRun,
  jobRef,
  leaseEnd,
  lineFor,
  newestLease,
  passStamped,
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
import { confirmLease, postLease } from './job-post.ts';
import { forget, openLog, readLeases } from './lease-read.ts';
import { isUnsent, tried } from '@better-effect/zf-model';

export interface BeatInput {
  readonly self: LeaseSelf;
  readonly memory: LeaseMemory;
  readonly now: number;
  readonly run?: string | undefined;
  readonly force: boolean;
}

function unknown(ports: LeasePorts, input: BeatInput, unsent: boolean): LeaseState {
  beatUnknown(slotMemory(input.memory, input.self.slot), input.now, unsent);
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
    const posted = await ctx.use(
      postLease(ports, memory, { self, issue: moved.log, now, run: moved.run }),
    );
    if (posted.kind === 'failed') return unknown(ports, input, posted.unsent);
    const { id } = posted;
    const verdict = await ctx.use(confirmLease(ports, memory, { self, id, issue: moved.log, now }));
    if (verdict !== 'mine') {
      await ctx.use(tried(ports.tracker.deleteComment(id)));
      return verdict === 'unread'
        ? unknown(ports, input, false)
        : { kind: 'lost', why: `another holder on the new log (${verdict})` };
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
    forget(memory);
    beatHeld(slotMemory(memory, self.slot), now);
    ports.log.event({
      slot: self.slot,
      event: 'job-lease-moved',
      detail: { issue: moved.log, id },
    });
    return { kind: 'held', leaseUntil };
  });
}

function keepRef(ports: LeasePorts, self: LeaseSelf): Op<boolean> {
  return op('lease-keep-ref')(async (ctx) => {
    const refs = await ctx.use(tried(ports.tracker.claimRefs()));
    if (!refs.ok) return !isUnsent(refs.error);
    if (refIsIn(refs.value, jobRef(self.job))) return true;
    const sha = await ctx.use(tried(ports.git.remoteHead('main')));
    if (!sha.ok || sha.value === undefined) return true;
    const made = await ctx.use(tried(ports.tracker.createRef(jobRef(self.job), sha.value)));
    if (made.ok) return true;
    ports.log.event({ slot: self.slot, event: 'lease-ref-failed' });
    return !isUnsent(made.error);
  });
}

type Seen =
  | { readonly kind: 'seen'; readonly log: number; readonly newest: JobLease | undefined }
  | { readonly kind: 'unread'; readonly unsent: boolean };

function seeOwn(ports: LeasePorts, input: BeatInput, rec: RunRecord): Op<Seen> {
  return op('lease-see')(async (ctx): Promise<Seen> => {
    const open = await ctx.use(tried(openLog(ports, input.memory, input.now)));
    if (!open.ok) return { kind: 'unread', unsent: isUnsent(open.error) };
    const log = open.value;
    if (log === undefined) return { kind: 'unread', unsent: false };
    const read = await ctx.use(tried(readLeases(ports, input.memory, [log, rec.issue], input.now)));
    return read.ok
      ? { kind: 'seen', log, newest: newestLease(read.value, input.self.job) }
      : { kind: 'unread', unsent: isUnsent(read.error) };
  });
}

export function stillHeld(ports: LeasePorts, self: LeaseSelf, run: string): Op<boolean> {
  return op('job-still-held')(async (ctx) => {
    const record = slotOf(ports.state, self.slot)?.run;
    if (record?.runId !== run) return false;
    const seen = await ctx.use(
      seeOwn(ports, { self, memory: leaseMemory(), now: ports.clock.now(), force: true }, record),
    );
    const own = ownedBy(seen, record);
    return (
      own?.run === run &&
      own.holder === self.agentId &&
      isLive(own, ports.clock.now()) &&
      slotOf(ports.state, self.slot)?.run?.runId === run
    );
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
    if (!edited.ok) return unknown(ports, input, isUnsent(edited.error));
    const mem = slotMemory(memory, self.slot);
    if (mem.refCheckedAt === undefined || now - mem.refCheckedAt >= REF_CHECK_MS) {
      if (await ctx.use(keepRef(ports, self))) mem.refCheckedAt = now;
    }
    await ctx.use(
      setRun(ports, self.slot, (held) => (held === null ? null : { ...held, leaseUntil })),
    );
    beatHeld(mem, now);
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
    if (seen.kind === 'unread') return unknown(ports, input, seen.unsent);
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
  input: { readonly self: LeaseSelf; readonly memory: LeaseMemory; readonly now: number },
  own: { readonly id: number; readonly run: string | undefined },
): Op<ReleaseResult, StateError> {
  return op<{ errors: StateError }>('lease-end-own')(async (ctx): Promise<ReleaseResult> => {
    const { self, memory, now } = input;
    const line = lineFor(self, { leaseUntil: leaseEnd(now, 0), run: own.run });
    const edited = await ctx.use(tried(ports.tracker.editComment(own.id, line)));
    if (!edited.ok) return 'failed';
    await ctx.use(tried(ports.tracker.deleteRef(jobRef(self.job))));
    forget(memory);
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
    forget(memory);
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
