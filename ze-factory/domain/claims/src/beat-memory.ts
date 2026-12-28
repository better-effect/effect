import { op, run } from '@better-effect/kernel';
import type { Scope } from '@better-effect/kernel';
import {
  BEAT_EVERY_MS,
  BEAT_RETRY_MS,
  ownerUnknownCause,
  ownerWaits,
} from '@better-effect/zf-model';
import type { FailureClass } from '@better-effect/zf-model';
import type { Log, OwnerProof, OwnerStanding } from '@better-effect/zf-ports';
import { giveUpAt, giveUpDue, leaseEndOf, ownerWaitMs, retryWait } from './beat-lease.ts';
import type { BeatEnd, BeatResult } from './claim-types.ts';

export const QUICK_UNKNOWN_READS = 2;

export interface Step {
  readonly result: BeatResult;
  readonly failed: FailureClass | undefined;
  readonly at?: number;
  readonly retryAfterMs?: number | undefined;
  readonly unsent?: boolean;
}

export interface Memory {
  status: 'verified' | 'unknown' | 'lost';
  stopped: boolean;
  failures: number;
  failed: FailureClass | undefined;
  gaveUp: boolean;
  waiting: boolean;
  retryAt: number | undefined;
  leaseEnd: number;
  beatenAt: number | undefined;
  proof: OwnerProof | undefined;
  brokenAt: number | undefined;
  tail: Promise<void>;
  tasks: Scope<never, object> | undefined;
  background: Promise<unknown> | undefined;
  aborting: Promise<unknown> | undefined;
}

export interface MemoryInput {
  readonly slot: string;
  readonly runId: string;
  readonly log: Log;
  readonly clock: { readonly now: () => number };
  readonly retry: { readonly 'credentials-lost': number };
  readonly breakerMs: number;
  readonly onEnd: (end: BeatEnd) => void;
  readonly intervalMs?: number;
  readonly gridMs?: number;
}

export function newMemory(leaseEnd: number): Memory {
  return {
    status: 'verified',
    stopped: false,
    failures: 0,
    failed: undefined,
    gaveUp: false,
    waiting: false,
    retryAt: undefined,
    leaseEnd,
    beatenAt: undefined,
    proof: undefined,
    brokenAt: undefined,
    tail: Promise.resolve(),
    tasks: undefined,
    background: undefined,
    aborting: undefined,
  };
}

export function abortLoop(memory: Memory, why: string): void {
  const tasks = memory.tasks;
  if (tasks !== undefined) memory.aborting = run(op('beat-abort')(async () => tasks.abort(why)));
}

function beaten(memory: Memory, input: MemoryInput, leaseUntil: string, at: number): void {
  if (memory.waiting) {
    input.log.event({
      slot: input.slot,
      runId: input.runId,
      event: 'ownership-known',
      detail: { reads: memory.failures },
    });
  }
  memory.status = 'verified';
  memory.failures = 0;
  memory.failed = undefined;
  memory.waiting = false;
  memory.retryAt = undefined;
  memory.leaseEnd = leaseEndOf(leaseUntil, memory.leaseEnd);
  memory.beatenAt = at;
}

function waitStarted(memory: Memory, input: MemoryInput, cls: FailureClass): void {
  if (memory.waiting) return;
  memory.waiting = true;
  input.log.event({
    slot: input.slot,
    runId: input.runId,
    event: 'ownership-unknown',
    detail: { reads: memory.failures, cause: ownerUnknownCause(cls), waiting: true },
  });
}

function gaveUp(memory: Memory, input: MemoryInput, failed: FailureClass | undefined): void {
  if (memory.gaveUp) return;
  memory.gaveUp = true;
  input.log.event({
    slot: input.slot,
    runId: input.runId,
    event: 'ownership-unknown',
    detail: { reads: memory.failures },
  });
  input.onEnd({ kind: 'ownership-unknown', why: ownerUnknownCause(failed ?? 'unrecognized') });
}

