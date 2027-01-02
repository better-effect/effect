import { all } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import {
  CORE_LABELS,
  DEFAULT_START,
  MINUTE_MS,
  TELEMETRY_EVERY_MS,
  isCodeHarness,
  messageOf,
  RETRY_START_EVERY_MS,
  runnerHeld,
  slotParked,
  vendorHeld,
} from '@better-effect/zf-model';
import type { DirectorState, HoldRecord, StateError, SlotRecord } from '@better-effect/zf-model';
import { recoveredClaimed, slotReady } from '@better-effect/zf-claims';
import { holdsOf, patchSlot, slotOf } from '@better-effect/zf-state';
import type { Claimed, ClaimTick } from '@better-effect/zf-claims';
import { problemOf, stateBroken } from './loop-contain.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { prepareClaimed, startBeatOf } from './loop-finish.ts';
import { countOf } from './loop-run.ts';
import { teamChanging, teamWaits } from './reload-team.ts';
import { slotTask } from './loop-slot.ts';
import { finishWaitOver } from './finish-retry.ts';
import { FIRST_CLAIM, noteStartTiming } from './start-timing.ts';
import { noteClaimTimes, noteWalkStep, passMeter } from './pass-times.ts';
import { claimsWait } from './gh-note.ts';
import { coreHealthOf } from './watch.ts';
import type { CoreHealth } from './watch.ts';

const HEALTH_MISSED = 1;
export const LABEL_WIDTH = 8;
export const CLAIM_TICK_LIMIT_MS = 300_000;

function stoppingNow(memory: LoopMemory): boolean {
  return memory.signal.kind === 'now';
}

function freeNeeds(record: SlotRecord, memory: LoopMemory, now: number): boolean {
  if (record.session.state === 'used') return record.run === null;
  if (record.session.state !== 'not-started' || memory.signal.kind !== 'none') return false;
  const last = memory.lastTry.get(record.slot);
  return last === undefined || now - last >= RETRY_START_EVERY_MS;
}

function drivenInPeace(phase: SlotRecord['phase'], memory: LoopMemory): boolean {
  if (memory.signal.kind !== 'none') return false;
  return phase === 'ordered' || memory.claimTask === undefined;
}

function slotBusy(slot: string, memory: LoopMemory): boolean {
  return memory.tasks.has(slot) || teamChanging(memory, slot);
}

function needsTask(record: SlotRecord, memory: LoopMemory, now: number): boolean {
  if (slotBusy(record.slot, memory) || record.role !== 'worker' || stoppingNow(memory)) {
    return false;
  }
  switch (record.phase) {
    case 'free':
      return freeNeeds(record, memory, now);
    case 'claimed':
    case 'ordered':
      return drivenInPeace(record.phase, memory);
    case 'launched':
    case 'running':
      return true;
    case 'finishing':
      return finishWaitOver(memory, record.slot, now);
    default:
      return record.phase satisfies never;
  }
}

function canRecoverJob(context: LoopContext, memory: LoopMemory, record: SlotRecord): boolean {
  if (record.phase !== 'free' || record.session.state !== 'not-started') return false;
  if (memory.signal.kind !== 'none' || memory.retiring.includes(record.slot)) return false;
  if (teamChanging(memory, record.slot)) return false;
  const state = context.cell.get();
  const holds = holdsOf(state);
  const held = slotParked(holds, record.slot) || vendorHeld(holds, record.harness);
  return state.hold === null && !held && !vendorHeld(holds, record.vendor);
}

function clearCode(original: SlotRecord, live: SlotRecord): SlotRecord {
  const same = live.role === original.role && live.harness === original.harness;
  const waiting = same && isCodeHarness(live.harness) && live.phase === 'free';
  const open = waiting && live.session.state === 'not-started';
  return open ? { ...live, session: { ...live.session, state: 'cleared' } } : live;
}

function startJob(context: LoopContext, memory: LoopMemory, record: SlotRecord): void {
  const now = context.deps.clock.now();
  if (memory.tasks.has(record.slot) || !canRecoverJob(context, memory, record)) return;
  if (!freeNeeds(record, memory, now)) return;
  memory.lastTry.set(record.slot, now);
  memory.start(
    record.slot,
    op<{ errors: StateError }>('job-recover')(async (task) => {
      const current = slotOf(context.cell.get(), record.slot);
      if (current === undefined) return;
      if (current.role !== record.role || current.harness !== record.harness) return;
      if (!canRecoverJob(context, memory, current)) return;
      const step: Op<unknown, StateError> = isCodeHarness(current.harness)
        ? patchSlot(context.cell, current.slot, (live) => clearCode(record, live))
        : context.steps.retryStart({ slot: current.slot, coreId: memory.coreID });
      const ended = await task.use(settle(step));
      if (ended.kind === 'ok') return;
      context.deps.log.warn(`contribute: a job start failed: ${messageOf(ended)}`);
    }),
  );
}

