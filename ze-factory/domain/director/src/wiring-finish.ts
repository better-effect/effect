import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { eligibilityView, recoveredClaimed } from '@better-effect/zf-claims';
import type { RunRecord, WorkOrder, Usage } from '@better-effect/zf-model';
import { mayWork } from '@better-effect/zf-eligibility';
import {
  DEFAULT_FINISH_TAIL,
  DEFAULT_PLAN_TASKS,
  gapUsage,
  MAX_PAUSED_ROUNDS,
  noSessionUsage,
  StateError,
  RUN_FILES,
  stopCauseOf,
} from '@better-effect/zf-model';
import { flowLimitOf } from '@better-effect/zf-process-rules';
import type { AttemptLedger } from '@better-effect/zf-ports';
import type { FinishDeps, UsageInput } from './finish-types.ts';
import { deniedOf } from '@better-effect/zf-harness-contract';
import type { WiringContext } from './loop-context.ts';
import { orderChanged } from './order-seal.ts';
import { poolPlanOf } from './pool-plan.ts';
import { tableOf } from '@better-effect/zf-effects';
import {
  mergedTreePrepared,
  writeRoundFollowUp,
  parseWorkOrder,
  planTreeOf,
  runProofGates,
  RUNNER_FILE_MAX,
  questionNumbersOf,
} from '@better-effect/zf-work-order';
import type { RequestContext, RequestRun } from '@better-effect/zf-work-order';
import { continueOf } from './wiring-continue.ts';
import { gatingOf } from './wiring-gating.ts';
import {
  privateDirOf,
  recordOf,
  requestContextOf,
  runFilesFor,
  telemetryOf,
} from './wiring-deps.ts';
import { tuningOf } from './wiring-tuning.ts';
import { endSession } from '@better-effect/zf-sessions';
import type { SessionDeps } from '@better-effect/zf-sessions';

function pausedRoundsOf(c: WiringContext): number {
  const read = flowLimitOf(c.knowledge.limitsText, 'paused-rounds');
  return read.kind === 'valid' ? read.value : MAX_PAUSED_ROUNDS;
}

export function attemptsOf(c: WiringContext, commonDir: string): AttemptLedger {
  return c.deps.attempts({
    folder: path.join(commonDir, c.plan.config.attemptsFolder),
    pid: c.deps.host.pid,
  });
}

function pinnedOrder(order: WorkOrder, run: RunRecord): WorkOrder {
  const { worktree } = run;
  return {
    ...order,
    runId: run.runId,
    runDir: run.runDir,
    resultFile: path.join(run.runDir, RUN_FILES.result),
    issue: { ...order.issue, number: run.issue },
    state: run.state === 'job' ? order.state : run.state,
    worktree:
      order.worktree === null || worktree === null
        ? null
        : {
            ...order.worktree,
            path: worktree.path,
            branch: worktree.branch,
            detached: worktree.detached,
          },
  };
}

export function orderOfRun(
  c: WiringContext,
  run: RunRecord,
): Op<WorkOrder | undefined, StateError> {
  return op<{ errors: StateError }>('wiring-read-order')(async (ctx) => {
    const read = await ctx.use(
      runFilesFor(c).readSafe(`${run.runDir}/${RUN_FILES.order}`, RUNNER_FILE_MAX),
    );
    const order = read.kind === 'text' ? parseWorkOrder(read.text) : undefined;
    if (order === undefined || orderChanged(run, order)) return undefined;
    return pinnedOrder(order, run);
  });
}

function gateFollowUp(c: WiringContext): FinishDeps['followUp'] {
  return (input) =>
    op<{ errors: StateError }>('wiring-gate-follow-up')(async (ctx) => {
      const run = recordOf(c, input.slot)?.run;
      const order =
        run === null || run === undefined ? undefined : await ctx.use(orderOfRun(c, run));
      if (run === null || run === undefined || order === undefined) {
        return ctx.fail(
          new StateError({
            message: `no work order for ${input.slot}`,
            file: 'work-order.json',
            problems: ['missing'],
          }),
        );
      }
      return ctx.use(writeRoundFollowUp(runFilesFor(c), order, run, input));
    });
}

interface SlotRequest {
  readonly context: RequestContext;
  readonly run: RequestRun;
}

