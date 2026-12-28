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
import type { SweepDeps } from '@better-effect/zf-team-log';
import { jobMemory } from '@better-effect/zf-jobs';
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
import { orderWithRedChecks } from './wiring-red-checks.ts';
import { sessionChecksOf } from './session-checks.ts';

export { DOUBLE_MODEL_PROOF } from './wiring-deps.ts';

const jobMemoryFor = Object.freeze(keptFor(jobMemory));
const noticesFor = Object.freeze(keptFor(() => new Set<string>()));

function refused(slot: string, why: string): StateError {
  return new StateError({ message: `${slot}: ${why}`, file: slot, problems: [why] });
}

function clearIfUsed(
  context: WiringContext,
  session: ReturnType<typeof sessionDepsOf>,
  input: Parameters<Steps['clearIfUsed']>[0],
): ReturnType<Steps['clearIfUsed']> {
  return op<{ errors: StateError }>('wiring-clear-if-used')(async (ctx) => {
    const record = context.cell.get().slots.find((each) => each.slot === input.slot);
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
  context: WiringContext,
  launch: ReturnType<typeof launchDepsOf>,
  input: Parameters<Steps['warmStart']>[0],
): ReturnType<Steps['warmStart']> {
  return op<{ errors: StateError }>('wiring-warm-start')(async (ctx) => {
    const config = context.plan.config.warmStart;
    const record = context.cell.get().slots.find((each) => each.slot === input.slot);
    if (!config.enabled || record === undefined) return 'skipped';
    if (!config.harnesses.includes(record.harness)) return 'skipped';
    const place = await ctx.use(plannedPlaceFor(context)(input.slot));
    if (place === undefined) return 'skipped';
    return ctx.use(warmStart(launch, { slot: input.slot, coreId: input.coreId, place }));
  });
}

function watchStepOf(context: WiringContext): Steps['watchSlot'] {
  return (input) =>
    op<{ errors: StateError }>('wiring-watch-slot')(async (ctx) => {
      const record = context.cell.get().slots.find((each) => each.slot === input.slot);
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
          watchContextOf(context, record.vendor),
          slot,
          input.memory ?? memoryOf(view, input.now),
          input.now,
        ),
      );
    });
}

export function stepsOf(context: WiringContext): Steps {
  const session = sessionDepsOf(context, noticesFor(context.memory));
  const launch = launchDepsOf(context, session);
  const sweep: SweepDeps = {
    tracker: context.tracker,
    book: context.cell,
    clock: context.deps.clock,
    log: context.deps.log,
  };
  const candidates = candidatePortsOf(context);
  const recover = recoverPortsOf(context, session);
  const finish = finishDepsOf(context, { commonDir: context.commonDir, session });
  const stop = stopPortsOf(context, { session, finish });
  const beat = startBeatOf(context);
  const files = runFilesFor(context);
  const stand = standStepOf(context);
  const heal: Steps['healMainClone'] = (input) =>
    context.lock.run(
      healMainClone({
        git: context.git,
        files: context.deps.files,
        mainClone: context.plan.mainClone,
        home: homeOf(context.deps.env, context.deps.host.userHome),
        now: input.now,
      }),
    );
  reportMissingKeys(context);
  const prepareAhead = prepareAheadStepOf(context, candidates);
  const watch = watchStepOf(context);
  const jobPorts = jobPortsOf(context, { session, launch, watch, stand });
  if (jobsOfPlan(context.plan).length > 0) reportMissingLimits(context, jobPorts);
  return {
    ensureSlots: (input) => ensureSlots(session, input),
    retryStart: (input) => retryStart(session, input),
    endSession: (input) => endSession(session, input),
    ...startBeatStepsOf(context, sweep),
    sendOrder: (input) => sendOrder(launch, input),
    sendFollowUp: (input) => sendFollowUp(launch, input),
    answerDialog: (input) => answerDialog(launch, input),
    holdAll: (input) => holdAll(recover, input),
    refreshBoard: () =>
      map(settle(candidates.source.board(context.deps.clock.now())), () => undefined),
    recoverAll: (input) => recoverAll(recover, input),
    recoverTails: recoverTailsOf(context, finish),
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
    endAll: (input) => endAllRetiringRooms(context, endAll(stop, input)),
    standOnBase: stand,
    healMainClone: heal,
    prepareOrder: (input) => {
      context.memory.heldRuns.add(input.claimed.runId);
      return orderWithRedChecks(context, prepareContextOf(context, input), input.claimed);
    },
    answerRequests: (input) =>
      op<{ errors: StateError }>('wiring-answer-requests')(async (ctx) => {
        const record = context.cell.get().slots.find((each) => each.slot === input.slot);
        const run = record?.run;
        if (record === undefined || run === null || run === undefined) {
          return ctx.fail(refused(input.slot, 'no run'));
        }
        const order = await ctx.use(orderOfRun(context, run));
        if (order === undefined) return ctx.fail(refused(input.slot, 'no work order'));
        const signal = { aborted: false };
        return ctx.use(
          answerRequests(
            requestContextOf(context, input.slot, signal),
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
    readTelemetry: (input) => telemetryOf(context).read(input.runs),
    finishRun: (input) => finishRun(finish, input),
    tickJobs: tickJobsOf(jobPorts, jobMemoryFor(context.memory)),
    selfUpdateDue: () => valueOp(selfUpdateSignal(context.plan, context.cell.get())),
    checkNewCode: codeCheckOf(context),
    ...rulesStepsOf(context),
    probeHold: probeHoldOf(context),
    postHoldEscalation: postHoldEscalationOf(context),
    housekeeping: housekeepingOf(context, files),
    clearIfUsed: (input) => clearIfUsed(context, session, input),
    warmStart: (input) => warmStartOf(context, launch, input),
    ...(prepareAhead === undefined ? {} : { prepareAhead }),
    ...roomPoolStepOf(context),
    ...readyStepOf(context, candidates),
    ...sessionChecksOf(context),
  };
}
