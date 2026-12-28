import { all, timeout } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { QueuePlace } from '@better-effect/zf-heavy-queue';
import { EXIT } from '@better-effect/zf-model';
import type { DirectorState, SlotRecord } from '@better-effect/zf-model';
import type { DirectorEnd, LoopContext, LoopMemory } from './loop-context.ts';
import { abortPool } from './pool-state.ts';
import { quietSlots } from './loop-results.ts';
import { writeResume } from './resume-file.ts';
import type { LiveClaim, StopSignal } from './steps.ts';
import { detachedOf, placesAtStop } from './loop-jobs.ts';
import { keepJobs } from './stop-seams.ts';

export const RESUME_DEADLINE_MS = 10_000;
export const RESUME_WRITE_MS = 1_500;
export const RESUME_WIDTH = 6;
export const LEASE_FLOOR_MS = 900_000;
export const UPDATE_LEASE_FLOOR_MS = 1_200_000;

interface Stoppable {
  readonly done: Promise<unknown>;
  readonly abort: (reason?: unknown) => void;
}

export function noteStop(context: LoopContext, signal: StopSignal): void {
  context.deps.log.event({
    event: 'stop-asked',
    detail: { kind: signal.kind, by: signal.by ?? 'runner', why: signal.why },
  });
}

function stoppables(memory: LoopMemory): readonly Stoppable[] {
  const single = [
    memory.claimTask,
    memory.jobsTask,
    memory.housekeepingTask,
    memory.holdTask,
    memory.telemetryTask,
    memory.startBeat.task,
    memory.ahead.task,
    memory.pool.task,
  ];
  return [
    ...memory.tasks.values(),
    ...single.flatMap((task) => (task === undefined ? [] : [task])),
  ];
}

function abortAll(memory: LoopMemory): readonly Stoppable[] {
  const tasks = stoppables(memory);
  for (const entry of memory.ahead.entries.values()) entry.flag.aborted = true;
  abortPool(memory.pool);
  for (const task of tasks) task.abort('stop resume');
  return tasks;
}

function settledTasks(tasks: readonly Stoppable[]): Op<void> {
  return op('resume-stop-tasks')(async () => {
    await Promise.allSettled(tasks.map(async (task) => task.done));
  });
}

function leaseEnd(slot: SlotRecord): number {
  const end = Date.parse(slot.run?.leaseUntil ?? '');
  return Number.isNaN(end) ? 0 : end;
}

function claimsOf(state: DirectorState): readonly SlotRecord[] {
  return state.slots.filter(
    ({ role, run }) =>
      role === 'worker' && run?.finish.released === false && run.claimCommentId !== null,
  );
}

function floorOf(signal: StopSignal): number {
  return signal.reason === 'self-update' ? UPDATE_LEASE_FLOOR_MS : LEASE_FLOOR_MS;
}

function extended(context: LoopContext, memory: LoopMemory): Op<number> {
  return op('resume-stop-extend')(async (task) => {
    const floor = context.deps.clock.now() + floorOf(memory.signal);
    const due = claimsOf(context.cell.get())
      .filter((slot) => leaseEnd(slot) < floor)
      .toSorted((a, b) => leaseEnd(a) - leaseEnd(b));
    const beats = due.flatMap((slot) => {
      const beat = memory.beats.get(slot.slot);
      return beat === undefined ? [] : [settle(beat.beatNow())];
    });
    const done = await task.use(all(beats, { concurrency: RESUME_WIDTH }));
    return done.filter((each) => each.kind === 'ok' && each.value.kind === 'beaten').length;
  });
}

function halted(context: LoopContext, memory: LoopMemory): Op<number | undefined> {
  return op('resume-stop-halted')(async (task) => {
    keepJobs(context.deps, 'resume');
    const tasks = abortAll(memory);
    const work = all({ tasks: settledTasks(tasks), beaten: extended(context, memory) });
    const done = await task.use(settle(timeout(work, RESUME_DEADLINE_MS - RESUME_WRITE_MS)));
    if (done.kind === 'ok') return done.value.beaten;
    context.deps.log.event({
      event: 'resume-stop-cut',
      detail: { limitMs: RESUME_DEADLINE_MS, tasks: [...memory.tasks.keys()] },
    });
    return undefined;
  });
}

function placesLeft(context: LoopContext): readonly QueuePlace[] {
  const { deps, heavy } = context;
  if (heavy === undefined) return [];
  return placesAtStop(heavy, detachedOf(context.plan.config, deps));
}

function saved(context: LoopContext, queue: readonly QueuePlace[]): Op<void> {
  return op('resume-stop-saved')(async (task) => {
    const { cell, deps, tracker } = context;
    const state = cell.get();
    const data = {
      startId: state.startId,
      at: deps.clock.now(),
      pausedUntil: tracker.pausedUntil?.() ?? {},
      queue,
    };
    const unheld = (next: DirectorState): DirectorState =>
      next.hold?.by === 'sweep-log' ? next : { ...next, hold: null };
    const done = await task.use(
      settle(timeout(all([cell.update(unheld), writeResume(deps, data)]), RESUME_WRITE_MS)),
    );
    if (done.kind !== 'ok' || cell.health().kind !== 'ok') {
      deps.log.event({ event: 'resume-state-not-written' });
    }
  });
}

export function resumeClaimLine(claim: LiveClaim): string {
  return `contribute: the run of #${String(claim.issue)} goes on. Its claim stays live until ${claim.leaseUntil}, and the next start takes it back.`;
}

function linesOf(state: DirectorState): readonly string[] {
  const claims = claimsOf(state).flatMap(({ run }) =>
    run === null ? [] : [{ issue: run.issue, ref: run.claimRef, leaseUntil: run.leaseUntil }],
  );
  return [
    `contribute: stopped for a resume. ${String(claims.length)} runs wait for the next start.`,
    ...claims.map(resumeClaimLine),
  ];
}

export function resumeStop(
  context: LoopContext,
  memory: LoopMemory,
  signal: StopSignal,
): Op<DirectorEnd> {
  return op('resume-stop')(async (task) => {
    const { clock, log } = context.deps;
    const startedAt = clock.now();
    memory.resuming = true;
    memory.stopAskedAt ??= startedAt;
    quietSlots(memory);
    memory.signal = signal;
    noteStop(context, signal);
    log.line(
      'contribute',
      `stopping for a resume (${signal.why}). The runs stay in their sessions.`,
    );
    const places = placesLeft(context);
    const beaten = await task.use(halted(context, memory));
    for (const beat of memory.beats.values()) beat.stop();
    await task.use(saved(context, places));
    const lines = linesOf(context.cell.get());
    log.event({
      event: 'resume-stopped',
      detail: {
        ms: clock.now() - startedAt,
        runs: lines.length - 1,
        beaten: beaten ?? 0,
        cut: beaten === undefined,
      },
    });
    const { moveTo } = memory.selfUpdate;
    return signal.reason === 'self-update'
      ? {
          exit: EXIT.resume,
          reason: 'self-update',
          lines,
          ...(moveTo === undefined ? {} : { moveTo }),
        }
      : { exit: EXIT.resume, reason: 'resume', lines };
  });
}
