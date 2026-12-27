import { op } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { leaseEndOf } from '@better-effect/tools-pick/lease';
import { blankRun } from '@better-effect/zf-claims';
import type { VendorPair } from '@better-effect/zf-job-contract';
import { LEASE_MS, leaseUntilOf, oldestFirst } from '@better-effect/zf-model';
import type {
  TrackerComment,
  StateError,
  JobName,
  RunRecord,
  SlotRecord,
} from '@better-effect/zf-model';
import { jobLeaseLine, parseJobLease } from '@better-effect/zf-process-rules';
import type { ClaimRefsPort, GitPort, IssueTrackerPort, Log } from '@better-effect/zf-ports';
import type { StateCell } from '@better-effect/zf-state';
import { patchSlot } from '@better-effect/zf-state';

export { LEASE_MS };
export const LEASE_BEAT_MS = 240_000;
export const STANDBY_CHECK_MS = 300_000;
export const REF_WAIT_MS = 60_000;
export const REF_CHECK_MS = 900_000;
export const UNKNOWN_BACKOFF_MS = 30_000;
const MAX_UNKNOWN_COUNT = 10;
export const LEASE_WINDOW_MS = 604_800_000;
export const VENDOR_LINE = 'the watch runs on a model of another vendor than the sweep';
export const NO_RUN = 'none';
export const LEASE_STEP = 'job-lease';

export type StandbyWhy = 'held' | 'vendor' | 'ref-busy' | 'no-log' | 'failed';
export type LeaseState =
  | { readonly kind: 'held'; readonly leaseUntil: string }
  | { readonly kind: 'standby'; readonly why: StandbyWhy }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'lost'; readonly why: string };
export type ReleaseResult = 'released' | 'none' | 'not-own' | 'failed';

export interface JobLease {
  readonly id: number;
  readonly issue: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly author: string;
  readonly job: JobName;
  readonly holder: string;
  readonly model: string;
  readonly vendor: string;
  readonly leaseUntil: string;
  readonly run: string | undefined;
}
export interface LeaseSelf {
  readonly slot: string;
  readonly job: JobName;
  readonly agentId: string;
  readonly model: string;
  readonly vendor: string;
  readonly pair?: VendorPair | undefined;
}
export interface SlotLeaseMemory {
  lastBeatAt: number | undefined;
  nextCheckAt: number;
  said: string | undefined;
  refBusyAt: number | undefined;
  refDeletedAt: number | undefined;
  refCheckedAt: number | undefined;
  unknownSince: number | undefined;
  unknownCount: number;
  nextBeatAt: number | undefined;
}
export interface LeaseRead {
  readonly at: number;
  readonly leases: readonly JobLease[];
}
export interface LeaseMemory {
  readonly slots: Map<string, SlotLeaseMemory>;
  readonly reads: Map<number, LeaseRead>;
  log: { readonly at: number; readonly issue: number } | undefined;
}
export interface LeasePorts {
  readonly state: StateCell;
  readonly tracker: IssueTrackerPort & ClaimRefsPort;
  readonly git: GitPort;
  readonly clock: Clock;
  readonly log: Log;
}
export type TakeDecision =
  | { readonly kind: 'adopt'; readonly lease: JobLease }
  | { readonly kind: 'standby'; readonly why: 'held' | 'vendor'; readonly lease: JobLease }
  | {
      readonly kind: 'create';
      readonly own: JobLease | undefined;
      readonly newest: JobLease | undefined;
    };

const STAMP: Readonly<RegExp> = Object.freeze(/@\d{8}T\d{6}Z$/u);

export function leaseMemory(): LeaseMemory {
  return {
    slots: new Map<string, SlotLeaseMemory>(),
    reads: new Map<number, LeaseRead>(),
    log: undefined,
  };
}

export function slotMemory(memory: LeaseMemory, slot: string): SlotLeaseMemory {
  const found = memory.slots.get(slot);
  if (found !== undefined) return found;
  const made: SlotLeaseMemory = {
    lastBeatAt: undefined,
    nextCheckAt: 0,
    said: undefined,
    refBusyAt: undefined,
    refDeletedAt: undefined,
    refCheckedAt: undefined,
    unknownSince: undefined,
    unknownCount: 0,
    nextBeatAt: undefined,
  };
  memory.slots.set(slot, made);
  return made;
}

export function beatHeld(mem: SlotLeaseMemory, now: number): void {
  mem.lastBeatAt = now;
  mem.unknownSince = undefined;
  mem.unknownCount = 0;
  mem.nextBeatAt = undefined;
}

export function beatUnknown(mem: SlotLeaseMemory, now: number, unsent: boolean): void {
  mem.unknownSince ??= now;
  mem.nextBeatAt = now + Math.min(LEASE_BEAT_MS, UNKNOWN_BACKOFF_MS * 2 ** mem.unknownCount);
  if (!unsent) mem.unknownCount = Math.min(mem.unknownCount + 1, MAX_UNKNOWN_COUNT);
}

export function beatReset(mem: SlotLeaseMemory): void {
  mem.lastBeatAt = undefined;
  mem.unknownSince = undefined;
  mem.unknownCount = 0;
  mem.nextBeatAt = undefined;
}

export function jobSlotNameOf(prefix: string, job: JobName): string {
  return `${prefix}-${job}`;
}

export function jobRef(job: JobName): string {
  return `claim/job-${job}`;
}

