import path from 'node:path';
import { op, panic, scope, settle } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import {
  DEFAULT_CHANGE_FEED,
  DEFAULT_GH_BUDGET,
  KILL_GRACE_MS,
  failLine,
  gitExtrasOf,
  messageOf,
  serialLock,
} from '@better-effect/zf-model';
import type {
  StateError,
  CheckFailed,
  DirectorState,
  EndReason,
  ExitCode,
  Knowledge,
  StartPlan,
} from '@better-effect/zf-model';
import { knowledgeOfPlan } from '@better-effect/zf-process-rules';
import { controlStep } from './loop-control.ts';
import { liveContext } from './live-context.ts';
import { newMemory } from './loop-context.ts';
import type {
  DirectorEnd,
  LoopContext,
  LoopDeps,
  LoopMemory,
  WiringContext,
} from './loop-context.ts';
import { refreshCore } from './loop-core.ts';
import { keepCurrent } from './loop-current.ts';
import { cleanAtStartOf } from './loop-heal.ts';
import { launchAhead } from './loop-ahead.ts';
import { launchPool } from './loop-pool.ts';
import { launchHousekeeping } from './loop-housekeeping.ts';
import { heavyQueueOf } from './loop-heavy.ts';
import { adoptAtStart } from './loop-jobs.ts';
import { sameStart, startStateOf } from './loop-start.ts';
import { countOf, nextTick, timeOf, spawnerOf } from './loop-run.ts';
import { coreDownStep, coreIsHeld, faultStep, launchHoldProbes } from './holds.ts';
import {
  launchClaim,
  healthStep,
  launchJobs,
  launchTelemetry,
  launchWork,
  refreshSummaries,
} from './loop-work.ts';
import { launchStartBeat } from './start-beat.ts';
import { noteGh } from './gh-note.ts';
import { afterTask, wakeSlot } from './loop-wake.ts';
import { quietSlots, syncResultWatches } from './loop-results.ts';
import { flushTracker } from '@better-effect/zf-ports';
import { refreshHeld, shareTracker } from './tracker-share.ts';
import { ensureSlotsRetrying } from './start-retry.ts';
import { watchResume } from './loop-resume.ts';
import { holdFirst } from './loop-hold.ts';
import { noteRecovered } from './recovered-file.ts';
import type { Scope } from '@better-effect/kernel';
import { stateCell } from '@better-effect/zf-state';
import { runLog } from './run-log.ts';
import type { SlotReport } from '@better-effect/zf-sessions';

export type { DirectorEnd, LoopContext, LoopDeps, LoopMemory } from './loop-context.ts';

function endOf(exit: ExitCode, reason: EndReason, lines: readonly string[]): DirectorEnd {
  return { exit, reason, lines };
}

function guard<A, E>(make: () => Op<A, E>): Op<Result<A, E>> {
  return op('loop-guard')(async (task) =>
    task.use(settle(op<{ errors: E }>('loop-hook')(async (inner) => inner.use(make())))),
  );
}

function noteReplaced(plan: StartPlan, deps: LoopDeps, previous: DirectorState | undefined): void {
  if (previous === undefined || sameStart(plan, previous) !== undefined) return;
  deps.log.event({
    event: 'state-replaced',
    detail: { repository: previous.repository, mainClone: previous.mainClone },
  });
}

function begin(
  plan: StartPlan,
  given: LoopDeps,
  knowledge: Knowledge,
  memory: LoopMemory,
): Op<{ readonly context: LoopContext; readonly previous: DirectorState | undefined }, StateError> {
  return op<{ errors: StateError }>('loop-begin')(async (task) => {
    const git = given.git(
      plan.mainClone,
      plan.repository,
      gitExtrasOf(plan.config, plan.defaultBranch),
    );
    const previous = await task.use(given.files.state.read());
    noteReplaced(plan, given, previous);
    memory.previousStart =
      previous === undefined
        ? undefined
        : { startId: previous.startId, startCommentId: previous.sweepLog.startCommentId };
    const head = await task.use(settle(git.head(plan.mainClone)));
    const common = await task.use(settle(git.commonDir(plan.mainClone)));
    memory.cleanAtStart = await task.use(cleanAtStartOf(git, plan.mainClone));
    const first = startStateOf({
      plan,
      previous,
      now: given.clock.now(),
      startSha: head.kind === 'ok' ? head.value : '',
      failureWindowMs: knowledge.limits.itemFailureWindow,
      machine: plan.answer.machine,
      prefix: plan.answer.prefix,
    });
    const cell = given.cell ?? stateCell(given.files.state, first, { keepOnFailure: true });
    if (given.cell === undefined) await task.use(given.files.state.write(first));
    else await task.use(cell.update(() => first));
    const deps: LoopDeps = { ...given, log: runLog(given.log, cell) };
    const core = deps.core(plan.core);
    const budget = plan.config.ghBudget ?? DEFAULT_GH_BUDGET;
    const share = shareTracker(deps.tracker(plan.repository, plan.config.trustedLogins, budget), {
      now: () => deps.clock.now(),
      shareMs: budget.shareMs,
      heldEveryMs: budget.heldEveryMs,
      feed: plan.config.changeFeed ?? DEFAULT_CHANGE_FEED,
    });
    const tracker = share.port;
    const wiring: WiringContext = {
      plan,
      deps,
      core,
      tracker,
      git,
      cell,
      knowledge,
      lock: serialLock(),
      heavy: heavyQueueOf(plan.config, deps),
      memory,
      commonDir: common.kind === 'ok' ? common.value : path.join(plan.mainClone, '.git'),
    };
    await task.use(adoptAtStart(wiring));
    const context = liveContext({ deps, core, tracker, share, git, cell }, wiring);
    return { context, previous };
  });
}

