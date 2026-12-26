import { map } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import { endAll, stopNow, applyStop, checkBreakers, drain, readTeamStop } from './stop.ts';
import { capsReached, mayLiftHold, stopKind } from './stop-policy.ts';
import { claimForFreeSlots, holdAll, recoverAll, recoveredClaimed } from '@better-effect/zf-claims';
import { StateError, homeOf, valueOp } from '@better-effect/zf-model';
import { finishRun } from './finish.ts';
import {
  answerDialog,
  sendFollowUp,
  sendOrder,
  ensureSlots,
  endSession,
  retryStart,
  warmStart,
} from '@better-effect/zf-sessions';
import type { WiringContext } from './loop-context.ts';
import type { SweepDeps } from '@better-effect/zf-jobs';
import { jobMemory, postEndLine } from '@better-effect/zf-jobs';
import { startBeatStepsOf } from './wiring-start-beat.ts';
import { healMainClone } from '@better-effect/zf-worktrees';
import { answerRequests } from '@better-effect/zf-work-order';
import { standStepOf } from './wiring-stand.ts';
import { selfUpdateSignal } from './self-update.ts';
import { codeCheckOf } from './self-update-check.ts';
import { keptFor } from './kept.ts';
import { rulesStepsOf } from './wiring-reload.ts';
import { watchSlot } from './watch-slot.ts';
import type { SlotView } from './watch-slot.ts';
import { memoryOf, runViewOf } from './watch.ts';
import { jobsOfPlan } from './pool-plan.ts';
import type { Steps } from './steps.ts';
import { jobPortsOf, reportMissingLimits, tickJobsOf } from './wiring-jobs.ts';
import { reportMissingKeys } from './wiring-tuning.ts';
import {
  candidatePortsOf,
  launchDepsOf,
  prepareContextOf,
  recoverPortsOf,
  requestContextOf,
  runFilesFor,
  sessionDepsOf,
  startBeatOf,
  stopPortsOf,
  telemetryOf,
  watchContextOf,
} from './wiring-deps.ts';
import { housekeepingOf } from './wiring-housekeeping.ts';
import { finishDepsOf, orderOfRun } from './wiring-finish.ts';
import { recoverTailsOf } from './wiring-tail.ts';
import { postHoldEscalationOf, probeHoldOf } from './wiring-holds.ts';
import { endAllRetiringRooms } from './wiring-rooms-end.ts';
import { plannedPlaceFor } from './wiring-planned.ts';
import { prepareAheadStepOf } from './wiring-ahead.ts';
import { roomPoolStepOf } from './wiring-pool.ts';
import { readyStepOf } from './wiring-ready.ts';
import { withPlanRefresh } from './wiring-plan-refresh.ts';
import { orderWithRedChecks } from './wiring-red-checks.ts';
import { sessionChecksOf } from './session-checks.ts';

export { DOUBLE_MODEL_PROOF } from './wiring-deps.ts';

const jobMemoryFor = Object.freeze(keptFor(jobMemory));
const noticesFor = Object.freeze(keptFor(() => new Set<string>()));

function refused(slot: string, why: string): StateError {
  return new StateError({ message: `${slot}: ${why}`, file: slot, problems: [why] });
}

function clearIfUsed(
  c: WiringContext,
  session: ReturnType<typeof sessionDepsOf>,
  input: Parameters<Steps['clearIfUsed']>[0],
): ReturnType<Steps['clearIfUsed']> {
  return op<{ errors: StateError }>('wiring-clear-if-used')(async (ctx) => {
    const record = c.cell.get().slots.find((each) => each.slot === input.slot);
    if (record?.session.state !== 'used') return 'kept';
    if ((record.run?.promptAttempts ?? 0) > 0) return 'kept';
    const ended = await ctx.use(
      endSession(session, {
        slot: input.slot,
        next: input.next,
        deadline: undefined,
        coreId: input.coreId,
      }),
    );
    return ended === 'ended' ? 'cleared' : 'kept';
  });
}

function warmStartOf(
  c: WiringContext,
  launch: ReturnType<typeof launchDepsOf>,
  input: Parameters<Steps['warmStart']>[0],
): ReturnType<Steps['warmStart']> {
  return op<{ errors: StateError }>('wiring-warm-start')(async (ctx) => {
    const config = c.plan.config.warmStart;
    const record = c.cell.get().slots.find((each) => each.slot === input.slot);
    if (!config.enabled || record === undefined) return 'skipped';
    if (!config.harnesses.includes(record.harness)) return 'skipped';
    const place = await ctx.use(plannedPlaceFor(c)(input.slot));
    if (place === undefined) return 'skipped';
    return ctx.use(warmStart(launch, { slot: input.slot, coreId: input.coreId, place }));
  });
}