export function launchSlot(context: LoopContext, memory: LoopMemory, record: SlotRecord): void {
  if (record.role !== 'worker') {
    startJob(context, memory, record);
    return;
  }
  const now = context.deps.clock.now();
  if (!needsTask(record, memory, now)) return;
  if (record.phase === 'free' && record.session.state === 'not-started') {
    if (vendorHeld(holdsOf(context.cell.get()), record.harness)) return;
    memory.lastTry.set(record.slot, now);
  }
  memory.start(record.slot, slotTask(record, memory, context));
}

export function launchWork(context: LoopContext, memory: LoopMemory): void {
  for (const record of context.cell.get().slots) launchSlot(context, memory, record);
}

export function launchFree(context: LoopContext, memory: LoopMemory): void {
  for (const record of context.cell.get().slots) {
    if (record.phase === 'free') launchSlot(context, memory, record);
  }
}

export function claimOnReady(context: LoopContext): boolean {
  return (context.plan.config.start ?? DEFAULT_START).claimOnReady;
}

function goesOn(context: LoopContext, memory: LoopMemory): boolean {
  return claimOnReady(context) && !memory.ending && !memory.resuming;
}

function hasReadySlot(context: LoopContext, memory: LoopMemory): boolean {
  return context.cell
    .get()
    .slots.some(
      (record) =>
        slotReady(record) &&
        !slotBusy(record.slot, memory) &&
        !memory.retiring.includes(record.slot),
    );
}

function mayUseOldBoard(context: LoopContext, memory: LoopMemory): boolean {
  if (!memory.claimFirst.on || memory.claimFirst.walked) return false;
  return claimOnReady(context) ? hasReadySlot(context, memory) : memory.tick === 0;
}

function launchClaimed(context: LoopContext, memory: LoopMemory): void {
  if (memory.tick === 0) return;
  for (const record of context.cell.get().slots) {
    if (record.phase === 'claimed') launchSlot(context, memory, record);
  }
}

function resumedStep(context: LoopContext, memory: LoopMemory, names: readonly string[]): void {
  for (const name of names) {
    const record = slotOf(context.cell.get(), name);
    if (record?.run === undefined || record.run === null || memory.beats.has(name)) continue;
    startBeatOf(context, memory, recoveredClaimed(record, record.run));
  }
}

function startClaimed(context: LoopContext, memory: LoopMemory, claimed: Claimed): void {
  if (memory.tasks.has(claimed.slot)) return;
  const walked = { slot: claimed.slot, issue: claimed.issue };
  noteStartTiming(context, memory, FIRST_CLAIM, walked, memory.walkAt);
  startBeatOf(context, memory, claimed);
  if (memory.signal.kind === 'none') {
    memory.start(claimed.slot, prepareClaimed(context, memory, claimed));
  }
}

function claimedStep(
  context: LoopContext,
  memory: LoopMemory,
  picked: ClaimTick,
  early: ReadonlySet<string>,
): void {
  memory.fatal = picked.fatal ?? memory.fatal;
  if (picked.boardFailure !== undefined) {
    context.deps.log.warn(`contribute: the board could not be read (${picked.boardFailure})`);
  }
  for (const claimed of picked.claimed) {
    if (!early.has(claimed.slot)) startClaimed(context, memory, claimed);
  }
  resumedStep(context, memory, picked.resumed);
}

function claimFailed(
  context: LoopContext,
  memory: LoopMemory,
  result: Result<ClaimTick, StateError>,
): void {
  const problem = problemOf(result);
  if (problem === undefined) return;
  if (stateBroken(context)) {
    memory.fault = `claim: ${problem}`;
    return;
  }
  context.deps.log.warn(`contribute: the claim step failed: ${problem}`);
  context.deps.log.event({ event: 'claim-tick-failed', detail: { problem } });
}

function firstBoardAgeMs(context: LoopContext): number {
  return (context.plan.config.start ?? DEFAULT_START).boardMaxAgeMinutes * MINUTE_MS;
}

export function launchClaim(context: LoopContext, memory: LoopMemory): void {
  if (memory.claimTask !== undefined || teamWaits(memory)) return;
  const state = context.cell.get();
  if (memory.signal.kind !== 'none' || state.hold !== null) return;
  if (runnerHeld(holdsOf(state))) return;
  const startedAt = context.deps.clock.now();
  const early = new Set<string>();
  const first = mayUseOldBoard(context, memory);
  if (first) memory.claimFirst.walked = true;
  memory.walkAt ??= startedAt;
  noteStartTiming(context, memory, 'walk-started');
  memory.claimTask = memory.spawn(
    op('loop-claim')(async (task) => {
      const keepGoing = (): boolean =>
        memory.signal.kind === 'none' &&
        countOf(context.deps) === 0 &&
        context.deps.clock.now() < startedAt + CLAIM_TICK_LIMIT_MS;
      const meter = passMeter(context.deps.clock);
      const result = await task.use(
        settle(
          context.steps.claimForFreeSlots({
            meter,
            onStep: (step) => {
              noteWalkStep(context, memory, { meter, step });
            },
            now: startedAt,
            resumeOnly: claimsWait(context.tracker.budget?.()),
            exclude: [...memory.retiring, ...memory.reload.team.changing, ...memory.tasks.keys()],
            keepGoing,
            ...(first ? { first: { boardAgeMs: firstBoardAgeMs(context) } } : {}),
            onClaimed: (claimed) => {
              early.add(claimed.slot);
              startClaimed(context, memory, claimed);
            },
          }),
        ),
      );
      if (result.kind === 'ok') claimedStep(context, memory, result.value, early);
      else claimFailed(context, memory, result);
      noteClaimTimes(context, meter, result.kind === 'ok' ? result.value.claimed.length : 0);
      memory.claimTask = undefined;
      if (goesOn(context, memory)) launchClaimed(context, memory);
      if (!memory.freedInClaim) return;
      memory.freedInClaim = false;
      claimSoon(context, memory);
      memory.wake.wake();
    }),
  );
}