const NO_SLOT_LINE = 'contribute: no slot is usable yet; the runner tries the starts again';

function usable(reports: readonly SlotReport[]): boolean {
  return reports.some((report) => report.start === 'ready' || report.start === 'reused');
}

function announce(
  context: LoopContext,
  memory: LoopMemory,
  previous: DirectorState | undefined,
  started: { readonly reports: readonly SlotReport[]; readonly held: ReadonlySet<string> },
): Op<DirectorEnd | undefined, StateError> {
  return op<{ errors: StateError }>('loop-announce')(async (task) => {
    const { steps, deps } = context;
    const { reports, held } = started;
    const now = deps.clock.now();
    const teamStop = await task.use(steps.readTeamStop({ now }));
    const liftHold = steps.mayLiftHold({ hold: context.cell.get().hold, teamStop });
    const posted = await task.use(
      guard(() => steps.postStartLine({ reports, previous, liftHold })),
    );
    if (posted.kind === 'failure' && posted.error.name === 'StateError') {
      return task.fail(posted.error);
    }
    if (posted.kind !== 'ok') {
      memory.startLinePending = true;
      deps.log.event({
        event: 'start-line-later',
        detail: { why: failLine(messageOf(posted), '').slice(0, 300) },
      });
    }
    await task.use(refreshHeld(context));
    const actions = await task.use(steps.recoverAll({ now, held }));
    for (const action of actions) {
      deps.log.event({ slot: action.slot, event: `recover-${action.kind}` });
    }
    return undefined;
  });
}

function setup(
  context: LoopContext,
  memory: LoopMemory,
  previous: DirectorState | undefined,
): Op<DirectorEnd | undefined, StateError> {
  return op<{ errors: StateError }>('loop-setup')(async (task) => {
    const { deps } = context;
    const held = await task.use(holdFirst(context, memory));
    const found = await task.use(settle(context.core.instanceID()));
    memory.coreID = found.kind === 'ok' ? found.value : undefined;
    await task.use(context.cell.update((state) => ({ ...state, coreId: memory.coreID ?? null })));
    const ensured = await task.use(ensureSlotsRetrying(context, memory));
    if (ensured.kind === 'end') return ensured.end;
    const { report, letGo } = ensured;
    memory.pending = report.pendingChange;
    memory.retiring = report.retiring;
    for (const warning of report.warnings) deps.log.warn(warning);
    if (!usable(report.reports)) {
      deps.log.warn(NO_SLOT_LINE);
    }
    return task.use(
      announce(context, memory, previous, {
        reports: report.reports,
        held: letGo ? new Set<string>() : held,
      }),
    );
  });
}

function noteGhCalls(context: LoopContext, memory: LoopMemory, last = false): void {
  noteGh(
    {
      log: context.deps.log,
      tick: memory.tick,
      now: context.deps.clock.now(),
      last,
      total: context.deps.ghCalls?.(),
      tally: context.deps.ghTally,
      budget: context.tracker.budget?.(),
      lane: context.tracker.laneReport?.(),
    },
    memory.gh,
  );
  noteFeed(context);
}

function noteFeed(context: LoopContext): void {
  const report = context.share?.feedReport();
  if (report !== undefined) context.deps.log.event({ event: 'change-feed', detail: { ...report } });
}