function watchStepOf(c: WiringContext): Steps['watchSlot'] {
  return (input) =>
    op<{ errors: StateError }>('wiring-watch-slot')(async (ctx) => {
      const record = c.cell.get().slots.find((each) => each.slot === input.slot);
      const run = record?.run;
      if (record === undefined || run === null || run === undefined || record.terminal === null) {
        return ctx.fail(refused(input.slot, 'no running run'));
      }
      const view = runViewOf(run);
      const slot: SlotView = {
        agentName: record.slot,
        run: view,
        worktree: run.worktree?.path,
        runDir: run.runDir,
        telemetry: input.telemetry,
        ...(input.finishWaits === undefined ? {} : { finishWaits: input.finishWaits }),
      };
      return ctx.use(
        watchSlot(
          watchContextOf(c, record.vendor),
          slot,
          input.memory ?? memoryOf(view, input.now),
          input.now,
        ),
      );
    });
}

export function stepsOf(c: WiringContext): Steps {
  const session = sessionDepsOf(c, noticesFor(c.memory));
  const launch = launchDepsOf(c, session);
  const sweep: SweepDeps = {
    tracker: c.tracker,
    book: c.cell,
    clock: c.deps.clock,
    log: c.deps.log,
  };
  const candidates = candidatePortsOf(c);
  const recover = recoverPortsOf(c, session);
  const finish = finishDepsOf(c, { commonDir: c.commonDir, session });
  const stop = stopPortsOf(c, { session, finish });
  const beat = startBeatOf(c);
  const files = runFilesFor(c);
  const stand = standStepOf(c);
  const heal: Steps['healMainClone'] = (input) =>
    c.lock.run(
      healMainClone({
        git: c.git,
        files: c.deps.files,
        mainClone: c.plan.mainClone,
        home: homeOf(c.deps.env, c.deps.host.userHome),
        now: input.now,
      }),
    );
  reportMissingKeys(c);
  const prepareAhead = prepareAheadStepOf(c, candidates);
  const watch = watchStepOf(c);
  const jobPorts = jobPortsOf(c, { session, launch, watch, stand });
  if (jobsOfPlan(c.plan).length > 0) reportMissingLimits(c, jobPorts);
  return {
    ensureSlots: (input) => ensureSlots(session, input),
    retryStart: (input) => retryStart(session, input),
    endSession: (input) => endSession(session, input),
    ...startBeatStepsOf(c, sweep),
    postEndLine: (input) => postEndLine(sweep, input),
    sendOrder: (input) => sendOrder(launch, input),
    sendFollowUp: (input) => sendFollowUp(launch, input),
    answerDialog: (input) => answerDialog(launch, input),
    holdAll: (input) => holdAll(recover, input),
    refreshBoard: () => map(settle(candidates.source.board(c.deps.clock.now())), () => undefined),
    recoverAll: (input) => recoverAll(recover, input),
    recoverTails: recoverTailsOf(c, finish),
    claimForFreeSlots: (input) => claimForFreeSlots(candidates, input),
    startBeat: (input) => beat(input.claimed, input.onEnd),
    readTeamStop: (input) => readTeamStop(stop, input),
    stopKind,
    capsReached,
    applyStop: (input) => applyStop(stop, input),
    checkBreakers: (input) => checkBreakers(stop, input),
    mayLiftHold,
    drain: (input) => drain(stop, input),
    stopNow: (input) => stopNow(stop, input),
    endAll: (input) => endAllRetiringRooms(c, endAll(stop, input)),
    standOnBase: stand,
    healMainClone: heal,
    prepareOrder: (input) => {
      c.memory.heldRuns.add(input.claimed.runId);
      const context = withPlanRefresh(c, prepareContextOf(c, input), input.claimed);
      return orderWithRedChecks(c, context, input.claimed);
    },
    answerRequests: (input) =>
      op<{ errors: StateError }>('wiring-answer-requests')(async (ctx) => {
        const record = c.cell.get().slots.find((each) => each.slot === input.slot);
        const run = record?.run;
        if (record === undefined || run === null || run === undefined) {
          return ctx.fail(refused(input.slot, 'no run'));
        }
        const order = await ctx.use(orderOfRun(c, run));
        if (order === undefined) return ctx.fail(refused(input.slot, 'no work order'));
        const signal = { aborted: false };
        return ctx.use(
          answerRequests(
            requestContextOf(c, input.slot, signal),
            {
              order,
              rounds: run.rounds,
              marks: run.progressMarks ?? [],
              repeated: run.inputRepeated === true,
              pickPosted: input.pickPosted,
              claimed: recoveredClaimed(record, run),
            },
            input.requests,
          ),
        );
      }),
    watchSlot: watch,
    readTelemetry: (input) => telemetryOf(c).read(input.runs),
    finishRun: (input) => finishRun(finish, input),
    tickJobs: tickJobsOf(jobPorts, jobMemoryFor(c.memory)),
    selfUpdateDue: () => valueOp(selfUpdateSignal(c.plan, c.cell.get())),
    checkNewCode: codeCheckOf(c),
    ...rulesStepsOf(c),
    probeHold: probeHoldOf(c),
    postHoldEscalation: postHoldEscalationOf(c),
    housekeeping: housekeepingOf(c, files),
    clearIfUsed: (input) => clearIfUsed(c, session, input),
    warmStart: (input) => warmStartOf(c, launch, input),
    ...(prepareAhead === undefined ? {} : { prepareAhead }),
    ...roomPoolStepOf(c),
    ...readyStepOf(c, candidates),
    ...sessionChecksOf(c),
  };
}