export function claimSoon(context: LoopContext, memory: LoopMemory): void {
  if (!goesOn(context, memory) || countOf(context.deps) > 0) return;
  if (!hasReadySlot(context, memory)) return;
  if (memory.claimTask === undefined) launchClaim(context, memory);
  else memory.freedInClaim = true;
}

export function launchJobs(context: LoopContext, memory: LoopMemory): void {
  if (stoppingNow(memory) || memory.jobsTask !== undefined || teamWaits(memory)) return;
  memory.jobsTask = memory.spawn(
    op('loop-jobs')(async (task) => {
      const ticked = await task.use(
        settle(
          context.steps.tickJobs({
            retiring: [...memory.retiring, ...memory.reload.team.changing],
          }),
        ),
      );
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

function timeNow(context: LoopContext): number {
  const { clock } = context.deps;
  return clock.monotonic === undefined ? clock.now() : clock.monotonic();
}

export function missedOf(state: DirectorState, memory: LoopMemory): number {
  const live = new Map(
    state.slots.flatMap((slot) => (slot.run === null ? [] : [[slot.run.runId, slot.phase]])),
  );
  let missed = 0;
  for (const [runID, watch] of memory.watch) {
    const phase = live.get(runID);
    if (phase === undefined) memory.watch.delete(runID);
    else if (phase === 'running') missed = Math.max(missed, watch.missedTicks);
  }
  return missed;
}

function noteSilence(context: LoopContext, health: CoreHealth, missed: number): void {
  if (health.kind !== 'silent' || !health.first) return;
  context.deps.log.event({ event: 'core-silent', detail: { missedTicks: missed } });
}

export function healthStep(context: LoopContext, memory: LoopMemory): Op<string | undefined> {
  return op('loop-health')(async (task) => {
    const missed = missedOf(context.cell.get(), memory);
    const moved = missed !== memory.missedTicks;
    memory.missedTicks = missed;
    if (missed < HEALTH_MISSED) {
      memory.coreDownSince = undefined;
      return undefined;
    }
    const now = timeNow(context);
    const asked = await task.use(settle(context.core.answers()));
    const coreRuns = asked.kind === 'ok' ? asked.value : false;
    if (!coreRuns && memory.coreDownSince === undefined) memory.coreDownSince = now;
    if (coreRuns) memory.coreDownSince = undefined;
    const coreDownMs = context.plan.config.breakers.coreDownSeconds * 1000;
    const health = coreHealthOf({
      missedTicks: missed,
      coreRuns,
      coreDownSince: memory.coreDownSince,
      coreDownMs,
      now,
    });
    if (moved) noteSilence(context, health, missed);
    if (health.kind !== 'core-down') return undefined;
    const seconds = Math.floor((now - (memory.coreDownSince ?? now)) / 1000);
    return `${context.core.name} does not answer: ${String(missed)} missed ticks, ${String(seconds)} s down`;
  });
}

function summaryOf(record: SlotRecord, holds: readonly HoldRecord[]): string {
  if (slotParked(holds, record.slot)) {
    const cause = holds.find((each) => each.scope === `slot:${record.slot}`)?.cause;
    return `parked: ${cause ?? 'wait'}`;
  }
  const wide = holds.find(
    (each) => each.scope === 'runner' || each.scope === `vendor:${record.harness}`,
  );
  if (wide !== undefined) return `held: ${wide.cause}`;
  return record.run === null
    ? record.phase
    : `#${String(record.run.issue)} ${record.run.state} ${record.phase}`;
}

export function refreshSummaries(context: LoopContext, memory: LoopMemory): Op<void> {
  return op('loop-tokens')(async (task) => {
    const holds = holdsOf(context.cell.get());
    const labels: Op<unknown>[] = [];
    for (const record of context.cell.get().slots) {
      const place = record.terminal;
      const summary = summaryOf(record, holds);
      if (place === null || memory.shown.get(record.slot) === summary) continue;
      memory.shown.set(record.slot, summary);
      const label = context.core.label(record.slot, { [CORE_LABELS.summary]: summary });
      labels.push(op('loop-label')(async (one) => one.use(settle(label))));
    }
    await task.use(all(labels, { concurrency: LABEL_WIDTH }));
  });
}
