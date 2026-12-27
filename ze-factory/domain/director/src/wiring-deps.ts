import path from 'node:path';
import { map } from '@better-effect/core';
import { settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type {
  BeatPorts,
  CandidatePorts,
  ClaimPorts,
  Claimed,
  RecoverPorts,
} from '@better-effect/zf-claims';
import { startBeat, beatInputOf } from '@better-effect/zf-claims';
import type { StateError, HarnessID, SlotRecord, WorktreeRecord } from '@better-effect/zf-model';
import type { FinishDeps } from './finish-types.ts';
import type { PrepareContext, RequestContext } from '@better-effect/zf-work-order';
import {
  launchMemory,
  DEFAULT_SHELL,
  shellKindOf,
  endSession,
  slotStatesOf,
} from '@better-effect/zf-sessions';
import type { LaunchDeps, SessionDeps } from '@better-effect/zf-sessions';
import { detachedOf, runExecOf } from './loop-jobs.ts';
import type { WiringContext } from './loop-context.ts';
import { queuedExec } from '@better-effect/zf-heavy-queue';
import {
  DEFAULT_CLAIM_WALK,
  DEFAULT_GH_BUDGET,
  DEFAULT_UNSTAFFED_MINUTES,
  homeOf,
  privateFolderOf,
  withWait,
} from '@better-effect/zf-model';
import { timed } from './finish-common.ts';
import { poolPlanOf } from './pool-plan.ts';
import { graceOf } from './wiring-grace.ts';
import { orderConfigOf, orderTimesOf, wipPushOf } from './wiring-order-tuning.ts';
import { startRefusalOf } from './wiring-gate-start.ts';
import type { HarnessPlugin } from '@better-effect/zf-harness-contract';
import { markerPrefixesOf } from '@better-effect/zf-process-rules';
import type { ProcessLayout } from '@better-effect/zf-process-rules';
import { runFilesOf, patchSlot } from '@better-effect/zf-state';
import type { RunFiles } from '@better-effect/zf-state';
import { checkSlotNames, postEndLine } from '@better-effect/zf-jobs';
import type { SweepDeps } from '@better-effect/zf-jobs';
import { createStopMemory } from './stop.ts';
import { markerHeadsOf } from './stop-policy.ts';
import type { StopPorts } from './stop.ts';
import type { AttemptLedger, Exec, TelemetryReader } from '@better-effect/zf-ports';
import type { WatchContext } from './watch-slot.ts';
import { instanceOf, standingOf } from './wiring-leftovers.ts';
import { placeFor } from './wiring-place.ts';
import { stopFinishOf } from './loop-memory.ts';
import { startBeatFor } from './loop-memory.ts';
import { steadyFor } from './steady-git.ts';
import { tuningOf } from './wiring-tuning.ts';
import { adoptOf } from './wiring-ahead.ts';
import { takeRoomOf } from './wiring-pool.ts';
import { requestExecutorOf } from './wiring-requests.ts';
import { keptFor } from './kept.ts';

const launchMemoryFor = Object.freeze(keptFor(launchMemory));
const stopMemoryFor = Object.freeze(keptFor(createStopMemory));

export const DOUBLE_MODEL_PROOF: Readonly<RegExp> = Object.freeze(
  /^core-double model (?<model>\S+)$/mu,
);

export interface Owned {
  readonly session: SessionDeps;
  readonly launch: LaunchDeps;
  readonly sweep: SweepDeps;
  readonly claim: ClaimPorts;
  readonly candidates: CandidatePorts;
  readonly recover: RecoverPorts;
  readonly beat: BeatPorts;
  readonly files: RunFiles;
  readonly attempts: AttemptLedger;
}

export function layoutOf(c: WiringContext): ProcessLayout {
  return { folder: c.plan.config.processFolder, entry: c.plan.config.processEntry };
}

function shellPathOf(env: WiringContext['deps']['env']): string {
  const given = env['SHELL'];
  return given === undefined || given === '' ? DEFAULT_SHELL : given;
}

function harnessesOf(c: WiringContext): readonly HarnessPlugin[] {
  return c.deps.harnesses.map((harness) =>
    c.plan.coreDouble && harness.models.proof === undefined
      ? {
          ...harness,
          models: { ...harness.models, proof: { line: DOUBLE_MODEL_PROOF, prefixes: [] } },
        }
      : harness,
  );
}

export function sessionDepsOf(c: WiringContext, notices: Set<string>): SessionDeps {
  const harnesses = harnessesOf(c);
  return {
    core: c.core,
    harnessOf: (id: HarnessID) => harnesses.find((harness) => harness.id === id),
    harnesses,
    vendorOf: (model) => c.plan.vendorPolicy.vendorOf(model),
    book: c.cell,
    clock: c.deps.clock,
    log: c.deps.log,
    paths: {
      mainClone: c.plan.mainClone,
      home: homeOf(c.deps.env, c.deps.host.userHome),
      nxCache: path.join(c.plan.mainClone, c.plan.config.nxCacheFolder),
    },
    shellPath: shellPathOf(c.deps.env),
    shell: shellKindOf(shellPathOf(c.deps.env)) ?? 'posix',
    notices,
    placement: c.plan.placement,
    placeOf: placeFor(c),
    writeText: runFilesFor(c).writeText,
    readText: runFilesFor(c).readText,
    times: tuningOf(c).sessions,
    parkPolicy: tuningOf(c).slotPark,
    checkNames: (input) =>
      checkSlotNames(
        { tracker: c.tracker, book: c.cell, clock: c.deps.clock, log: c.deps.log },
        input,
        c.memory.previousStart,
      ),
  };
}

export function claimPortsOf(c: WiringContext): ClaimPorts {
  return {
    tracker: c.tracker,
    git: c.git,
    files: c.deps.files.runs,
    clock: c.deps.clock,
    log: c.deps.log,
    state: c.cell,
    retry: c.knowledge.limits.retry,
    leaseMs: c.knowledge.limits.lease,
    waitOf: tuningOf(c).waitOf,
    login: c.plan.login,
  };
}

export function beatPortsOf(c: WiringContext): BeatPorts {
  return {
    tracker: c.tracker,
    git: c.git,
    core: c.core,
    clock: c.deps.clock,
    log: c.deps.log,
    cell: c.cell,
    leaseMs: c.knowledge.limits.lease,
    retry: c.knowledge.limits.retry,
    breakerMs: c.knowledge.limits.breaker,
    gridMs: (c.plan.config.ghBudget ?? DEFAULT_GH_BUDGET).beatGridMs,
  };
}

export function startBeatOf(
  c: WiringContext,
): (claimed: Claimed, onEnd: Parameters<typeof beatInputOf>[2]) => ReturnType<typeof startBeat> {
  return (claimed, onEnd) => startBeat(beatInputOf(beatPortsOf(c), claimed, onEnd));
}

export function endOf(
  c: WiringContext,
  session: SessionDeps,
): (slot: string) => Op<unknown, StateError> {
  return (slot) =>
    endSession(session, {
      slot,
      transcript: c.memory.endTranscript.get(slot),
      next: c.memory.pending.get(slot),
      deadline: undefined,
      coreId: c.memory.coreID,
    });
}

export function recoverPortsOf(c: WiringContext, session: SessionDeps): RecoverPorts {
  return {
    ...claimPortsOf(c),
    core: c.core,
    breakerMs: c.knowledge.limits.breaker,
    clear: endOf(c, session),
    onContinue: (claimed) => {
      startBeatFor(c.memory, startBeatOf(c), claimed);
    },
  };
}

type DirectorConfig = WiringContext['plan']['config'];

function walkPortsOf({
  claimWalk,
}: DirectorConfig): Pick<
  CandidatePorts,
  'warmWidth' | 'stopOnLimit' | 'listSlots' | 'writeWidth' | 'laneWaitMs' | 'shareNewWork'
> {
  const { warmWidth, stopOnLimit, listSlots, shareNewWork } = claimWalk ?? {};
  const { writeWidth = 0, laneWaitSeconds = 0 } = claimWalk ?? {};
  return {
    ...(warmWidth === undefined ? {} : { warmWidth }),
    stopOnLimit: stopOnLimit === true,
    listSlots: listSlots === true,
    writeWidth,
    laneWaitMs: laneWaitSeconds * 1000,
    shareNewWork: shareNewWork === true,
  };
}

function flowPortsOf({
  flow,
  stall,
  stageViews,
  prLines,
  claimChecks,
}: DirectorConfig): Pick<
  CandidatePorts,
  'flow' | 'stall' | 'stageViews' | 'prLines' | 'claimChecks'
> {
  return {
    ...(flow === undefined ? {} : { flow }),
    ...(stall === undefined ? {} : { stall }),
    ...(stageViews === undefined ? {} : { stageViews }),
    ...(prLines === undefined ? {} : { prLines }),
    ...(claimChecks === undefined ? {} : { claimChecks }),
  };
}

export function candidatePortsOf(c: WiringContext): CandidatePorts {
  const candidates = c.memory.candidates;
  const startRefusal = startRefusalOf(c);
  const { answer, seats } = poolPlanOf(c.plan);
  const lineStates = slotStatesOf(answer);
  return {
    ...claimPortsOf(c),
    core: c.core,
    source: c.deps.board(c.plan.repository, c.plan.config.trustedLogins, c.tracker),
    policy: c.plan.vendorPolicy,
    limits: c.knowledge.limits,
    limitsText: c.knowledge.limitsText,
    first: c.plan.flags.first,
    once: c.plan.flags.once,
    ...(c.plan.flags.states === undefined ? {} : { states: c.plan.flags.states }),
    ...(seats === undefined ? {} : { seats }),
    slotStates: (slot) => lineStates.get(slot),
    noDecision: c.plan.config.decide.excludedModels,
    unstaffedMinutes: c.plan.config.decide.unstaffedMinutes ?? DEFAULT_UNSTAFFED_MINUTES,
    ...flowPortsOf(c.plan.config),
    ...walkPortsOf(c.plan.config),
    freshReads: c.plan.config.claimWalk?.freshReads ?? DEFAULT_CLAIM_WALK.freshReads,
    findPull: c.plan.config.claimWalk?.findPull === true,
    mergeQueue: c.tracker,
    queueWaitMs: (c.plan.config.claimWalk?.queueWaitMinutes ?? 0) * 60_000,
    memory: candidates,
    startFinding: {
      at: () => c.memory.startCheckFailedAt,
      set: (at) => {
        c.memory.startCheckFailedAt = at;
      },
    },
    ...(startRefusal === undefined ? {} : { startRefusal }),
  };
}

export function stopPortsOf(
  c: WiringContext,
  input: { readonly session: SessionDeps; readonly finish: FinishDeps },
  stopMemory = stopMemoryFor(c.memory),
): StopPorts {
  return {
    ...claimPortsOf(c),
    core: c.core,
    store: c.deps.files.state,
    stopFile: c.deps.files.stop,
    signals: c.deps.signals,
    finish: stopFinishOf(c, input.finish),
    end: (end) => endSession(input.session, end),
    endLine: (end) =>
      postEndLine({ tracker: c.tracker, book: c.cell, clock: c.deps.clock, log: c.deps.log }, end),
    memory: stopMemory,
    breakers: c.plan.config.breakers,
    slotInRow: c.knowledge.limits.failedRuns.slotInRow,
    markerHeads: markerHeadsOf(c.knowledge.markerTexts),
  };
}

export function launchDepsOf(c: WiringContext, session: SessionDeps): LaunchDeps {
  return {
    ...session,
    exists: (file) => c.deps.files.exists(file),
    memory: launchMemoryFor(c.memory),
    silenceMs: c.knowledge.limits.silence,
    denyGraceMs: c.plan.config.permissionPrompts.graceSeconds * 1000,
  };
}

export function recordOf(c: WiringContext, slot: string): SlotRecord | undefined {
  return c.cell.get().slots.find((record) => record.slot === slot);
}

export function runFilesFor(c: WiringContext): RunFiles {
  return runFilesOf(c.deps.files.runs);
}

interface RunPatch {
  readonly worktree?: WorktreeRecord;
  readonly rounds?: number;
  readonly progressMarks?: readonly string[];
  readonly inputRepeated?: boolean;
}

function patchOf(c: WiringContext, slot: string): (patch: RunPatch) => Op<void, StateError> {
  return (patch) =>
    map(
      patchSlot(c.cell, slot, (record) => ({
        ...record,
        run:
          record.run === null
            ? null
            : {
                ...record.run,
                ...(patch.worktree === undefined ? {} : { worktree: patch.worktree }),
                ...(patch.rounds === undefined ? {} : { rounds: patch.rounds }),
                ...(patch.progressMarks === undefined
                  ? {}
                  : {
                      progressMarks: patch.progressMarks,
                      inputRepeated: patch.inputRepeated === true,
                    }),
              },
      })),
      () => undefined,
    );
}

function waitNoted(
  c: WiringContext,
  slot: string,
): (waitMs: number, runMs: number) => Op<void, StateError> {
  return (waitMs, runMs) => {
    const to = c.deps.clock.now() - runMs;
    const wait = { from: to - waitMs, to };
    return map(
      patchSlot(c.cell, slot, (record) =>
        record.run === null
          ? record
          : { ...record, run: timed(record.run, withWait(record.run.timing, wait)) },
      ),
      () => undefined,
    );
  };
}

export function privateDirOf(c: WiringContext, runID: string): string {
  return privateFolderOf(homeOf(c.deps.env, c.deps.host.userHome), runID);
}

function runsParallel(c: WiringContext): boolean {
  return c.plan.config.orderSpeed?.parallelRuns === true;
}

function openPlansOf(c: WiringContext): Pick<PrepareContext, 'openPlans'> {
  const { repository, config } = c.plan;
  if (config.samePlanFiles !== true) return {};
  const source = c.deps.board(repository, config.trustedLogins, c.tracker);
  return {
    openPlans: () =>
      map(settle(source.board(c.deps.clock.now())), (read) =>
        read.kind === 'ok' ? read.value.board.issues : undefined,
      ),
  };
}

export function prepareContextOf(
  c: WiringContext,
  input: {
    readonly claimed: Claimed;
    readonly base: PrepareContext['base'];
    readonly signal: PrepareContext['signal'];
  },
): PrepareContext {
  const record = recordOf(c, input.claimed.slot);
  const adopt = adoptOf(c);
  return {
    tracker: c.tracker,
    git: steadyFor(c.git, c.plan.config.faults, c.deps.log, input.claimed.slot),
    exec: runExecOf(
      c.heavy,
      {
        kind: 'prepare',
        slot: input.claimed.slot,
        issue: input.claimed.issue,
        claimedAt: record?.run?.phaseAt,
        cancelled: () => false,
        beside: runsParallel(c),
        noteWait: waitNoted(c, input.claimed.slot),
      },
      c.deps.exec,
      { jobs: detachedOf(c.plan.config, c.deps), run: input.claimed },
    ),
    files: runFilesFor(c),
    layout: layoutOf(c),
    repository: c.plan.repository,
    mainClone: c.plan.mainClone,
    worktreesFolder: c.plan.config.worktreesFolder,
    nxCacheFolder: c.plan.config.nxCacheFolder,
    builtFiles: c.plan.config.builtFiles,
    questionQueue: c.plan.config.questionQueue,
    hostRules: c.core.workerRules,
    base: input.base,
    meter: c.memory.meters.get(input.claimed.slot),
    markerTexts: markerPrefixesOf(c.knowledge.markerTexts),
    markerRows: c.knowledge.markerTexts,
    rows: c.knowledge.transitions,
    slot: {
      agentId: record?.agentId ?? '',
      model: record?.model ?? '',
      vendor: record?.vendor ?? '',
    },
    lock: c.lock,
    instance: instanceOf(c),
    standing: standingOf(c, runFilesFor(c)),
    log: c.deps.log,
    signal: input.signal,
    now: () => c.deps.clock.now(),
    leaseUntil: () => recordOf(c, input.claimed.slot)?.run?.leaseUntil,
    ...graceOf(c),
    ...orderTimesOf(c),
    ...openPlansOf(c),
    ...orderConfigOf(c),
    wip: wipPushOf(c.plan.config),
    ...takeRoomOf(c, {
      slot: input.claimed.slot,
      issue: input.claimed.issue,
      follows: false,
      noteWait: waitNoted(c, input.claimed.slot),
    }),
    privateDir: privateDirOf(c, input.claimed.runId),
    record: patchOf(c, input.claimed.slot),
    ...(adopt === undefined ? {} : { adopt }),
  };
}

function requestExecOf(c: WiringContext, slot: string): Exec {
  const queued = queuedExec(
    c.heavy,
    {
      kind: 'request',
      slot,
      issue: recordOf(c, slot)?.run?.issue ?? 0,
      cancelled: () => false,
      beside: runsParallel(c),
      endsWithRunner: true,
      stepsApart: c.plan.config.heavyQueue.prepareStepsApart === true,
      noteWait: waitNoted(c, slot),
    },
    c.deps.exec,
  );
  return (input) => queued({ ...input, follows: true });
}

export function requestContextOf(
  c: WiringContext,
  slot: string,
  signal: RequestContext['signal'],
): RequestContext {
  const run = recordOf(c, slot)?.run;
  return {
    tracker: c.tracker,
    git: c.git,
    exec: requestExecOf(c, slot),
    files: runFilesFor(c),
    lock: c.lock,
    instance: instanceOf(c),
    mainClone: c.plan.mainClone,
    worktreesFolder: c.plan.config.worktreesFolder,
    nxCacheFolder: c.plan.config.nxCacheFolder,
    builtFiles: c.plan.config.builtFiles,
    questionQueue: c.plan.config.questionQueue,
    markerTexts: markerPrefixesOf(c.knowledge.markerTexts),
    markerRows: c.knowledge.markerTexts,
    rows: c.knowledge.transitions,
    signal,
    now: () => c.deps.clock.now(),
    ...(run === null || run === undefined ? {} : { privateDir: privateDirOf(c, run.runId) }),
    record: patchOf(c, slot),
    ...orderTimesOf(c),
    ...orderConfigOf(c),
    ...takeRoomOf(c, {
      slot,
      issue: run?.issue ?? 0,
      follows: true,
      noteWait: waitNoted(c, slot),
    }),
    ...requestExecutorOf(c),
  };
}

export function watchContextOf(c: WiringContext, vendor: string): WatchContext {
  return {
    core: c.core,
    git: c.git,
    files: runFilesFor(c),
    limits: c.knowledge.limits,
    vendor,
    log: c.deps.log,
    ...(c.deps.clock.monotonic === undefined ? {} : { mono: c.deps.clock.monotonic }),
  };
}

export function telemetryOf(c: WiringContext): TelemetryReader {
  return c.deps.telemetry({
    mainClone: c.plan.mainClone,
    layout: layoutOf(c),
    limits: c.knowledge.limits,
  });
}
