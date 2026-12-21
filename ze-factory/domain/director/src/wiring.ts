import { op } from '@better-effect/kernel';
import { endAll, stopNow, applyStop, checkBreakers, drain, readTeamStop } from './stop.ts';
import { capsReached, mayLiftHold, stopKind } from './stop-policy.ts';
import { claimForFreeSlots, recoverAll, recoveredClaimed } from '@better-effect/zf-claims';
import { StateError, RUN_FILES, homeOf } from '@better-effect/zf-model';
import { finishRun } from './finish.ts';
import {
  answerDialog,
  sendFollowUp,
  sendOrder,
  ensureSlots,
  endSession,
  retryStart,
} from '@better-effect/zf-sessions';
import type { WiringContext } from './loop-context.ts';
import type { SweepDeps } from '@better-effect/zf-jobs';
import { postEndLine, postStartLine } from '@better-effect/zf-jobs';
import { healMainClone, standOnBase } from '@better-effect/zf-worktrees';
import { prepareOrder, answerRequests, parseWorkOrder } from '@better-effect/zf-work-order';
import { watchSlot } from './watch-slot.ts';
import type { SlotView } from './watch-slot.ts';
import { memoryOf, runViewOf } from './watch.ts';
import type { Steps } from './steps.ts';
import { jobPortsOf, reportMissingLimits, tickJobsOf } from './wiring-jobs.ts';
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
import { finishDepsOf } from './wiring-finish.ts';
import { runnerOf } from './wiring-gating.ts';
import { instanceOf, pruneAtStart, standingOf } from './wiring-leftovers.ts';

export { DOUBLE_MODEL_PROOF } from './wiring-deps.ts';

function refused(slot: string, why: string): StateError {
  return new StateError({ message: `${slot}: ${why}`, file: slot, problems: [why] });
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
  const runner = runnerOf(c);
  const candidates = candidatePortsOf(c, runner);
  const recover = recoverPortsOf(c, session);
  const finish = finishDepsOf(c, { commonDir: c.commonDir, session, runner });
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
  const watch = watchStepOf(c);
  const jobPorts = jobPortsOf(c, { session, launch, watch, stand });
  if (c.plan.flags.jobs.length > 0) reportMissingLimits(c, jobPorts);
  return {
    ensureSlots: (input) => ensureSlots(session, input),
    retryStart: (input) => retryStart(session, input),
    endSession: (input) => endSession(session, input),
    postStartLine: (input) => postStartLine(sweep, input),
    postEndLine: (input) => postEndLine(sweep, input),
    sendOrder: (input) => sendOrder(launch, input),
    sendFollowUp: (input) => sendFollowUp(launch, input),
    answerDialog: (input) => answerDialog(launch, input),
    recoverAll: (input) =>
      op<{ errors: StateError }>('wiring-recover-all')(async (ctx) => {
        const actions = await ctx.use(recoverAll(recover, input));
        await ctx.use(
          pruneAtStart({
            git: c.git,
            lock: c.lock,
            log: c.deps.log,
            state: c.cell.get(),
            instance: instanceOf(c),
            standing: standingOf(c, files),
            root: `${c.plan.mainClone}/${c.plan.config.worktreesFolder}`,
          }),
        );
        return actions;
      }),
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
    endAll: (input) => endAll(stop, input),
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
        const text = await ctx.use(files.readText(`${run.runDir}/${RUN_FILES.order}`));
        const order = text === undefined ? undefined : parseWorkOrder(text);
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
  };
}
