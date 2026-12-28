import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { heavyOf, queuedExec } from '@better-effect/zf-heavy-queue';
import type { HeavyQueue, QueuePlace, QueuedOwner } from '@better-effect/zf-heavy-queue';
import { DEFAULT_DETACHED_JOBS } from '@better-effect/zf-model';
import type { DirectorConfig, ExecError, StateError } from '@better-effect/zf-model';
import type {
  Exec,
  HeavyJobOwner,
  HeavyJobRun,
  HeavyJobs,
  HeavyKind,
  HeavyLanes,
  LaneGroup,
} from '@better-effect/zf-ports';
import type { LoopDeps, WiringContext } from './loop-context.ts';

export function detachedOf(
  config: Pick<DirectorConfig, 'detachedJobs'>,
  deps: Pick<LoopDeps, 'jobs'>,
): HeavyJobs | undefined {
  return (config.detachedJobs ?? DEFAULT_DETACHED_JOBS).enabled ? deps.jobs : undefined;
}

function runsDetached(kind: HeavyKind): kind is HeavyJobOwner['kind'] {
  return kind === 'gate' || kind === 'prepare';
}

export function placesAtStop(
  queue: Pick<HeavyQueue, 'places'>,
  jobs: HeavyJobs | undefined,
): readonly QueuePlace[] {
  return queue.places?.((kind) => jobs === undefined || !runsDetached(kind)) ?? [];
}

export function runExecOf(
  queue: HeavyQueue,
  owner: QueuedOwner,
  exec: Exec,
  input: { readonly jobs: HeavyJobs | undefined; readonly run: HeavyJobRun },
): Exec {
  const { jobs, run } = input;
  const { kind } = owner;
  if (jobs === undefined || !runsDetached(kind)) {
    return queuedExec(queue, owner, exec);
  }
  const job: HeavyJobOwner = {
    runId: run.runId,
    runDir: run.runDir,
    slot: owner.slot,
    kind,
  };
  const queued = queuedExec(queue, owner, jobs.execFor(job));
  return (asked) => {
    if (!heavyOf(asked)) return exec(asked);
    return op<{ errors: ExecError }>('run-exec')(async (ctx) => {
      const had = await ctx.use(jobs.collect(job, asked));
      return had ?? ctx.use(queued(asked));
    });
  };
}

export function lanesBeside(
  lanes: HeavyLanes,
  input: {
    readonly jobs: HeavyJobs | undefined;
    readonly width: number;
    readonly longGates: readonly string[];
    readonly group: LaneGroup;
    readonly preparesApart?: boolean;
  },
): HeavyLanes {
  const { jobs, width, longGates, group } = input;
  if (jobs === undefined) return lanes;
  const groupOf = (gate: string | undefined): LaneGroup => {
    if (gate !== undefined && longGates.includes(gate)) return 'long';
    return gate === undefined && input.preparesApart === true ? 'prepare' : 'short';
  };
  let held = 0;
  return {
    take: (holder) =>
      op<{ errors: StateError }>('lanes-beside-take')(async (ctx) => {
        const beside = jobs.running().filter((job) => groupOf(job.gate) === group).length;
        if (held + beside >= width) return undefined;
        held += 1;
        let kept = false;
        try {
          const taken = await ctx.use(lanes.take(holder));
          if (taken === undefined) return undefined;
          kept = true;
          return {
            ...taken,
            release: () => {
              held -= 1;
              return taken.release();
            },
          };
        } finally {
          if (!kept) held -= 1;
        }
      }),
  };
}

export function adoptAtStart(c: WiringContext): Op<void> {
  return op('loop-adopt-jobs')(async (ctx) => {
    const { jobs, log } = c.deps;
    if (jobs === undefined) return;
    const runs =
      detachedOf(c.plan.config, c.deps) === undefined
        ? []
        : c.cell.get().slots.flatMap(({ run }) => (run === null ? [] : [run]));
    const done = await ctx.use(settle(jobs.adoptJobs({ runs })));
    if (done.kind !== 'ok') log.event({ event: 'heavy-jobs-not-read' });
    else if (Object.values(done.value).some((count) => count > 0)) {
      log.event({ event: 'heavy-jobs-adopted', detail: { ...done.value } });
    }
  });
}