function slotRequest(c: WiringContext, slot: string): Op<SlotRequest | undefined, StateError> {
  return op<{ errors: StateError }>('wiring-slot-request')(async (ctx) => {
    const record = recordOf(c, slot);
    const run = record?.run ?? undefined;
    const order = run === undefined ? undefined : await ctx.use(orderOfRun(c, run));
    if (record === undefined || run === undefined || order === undefined) return undefined;
    const signal = {
      get aborted() {
        return c.memory.signal.kind === 'now';
      },
    };
    const claimed = recoveredClaimed(record, run);
    return {
      context: requestContextOf(c, slot, signal),
      run: { order, rounds: run.rounds, pickPosted: false, claimed },
    };
  });
}

function planPortsOf(c: WiringContext): Pick<FinishDeps, 'proofGates' | 'planTree'> {
  return {
    proofGates: (slot) =>
      op<{ errors: StateError }>('wiring-proof-gates')(async (ctx) => {
        const found = await ctx.use(slotRequest(c, slot));
        if (found === undefined) return { kind: 'fault', why: `no work order for ${slot}` };
        const { proofMinutes } = c.plan.config.planTasks ?? DEFAULT_PLAN_TASKS;
        return ctx.use(runProofGates(found.context, found.run, proofMinutes));
      }),
    planTree: (slot, sha) =>
      op<{ errors: StateError }>('wiring-plan-tree')(async (ctx) => {
        const found = await ctx.use(slotRequest(c, slot));
        if (found === undefined) return { kind: 'failed', why: `no work order for ${slot}` };
        return ctx.use(planTreeOf(found.context, found.run, sha));
      }),
  };
}

function finishPoolOf(c: WiringContext): Pick<FinishDeps, 'pool'> {
  if (poolPlanOf(c.plan).seats === undefined) return {};
  return {
    pool: {
      entered: () => {
        if (c.memory.claimTask !== undefined) c.memory.freedInClaim = true;
        c.memory.claimSoon();
        c.memory.wake.wake();
      },
    },
  };
}

function finishTailOf(
  config: WiringContext['plan']['config'],
): Pick<FinishDeps, 'detachTail' | 'lateScratches' | 'carryFacts'> {
  const { finish, finishTail } = config;
  return {
    detachTail: finishTail?.detach ?? DEFAULT_FINISH_TAIL.detach,
    lateScratches: finishTail?.scratches ?? false,
    carryFacts: finish?.carryFacts === true,
  };
}

function questionNumbersIn(c: WiringContext): Pick<FinishDeps, 'questionNumbers'> {
  const { decide, orderSpeed, questionQueue } = c.plan.config;
  if (decide.numberQuestions !== true) return {};
  const waitMs = orderSpeed?.nextQuestionWaitMs ?? 0;
  return { questionNumbers: questionNumbersOf(c.urgent ?? c.tracker, questionQueue, waitMs) };
}