export function counterpartOf(job: JobName): JobName | undefined {
  if (job === 'sweep') return 'watch';
  return job === 'watch' ? 'sweep' : undefined;
}

export function leaseSelfOf(slot: SlotRecord): LeaseSelf | undefined {
  return slot.role === 'worker'
    ? undefined
    : {
        slot: slot.slot,
        job: slot.role,
        agentId: slot.agentId,
        model: slot.model,
        vendor: slot.vendor,
      };
}

export function passStamped(runID: string): boolean {
  return STAMP.test(runID);
}

export function leasesOf(
  comments: readonly TrackerComment[],
  issue: number,
  now: number,
): readonly JobLease[] {
  return comments.flatMap((comment): readonly JobLease[] => {
    if (!comment.trusted) return [];
    if (Date.parse(comment.updatedAt) < now - LEASE_WINDOW_MS) return [];
    const fields = parseJobLease(comment.body);
    if (fields === undefined) return [];
    if (fields.holder.split('/')[0] !== comment.author) return [];
    return [
      {
        id: comment.id,
        issue,
        createdAt: comment.createdAt,
        updatedAt: comment.updatedAt,
        author: comment.author,
        ...fields,
      },
    ];
  });
}

function olderThan(a: JobLease, b: JobLease): boolean {
  return oldestFirst(a, b) < 0;
}

export function newestLease(leases: readonly JobLease[], job: JobName): JobLease | undefined {
  let newest: JobLease | undefined;
  for (const lease of leases) {
    if (lease.job === job && (newest === undefined || olderThan(newest, lease))) newest = lease;
  }
  return newest;
}

export function isLive(lease: JobLease | undefined, now: number): boolean {
  if (lease === undefined) return false;
  const { leaseUntil, updatedAt: editedAt } = lease;
  return leaseEndOf({ leaseUntil, editedAt, leaseMs: LEASE_MS }) > now;
}

export function olderLease(a: JobLease, b: JobLease): boolean {
  return olderThan(a, b);
}

export function twinOf(
  leases: readonly JobLease[],
  self: LeaseSelf,
  now: number,
): JobLease | undefined {
  const other = counterpartOf(self.job);
  const twin = other === undefined ? undefined : newestLease(leases, other);
  return twin !== undefined &&
    isLive(twin, now) &&
    twin.holder !== self.agentId &&
    twin.vendor === self.vendor
    ? twin
    : undefined;
}

function ownedLease(
  lease: JobLease,
  input: { readonly ownLeaseID: number | undefined; readonly orphanUntil?: string | undefined },
): boolean {
  return (
    lease.id === input.ownLeaseID ||
    (input.orphanUntil !== undefined && lease.leaseUntil === input.orphanUntil)
  );
}

export function takeDecision(input: {
  readonly leases: readonly JobLease[];
  readonly self: LeaseSelf;
  readonly now: number;
  readonly ownLeaseID: number | undefined;
  readonly orphanUntil?: string | undefined;
}): TakeDecision {
  const { leases, self, now } = input;
  const newest = newestLease(leases, self.job);
  if (newest !== undefined && isLive(newest, now)) {
    return newest.holder === self.agentId && ownedLease(newest, input)
      ? { kind: 'adopt', lease: newest }
      : { kind: 'standby', why: 'held', lease: newest };
  }
  const twin = twinOf(leases, self, now);
  if (twin !== undefined) return { kind: 'standby', why: 'vendor', lease: twin };
  return { kind: 'create', own: newest?.holder === self.agentId ? newest : undefined, newest };
}

export function leaseRecord(input: {
  readonly self: LeaseSelf;
  readonly issue: number;
  readonly leaseUntil: string;
  readonly commentId: number | null;
  readonly now: number;
}): RunRecord {
  return blankRun({
    runId: NO_RUN,
    issue: input.issue,
    state: 'job',
    pull: null,
    claimRef: jobRef(input.self.job),
    claimCommentId: input.commentId,
    leaseUntil: input.leaseUntil,
    step: LEASE_STEP,
    head: '',
    runDir: '',
    now: input.now,
  });
}

export function lineFor(
  self: LeaseSelf,
  input: { readonly leaseUntil: string; readonly run: string | undefined },
): string {
  return jobLeaseLine({
    job: self.job,
    holder: self.agentId,
    model: self.model,
    vendor: self.vendor,
    leaseUntil: input.leaseUntil,
    run: input.run,
  });
}

export function leaseEnd(now: number, ms: number = LEASE_MS): string {
  return leaseUntilOf(now, ms);
}

export function slotOf(state: StateCell, slot: string): SlotRecord | undefined {
  return state.get().slots.find((record) => record.slot === slot);
}

export function setRun(
  ports: LeasePorts,
  slot: string,
  change: (run: RunRecord | null) => RunRecord | null,
): Op<void, StateError> {
  return op<{ errors: StateError }>('lease-set-run')(async (ctx) => {
    await ctx.use(
      patchSlot(ports.state, slot, (record) => {
        const run = change(record.run);
        return run === null && record.run === null ? record : { ...record, run };
      }),
    );
  });
}

export function dropRun(ports: LeasePorts, slot: string): Op<void, StateError> {
  return op<{ errors: StateError }>('lease-drop-run')(async (ctx) => {
    await ctx.use(
      patchSlot(ports.state, slot, (record) =>
        record.run === null ? record : { ...record, run: null, phase: 'free' },
      ),
    );
  });
}
