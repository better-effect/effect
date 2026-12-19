import path from 'node:path';
import { mapError } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { tokenOf, readAuthToken } from '@better-effect/tools-pick';
import { attemptLedger } from './airlocks/attempts.ts';
import { CLAIM_WAIT_MS } from './claim-io.ts';
import type { WorkOrder } from './documents.ts';
import { eligibilityView } from './candidate-snapshot.ts';
import { mayWork } from './eligibility.ts';
import { StateError, TrackerError } from './errors.ts';
import type { AttemptLedger } from './effect-ledger.ts';
import type { FinishDeps } from './finish-types.ts';
import type { WiringContext } from './loop-context.ts';
import type { RunRecord } from './model.ts';
import { RUN_FILES } from './constants.ts';
import { usageOf } from './telemetry.ts';
import { tableOf } from './transitions.ts';
import type { FollowUp } from './steps.ts';
import { writeFollowUp } from './work-order.ts';
import { parseWorkOrder } from './work-order-schema.ts';
import { continueOf } from './wiring-continue.ts';
import { recordOf, runFilesFor, telemetryInputOf } from './wiring-deps.ts';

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
