import path from 'node:path';
import { op, panic, scope, settle } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { KILL_GRACE_MS, failLine, messageOf, serialLock } from '@better-effect/zf-model';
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
import { launchHousekeeping } from './loop-housekeeping.ts';
import { heavyQueueOf } from './loop-heavy.ts';
import { sameStart, startStateOf } from './loop-start.ts';
import { abortTasks, controlsOf, countOf, finishAll, nextTick, spawnerOf } from './loop-run.ts';
import { launchHoldProbes } from './holds.ts';
import {
  launchClaim,
  healthStep,
  launchJobs,
  launchTelemetry,
  launchWork,
  refreshSummaries,
} from './loop-work.ts';
import { launchStartBeat } from './start-beat.ts';
import type { Scope } from '@better-effect/kernel';
import { stateCell } from '@better-effect/zf-state';
import type { SlotReport } from '@better-effect/zf-sessions';
import type { StopSignal } from './steps.ts';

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
  deps: LoopDeps,
  knowledge: Knowledge,
  memory: LoopMemory,
): Op<{ readonly context: LoopContext; readonly previous: DirectorState | undefined }, StateError> {
  return op<{ errors: StateError }>('loop-begin')(async (task) => {
    const git = deps.git(plan.mainClone, plan.repository);
    const previous = await task.use(deps.files.state.read());
    noteReplaced(plan, deps, previous);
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
      now: deps.clock.now(),
      startSha: head.kind === 'ok' ? head.value : '',
      failureWindowMs: knowledge.limits.itemFailureWindow,
      machine: plan.answer.machine,
      prefix: plan.answer.prefix,
    });
    const cell = deps.cell ?? stateCell(deps.files.state, first);
    if (deps.cell === undefined) await task.use(deps.files.state.write(first));
    else await task.use(cell.update(() => first));
    const core = deps.core(plan.core);
    const tracker = deps.tracker(plan.repository, plan.config.trustedLogins);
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
    const context: LoopContext = {
      deps,
      plan,
      core,
      tracker,
      git,
      cell,
      knowledge,
      steps: deps.steps(wiring),
    };
    return { context, previous };
  });
}

function usable(reports: readonly SlotReport[]): boolean {
  return reports.some((report) => report.start === 'ready' || report.start === 'reused');
}

function announce(
  context: LoopContext,
  previous: DirectorState | undefined,
  reports: readonly SlotReport[],
): Op<DirectorEnd | undefined, StateError> {
  return op<{ errors: StateError }>('loop-announce')(async (task) => {
    const { steps, deps } = context;
    const now = deps.clock.now();
    const teamStop = await task.use(steps.readTeamStop({ now }));
    const liftHold = steps.mayLiftHold({ hold: context.cell.get().hold, teamStop });
    const posted = await task.use(
      guard(() => steps.postStartLine({ reports, previous, liftHold })),
    );
    if (posted.kind === 'failure' && posted.error.name === 'StateError') {
      return task.fail(posted.error);
    }
    if (posted.kind !== 'ok') return endOf(4, 'error', [failLine(messageOf(posted), '')]);
    const actions = await task.use(steps.recoverAll({ now }));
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
    const { plan, steps, deps } = context;
    const found = await task.use(settle(context.core.instanceID()));
    memory.coreID = found.kind === 'ok' ? found.value : undefined;
    await task.use(context.cell.update((state) => ({ ...state, coreId: memory.coreID ?? null })));
    const ensured = await task.use(
      guard(() =>
        steps.ensureSlots({
          answer: plan.answer,
          coreId: memory.coreID,
          jobs: plan.flags.jobs,
        }),
      ),
    );
    if (ensured.kind === 'failure' && ensured.error.name === 'StateError') {
      return task.fail(ensured.error);
    }
    if (ensured.kind !== 'ok') return endOf(1, 'error', [failLine(messageOf(ensured), '')]);
    const report = ensured.value;
    memory.pending = report.pendingChange;
    memory.retiring = report.retiring;
    for (const warning of report.warnings) deps.log.warn(warning);
    if (!usable(report.reports)) {
      const end = await task.use(finishAll(context, memory, 'no-slot', []));
      return endOf(end.exit, 'no-slot', end.lines);
    }
    return task.use(announce(context, previous, report.reports));
  });
}

function noteGhCalls(context: LoopContext, memory: LoopMemory): void {
  const total = context.deps.ghCalls?.();
  if (total === undefined || total === memory.ghSeen) return;
  context.deps.log.event({
    event: 'gh-calls',
    detail: { tick: memory.tick, calls: total - memory.ghSeen, total },
  });
  memory.ghSeen = total;
}

function tick(context: LoopContext, memory: LoopMemory): Op<DirectorEnd | undefined, StateError> {
  return op<{ errors: StateError }>('loop-tick')(async (task) => {
    keepCurrent(context, memory);
    await task.use(refreshCore(context, memory));
    const stopped = await task.use(controlStep(context, memory));
    if (stopped !== undefined) return stopped;
    launchWork(context, memory);
    launchClaim(context, memory);
    launchHoldProbes(context, memory);
    noteGhCalls(context, memory);
    launchJobs(context, memory);
    launchHousekeeping(context, memory);
    launchTelemetry(context, memory);
    launchStartBeat(context, memory);
    if (await task.use(healthStep(context, memory))) {
      const signal: StopSignal = {
        kind: 'now',
        by: 'breaker',
        reason: 'error',
        why: `${context.core.name} is down`,
      };
      memory.signal = signal;
      await task.use(context.steps.applyStop({ signal }));
    }
    await task.use(refreshSummaries(context, memory));
    return undefined;
  });
}

function faultEnd(context: LoopContext, memory: LoopMemory, why: string): Op<DirectorEnd> {
  return op('loop-fault')(async (task) => {
    context.deps.log.warn(failLine(`stopping after a fault: ${why}`, ''));
    memory.signalsAtStart = countOf(context.deps);
    const stopped = await task.use(
      guard(() =>
        context.steps.stopNow({
          runs: controlsOf(memory),
          signalsAtStart: memory.signalsAtStart,
        }),
      ),
    );
    abortTasks(memory, 'fault');
    const live = stopped.kind === 'ok' ? stopped.value.live : [];
    const end = await task.use(settle(finishAll(context, memory, 'error', live)));
    return endOf(4, 'error', end.kind === 'ok' ? end.value.lines : [why]);
  });
}

function ticks(
  context: LoopContext,
  memory: LoopMemory,
  tasks: Scope<never, object>,
): Op<DirectorEnd, StateError> {
  return op<{ errors: StateError }>('loop-ticks')(async (task) => {
    memory.start = spawnerOf(tasks, memory, context);
    let end: DirectorEnd | undefined;
    while (end === undefined) {
      memory.tick += 1;
      const outcome = await task.use(settle(tick(context, memory)));
      if (outcome.kind === 'ok') end = outcome.value;
      else end = await task.use(faultEnd(context, memory, messageOf(outcome)));
      if (end === undefined && memory.fault !== undefined) {
        end = await task.use(faultEnd(context, memory, memory.fault));
      }
      if (end === undefined) await task.use(nextTick(tasks, context.deps));
    }
    for (const beat of memory.beats.values()) beat.stop();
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
    const started = await task.use(begin(plan, deps, known.value, memory));
    const early = await task.use(setup(started.context, memory, started.previous));
    if (early !== undefined) return early;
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
