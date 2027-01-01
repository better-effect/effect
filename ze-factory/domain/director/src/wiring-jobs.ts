import { map } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit, gapUsage, isCodeHarness, valueOp } from '@better-effect/zf-model';
import type { FollowUp, StateError, Usage } from '@better-effect/zf-model';
import { jobIntervals, jobMemory, tickJobs } from '@better-effect/zf-jobs';
import type { JobMemory, JobPorts, JobUsageInput, PassView } from '@better-effect/zf-jobs';
import { homeOf } from '@better-effect/zf-model';
import type { WiringContext } from './loop-context.ts';
import { becomeCodeSlot, endSession, sendFollowUp, sendOrder } from '@better-effect/zf-sessions';
import { isSamePath, removeRoom, roomPathOf } from '@better-effect/zf-worktrees';
import { instanceOf } from './wiring-leftovers.ts';
import type { EndOutcome, LaunchDeps, SessionDeps } from '@better-effect/zf-sessions';
import type { Steps } from './steps.ts';
import type { WatchOutcome } from './watch-slot.ts';
import { afterPosted } from './finish-usage.ts';
import { SOURCE_CONDITION } from './finish-release.ts';
import { rowFor } from './loop-telemetry.ts';
import type { LateDeps } from './finish-usage.ts';
import { usageOfRun } from './wiring-finish.ts';
import { tuningOf } from './wiring-tuning.ts';

export interface JobKit {
  readonly session: SessionDeps;
  readonly launch: LaunchDeps;
  readonly watch: Steps['watchSlot'];
  readonly stand: Steps['standOnBase'];
}

function keepRoom(
  c: WiringContext,
  input: { readonly slot: string; readonly path: string; readonly reason: string },
): void {
  c.deps.log.event({
    slot: input.slot,
    event: 'room-kept',
    detail: { path: input.path, reason: input.reason },
  });
}

function clearRoom(
  c: WiringContext,
  input: { readonly slot: string; readonly path: string; readonly runID: string },
): Op<void, StateError> {
  const { slot, runID } = input;
  const place = input.path;
  return op<{ errors: StateError }>('wiring-job-room')(async (ctx) => {
    const trees = await ctx.use(attemptGit(c.git.worktrees()));
    if (trees.ok && !trees.value.some((tree) => isSamePath(tree.path, place))) return;
    const room = await ctx.use(
      removeRoom(c.git, c.lock, place, { runID, instance: instanceOf(c) }),
    );
    if (room.kind === 'kept') keepRoom(c, { slot, path: place, reason: room.reason });
  });
}

function endWithChange(
  c: WiringContext,
  session: SessionDeps,
  slot: string,
): Op<EndOutcome, StateError> {
  return op<{ errors: StateError }>('wiring-job-end-session')(async (ctx) => {
    const next = c.memory.pending.get(slot);
    const ended = await ctx.use(
      endSession(session, { slot, next, deadline: undefined, coreId: c.memory.coreID }),
    );
    if (next === undefined || !isCodeHarness(next.harness)) return ended;
    const record = c.cell.get().slots.find((each) => each.slot === slot);
    if (ended === 'ended' || record?.terminal === null) {
      await ctx.use(becomeCodeSlot(session, slot, next));
    }
    return ended;
  });
}

function endJob(c: WiringContext, session: SessionDeps, slot: string): Op<EndOutcome, StateError> {
  return op<{ errors: StateError }>('wiring-job-end')(async (ctx) => {
    const ended = await ctx.use(endWithChange(c, session, slot));
    const runID = c.cell.get().slots.find((record) => record.slot === slot)?.run?.runId ?? '';
    if (runID === '') return ended;
    c.memory.watch.delete(runID);
    const path = roomPathOf(c.plan.mainClone, c.plan.config.worktreesFolder, runID);
    if (ended === 'needs-person' || ended === 'deferred') {
      keepRoom(c, { slot, path, reason: `the harness did not end: ${ended}` });
      return ended;
    }
    await ctx.use(clearRoom(c, { slot, path, runID }));
    return ended;
  });
}

export function passViewOf(outcome: WatchOutcome): PassView {
  switch (outcome.kind) {
    case 'keep':
      return { kind: 'working' };
    case 'nudge':
      return { kind: 'turn-ended' };
    case 'blocked':
      return { kind: 'blocked' };
    case 'turn-ended':
      return { kind: 'turn-ended' };
    case 'end':
      return outcome.cause === 'session-lost'
        ? { kind: 'lost' }
        : { kind: 'stuck', why: outcome.cause };
    default:
      return outcome satisfies never;
  }
}

function lateDepsOf(c: WiringContext): LateDeps {
  return {
    clock: c.deps.clock,
    log: c.deps.log,
    tracker: c.tracker,
    usageUnknown: c.memory.usageUnknown,
    stopping: () => c.memory.signal.kind !== 'none',
    later: (key, work) => {
      c.memory.start(key, work);
    },
  };
}

