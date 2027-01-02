import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { vendorLineOf } from '@better-effect/zf-job-contract';
import type { StateError } from '@better-effect/zf-model';
import { beatLease } from './job-beat.ts';
import {
  REF_WAIT_MS,
  STANDBY_CHECK_MS,
  beatHeld,
  dropRun,
  jobRef,
  leaseEnd,
  leaseRecord,
  setRun,
  slotMemory,
  takeDecision,
} from './job-lease.ts';
import type {
  LeaseMemory,
  LeasePorts,
  LeaseSelf,
  LeaseState,
  SlotLeaseMemory,
  StandbyWhy,
  TakeDecision,
} from './job-lease.ts';
import { confirmLease, postLease } from './job-post.ts';
import { openLog, readLeases } from './lease-read.ts';
import { isUnsent, tried } from '@better-effect/zf-model';
import { slotOf } from '@better-effect/zf-state';

const EXPIRY_GRACE_MS = 1000;

type StandbyDecision = Extract<TakeDecision, { kind: 'standby' }>;
type CreateDecision = Extract<TakeDecision, { kind: 'create' }>;
type RefStep = 'created' | LeaseState;

interface TakeInput {
  readonly self: LeaseSelf;
  readonly memory: LeaseMemory;
  readonly now: number;
  readonly orphanUntil?: string | undefined;
}
interface CreateInput extends TakeInput {
  readonly mem: SlotLeaseMemory;
  readonly log: number;
  readonly decision: CreateDecision;
}

function standby(
  mem: SlotLeaseMemory,
  now: number,
  why: StandbyWhy,
  wait: number = STANDBY_CHECK_MS,
): LeaseState {
  mem.nextCheckAt = now + wait;
  return { kind: 'standby', why };
}

function waitFor(decision: StandbyDecision, now: number): number {
  if (decision.why !== 'held') return STANDBY_CHECK_MS;
  const left = Date.parse(decision.lease.leaseUntil) - now + EXPIRY_GRACE_MS;
  return Math.min(STANDBY_CHECK_MS, Math.max(left, EXPIRY_GRACE_MS));
}

function saySandby(
  ports: LeasePorts,
  self: LeaseSelf,
  mem: SlotLeaseMemory,
  decision: StandbyDecision,
): void {
  const { lease, why } = decision;
  const key = `${why}:${lease.holder}`;
  if (mem.said === key) return;
  mem.said = key;
  if (lease.holder === self.agentId) {
    ports.log.warn(`another runner works as ${self.agentId}; choose another prefix`);
  }
  ports.log.say(
    self.pair !== undefined && why === 'vendor'
      ? `${self.job} is refused: ${vendorLineOf(self.pair)} (${lease.holder} uses ${lease.vendor})`
      : `${self.job} runs on ${lease.holder} until ${lease.leaseUntil}`,
  );
  ports.log.event({
    slot: self.slot,
    event: 'job-standby',
    detail: { why, holder: lease.holder, leaseUntil: lease.leaseUntil },
  });
}

function dropBusyRef(ports: LeasePorts, input: CreateInput, ref: string): Op<LeaseState> {
  return op('lease-drop-busy-ref')(async (ctx) => {
    const { mem, now } = input;
    const deleted = await ctx.use(tried(ports.tracker.deleteRef(ref)));
    if (!deleted.ok && isUnsent(deleted.error)) return standby(mem, now, 'ref-busy');
    mem.refDeletedAt = now;
    return standby(mem, now, 'ref-busy', REF_WAIT_MS);
  });
}

function makeRef(ports: LeasePorts, input: CreateInput, sha: string): Op<RefStep> {
  return op('lease-make-ref')(async (ctx) => {
    const { self, mem, now, decision } = input;
    const ref = jobRef(self.job);
    const first = await ctx.use(tried(ports.tracker.createRef(ref, sha, 1)));
    if (!first.ok) {
      ports.log.event({
        slot: self.slot,
        event: 'lease-ref-failed',
        detail: { why: first.error.message },
      });
      return standby(mem, now, 'ref-busy');
    }
    if (first.value === 'created') {
      mem.refBusyAt = undefined;
      mem.refDeletedAt = undefined;
      return 'created';
    }
    if (decision.own !== undefined) {
      await ctx.use(tried(ports.tracker.deleteRef(ref)));
      const again = await ctx.use(tried(ports.tracker.createRef(ref, sha, 1)));
      return again.ok && again.value === 'created' ? 'created' : standby(mem, now, 'ref-busy');
    }
    if (decision.newest === undefined && mem.refBusyAt === undefined) {
      mem.refBusyAt = now;
      return standby(mem, now, 'ref-busy');
    }
    if (mem.refDeletedAt !== undefined) {
      mem.refDeletedAt = undefined;
      mem.refBusyAt = undefined;
      return standby(mem, now, 'ref-busy');
    }
    return ctx.use(dropBusyRef(ports, input, ref));
  });
}

