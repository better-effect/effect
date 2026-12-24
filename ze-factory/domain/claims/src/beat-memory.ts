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
import { giveUpDue, leaseEndOf, ownerWaitMs, retryWait } from './beat-lease.ts';
import type { BeatEnd, BeatResult } from './claim-types.ts';

export const QUICK_UNKNOWN_READS = 2;

export interface Step {
  readonly result: BeatResult;
  readonly failed: FailureClass | undefined;
  readonly retryAfterMs?: number | undefined;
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
  proof: OwnerProof | undefined;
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
    proof: undefined,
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

function beaten(memory: Memory, input: MemoryInput, leaseUntil: string): void {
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
  memory.failures += 1;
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

export function standingOf(memory: Memory): OwnerStanding {
  if (memory.status === 'lost') return 'lost';
  return memory.stopped || memory.status !== 'verified' ? 'broken' : 'sound';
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
  const unbroken = readAt !== undefined && readAt < memory.leaseEnd;
  memory.proof = undefined;
  if (result.kind === 'beaten') {
    beaten(memory, input, result.leaseUntil);
    if (unbroken) memory.proof = { at: readAt, leaseEnd: memory.leaseEnd };
  } else if (result.kind === 'lost') {
    markLost(memory);
    abortLoop(memory, 'ownership lost');
  } else if (result.kind === 'unknown') {
    return unknownRead(memory, input, step);
  }
  return result;
}

export function waitOf(memory: Memory, input: MemoryInput): number {
  const now = input.clock.now();
  if (memory.status !== 'unknown') return input.intervalMs ?? BEAT_EVERY_MS;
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
