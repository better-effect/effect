import path from 'node:path';
import { patchSlot, runFilesOf } from '@better-effect/zf-state';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GATE_REMOTE_UNREACHABLE, STOP_CAUSE, withGates, withWait } from '@better-effect/zf-model';
import type { OrderInput, StateError } from '@better-effect/zf-model';
import { reportsWritten } from './finish-gate-reports.ts';
import { endingOf, heldOf, patchRun, roundOrFail, timed } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';
import { gateInputOf, gateStateOf, pullOf } from './finish-gate-input.ts';
import { dirtyHandoff } from './finish-clean.ts';
import { planBaseStep, planGateWanted } from './finish-gate-plan.ts';
import { GO } from './finish-stage.ts';
import { runExecOf } from './loop-jobs.ts';
import { waitUnion } from './wait-union.ts';
import type { ActInput, Stage } from './finish-stage.ts';
import { GATE_TOOL_FAULT, gatesLeftOut, runGates } from '@better-effect/zf-gates';
import type { GateDeps, GateResult } from '@better-effect/zf-gates';
import { isChangeHandoff, refreshMainConflicts } from '@better-effect/zf-work-order';
import { handoffVerified } from './change-handoff.ts';

function gateFollow(
  a: ActInput,
  held: Held,
  gate: Extract<GateResult, { readonly kind: 'follow-up' }>,
): Op<Step, StateError> {
  const logs = [...new Set(gate.findings.flatMap((found) => found.logs))];
  const files: readonly OrderInput[] = logs.map((file, at) => ({
    name: `log-${String(at)}`,
    path: file,
    what: `the log of the gate ${gate.gate}`,
  }));
  const notes = (a.notes ?? []).map((what) => ({ what, logs: [], exit: undefined }));
  const whats = gate.findings.map((found) => found.what).join('; ');
  return roundOrFail(a.d, held.slot.slot, held.run, {
    cause: `gate-failed: ${gate.gate}`,
    lines: [
      `The gate ${gate.gate} failed: ${whats}${
        held.run.proposal ? ` Send a corrected diff against ${held.run.proposal.head}` : ''
      }`,
      ...(a.notes ?? []),
    ],
    files,
    gate: { name: gate.gate, findings: [...gate.findings, ...notes] },
  });
}

interface Tally {
  waitedMs: number;
  readonly added: (from: number, to: number) => number;
}

function newTally(): Tally {
  return { waitedMs: 0, added: waitUnion() };
}

function gateDepsOf(
  a: ActInput,
  held: Held,
  input: { readonly runner: string | undefined; readonly tally: Tally },
): GateDeps {
  const { d } = a;
  const slot = held.slot.slot;
  const { runner, tally } = input;
  const beside = d.gating.lanes !== undefined || d.gating.lintParts?.beside === true;
  return {
    exec: runExecOf(
      d.gating.queue,
      {
        kind: 'gate',
        slot,
        issue: held.run.issue,
        claimedAt: held.run.phaseAt,
        cancelled: () => d.stopped(slot),
        beside,
        noteWait: (waitMs, runMs) => {
          const to = d.clock.now() - runMs;
          const added = beside ? tally.added(to - waitMs, to) : waitMs;
          tally.waitedMs += added;
          return patchRun(d, slot, (run) => timed(run, withWait(run.timing, added)));
        },
      },
      d.exec,
      { jobs: d.gating.jobs, run: held.run },
    ),
    git: d.git,
    mainSides: (files) =>
      refreshMainConflicts(
        {
          git: d.git,
          files: runFilesOf(d.files),
          mergeInRun: d.faults?.mergeMainInRun === true,
        },
        held.run.runDir,
        files,
      ),
    readText: d.readText,
    exists: d.exists,
    clearLog: (file) => d.files.write(path.dirname(file), path.basename(file), ''),
    env: d.env,
    denied: d.denied,
    passes: d.gating.passes,
    runner,
    ...(d.gating.reuse === undefined ? {} : { reuse: d.gating.reuse }),
    ...(d.gating.lanes === undefined ? {} : { lanes: d.gating.lanes }),
    ...(d.gating.lintParts === undefined ? {} : { lintParts: d.gating.lintParts }),
    now: () => d.clock.now(),
    log: d.log,
    ...(d.gating.remoteWaitsMs === undefined ? {} : { remoteWaitsMs: d.gating.remoteWaitsMs }),
    ...(d.gating.executor === undefined
      ? {}
      : {
          remote: {
            executor: d.gating.executor,
            writeLog: (file: string, text: string) =>
              d.files.write(path.dirname(file), path.basename(file), text),
          },
        }),
    times: d.times,
  };
}

