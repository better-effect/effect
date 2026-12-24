import path from 'node:path';
import { patchSlot } from '@better-effect/zf-state';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GATE_REMOTE_UNREACHABLE, STOP_CAUSE, withGates, withWait } from '@better-effect/zf-model';
import type { OrderInput, StateError } from '@better-effect/zf-model';
import { endingOf, patchRun, roundOrFail, timed } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';
import { gateInputOf, gateStateOf, pullOf } from './finish-gate-input.ts';
import { dirtyHandoff } from './finish-clean.ts';
import { planBaseStep, planGateWanted } from './finish-gate-plan.ts';
import { GO } from './finish-stage.ts';
import { runExecOf } from './loop-jobs.ts';
import type { ActInput, Stage } from './finish-stage.ts';
import { GATE_TOOL_FAULT, gatesLeftOut, runGates } from '@better-effect/zf-gates';
import type { GateDeps, GateResult } from '@better-effect/zf-gates';
import { isChangeHandoff } from '@better-effect/zf-work-order';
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
}

function gateDepsOf(
  a: ActInput,
  held: Held,
  input: { readonly runner: string | undefined; readonly tally: Tally },
): GateDeps {
  const { d } = a;
  const slot = held.slot.slot;
  const { runner, tally } = input;
  return {
    exec: runExecOf(
      d.gating.queue,
      {
        kind: 'gate',
        slot,
        issue: held.run.issue,
        claimedAt: held.run.phaseAt,
        cancelled: () => d.stopped(slot),
        noteWait: (waitMs) => {
          tally.waitedMs += waitMs;
          return patchRun(d, slot, (run) => timed(run, withWait(run.timing, waitMs)));
        },
      },
      d.exec,
      { jobs: d.gating.jobs, run: held.run },
    ),
    git: d.git,
    readText: d.readText,
    exists: d.exists,
    clearLog: (file) => d.files.write(path.dirname(file), path.basename(file), ''),
    env: d.env,
    denied: d.denied,
    passes: d.gating.passes,
    runner,
    now: () => d.clock.now(),
    log: d.log,
    ...(d.gating.remoteWaitsMs === undefined ? {} : { remoteWaitsMs: d.gating.remoteWaitsMs }),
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
            }. Nothing was pushed. Use this exact commit for the review handoff. Return verification and the push and handoff effects without another change.`,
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

const codeGates: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-gates')(async (ctx) => {
    const state = gateStateOf(a.order.state);
    const local = a.result.change !== undefined;
    if (state === undefined || gatesSkipped(a, held)) return GO;
    const refused = defectOf(a, held);
    if (refused !== undefined) return refused;
    gatesLeftOutLogged(a, held, state);
    const pull = await ctx.use(pullOf(a.d, held));
    const runner = await ctx.use(a.d.gating.runner());
    const tally: Tally = { waitedMs: 0 };
    const startedAt = a.d.clock.now();
    const outcome = await ctx.use(
      runGates(
        gateDepsOf(a, held, { runner, tally }),
        gateInputOf(a.d, a.result, held, state, pull, a.order.facts.frozenSha),
      ),
    );
    await ctx.use(gatesTimed(a, held, { startedAt, tally, outcome }));
    if (local) {
      const verified = await ctx.use(localVerdict(a, held, outcome));
      if (verified !== undefined) return verified;
    }
    if (outcome.kind === 'pass') {
      return { kind: 'go', extra: outcome.notes, push: { kind: 'gated', sha: outcome.head } };
    }
    if (outcome.kind === 'nothing-to-push')
      return { kind: 'go', push: { kind: 'nothing-to-push' } };
    if (outcome.kind === 'follow-up') return ctx.use(gateFollow(a, held, outcome));
    return failedEnding(outcome.cause);
  });

const planGates: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-plan-gates')(async (ctx) => {
    const wanted = planGateWanted(a.order, a.result, held.run.effectsDone);
    if (wanted === undefined || a.r.from === 'made') return GO;
    const runner = await ctx.use(a.d.gating.runner());
    const deps = gateDepsOf(a, held, { runner, tally: { waitedMs: 0 } });
    const step = await ctx.use(planBaseStep(a, held, deps, wanted));
    if (step.kind === 'follow-up') return ctx.use(gateFollow(a, held, step));
    return step.kind === 'failed' ? failedEnding(step.cause) : GO;
  });

export const gates: Stage = (a, held) =>
  a.order.state === 'plan' ? planGates(a, held) : codeGates(a, held);
