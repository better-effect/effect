import { map } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import { jobIntervals, jobMemory, tickJobs } from '@better-effect/zf-jobs';
import type { JobMemory, JobPorts, PassView } from '@better-effect/zf-jobs';
import { homeOf } from '@better-effect/zf-model';
import type { WiringContext } from './loop-context.ts';
import { endSession, sendFollowUp, sendOrder } from '@better-effect/zf-sessions';
import { removeRoom, roomPathOf } from '@better-effect/zf-worktrees';
import { instanceOf } from './wiring-leftovers.ts';
import type { EndOutcome, LaunchDeps, SessionDeps } from '@better-effect/zf-sessions';
import type { Steps } from './steps.ts';
import type { WatchOutcome } from './watch-slot.ts';
import { telemetryOf } from './wiring-deps.ts';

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

function endJob(c: WiringContext, session: SessionDeps, slot: string): Op<EndOutcome, StateError> {
  return op<{ errors: StateError }>('wiring-job-end')(async (ctx) => {
    const ended = await ctx.use(
      endSession(session, { slot, next: undefined, deadline: undefined, coreId: c.memory.coreID }),
    );
    const runID = c.cell.get().slots.find((record) => record.slot === slot)?.run?.runId ?? '';
    if (runID === '') return ended;
    const path = roomPathOf(c.plan.mainClone, c.plan.config.worktreesFolder, runID);
    if (ended === 'needs-person' || ended === 'deferred') {
      keepRoom(c, { slot, path, reason: `the harness did not end: ${ended}` });
      return ended;
    }
    const room = await ctx.use(removeRoom(c.git, c.lock, path, { runID, instance: instanceOf(c) }));
    if (room.kind === 'kept') keepRoom(c, { slot, path, reason: room.reason });
    return ended;
  });
}

export function passViewOf(outcome: WatchOutcome): PassView {
  switch (outcome.kind) {
    case 'keep':
    case 'nudge':
      return { kind: 'working' };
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

export function jobPortsOf(c: WiringContext, kit: JobKit): JobPorts {
  const intervals = jobIntervals(c.knowledge.limitsText);
  const agentOf = (slot: string): string =>
    c.cell.get().slots.find((record) => record.slot === slot)?.agentId ?? slot;
  const runOf = (slot: string): string =>
    c.cell.get().slots.find((record) => record.slot === slot)?.run?.runId ?? '';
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
      workerReport: ['node', c.deps.tools.worker],
      otelReport: ['node', c.deps.tools.otel],
      hostRules: c.core.workerRules,
    },
    core: c.core,
    intervals,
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
        followUp: {
          kind: 'nudge',
          runId: input.runId,
          nudge: input.nudge,
          resultFile: input.resultFile,
        },
      }),
    observe: (slot) =>
      map(
        kit.watch({
          slot,
          memory: undefined,
          telemetry: 'no-data',
          now: c.deps.clock.now(),
        }),
        passViewOf,
      ),
    clear: (slot) => endJob(c, kit.session, slot),
    usageOf: (slot) => telemetryOf(c).usage({ agentId: agentOf(slot), runId: runOf(slot) }),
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
