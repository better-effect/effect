import { map } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import { jobIntervals, jobMemory, tickJobs } from '@better-effect/zf-jobs/internal/jobs.ts';
import type { JobMemory, JobPorts, PassView } from '@better-effect/zf-jobs/internal/jobs.ts';
import { homeOf } from '@better-effect/zf-model/internal/model.ts';
import type { WiringContext } from './loop-context.ts';
import { clearSession } from '@better-effect/zf-sessions/internal/session-clear.ts';
import type { LaunchDeps } from '@better-effect/zf-sessions/internal/launch-kit.ts';
import { sendFollowUp, sendOrder } from '@better-effect/zf-sessions/internal/launch.ts';
import type { SessionDeps } from '@better-effect/zf-sessions/internal/session-kit.ts';
import type { Steps } from './steps.ts';
import type { WatchOutcome } from './watch-slot.ts';
import { telemetryOf } from './wiring-deps.ts';

export interface JobKit {
  readonly session: SessionDeps;
  readonly launch: LaunchDeps;
  readonly watch: Steps['watchSlot'];
  readonly stand: Steps['standOnBase'];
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
    clear: (slot, proofText) =>
      clearSession(kit.session, {
        slot,
        proofText,
        next: undefined,
        deadline: undefined,
        coreId: c.memory.coreID,
      }),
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