function undo(ports: LeasePorts, input: CreateInput, id: number | undefined): Op<void, StateError> {
  return op<{ errors: StateError }>('lease-undo')(async (ctx) => {
    if (id !== undefined) await ctx.use(tried(ports.tracker.deleteComment(id)));
    await ctx.use(tried(ports.tracker.deleteRef(jobRef(input.self.job))));
    await ctx.use(dropRun(ports, input.self.slot));
  });
}

function publish(ports: LeasePorts, input: CreateInput): Op<LeaseState, StateError> {
  return op<{ errors: StateError }>('lease-publish')(async (ctx) => {
    const { self, mem, memory, now, log } = input;
    const posted = await ctx.use(
      postLease(ports, memory, { self, issue: log, now, run: undefined }),
    );
    if (posted.kind === 'failed') {
      await ctx.use(undo(ports, input, undefined));
      return standby(mem, now, 'failed');
    }
    const { id } = posted;
    const leaseUntil = leaseEnd(now);
    await ctx.use(
      setRun(ports, self.slot, (run) =>
        run === null ? null : { ...run, claimCommentId: id, leaseUntil },
      ),
    );
    const verdict = await ctx.use(confirmLease(ports, memory, { self, id, issue: log, now }));
    if (verdict === 'held' || verdict === 'vendor') {
      await ctx.use(undo(ports, input, id));
      return standby(mem, now, verdict);
    }
    if (verdict === 'unread') {
      await ctx.use(undo(ports, input, id));
      return standby(mem, now, 'failed');
    }
    beatHeld(mem, now);
    mem.said = undefined;
    ports.log.say(`${self.slot} holds the ${self.job} lease until ${leaseUntil}`);
    ports.log.event({ slot: self.slot, event: 'job-lease-taken', detail: { id, leaseUntil } });
    return { kind: 'held', leaseUntil };
  });
}

function create(ports: LeasePorts, input: CreateInput): Op<LeaseState, StateError> {
  return op<{ errors: StateError }>('lease-create')(async (ctx) => {
    const { self, mem, now, log } = input;
    await ctx.use(
      setRun(ports, self.slot, () =>
        leaseRecord({ self, issue: log, leaseUntil: leaseEnd(now), commentId: null, now }),
      ),
    );
    const sha = await ctx.use(tried(ports.git.remoteHead('main')));
    if (!sha.ok || sha.value === undefined) {
      await ctx.use(dropRun(ports, self.slot));
      return standby(mem, now, 'ref-busy', REF_WAIT_MS);
    }
    const made = await ctx.use(makeRef(ports, input, sha.value));
    if (made !== 'created') {
      await ctx.use(dropRun(ports, self.slot));
      return made;
    }
    return ctx.use(publish(ports, input));
  });
}

export function takeLease(ports: LeasePorts, input: TakeInput): Op<LeaseState, StateError> {
  return op<{ errors: StateError }>('lease-take')(async (ctx) => {
    const { self, memory, now } = input;
    const mem = slotMemory(memory, self.slot);
    const open = await ctx.use(tried(openLog(ports, memory, now)));
    const log = open.ok ? open.value : undefined;
    if (log === undefined) return standby(mem, now, 'no-log');
    const read = await ctx.use(tried(readLeases(ports, memory, [log], now)));
    if (!read.ok) return standby(mem, now, 'no-log');
    const ownLeaseID = slotOf(ports.state.get(), self.slot)?.run?.claimCommentId ?? undefined;
    const decision = takeDecision({
      leases: read.value,
      self,
      now,
      ownLeaseID,
      orphanUntil: input.orphanUntil,
    });
    if (decision.kind === 'standby') {
      saySandby(ports, self, mem, decision);
      return standby(mem, now, decision.why, waitFor(decision, now));
    }
    if (decision.kind === 'adopt') {
      const { lease } = decision;
      await ctx.use(
        setRun(ports, self.slot, () =>
          leaseRecord({
            self,
            issue: lease.issue,
            leaseUntil: lease.leaseUntil,
            commentId: lease.id,
            now,
          }),
        ),
      );
      return ctx.use(beatLease(ports, { self, memory, now, run: lease.run, force: true }));
    }
    return ctx.use(create(ports, { self, memory, now, mem, log, decision }));
  });
}
