import { patchSlot } from '@better-effect/zf-state';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { STOP_CAUSE, withGates, withWait } from '@better-effect/zf-model';
import type { OrderInput, StateError } from '@better-effect/zf-model';
import { endingOf, patchRun, roundOrFail, timed } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';
import { gateInputOf, gateStateOf, pullOf } from './finish-gate-input.ts';
import { GO } from './finish-stage.ts';
import type { ActInput, Stage } from './finish-stage.ts';
import { runGates } from '@better-effect/zf-gates';
import type { GateDeps, GateResult } from '@better-effect/zf-gates';
import { queuedExec } from '@better-effect/zf-heavy-queue';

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
    lines: [
      `The gate ${gate.gate} failed: ${gate.why}${
        held.run.proposal ? ` Send a corrected diff against ${held.run.proposal.head}` : ''
      }`,
    ],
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
    const local = a.result.change !== undefined;
    if (a.r.from === 'made' || state === undefined || (!local && at < held.run.effectsDone))
      return GO;
    const pull = await ctx.use(pullOf(a.d, held));
    const runner = await ctx.use(a.d.gating.runner());
    const tally: Tally = { waitedMs: 0 };
    const startedAt = a.d.clock.now();
    const outcome = await ctx.use(
      runGates(
        gateDepsOf(a, held, { runner, tally }),
        gateInputOf(a.d, a.result, held, state, pull),
      ),
    );
    await ctx.use(gatesTimed(a, held, { startedAt, tally, outcome }));
    return ctx.use(
      op<{ errors: StateError }>('gate-receipt')(async (inner): Promise<Step> => {
        if (outcome.kind === 'pass' && local && held.run.proposal) {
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
              ],
            }),
          );
          return { kind: 'out', value: { kind: 'follow-up', followUp } };
        }
        if (local && (outcome.kind === 'nothing-to-push' || outcome.kind === 'pass'))
          return {
            kind: 'ending',
            ending: endingOf({
              outcome: 'failed',
              releaseReason: 'stopped',
              cause: 'unconfirmed-patch',
              keepWorktree: true,
            }),
          };
        return inner.use(
          op<{ errors: StateError }>('gate-verdict')(async (inner): Promise<Step> => {
            if (outcome.kind === 'pass') return { kind: 'go', extra: outcome.notes };
            if (outcome.kind === 'nothing-to-push') return inner.use(nothingToPush(a, held, at));
            if (outcome.kind === 'follow-up') return inner.use(gateFollow(a, held, outcome));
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
          }),
        );
      }),
    );
  });
