import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, STOP_CAUSE, withGates, withWait } from '@better-effect/zf-model';
import type { OrderInput, WorkOrder, StateError } from '@better-effect/zf-model';
import { endingOf, patchRun, roundOrFail, timed } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';
import { GO } from './finish-stage.ts';
import type { ActInput, Stage } from './finish-stage.ts';
import { runGates } from '@better-effect/zf-gates';
import type { GateDeps, GateInput, GateResult } from '@better-effect/zf-gates';
import { queuedExec } from '@better-effect/zf-heavy-queue';

function pullOf(a: ActInput, held: Held): Op<GateInput['pull']> {
  return op('gate-pull')(async (ctx) => {
    if (held.run.pull === null) return undefined;
    const pull = await ctx.use(attempt(a.d.tracker.pull(held.run.pull)));
    return pull.kind === 'ok'
      ? { number: pull.value.number, branch: pull.value.branch, body: pull.value.body }
      : undefined;
  });
}

function gateStateOf(state: WorkOrder['state']): 'red' | 'green' | undefined {
  return state === 'red' || state === 'green' ? state : undefined;
}

function gateInputOf(
  a: ActInput,
  held: Held,
  state: 'red' | 'green',
  pull: GateInput['pull'],
): GateInput {
  return {
    state,
    slot: held.slot.slot,
    issue: held.run.issue,
    runID: held.run.runId,
    worktree: held.run.worktree?.path ?? '',
    mainClone: a.d.mainClone,
    runDir: held.run.runDir,
    round: held.run.gateRounds + 1,
    expectedRedFailures: a.result.expectedRedFailures === true,
    repository: a.d.repository,
    pull,
    commands: a.d.commands,
    token: a.d.token,
    stopped: () => a.d.stopped(held.slot.slot),
  };
}

function gateFollow(
  a: ActInput,
  held: Held,
  gate: Extract<GateResult, { readonly kind: 'follow-up' }>,
): Op<Step, StateError> {
  const files: readonly OrderInput[] = gate.logs.map((path, at) => ({
    name: `log-${String(at)}`,
    path,
    what: `the log of the gate ${gate.gate}`,
  }));
  return roundOrFail(a.d, held.slot.slot, held.run, {
    cause: `gate-failed: ${gate.gate}`,
    lines: [`The gate ${gate.gate} failed: ${gate.why}`],
    files,
  });
}

function nothingToPush(a: ActInput, held: Held, at: number): Op<Step, StateError> {
  return op<{ errors: StateError }>('finish-nothing-to-push')(async (ctx) => {
    await ctx.use(
      patchRun(a.d, held.slot.slot, (run) => ({
        ...run,
        effectsDone: Math.max(run.effectsDone, at + 1),
      })),
    );
    return GO;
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
    exec: queuedExec(
      d.gating.queue,
      {
        kind: 'gate',
        slot,
        issue: held.run.issue,
        cancelled: () => d.stopped(slot),
        noteWait: (waitMs) => {
          tally.waitedMs += waitMs;
          return patchRun(d, slot, (run) => timed(run, withWait(run.timing, waitMs)));
        },
      },
      d.exec,
    ),
    git: d.git,
    readText: d.readText,
    exists: d.exists,
    env: d.env,
    denied: d.denied,
    passes: d.gating.passes,
    runner,
    now: () => d.clock.now(),
    log: d.log,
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

export const gates: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-gates')(async (ctx) => {
    const state = gateStateOf(a.order.state);
    const at = a.result.effects.findIndex((effect) => effect.kind === 'push');
    if (a.r.from === 'made' || state === undefined || at < held.run.effectsDone) return GO;
    const pull = await ctx.use(pullOf(a, held));
    const runner = await ctx.use(a.d.gating.runner());
    const tally: Tally = { waitedMs: 0 };
    const startedAt = a.d.clock.now();
    const outcome = await ctx.use(
      runGates(gateDepsOf(a, held, { runner, tally }), gateInputOf(a, held, state, pull)),
    );
    await ctx.use(gatesTimed(a, held, { startedAt, tally, outcome }));
    if (outcome.kind === 'pass') return { kind: 'go', extra: outcome.notes };
    if (outcome.kind === 'nothing-to-push') return ctx.use(nothingToPush(a, held, at));
    if (outcome.kind === 'follow-up') return ctx.use(gateFollow(a, held, outcome));
    const stopped = outcome.cause === STOP_CAUSE;
    return {
      kind: 'ending',
      ending: endingOf({
        outcome: stopped ? 'stopped' : 'failed',
        releaseReason: 'stopped',
        cause: stopped ? outcome.cause : `gate-failed: ${outcome.cause}`,
        keepWorktree: true,
      }),
    };
  });