function tick(context: LoopContext, memory: LoopMemory): Op<DirectorEnd | undefined, StateError> {
  return op<{ errors: StateError }>('loop-tick')(async (task) => {
    keepCurrent(context, memory);
    context.share?.newTick();
    await task.use(refreshHeld(context));
    await task.use(refreshCore(context, memory));
    const stopped = await task.use(controlStep(context, memory));
    if (stopped !== undefined) return stopped;
    await task.use(noteRecovered(context, memory));
    launchWork(context, memory);
    context.steps.sessionChecks?.();
    syncResultWatches(context, memory);
    launchClaim(context, memory);
    launchAhead(context, memory);
    launchPool(context, memory);
    launchHoldProbes(context, memory);
    noteGhCalls(context, memory);
    launchJobs(context, memory);
    launchHousekeeping(context, memory);
    launchTelemetry(context, memory);
    launchStartBeat(context, memory);
    const down = coreIsHeld(context) ? undefined : await task.use(healthStep(context, memory));
    await task.use(coreDownStep(context, down, context.deps.clock.now()));
    await task.use(refreshSummaries(context, memory));
    return undefined;
  });
}

const FAILURES_BEFORE_REST = 3;
const REST_TICKS = 4;
const STEP_LIMIT = 300;

function noteTickFailure(context: LoopContext, step: string, inRow: number): void {
  context.deps.log.event({
    event: 'tick-step-failed',
    detail: { step: step.slice(0, STEP_LIMIT), inRow },
  });
}

function endBeats(memory: LoopMemory): void {
  for (const beat of memory.beats.values()) beat.stop();
}

function ticks(
  context: LoopContext,
  memory: LoopMemory,
  tasks: Scope<never, object>,
): Op<DirectorEnd, StateError> {
  return op<{ errors: StateError }>('loop-ticks')(async (task) => {
    memory.start = spawnerOf(tasks, memory, context);
    memory.onResult = (slot) => {
      wakeSlot(context, memory, slot);
    };
    memory.afterTask = (key, hadRun) => {
      afterTask(context, memory, { key, hadRun });
    };
    const resume = watchResume(context, memory, tasks);
    let end: DirectorEnd | undefined;
    let inRow = 0;
    while (end === undefined) {
      memory.tick += 1;
      const tickAt = timeOf(context.deps.clock);
      memory.wake.take();
      const outcome = await task.use(resume.guard(tick(context, memory)));
      if (outcome.kind === 'ok') {
        end = outcome.value;
        inRow = 0;
      } else {
        inRow += 1;
        noteTickFailure(context, messageOf(outcome), inRow);
      }
      if (end !== undefined) continue;
      await task.use(faultStep(context, memory));
      const resting = inRow >= FAILURES_BEFORE_REST;
      const naps = resting ? REST_TICKS : 1;
      const seen = countOf(context.deps);
      for (let nap = 0; nap < naps && countOf(context.deps) === seen; nap += 1) {
        await task.use(nextTick(tasks, context.deps, resting ? {} : { wake: memory.wake, tickAt }));
      }
    }
    resume.close();
    quietSlots(memory);
    endBeats(memory);
    flushTracker(context.tracker);
    noteGhCalls(context, memory, true);
    return end;
  });
}

export function runDirector(plan: StartPlan, deps: LoopDeps): Op<DirectorEnd, StateError> {
  return op<{ errors: StateError }>('run-director')(async (task) => {
    const known = await task.use(settle(knowledgeOfPlan(deps.files, plan)));
    if (known.kind === 'failure') {
      const error: CheckFailed = known.error;
      return endOf(1, 'error', [failLine(error.message, error.fix)]);
    }
    if (known.kind !== 'ok') return endOf(4, 'error', [failLine(messageOf(known), '')]);
    const memory = newMemory();
    memory.startedAt = deps.clock.now();
    const started = await task.use(begin(plan, deps, known.value, memory));
    const early = await task.use(setup(started.context, memory, started.previous));
    if (early !== undefined) {
      endBeats(memory);
      return early;
    }
    const ended: { end: DirectorEnd | undefined } = { end: undefined };
    const scoped = await task.use(
      settle(
        scope<Result<DirectorEnd, StateError>, never, object>(
          async (tasks) => {
            const finished = await task.use(settle(ticks(started.context, memory, tasks)));
            if (finished.kind === 'ok') ended.end = finished.value;
            return finished;
          },
          { abandonAfter: KILL_GRACE_MS },
        ),
      ),
    );
    if (scoped.kind !== 'ok') {
      if (ended.end !== undefined) return ended.end;
      return panic(scoped.kind === 'aborted' ? scoped.reason : scoped);
    }
    const result = scoped.value;
    if (result.kind === 'ok') return result.value;
    if (result.kind === 'failure') return task.fail(result.error);
    return result.kind === 'defect' ? panic(result.defect) : panic(result.reason);
  });
}
