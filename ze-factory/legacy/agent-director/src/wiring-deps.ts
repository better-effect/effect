import path from 'node:path';
import { map } from '@better-effect/core';
import { panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { BeatPorts } from './beat.ts';
import { pickBoardSource } from './candidates.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import { CLAIM_WAIT_MS } from './claim-io.ts';
import type { ClaimPorts } from './claim-io.ts';
import type { StateError } from './errors.ts';
import type { FinishDeps } from './finish-types.ts';
import { WiringFault } from './errors.ts';
import type { PrepareContext } from './order-build.ts';
import { launchMemory } from './launch.ts';
import type { LaunchDeps } from './launch.ts';
import type { WiringContext } from './loop-context.ts';
import { homeOf } from './model.ts';
import type { HarnessKind, SlotRecord, WorktreeRecord } from './model.ts';
import type { HarnessPort } from './ports.ts';
import type { RequestContext } from './request-kinds.ts';
import { markerPrefixesOf } from './route-facts.ts';
import type { ProcessLayout } from './route-facts.ts';
import { runFilesOf } from './run-files.ts';
import type { RunFiles } from './run-files.ts';
import { DEFAULT_SHELL, shellKindOf } from './session-env.ts';
import type { SessionDeps } from './session-kit.ts';
import { patchSlot } from './state-cell.ts';
import { checkSlotNames } from './sweep-log.ts';
import type { SweepDeps } from './sweep-log.ts';
import { createStopMemory } from './stop.ts';
import type { StopPorts } from './stop.ts';
import type { TelemetryInput } from './telemetry.ts';
import type { WatchContext } from './watch-slot.ts';
import type { Claimed } from './claim-types.ts';
import type { RecoverPorts } from './recover.ts';
import { startBeat, beatInputOf } from './beat.ts';
import type { AttemptLedger } from './effect-ledger.ts';
import { clearSession } from './session-clear.ts';
import { postEndLine } from './sweep-lines.ts';
import { stopFinishOf } from './loop-memory.ts';
import { startBeatFor } from './loop-memory.ts';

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

function harnessesOf(c: WiringContext): (kind: HarnessKind) => HarnessPort {
  const wrap = (harness: HarnessPort): HarnessPort =>
    c.plan.coreDouble && harness.modelProof === undefined
      ? { ...harness, modelProof: DOUBLE_MODEL_PROOF }
      : harness;
  return (kind) => {
    const found = c.deps.harnesses.find((harness) => harness.kind === kind);
    return found === undefined
      ? panic(new WiringFault({ message: `no harness ${kind}` }))
      : wrap(found);
  };
}

export function sessionDepsOf(c: WiringContext, notices: Set<string>): SessionDeps {
  return {
    core: c.core,
    harnessOf: harnessesOf(c),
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
    space: c.plan.space,
    writeText: runFilesFor(c).writeText,
    checkNames: (input) =>
      checkSlotNames(
        { tracker: c.tracker, book: c.cell, clock: c.deps.clock, log: c.deps.log },
        input,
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
    waitMs: CLAIM_WAIT_MS,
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
  };
}

export function startBeatOf(
  c: WiringContext,
): (claimed: Claimed, onEnd: Parameters<typeof beatInputOf>[2]) => ReturnType<typeof startBeat> {
  return (claimed, onEnd) => startBeat(beatInputOf(beatPortsOf(c), claimed, onEnd));
}

function clearOf(
  c: WiringContext,
  session: SessionDeps,
): (slot: string) => Op<unknown, StateError> {
  return (slot) =>
    clearSession(session, {
      slot,
      proofText: c.memory.clearProof.get(slot),
      transcript: c.memory.clearTranscript.get(slot),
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
    clear: clearOf(c, session),
    onContinue: (claimed) => {
      startBeatFor(c.memory, startBeatOf(c), claimed);
    },
  };
}

export function candidatePortsOf(c: WiringContext): CandidatePorts {
  const candidates = c.memory.candidates;
  return {
    ...claimPortsOf(c),
    core: c.core,
    source:
      c.deps.board?.(c.plan.repository) ??
      pickBoardSource({ repository: c.plan.repository, env: c.deps.env }),
    policy: c.plan.vendorPolicy,
    limits: c.knowledge.limits,
    limitsText: c.knowledge.limitsText,
    first: c.plan.flags.first,
    once: c.plan.flags.once,
    ...(c.plan.flags.states === undefined ? {} : { states: c.plan.flags.states }),
    memory: candidates,
  };
}

export function stopPortsOf(
  c: WiringContext,
  input: { readonly session: SessionDeps; readonly finish: FinishDeps },
  stopMemory = createStopMemory(),
): StopPorts {
  return {
    ...claimPortsOf(c),
    core: c.core,
    store: c.deps.files.state,
    stopFile: c.deps.files.stop,
    signals: c.deps.signals,
    finish: stopFinishOf(c, input.finish),
    clear: (clear) => clearSession(input.session, clear),
    endLine: (end) =>
      postEndLine({ tracker: c.tracker, book: c.cell, clock: c.deps.clock, log: c.deps.log }, end),
    memory: stopMemory,
  };
}

export function launchDepsOf(c: WiringContext, session: SessionDeps): LaunchDeps {
  return {
    ...session,
    exists: (file) => c.deps.files.exists(file),
    memory: launchMemory(),
    silenceMs: c.knowledge.limits.silence,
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
              },
      })),
      () => undefined,
    );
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
  return {
    tracker: c.tracker,
    git: c.git,
    exec: c.deps.exec,
    files: runFilesFor(c),
    layout: layoutOf(c),
    repository: c.plan.repository,
    mainClone: c.plan.mainClone,
    worktreesFolder: c.plan.config.worktreesFolder,
    nxCacheFolder: c.plan.config.nxCacheFolder,
    base: input.base,
    markerTexts: markerPrefixesOf(c.knowledge.markerTexts),
    rows: c.knowledge.transitions,
    slot: {
      agentId: record?.agentId ?? '',
      model: record?.model ?? '',
      vendor: record?.vendor ?? '',
    },
    lock: c.lock,
    signal: input.signal,
    now: () => c.deps.clock.now(),
    record: patchOf(c, input.claimed.slot),
  };
}

export function requestContextOf(
  c: WiringContext,
  slot: string,
  signal: RequestContext['signal'],
): RequestContext {
  return {
    tracker: c.tracker,
    git: c.git,
    exec: c.deps.exec,
    files: runFilesFor(c),
    lock: c.lock,
    mainClone: c.plan.mainClone,
    worktreesFolder: c.plan.config.worktreesFolder,
    nxCacheFolder: c.plan.config.nxCacheFolder,
    markerTexts: markerPrefixesOf(c.knowledge.markerTexts),
    rows: c.knowledge.transitions,
    signal,
    now: () => c.deps.clock.now(),
    record: patchOf(c, slot),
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
  };
}

export function telemetryInputOf(c: WiringContext): TelemetryInput {
  return {
    exec: c.deps.exec,
    mainClone: c.plan.mainClone,
    entry: c.deps.tools.otel,
    layout: layoutOf(c),
    limits: c.knowledge.limits,
    now: c.deps.clock.now(),
  };
}