function gatesTimed(
  a: ActInput,
  held: Held,
  input: { readonly startedAt: number; readonly tally: Tally; readonly outcome: GateResult },
): Op<void, StateError> {
  const ms = a.d.clock.now() - input.startedAt - input.tally.waitedMs;
  const refused = input.outcome.kind === 'follow-up' ? input.outcome.gate : undefined;
  return patchRun(a.d, held.slot.slot, (run) => timed(run, withGates(run.timing, ms, refused)));
}

const DEFECT_PREFIX = 'defect: ';

function ownCause(cause: string): boolean {
  return (
    cause === STOP_CAUSE ||
    cause.startsWith(GATE_TOOL_FAULT) ||
    cause.startsWith(GATE_REMOTE_UNREACHABLE) ||
    cause.startsWith(DEFECT_PREFIX)
  );
}

function failedEnding(cause: string): Step {
  const stopped = cause === STOP_CAUSE;
  return {
    kind: 'ending',
    ending: endingOf({
      outcome: stopped ? 'stopped' : 'failed',
      releaseReason: 'stopped',
      cause: ownCause(cause) ? cause : `gate-failed: ${cause}`,
      keepWorktree: true,
    }),
  };
}

const PLAN_GAP_AT_GATES = 'defect: a plan-gap hand-off reached the gates';

function planGapEnding(): Step {
  return {
    kind: 'ending',
    ending: endingOf({
      outcome: 'failed',
      releaseReason: 'stopped',
      cause: PLAN_GAP_AT_GATES,
      keepWorktree: true,
    }),
  };
}

const NO_BRANCH = 'defect: the run records no branch for a push';

function noBranchEnding(): Step {
  return {
    kind: 'ending',
    ending: endingOf({
      outcome: 'failed',
      releaseReason: 'stopped',
      cause: NO_BRANCH,
      keepWorktree: true,
    }),
  };
}

function defectOf(a: ActInput, held: Held): Step | undefined {
  if ((held.run.targetBranch ?? '') === '') return noBranchEnding();
  return dirtyHandoff(a.result.effects) ? planGapEnding() : undefined;
}

const GATED_OUTCOMES: readonly string[] = Object.freeze(['handed-off', 'completed']);

function localVerdict(
  a: ActInput,
  held: Held,
  outcome: GateResult,
): Op<Step | undefined, StateError> {
  return op<{ errors: StateError }>('gate-receipt')(async (inner) => {
    if (outcome.kind !== 'pass' && outcome.kind !== 'nothing-to-push') return undefined;
    if (outcome.kind === 'pass' && isChangeHandoff(a.result)) {
      return inner.use(handoffVerified(a, held, outcome.head));
    }
    if (outcome.kind === 'pass' && held.run.proposal) {
      const receipt = held.run.proposal;
      const slot = held.slot.slot;
      await inner.use(
        patchRun(a.d, slot, (r) => ({ ...r, proposal: { ...receipt, verified: true } })),
      );
      await inner.use(patchSlot(a.d.state, slot, (r) => ({ ...r, phase: 'running' })));
      const followUp = await inner.use(
        a.d.followUp({
          slot,
          kind: 'verified',
          effectsDone: 0,
          files: [],
          lines: [
            `The director applied your diff and the required checks passed at ${
              receipt.head
            }. Nothing was pushed. Use this exact commit for the review handoff. Return verification and the push and handoff effects without another change. When the plan asks for one more commit before the handoff, edit the files and send the next \`change\` with \`base\` ${
              receipt.head
            } instead.`,
            ...outcome.notes,
            ...(a.notes ?? []),
          ],
        }),
      );
      return { kind: 'out', value: { kind: 'follow-up', followUp } };
    }
    return {
      kind: 'ending',
      ending: endingOf({
        outcome: 'failed',
        releaseReason: 'stopped',
        cause: 'unconfirmed-patch',
        keepWorktree: true,
      }),
    };
  });
}

