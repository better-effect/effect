import { any } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { failLine, messageOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { EnsureReport } from '@better-effect/zf-sessions';
import type { DirectorEnd, LoopContext, LoopMemory } from './loop-context.ts';
import { jobsOfPlan, poolPlanOf } from './pool-plan.ts';
import { resumeAsked } from './loop-resume.ts';
import { lateStop } from './stop-resume-end.ts';
import { resumeStop } from './stop-resume.ts';

export const ENSURE_FIRST_WAIT_MS = 5000;
export const ENSURE_MAX_WAIT_MS = 300_000;
export const START_LINE_RETRY_MS = 300_000;
export const OPEN_SLACK_MS = 1000;

export type Ensured =
  | { readonly kind: 'ready'; readonly report: EnsureReport; readonly letGo: boolean }
  | { readonly kind: 'end'; readonly end: DirectorEnd };

export function ensureWaitMs(attempt: number): number {
  const wait = ENSURE_FIRST_WAIT_MS * 2 ** Math.max(0, attempt - 1);
  return Math.min(wait, ENSURE_MAX_WAIT_MS);
}

export function trackerOpensIn(
  tracker: Pick<LoopContext['tracker'], 'budget' | 'pausedUntil'>,
  now: number,
): number | undefined {
  const budget = tracker.budget?.();
  const resets = budget?.level === 'first-only' ? [budget.resetAt, budget.graphqlResetAt] : [];
  const ends = [...resets, ...Object.values(tracker.pausedUntil?.() ?? {})].filter(
    (at): at is number => at !== undefined && at > now,
  );
  return ends.length === 0
    ? undefined
    : Math.max(Math.min(...ends) - now + OPEN_SLACK_MS, ENSURE_FIRST_WAIT_MS);
}

function signalled(context: LoopContext): boolean {
  const seen = context.deps.signals.counts();
  return seen.sigint + seen.sigterm > 0;
}

function stopAsked(context: LoopContext, memory: LoopMemory): Op<DirectorEnd | undefined> {
  return op('ensure-slots-stop-file')(async (task) => {
    const resume = await task.use(resumeAsked(context, memory));
    if (resume !== undefined) {
      const end = await task.use(resumeStop(context, memory, resume));
      return (await task.use(lateStop(context))) === undefined ? end : drainedEnd();
    }
    if (signalled(context)) return drainedEnd();
    const read = await task.use(settle(context.deps.files.stop.read()));
    return read.kind === 'ok' && read.value !== undefined ? drainedEnd() : undefined;
  });
}

function napUntilSignal(context: LoopContext, ms: number): Op<void> {
  const { clock, signals } = context.deps;
  return any([
    op('ensure-slots-timer')(async (task) => clock.sleep(ms, { signal: task.signal })),
    op('ensure-slots-arrival')(async (task) => {
      await Promise.race([
        signals.arrival(),
        new Promise<void>((resolve) => {
          if (task.signal.aborted) resolve();
          task.signal.addEventListener(
            'abort',
            () => {
              resolve();
            },
            { once: true },
          );
        }),
      ]);
    }),
  ]);
}

function drainedEnd(): DirectorEnd {
  return { exit: 0, reason: 'drain', lines: ['contribute: stopped before the slots were ready'] };
}

function refreshCoreID(context: LoopContext, memory: LoopMemory): Op<void, StateError> {
  return op<{ errors: StateError }>('ensure-slots-core-id')(async (task) => {
    const found = await task.use(settle(context.core.instanceID()));
    const id = found.kind === 'ok' ? found.value : undefined;
    if (id === undefined || id === memory.coreID) return;
    memory.coreID = id;
    await task.use(context.cell.update((state) => ({ ...state, coreId: id })));
  });
}

function letClaimsGo(context: LoopContext, memory: LoopMemory, afterMs: number): void {
  for (const beat of memory.beats.values()) beat.stop();
  context.deps.log.event({
    event: 'start-claims-let-go',
    detail: { claims: memory.beats.size, afterMs },
  });
  memory.beats.clear();
}

interface ClaimTimer {
  readonly gone: () => boolean;
  readonly waitMs: (attempt: number) => number;
}

function claimTimer(context: LoopContext, memory: LoopMemory): ClaimTimer {
  const { clock } = context.deps;
  const { lease } = context.knowledge.limits;
  const startedAt = clock.now();
  let gone = false;
  return {
    gone: () => gone,
    waitMs: (attempt) => {
      const afterMs = clock.now() - startedAt;
      if (!gone && afterMs >= lease) {
        gone = true;
        letClaimsGo(context, memory, afterMs);
      }
      const wait = ensureWaitMs(attempt);
      return gone ? wait : Math.min(wait, lease - afterMs);
    },
  };
}

function ensureInputOf(
  { plan }: LoopContext,
  memory: LoopMemory,
): Parameters<LoopContext['steps']['ensureSlots']>[0] {
  return {
    answer: poolPlanOf(plan).answer,
    coreId: memory.coreID,
    jobs: jobsOfPlan(plan),
    leftOut: plan.leftOut ?? [],
    listSlots: plan.config.claimWalk?.listSlots === true,
    ...(memory.claimFirst.on ? { resumed: true } : {}),
  };
}

export function ensureSlotsRetrying(
  context: LoopContext,
  memory: LoopMemory,
): Op<Ensured, StateError> {
  return op<{ errors: StateError }>('ensure-slots-retrying')(async (task) => {
    const { steps, deps } = context;
    const claims = claimTimer(context, memory);
    for (let attempt = 1; ; attempt += 1) {
      if (attempt > 1) await task.use(refreshCoreID(context, memory));
      const ensured = await task.use(settle(steps.ensureSlots(ensureInputOf(context, memory))));
      if (ensured.kind === 'ok')
        return { kind: 'ready', report: ensured.value, letGo: claims.gone() };
      if (ensured.kind === 'failure' && ensured.error.name === 'StateError') {
        return task.fail(ensured.error);
      }
      const opensIn = trackerOpensIn(context.tracker, deps.clock.now());
      const waitMs = Math.min(claims.waitMs(attempt), opensIn ?? ENSURE_MAX_WAIT_MS);
      deps.log.event({
        event: 'ensure-slots-retry',
        detail: { attempt, waitMs, why: failLine(messageOf(ensured), '').slice(0, 300) },
      });
      const early = await task.use(stopAsked(context, memory));
      if (early !== undefined) return { kind: 'end', end: early };
      await task.use(napUntilSignal(context, waitMs));
      const late = await task.use(stopAsked(context, memory));
      if (late !== undefined) return { kind: 'end', end: late };
    }
  });
}

export function retryStartLine(context: LoopContext, memory: LoopMemory): Op<void> {
  return op('retry-start-line')(async (task) => {
    const posted = await task.use(
      settle(context.steps.postStartLine({ reports: [], previous: undefined, liftHold: false })),
    );
    if (posted.kind === 'ok') {
      memory.startLinePending = false;
      context.deps.log.event({ event: 'start-line-posted-later' });
    }
  });
}