function unknownRead(memory: Memory, input: MemoryInput, step: Step): BeatResult {
  const now = input.clock.now();
  memory.status = 'unknown';
  if (step.unsent !== true) memory.failures += 1;
  memory.failed = step.failed;
  memory.retryAt = step.retryAfterMs === undefined ? undefined : now + step.retryAfterMs;
  const due = giveUpDue({
    failed: step.failed,
    failures: memory.failures,
    budget: input.retry['credentials-lost'],
    now,
    leaseEnd: memory.leaseEnd,
  });
  if (due && step.failed !== undefined && ownerWaits(step.failed)) {
    waitStarted(memory, input, step.failed);
  } else if (due) {
    gaveUp(memory, input, step.failed);
  }
  return { kind: 'unknown', failures: memory.failures };
}

export function proofOf(memory: Memory): OwnerProof | undefined {
  return memory.stopped || memory.status !== 'verified' ? undefined : memory.proof;
}

function leaseHolds(memory: Memory, now: number): boolean {
  return now < giveUpAt(memory.leaseEnd);
}

export function standingOf(memory: Memory, now: number): OwnerStanding {
  if (memory.status === 'lost') return 'lost';
  const known = !memory.stopped && memory.status === 'verified';
  return known && memory.brokenAt === undefined && leaseHolds(memory, now) ? 'sound' : 'broken';
}

function renewed(
  memory: Memory,
  input: MemoryInput,
  lease: { readonly until: string; readonly at: number | undefined },
  readAt: number | undefined,
): void {
  const now = input.clock.now();
  const held = leaseHolds(memory, now);
  beaten(memory, input, lease.until, lease.at ?? now);
  if (!held) {
    memory.brokenAt = now;
    return;
  }
  const { brokenAt } = memory;
  if (readAt === undefined || (brokenAt !== undefined && readAt - brokenAt < BEAT_RETRY_MS)) return;
  memory.brokenAt = undefined;
  memory.proof = { at: readAt, leaseEnd: memory.leaseEnd };
}

export function markLost(memory: Memory): void {
  memory.status = 'lost';
  memory.proof = undefined;
}

export function applied(
  memory: Memory,
  input: MemoryInput,
  step: Step,
  readAt?: number,
): BeatResult {
  const { result } = step;
  memory.proof = undefined;
  if (result.kind === 'beaten') {
    renewed(memory, input, { until: result.leaseUntil, at: step.at }, readAt);
  } else if (result.kind === 'lost') {
    markLost(memory);
    abortLoop(memory, 'ownership lost');
  } else if (result.kind === 'unknown') {
    return unknownRead(memory, input, step);
  } else {
    memory.stopped = true;
    abortLoop(memory, 'claim released');
  }
  return result;
}

function onGrid(now: number, wait: number, gridMs: number): number {
  if (gridMs <= 0) return wait;
  const at = Math.floor((now + wait) / gridMs) * gridMs;
  return at > now ? at - now : wait;
}

function untilNextBeat(memory: Memory, input: MemoryInput): number {
  const every = input.intervalMs ?? BEAT_EVERY_MS;
  if (memory.beatenAt === undefined) return every;
  const rest = memory.beatenAt + every - input.clock.now();
  return onGrid(input.clock.now(), Math.max(0, Math.min(rest, every)), input.gridMs ?? 0);
}

export function beatStands(memory: Memory, input: MemoryInput): boolean {
  if (memory.status === 'unknown' || memory.beatenAt === undefined) return false;
  const age = input.clock.now() - memory.beatenAt;
  return age >= 0 && age < (input.intervalMs ?? BEAT_EVERY_MS) - (input.gridMs ?? 0);
}

export function waitOf(memory: Memory, input: MemoryInput): number {
  const now = input.clock.now();
  if (memory.status !== 'unknown') return untilNextBeat(memory, input);
  if (!ownerWaits(memory.failed)) {
    return retryWait({ base: BEAT_RETRY_MS, now, leaseEnd: memory.leaseEnd });
  }
  return ownerWaitMs({
    base: memory.failures <= QUICK_UNKNOWN_READS ? BEAT_RETRY_MS : input.breakerMs,
    now,
    leaseEnd: memory.leaseEnd,
    retryAt: memory.retryAt,
  });
}
