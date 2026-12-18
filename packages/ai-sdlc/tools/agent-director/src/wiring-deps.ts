import path from 'node:path';
import { map, mapError } from '@better-effect/core';
import { op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { tokenOf, readAuthToken } from '@better-effect/tools-pick';
import { attemptLedger } from './airlocks/attempts.ts';
import type { BeatPorts } from './beat.ts';
import { pickBoardSource } from './candidates.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import { readSnapshot } from './candidate-snapshot.ts';
import { continuePaused } from './claim.ts';
import { CLAIM_WAIT_MS, markersOf } from './claim-io.ts';
import type { ClaimPorts } from './claim-io.ts';
import type { WorkOrder } from './documents.ts';
import { eligibilityView } from './candidate-snapshot.ts';
import { mayWork } from './eligibility.ts';
import { StateError, TrackerError, WiringFault } from './errors.ts';
import type { FinishDeps } from './finish-types.ts';
import { writeFollowUp } from './work-order.ts';
import type { PrepareContext } from './order-build.ts';
import { launchMemory } from './launch.ts';
import type { LaunchDeps } from './launch.ts';
import type { WiringContext } from './loop-context.ts';
import { homeOf } from './model.ts';
import type { HarnessKind, RunRecord, SlotRecord, WorkState, WorktreeRecord } from './model.ts';
import type { HarnessPort } from './ports.ts';
import type { RequestContext } from './request-kinds.ts';
import { markerPrefixesOf } from './route-facts.ts';
import type { ProcessLayout } from './route-facts.ts';
import { runFilesOf } from './run-files.ts';
import type { RunFiles } from './run-files.ts';
import type { ShellKind } from './session-env.ts';
import type { SessionDeps } from './session-kit.ts';
import { patchSlot } from './state-cell.ts';
import type { SweepDeps } from './sweep-log.ts';
import { createStopMemory } from './stop.ts';
import type { StopPorts } from './stop.ts';
import { tableOf } from './transitions.ts';
import { usageOf } from './telemetry.ts';
import type { TelemetryInput } from './telemetry.ts';
import type { WatchContext } from './watch-slot.ts';
import { parseWorkOrder } from './work-order-schema.ts';
import type { Claimed } from './steps.ts';
import type { FollowUp } from './steps.ts';
import { RUN_FILES } from './constants.ts';
import type { RecoverPorts } from './recover.ts';
import { startBeat, beatInputOf } from './beat.ts';
import type { AttemptLedger } from './effect-ledger.ts';
import { clearSession } from './session-clear.ts';
import { postEndLine } from './sweep-log.ts';
import { stopFinishOf } from './loop-memory.ts';
import { startBeatFor } from './loop-memory.ts';

export const DOUBLE_MODEL_PROOF: Readonly<RegExp> = Object.freeze(
  /^herdr-double model (?<model>\S+)$/mu,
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

function shellOf(env: WiringContext['deps']['env']): ShellKind {
  return path.basename(env['SHELL'] ?? '') === 'fish' ? 'fish' : 'posix';
}

function harnessesOf(c: WiringContext): (kind: HarnessKind) => HarnessPort {
  const wrap = (harness: HarnessPort): HarnessPort =>
    c.plan.herdrDouble && harness.modelProof === undefined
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
    herdr: c.herdr,
    tracker: c.tracker,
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
    shell: shellOf(c.deps.env),
    notices,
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
    herdr: c.herdr,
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
      next: c.memory.pending.get(slot),
      deadline: undefined,
      serverId: c.memory.serverID,
    });
}