function gatesSkipped(a: ActInput, held: Held): boolean {
  const at = a.result.effects.findIndex((effect) => effect.kind === 'push');
  const local = a.result.change !== undefined;
  return (
    a.r.from === 'made' ||
    gateStateOf(a.order.state) === undefined ||
    (!local && at < held.run.effectsDone) ||
    (!local && !GATED_OUTCOMES.includes(a.result.outcome))
  );
}

function gatesLeftOutLogged(a: ActInput, held: Held, state: 'red' | 'green'): void {
  for (const gate of gatesLeftOut(state, a.d.localGates?.[state])) {
    a.d.log.event({
      event: 'gate-skipped',
      detail: { gate, stage: state, why: 'local-gates', issue: held.run.issue },
    });
  }
}

interface Gated {
  readonly a: ActInput;
  readonly held: Held;
  readonly outcome: GateResult;
  readonly committed: boolean;
}

function gatedTwice(
  a: ActInput,
  held: Held,
  once: (held: Held) => Op<GateResult, StateError>,
): Op<Gated | Step, StateError> {
  return op<{ errors: StateError }>('gated-twice')(async (ctx) => {
    const first = await ctx.use(once(held));
    const reports = await ctx.use(reportsWritten(a, held, first));
    if (reports.kind === 'ended') return reports.step;
    const noted = { ...a, notes: [...new Set([...(a.notes ?? []), ...reports.notes])] };
    if (reports.kind === 'kept') return { a: noted, held, outcome: first, committed: false };
    const now = heldOf(a.d, held.slot.slot) ?? held;
    return { a: noted, held: now, outcome: await ctx.use(once(now)), committed: true };
  });
}

function gatedStep(gated: Gated): Op<Step, StateError> {
  return op<{ errors: StateError }>('gated-step')(async (ctx) => {
    const { a, held, outcome, committed } = gated;
    if (committed || a.result.change !== undefined) {
      const verified = await ctx.use(localVerdict(a, held, outcome));
      if (verified !== undefined) return verified;
    }
    switch (outcome.kind) {
      case 'pass':
        return {
          kind: 'go',
          extra: outcome.notes,
          push: { kind: 'gated', sha: outcome.head },
        };
      case 'nothing-to-push':
        return { kind: 'go', push: { kind: 'nothing-to-push' } };
      case 'follow-up':
        return ctx.use(gateFollow(a, held, outcome));
      case 'failed':
        return failedEnding(outcome.cause);
      default:
        return outcome satisfies never;
    }
  });
}

const codeGates: Stage = (given, start) =>
  op<{ errors: StateError }>('finish-gates')(async (ctx) => {
    const state = gateStateOf(given.order.state);
    if (state === undefined || gatesSkipped(given, start)) return GO;
    const refused = defectOf(given, start);
    if (refused !== undefined) return refused;
    gatesLeftOutLogged(given, start, state);
    const pull = await ctx.use(pullOf(given.d, start));
    const runner = await ctx.use(given.d.gating.runner());
    const tally = newTally();
    const startedAt = given.d.clock.now();
    const gated = await ctx.use(
      gatedTwice(given, start, (now) =>
        runGates(
          gateDepsOf(given, now, { runner, tally }),
          gateInputOf(given.d, given.result, now, state, pull, given.order.facts.frozenSha),
        ),
      ),
    );
    if ('kind' in gated) return gated;
    const { a, held, outcome } = gated;
    await ctx.use(gatesTimed(a, held, { startedAt, tally, outcome }));
    return ctx.use(gatedStep(gated));
  });

const planGates: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-plan-gates')(async (ctx) => {
    const wanted = planGateWanted(a.order, a.result, held.run.effectsDone);
    if (wanted === undefined || a.r.from === 'made') return GO;
    const runner = await ctx.use(a.d.gating.runner());
    const deps = gateDepsOf(a, held, { runner, tally: newTally() });
    const step = await ctx.use(planBaseStep(a, held, deps, wanted));
    if (step.kind === 'follow-up') return ctx.use(gateFollow(a, held, step));
    if (step.kind === 'failed') return failedEnding(step.cause);
    return step.kind === 'ok' && step.notes !== undefined ? { ...GO, extra: step.notes } : GO;
  });

export const gates: Stage = (a, held) =>
  a.order.state === 'plan' ? planGates(a, held) : codeGates(a, held);