function jobUsageOf(c: WiringContext, input: JobUsageInput): Op<Usage> {
  const record = c.cell.get().slots.find((each) => each.slot === input.slot);
  if (record === undefined) {
    return valueOp(gapUsage('no-slot', c.plan.pricesChecked));
  }
  return usageOfRun(c, {
    agentId: record.agentId,
    harness: record.harness,
    model: record.model,
    run: input.run,
    endedAt: input.endedAt,
  });
}

function observeJob(c: WiringContext, kit: JobKit, slot: string): Op<PassView, StateError> {
  return op<{ errors: StateError }>('wiring-job-observe')(async (ctx) => {
    const record = c.cell.get().slots.find((each) => each.slot === slot);
    const runID = record?.run?.runId;
    const now = c.deps.clock.now();
    const outcome = await ctx.use(
      kit.watch({
        slot,
        memory: runID === undefined ? undefined : c.memory.watch.get(runID),
        telemetry:
          record === undefined ? 'no-data' : rowFor(c.memory.telemetry, record.agentId, now),
        now,
      }),
    );
    if (runID !== undefined && outcome.kind !== 'end') c.memory.watch.set(runID, outcome.memory);
    return passViewOf(outcome);
  });
}

export function jobFollowUpOf(input: Parameters<JobPorts['nudge']>[0]): FollowUp {
  return input.problemsFile === undefined
    ? { kind: 'nudge', runId: input.runId, nudge: input.nudge, resultFile: input.resultFile }
    : { kind: 'refused', runId: input.runId, round: input.nudge, file: input.problemsFile };
}

export function jobPortsOf(c: WiringContext, kit: JobKit): JobPorts {
  const intervals = jobIntervals(c.knowledge.limitsText, c.deps.jobPlugins);
  return {
    state: c.cell,
    tracker: c.tracker,
    git: c.git,
    clock: c.deps.clock,
    log: c.deps.log,
    exec: c.deps.exec,
    files: c.deps.files,
    config: {
      mainClone: c.plan.mainClone,
      home: homeOf(c.deps.env, c.deps.host.userHome),
      jobTasks: c.plan.config.jobTasks,
      workerReport: ['node', SOURCE_CONDITION, c.deps.tools.worker],
      otelReport: ['node', SOURCE_CONDITION, c.deps.tools.otel],
      hostRules: c.core.workerRules,
    },
    core: c.core,
    board: c.deps.board(c.plan.repository, c.plan.config.trustedLogins, c.tracker).board,
    facts: {
      repository: c.plan.repository,
      limitsText: c.knowledge.limitsText,
      config: c.plan.config,
      flags: c.plan.flags,
    },
    signals: { stalledAt: () => c.memory.candidates.stall.said?.at },
    plugins: c.deps.jobPlugins,
    archiveSnapshot: c.deps.archiveSnapshot,
    offlineExec: c.deps.offlineExec,
    offline: {
      author: c.deps.env['ZF_REPLAY_AUTHOR'] ?? '',
      evaluator: c.deps.env['ZF_REPLAY_EVALUATOR'] ?? '',
      socket: c.deps.env['ZF_REPLAY_SOCKET'] ?? '/var/run/docker.sock',
    },
    intervals,
    parkPolicy: tuningOf(c).jobPark,
    failedPasses: tuningOf(c).failedPasses,
    send: (input) =>
      sendOrder(kit.launch, {
        slot: input.slot,
        ownership: 'own',
        coreId: c.memory.coreID,
        order: { line: input.line, file: input.file },
      }),
    nudge: (input) =>
      sendFollowUp(kit.launch, {
        slot: input.slot,
        ownership: 'own',
        coreId: c.memory.coreID,
        followUp: jobFollowUpOf(input),
      }),
    observe: (slot) => observeJob(c, kit, slot),
    clear: (slot) => endJob(c, kit.session, slot),
    usageOf: (input) => jobUsageOf(c, input),
    tracePosted: (trace) => afterPosted(lateDepsOf(c), trace),
    standOnBase: () =>
      map(kit.stand({ startSha: c.cell.get().startSha }), (stand) => stand.mainSha),
  };
}

export function tickJobsOf(ports: JobPorts, memory: JobMemory = jobMemory()): Steps['tickJobs'] {
  return (input): Op<void, StateError> =>
    op<{ errors: StateError }>('wiring-tick-jobs')(async (ctx) => {
      await ctx.use(tickJobs(ports, { memory, retiring: new Set(input.retiring) }));
    });
}

export function reportMissingLimits(c: WiringContext, ports: JobPorts): void {
  for (const job of ports.intervals.missing) {
    c.deps.log.event({ slot: job, event: 'limit-missing' });
  }
}