export function recoverPortsOf(c: WiringContext, session: SessionDeps): RecoverPorts {
  return {
    ...claimPortsOf(c),
    herdr: c.herdr,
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
    herdr: c.herdr,
    source:
      c.deps.board?.(c.plan.repository) ??
      pickBoardSource({ repository: c.plan.repository, env: c.deps.env }),
    policy: c.plan.vendorPolicy,
    limits: c.knowledge.limits,
    limitsText: c.knowledge.limitsText,
    first: c.plan.flags.first,
    once: c.plan.flags.once,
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
    herdr: c.herdr,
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

function recordOf(c: WiringContext, slot: string): SlotRecord | undefined {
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
    herdr: c.herdr,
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

export function attemptsOf(c: WiringContext, commonDir: string): AttemptLedger {
  if (c.deps.attempts !== undefined) return c.deps.attempts;
  const via = <A>(use: (ledger: AttemptLedger) => Op<A, StateError>): Op<A, StateError> =>
    op<{ errors: StateError }>('wiring-attempts')(async (ctx) =>
      ctx.use(
        use(
          attemptLedger({
            folder: path.join(commonDir, c.plan.config.attemptsFolder),
            pid: c.deps.host.pid,
          }),
        ),
      ),
    );
  return {
    count: (issue, action) => via((ledger) => ledger.count(issue, action)),
    read: (issue, action) => via((ledger) => ledger.read(issue, action)),
    clear: (issue, action) => via((ledger) => ledger.clear(issue, action)),
    clearItem: (issue) => via((ledger) => ledger.clearItem(issue)),
  };
}

function tokenOfWiring(c: WiringContext): () => Op<string, TrackerError> {
  return () =>
    c.deps.token?.() ??
    mapError(
      tokenOf(c.deps.env, readAuthToken),
      (failure) =>
        new TrackerError({
          message: `no GitHub token: ${failure.message}`,
          class: 'credentials-lost',
          status: undefined,
          write: false,
        }),
    );
}

function orderOfRun(c: WiringContext, runDir: string): Op<WorkOrder | undefined, StateError> {
  return op<{ errors: StateError }>('wiring-read-order')(async (ctx) => {
    const text = await ctx.use(runFilesFor(c).readText(`${runDir}/${RUN_FILES.order}`));
    return text === undefined ? undefined : parseWorkOrder(text);
  });
}

function gateFollowUp(c: WiringContext): FinishDeps['followUp'] {
  return (input) =>
    op<{ errors: StateError }>('wiring-gate-follow-up')(async (ctx): Promise<FollowUp> => {
      const run = recordOf(c, input.slot)?.run;
      const order =
        run === null || run === undefined ? undefined : await ctx.use(orderOfRun(c, run.runDir));
      if (run === null || run === undefined || order === undefined) {
        return ctx.fail(
          new StateError({
            message: `no work order for ${input.slot}`,
            file: 'work-order.json',
            problems: ['missing'],
          }),
        );
      }
      const made = await ctx.use(
        writeFollowUp(runFilesFor(c), order, {
          kind: 'gate',
          gate: input.lines[0] ?? 'gate',
          log: input.files[0]?.path ?? '',
          round: run.gateRounds,
        }),
      );
      return { kind: 'gate', runId: run.runId, round: made.k, file: made.path };
    });
}

export function refusal(slot: string, why: string): StateError {
  return new StateError({
    message: `cannot continue ${slot}: ${why}`,
    file: slot,
    problems: [why],
  });
}

interface Continuable {
  readonly record: SlotRecord;
  readonly run: RunRecord;
  readonly state: WorkState;
}

function continuable(c: WiringContext, slot: string): Continuable | undefined {
  const record = recordOf(c, slot);
  const run = record?.run;
  if (record === undefined || run === null || run === undefined || run.state === 'job') {
    return undefined;
  }
  return { record, run, state: run.state };
}

function continueOf(c: WiringContext): FinishDeps['continuePaused'] {
  return (slot) =>
    op<{ errors: StateError }>('wiring-continue-paused')(async (ctx): Promise<Claimed> => {
      const found = continuable(c, slot);
      if (found === undefined) return ctx.fail(refusal(slot, 'no run'));
      const { record, run, state } = found;
      const ports = claimPortsOf(c);
      const read = await ctx.use(
        readSnapshot(ports, { issue: run.issue, pull: run.pull ?? undefined }),
      );
      if (read.kind !== 'ok') return ctx.fail(refusal(slot, 'the item cannot be read'));
      const old = markersOf(read.snapshot.issueComments).find(
        (marker) => marker.kind === 'claim' && marker.run === run.runId,
      );
      if (old === undefined || old.kind !== 'claim') {
        return ctx.fail(refusal(slot, 'own claim not found'));
      }
      const claim = await ctx.use(
        continuePaused(ports, {
          slot,
          worker: { agentId: record.agentId, model: record.model, vendor: record.vendor },
          issue: run.issue,
          state,
          pull: run.pull ?? undefined,
          mode: 'takeover',
          seenClaimId: old.id,
          independence: null,
          snapshot: read.snapshot,
          old,
        }),
      );
      return claim.kind === 'claimed' ? claim.claimed : ctx.fail(refusal(slot, claim.kind));
    });
}

export function finishDepsOf(c: WiringContext, input: { readonly commonDir: string }): FinishDeps {
  const { limits } = c.knowledge;
  const token = tokenOfWiring(c);
  return {
    tracker: c.tracker,
    git: c.git,
    files: c.deps.files.runs,
    attempts: attemptsOf(c, input.commonDir),
    clock: c.deps.clock,
    log: c.deps.log,
    state: c.cell,
    budgets: limits.retry,
    table: tableOf(),
    repository: c.plan.repository,
    env: c.deps.env,
    login: c.plan.login,
    breakerMs: limits.breaker,
    wait: () => CLAIM_WAIT_MS,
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
    herdr: c.herdr,
    beatOf: (slot) => c.memory.beats.get(slot),
    followUp: gateFollowUp(c),
    usageOf: (run) => usageFor(c, run),
    continuePaused: continueOf(c),
    readText: (file) => c.deps.files.readText(file),
    running: c.memory.finishing,
    mainClone: c.plan.mainClone,
    cooldownMs: limits.itemCooldown,
    stopped: () => c.memory.signal.kind === 'now',
    commands: {
      redScope: c.plan.config.redScope,
      cleanRoom: c.plan.config.cleanRoom,
      cacheFolder: c.plan.config.nxCacheFolder,
    },
    selfCheckCommand: ['node', c.deps.tools.worker],
    processFolder: c.plan.config.processFolder,
    token,
  };
}

function usageFor(c: WiringContext, run: RunRecord): ReturnType<FinishDeps['usageOf']> {
  const agent = c.cell.get().slots.find((record) => record.run?.runId === run.runId)?.agentId;
  return agent === undefined
    ? op('wiring-usage-none')(async () =>
        Promise.resolve({ tokens: 'unknown' as const, cost: 'unknown' as const }),
      )
    : usageOf(telemetryInputOf(c), { agentId: agent, runId: run.runId });
}
