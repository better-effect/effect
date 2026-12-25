import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { hostFaultText, infraCauseOf, infraWhyOf, isHostFault } from '@better-effect/zf-model';
import type { FaultsConfig, RunRecord, StateError } from '@better-effect/zf-model';
import { heldOf, patchRun } from './finish-common.ts';
import type { Step } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';
import type { Ending, FinishDeps } from './finish-types.ts';
import { hostWaitsOf, newHostWatch, steadyGit } from './steady-git.ts';

const SECOND_MS = 1000;
const BARE_GIT_CAUSES: readonly string[] = Object.freeze([
  'director-commit-failed',
  'director-commit-unconfirmed',
  'patch-requires-clean-worktree',
]);

function isBareGitCause(cause: string | undefined): boolean {
  return cause !== undefined && BARE_GIT_CAUSES.includes(cause);
}

export function withSteadyGit(d: FinishDeps, slot: string): FinishDeps {
  if (d.faults === undefined) return d;
  const hostWatch = newHostWatch();
  const waitsMs = hostWaitsOf(d.faults);
  return {
    ...d,
    hostWatch,
    git: steadyGit(d.git, { waitsMs, watch: hostWatch, log: d.log, slot }),
  };
}

export function parkedEnding(d: FinishDeps, ending: Ending, seen?: string): Ending {
  if (d.faults === undefined || ending.outcome !== 'failed') return ending;
  const why = infraWhyOf(ending.cause) ?? (isBareGitCause(ending.cause) ? seen : undefined);
  if (why === undefined) return ending;
  return {
    ...ending,
    outcome: 'stopped',
    releaseReason: 'stopped',
    cause: infraCauseOf(why),
    keepWorktree: true,
  };
}

export function startCauseOf(
  faults: FaultsConfig | undefined,
  cause: string,
  detail: string,
): string | undefined {
  return faults !== undefined && isHostFault(detail)
    ? infraCauseOf(`${cause}: ${detail}`)
    : undefined;
}

export interface StageEnd {
  readonly stage: string;
  readonly step: Step;
  readonly seen: string | undefined;
}

interface Fault {
  readonly stage: string;
  readonly parked: Ending;
  readonly run: RunRecord;
  readonly why: string;
}

function mayRequeue(a: ActInput, run: RunRecord, why: string): boolean {
  const { d, r } = a;
  if (r.stopping === 'now' || d.stopped(r.slot)) return false;
  if (d.faults?.requeueUntilRepeat === true) return run.infraSeen?.includes(why) !== true;
  return (run.infraWaits ?? 0) < (d.faults?.requeues ?? 0);
}

function requeuedOrParked(a: ActInput, fault: Fault): Op<Step, StateError> {
  return op<{ errors: StateError }>('finish-requeue-or-park')(async (ctx) => {
    const { d, r } = a;
    const { stage, parked, run, why } = fault;
    const { slot } = r;
    const { issue, runId } = run;
    const waits = run.infraWaits ?? 0;
    if (!mayRequeue(a, run, why)) {
      d.log.event({ slot, runId, event: 'infra-parked', detail: { issue, stage, waits, why } });
      return { kind: 'ending', ending: parked };
    }
    const waitMs = (d.faults?.requeueSeconds ?? 0) * SECOND_MS * 2 ** waits;
    await ctx.use(
      patchRun(d, slot, (record) => ({
        ...record,
        infraWaits: waits + 1,
        infraSeen: [...(record.infraSeen ?? []), why],
      })),
    );
    const detail = { issue, stage, waits: waits + 1, waitMs, why };
    d.log.event({ slot, runId, event: 'infra-requeued', detail });
    const until = d.clock.now() + waitMs;
    return { kind: 'out', value: { kind: 'wait', why: infraCauseOf(why), until } };
  });
}

export function settledFault(a: ActInput, end: StageEnd): Op<Step, StateError> {
  return op<{ errors: StateError }>('finish-host-fault')(async (ctx) => {
    const { stage, step, seen } = end;
    if (step.kind !== 'ending') return step;
    const parked = parkedEnding(a.d, step.ending, seen);
    const run = heldOf(a.d, a.r.slot)?.run;
    if (parked === step.ending || run === undefined || run.finish.released) return step;
    const why = hostFaultText(infraWhyOf(step.ending.cause) ?? seen ?? '');
    return ctx.use(requeuedOrParked(a, { stage, parked, run, why }));
  });
}