export function finishDepsOf(
  c: WiringContext,
  input: { readonly commonDir: string; readonly session: SessionDeps },
): FinishDeps {
  const { limits } = c.knowledge;
  return {
    tracker: c.urgent ?? c.tracker,
    git: c.git,
    gitLock: c.lock,
    files: c.deps.files.runs,
    attempts: attemptsOf(c, input.commonDir),
    clock: c.deps.clock,
    log: c.deps.log,
    state: c.cell,
    budgets: limits.retry,
    table: tableOf(),
    repository: c.plan.repository,
    env: c.deps.env,
    denied: deniedOf(c.deps.harnesses.map((harness) => harness.auth.deniedVariables)),
    login: c.plan.login,
    breakerMs: limits.breaker,
    wait: tuningOf(c).waitOf,
    eligibility: (snapshot, order) => {
      const found = mayWork(
        eligibilityView(snapshot),
        { agentId: order.agentId, model: order.model, vendor: order.vendor },
        order.state,
        c.plan.vendorPolicy,
      );
      return found.kind === 'yes'
        ? { answer: 'yes', independence: found.independence }
        : { answer: found.kind, independence: null };
    },
    exec: c.deps.exec,
    core: c.core,
    beatOf: (slot) => c.memory.beats.get(slot),
    meterOf: (slot) => c.memory.meters.get(slot),
    followUp: gateFollowUp(c),
    usageOf: (request) => usageOfRun(c, request),
    later: (key, work) => {
      if (!c.memory.tasks.has(key)) c.memory.start(key, work);
    },
    ...(c.plan.config.faults === undefined ? {} : { faults: c.plan.config.faults }),
    ...finishPoolOf(c),
    ...finishTailOf(c.plan.config),
    usageUnknown: c.memory.usageUnknown,
    unmarkedEnds: c.memory.unmarkedEnds,
    stopping: () => c.memory.signal.kind !== 'none',
    pricesChecked: c.plan.pricesChecked,
    continuePaused: continueOf(c),
    endSession: (slot, transcript) =>
      endSession(input.session, {
        slot,
        transcript,
        next: c.memory.pending.get(slot),
        deadline: undefined,
        coreId: c.memory.coreID,
      }),
    readText: (file) => c.deps.files.readText(file),
    exists: (file) => c.deps.files.exists(file),
    mergedTree: ({ slot, path: tree, head }) =>
      mergedTreePrepared(requestContextOf(c, slot, { aborted: false }), {
        path: tree,
        runDir: recordOf(c, slot)?.run?.runDir ?? '',
        head,
      }),
    ...planPortsOf(c),
    gating: gatingOf(c),
    running: c.memory.finishing,
    releaseBy: c.memory.releaseBy,
    ...(c.plan.config.localGates === undefined ? {} : { localGates: c.plan.config.localGates }),
    ...(c.plan.config.generators === undefined ? {} : { generators: c.plan.config.generators }),
    ...(c.plan.config.commitAllow === undefined ? {} : { commitAllow: c.plan.config.commitAllow }),
    mainClone: c.plan.mainClone,
    questionsToQuorum: c.plan.config.decide.questionsToQuorum,
    checkQuestions: c.plan.config.decide.checkQuestions === true,
    ...questionNumbersIn(c),
    checkAsker: c.plan.config.decide.checkAsker === true,
    worktreesFolder: c.plan.config.worktreesFolder,
    privateDirOf: (runID) => privateDirOf(c, runID),
    cooldownMs: limits.itemCooldown,
    failureWindowMs: limits.itemFailureWindow,
    pausedRounds: pausedRoundsOf(c),
    rounds: tuningOf(c).rounds,
    stopped: () => c.memory.signal.kind === 'now',
    stopCause: () => stopCauseOf(c.memory.signal),
    capCut: () => c.memory.signal.kind === 'now' && c.memory.signal.reason === 'cap',
    commands: {
      redScope: c.plan.config.redScope,
      cleanRoom: c.plan.config.cleanRoom,
      cacheFolder: c.plan.config.nxCacheFolder,
      preflight: c.plan.config.preflight,
      planBase: c.plan.config.planBase,
      frozenPaths: c.plan.config.frozenPaths,
      ...(c.plan.config.closedFolders === undefined
        ? {}
        : { closedFolders: c.plan.config.closedFolders }),
      exactJudge: c.plan.config.gateJudge?.exact === true,
      redCaseJudge: c.plan.config.redCaseJudge,
    },
    selfCheckCommand: ['node', c.deps.tools.worker],
    processFolder: c.plan.config.processFolder,
    token: c.deps.token,
    times: tuningOf(c).gate,
    breakers: c.plan.config.breakers,
    windows: {
      runnerWindowMs: limits.failedRuns.runnerWindowMs,
      environmentByCause: c.plan.config.breakers.environmentFailures.count === 0,
      environmentWindowMs: c.plan.config.breakers.environmentFailures.windowMinutes * 60_000,
    },
  };
}

export function usageOfRun(c: WiringContext, input: UsageInput): Op<Usage> {
  return op('wiring-usage-of-run')(async (ctx) => {
    const price = c.plan.pricesChecked;
    if (input.run.promptSentAt === null) return noSessionUsage(price);
    if (input.agentId === '') return gapUsage('no-slot', price);
    const found = await ctx.use(
      telemetryOf(c).usage({
        agentId: input.agentId,
        runId: input.run.runId,
        endedAt: input.endedAt,
        model: input.model,
      }),
    );
    if (found.usage !== 'no-telemetry') return found;
    const plugin = c.deps.harnesses.find((each) => each.id === input.harness);
    return gapUsage(
      plugin?.usage.tokens === 'none' ? 'harness-reports-none' : 'no-telemetry',
      price,
    );
  });
}
