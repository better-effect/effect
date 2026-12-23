import { op } from '@better-effect/kernel';
import { endAll, stopNow, applyStop, checkBreakers, drain, readTeamStop } from './stop.ts';
import { capsReached, mayLiftHold, stopKind } from './stop-policy.ts';
import { claimForFreeSlots, recoverAll, recoveredClaimed } from '@better-effect/zf-claims';
import { StateError, RUN_FILES, homeOf, valueOp } from '@better-effect/zf-model';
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
import { postEndLine } from '@better-effect/zf-jobs';
import { startBeatStepsOf } from './wiring-start-beat.ts';
import { healMainClone, standOnBase } from '@better-effect/zf-worktrees';
import {
  prepareOrder,
  answerRequests,
  parseWorkOrder,
  RUNNER_FILE_MAX,
} from '@better-effect/zf-work-order';
import { followOf } from './base-follow.ts';
import { selfUpdateSignal } from './self-update.ts';
import { watchedPaths } from './watched-paths.ts';
import { watchSlot } from './watch-slot.ts';
import type { SlotView } from './watch-slot.ts';
import { memoryOf, runViewOf } from './watch.ts';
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
import { finishDepsOf } from './wiring-finish.ts';
import { recoverTailsOf } from './wiring-tail.ts';
import { postHoldEscalationOf, probeHoldOf } from './wiring-holds.ts';
import { endAllRetiringRooms } from './wiring-leftovers.ts';
import { plannedPlaceFor } from './wiring-planned.ts';
import { prepareAheadStepOf } from './wiring-ahead.ts';

export { DOUBLE_MODEL_PROOF } from './wiring-deps.ts';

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
  const session = sessionDepsOf(c, new Set<string>());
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
  const stand: Steps['standOnBase'] = (input) =>
    c.lock.run(
      standOnBase(c.git, {
        mainClone: c.plan.mainClone,
        baseRef: c.plan.flags.baseRef,
        startSha: input.startSha,
        selfPaths: c.plan.config.selfPaths,
        ...followOf(c, watchedPaths(c.plan.config)),
      }),
    );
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
  if (c.plan.flags.jobs.length > 0) reportMissingLimits(c, jobPorts);
  return {
    ensureSlots: (input) => ensureSlots(session, input),
    retryStart: (input) => retryStart(session, input),
    endSession: (input) => endSession(session, input),
    ...startBeatStepsOf(c, sweep),
    postEndLine: (input) => postEndLine(sweep, input),
    sendOrder: (input) => sendOrder(launch, input),
    sendFollowUp: (input) => sendFollowUp(launch, input),
    answerDialog: (input) => answerDialog(launch, input),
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
    prepareOrder: (input) => prepareOrder(prepareContextOf(c, input), input.claimed),
    answerRequests: (input) =>
      op<{ errors: StateError }>('wiring-answer-requests')(async (ctx) => {
        const record = c.cell.get().slots.find((each) => each.slot === input.slot);
        const run = record?.run;
        if (record === undefined || run === null || run === undefined) {
          return ctx.fail(refused(input.slot, 'no run'));
        }
        const read = await ctx.use(
          runFilesFor(c).readSafe(`${run.runDir}/${RUN_FILES.order}`, RUNNER_FILE_MAX),
        );
        const order = read.kind === 'text' ? parseWorkOrder(read.text) : undefined;
        if (order === undefined) return ctx.fail(refused(input.slot, 'no work order'));
        const signal = { aborted: false };
        return ctx.use(
          answerRequests(
            requestContextOf(c, input.slot, signal),
            {
              order,
              rounds: run.rounds,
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
    tickJobs: tickJobsOf(jobPorts),
    selfUpdateDue: () => valueOp(selfUpdateSignal(c.plan, c.cell.get())),
    probeHold: probeHoldOf(c),
    postHoldEscalation: postHoldEscalationOf(c),
    housekeeping: housekeepingOf(c, files),
    clearIfUsed: (input) => clearIfUsed(c, session, input),
    warmStart: (input) => warmStartOf(c, launch, input),
    ...(prepareAhead === undefined ? {} : { prepareAhead }),
  };
}
