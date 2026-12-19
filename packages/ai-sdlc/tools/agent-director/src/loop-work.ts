import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { messageOf } from './errors.ts';
import type { StateError } from './errors.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { prepareClaimed } from './loop-finish.ts';
import { startBeatOf } from './loop-finish.ts';
import { slotTask } from './loop-slot.ts';
import { MAX_WORKERS, RETRY_START_EVERY_MS } from './model.ts';
import type { SlotRecord } from './model.ts';
import { TELEMETRY_EVERY_MS } from './telemetry.ts';
import { herdrHealthOf } from './watch.ts';

export const SUMMARY_TOKEN = 'summary';
const HEALTH_MISSED = 1;

function stoppingNow(memory: LoopMemory): boolean {
  return memory.signal.kind === 'now';
}

function freeNeeds(record: SlotRecord, memory: LoopMemory, now: number): boolean {
  if (record.session.state === 'used') return record.run === null;
  if (record.session.state !== 'not-started' || memory.signal.kind !== 'none') return false;
  const last = memory.lastTry.get(record.slot);
  return last === undefined || now - last >= RETRY_START_EVERY_MS;
}

function needsTask(record: SlotRecord, memory: LoopMemory, now: number): boolean {
  if (memory.tasks.has(record.slot) || record.role !== 'worker' || stoppingNow(memory)) {
    return false;
  }
  switch (record.phase) {
    case 'free':
      return freeNeeds(record, memory, now);
    case 'claimed':
    case 'ordered':
    case 'launched':
      return memory.signal.kind === 'none';
    case 'running':
    case 'finishing':
      return true;
    default:
      return record.phase satisfies never;
  }
}

export function launchWork(context: LoopContext, memory: LoopMemory): void {
  const now = context.deps.clock.now();
  for (const record of context.cell.get().slots) {
    if (memory.tasks.size >= MAX_WORKERS) return;
    if (!needsTask(record, memory, now)) continue;
    if (record.phase === 'free' && record.session.state === 'not-started') {
      memory.lastTry.set(record.slot, now);
    }
    memory.start(record.slot, slotTask(record, memory, context));
  }
}

export function claimStep(context: LoopContext, memory: LoopMemory): Op<void, StateError> {
  return op<{ errors: StateError }>('loop-claim')(async (task) => {
    if (memory.signal.kind !== 'none' || context.cell.get().hold !== null) return;
    const picked = await task.use(
      context.steps.claimForFreeSlots({
        now: context.deps.clock.now(),
        exclude: [...memory.retiring, ...memory.tasks.keys()],
      }),
    );
    memory.fatal = picked.fatal;
    if (picked.boardFailure !== undefined) {
      context.deps.log.warn(`contribute: the board could not be read (${picked.boardFailure})`);
    }
    for (const claimed of picked.claimed) {
      if (memory.tasks.has(claimed.slot)) continue;
      startBeatOf(context, memory, claimed);
      memory.start(claimed.slot, prepareClaimed(context, memory, claimed));
    }
  });
}

export function launchJobs(context: LoopContext, memory: LoopMemory): void {
  if (stoppingNow(memory) || memory.jobsTask !== undefined) return;
  memory.jobsTask = memory.spawn(
    op('loop-jobs')(async (task) => {
      const ticked = await task.use(settle(context.steps.tickJobs({ retiring: memory.retiring })));
      if (ticked.kind === 'failure' || ticked.kind === 'defect') {
        context.deps.log.warn(`contribute: a job tick failed: ${messageOf(ticked)}`);
      }
      memory.jobsTask = undefined;
    }),
  );
}

export function launchTelemetry(context: LoopContext, memory: LoopMemory): void {
  const now = context.deps.clock.now();
  const runs = context.cell
    .get()
    .slots.flatMap((record) =>
      record.run !== null && record.phase === 'running'
        ? [{ agentId: record.agentId, runId: record.run.runId }]
        : [],
    );
  if (runs.length === 0 || memory.telemetryTask !== undefined) return;
  if (memory.telemetry !== undefined && now - memory.telemetry.at < TELEMETRY_EVERY_MS) return;
  memory.telemetryTask = memory.spawn(
    op('loop-telemetry')(async (task) => {
      const read = await task.use(settle(context.steps.readTelemetry({ runs })));
      if (read.kind === 'ok') memory.telemetry = { at: context.deps.clock.now(), rows: read.value };
      memory.telemetryTask = undefined;
    }),
  );
}

export function healthStep(context: LoopContext, memory: LoopMemory): Op<boolean> {
  return op('loop-health')(async (task) => {
    const missed = Math.max(0, ...[...memory.watch.values()].map((watch) => watch.missedTicks));
    memory.missedTicks = missed;
    if (missed < HEALTH_MISSED) {
      memory.serverDownSince = undefined;
      return false;
    }
    const now = context.deps.clock.now();
    const asked = await task.use(settle(context.herdr.serverRuns()));
    const serverRuns = asked.kind === 'ok' ? asked.value : undefined;
    if (serverRuns === false && memory.serverDownSince === undefined) memory.serverDownSince = now;
    if (serverRuns === true) memory.serverDownSince = undefined;
    const health = herdrHealthOf({
      missedTicks: missed,
      serverRuns,
      serverDownSince: memory.serverDownSince,
      now,
    });
    if (health.kind === 'silent' && health.first) {
      context.deps.log.event({ event: 'herdr-silent', detail: { missedTicks: missed } });
    }
    return health.kind === 'server-down';
  });
}

function summaryOf(record: SlotRecord): string {
  return record.run === null
    ? record.phase
    : `#${String(record.run.issue)} ${record.run.state} ${record.phase}`;
}

export function refreshTokens(context: LoopContext, memory: LoopMemory): Op<void> {
  return op('loop-tokens')(async (task) => {
    for (const record of context.cell.get().slots) {
      const place = record.herdr;
      const summary = summaryOf(record);
      if (place === null || memory.shown.get(record.slot) === summary) continue;
      memory.shown.set(record.slot, summary);
      await task.use(settle(context.herdr.setToken(place.paneId, SUMMARY_TOKEN, summary)));
    }
  });
}
