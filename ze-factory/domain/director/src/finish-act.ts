import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model/internal/attempt.ts';
import { CORE_LABELS } from '@better-effect/zf-model/internal/constants.ts';
import type {
  EffectKind,
  OrderInput,
  ResultFile,
  WorkOrder,
} from '@better-effect/zf-model/internal/documents.ts';
import { ownershipGate } from '@better-effect/zf-effects/internal/effect-own.ts';
import type { EffectDeps, EffectEnd } from '@better-effect/zf-effects/internal/effect-types.ts';
import { runEffects } from '@better-effect/zf-effects/internal/effects.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import { endingOf, heldOf, patchRun, roundOrFail } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';
import { releaseClaim } from './finish-release.ts';
import { RELEASE_REASON_OF } from './finish-state.ts';
import type { FinishDeps, FinishRequest } from './finish-types.ts';
import { runGates, sessionPushCheck } from '@better-effect/zf-gates/internal/gates.ts';
import type { GateInput, GateResult } from '@better-effect/zf-gates/internal/gates.ts';
import { releasePlan } from '@better-effect/zf-effects/internal/transitions.ts';
import { patchSlot } from '@better-effect/zf-state/internal/state-cell.ts';

export interface ActInput {
  readonly d: FinishDeps;
  readonly r: FinishRequest;
  readonly order: WorkOrder;
  readonly result: ResultFile;
}
type Stage = (a: ActInput, held: Held) => Op<Step, StateError>;

const MOVING: readonly EffectKind[] = Object.freeze([
  'swap-state-label',
  'close-issue',
  'queue-pr',
  'enqueue-pr',
]);
const GO: Step = Object.freeze({ kind: 'go' });

export function lostEnding(
  d: FinishDeps,
  held: Held,
  holder: string | undefined,
): Op<Step, StateError> {
  return op<{ errors: StateError }>('finish-lost')(async (ctx) => {
    d.beatOf(held.slot.slot)?.stop();
    if (holder !== undefined && holder !== held.run.state) {
      await ctx.use(attempt(d.tracker.deleteRef(held.run.claimRef)));
    }
    return { kind: 'ending', ending: endingOf({ outcome: 'ownership-lost' }) };
  });
}

const ownership: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-ownership')(async (ctx) => {
    const gate = await ctx.use(ownershipGate(a.d, held.run));
    if (gate.kind === 'lost') return ctx.use(lostEnding(a.d, held, gate.holderState));
    return gate.kind === 'verified'
      ? GO
      : {
          kind: 'ending',
          ending: endingOf({
            outcome: 'failed',
            releaseReason: 'stopped',
            cause: `ownership-unknown: ${gate.cls}`,
            noWrite: true,
            keepWorktree: true,
          }),
        };
  });

const sessionPush: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-session-push')(async (ctx) => {
    const worktree = held.run.worktree?.path;
    const base = a.order.worktree?.baseSha;
    if (a.r.from !== 'result' || worktree === undefined || base === undefined) return GO;
    const sha = await ctx.use(
      sessionPushCheck(a.d.git, {
        issue: held.run.issue,
        worktree,
        baseSha: base,
        directorHead: held.run.head,
      }),
    );
    if (sha === undefined) return GO;
    await ctx.use(
      patchSlot(a.d.state, held.slot.slot, (record) => ({
        ...record,
        session: { ...record.session, state: 'needs-person' },
      })),
    );
    a.d.log.warn(`agent-director: ${held.slot.slot}: the session pushed ${sha}; a person looks.`);
    await ctx.use(attempt(a.d.core.label(held.slot.slot, { [CORE_LABELS.summary]: 'needs you' })));
    return {
      kind: 'ending',
      ending: endingOf({
        outcome: 'failed',
        releaseReason: 'stopped',
        cause: 'session-pushed',
        keepWorktree: true,
      }),
    };
  });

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
    issue: held.run.issue,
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

const gates: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-gates')(async (ctx) => {
    const state = gateStateOf(a.order.state);
    const at = a.result.effects.findIndex((effect) => effect.kind === 'push');
    if (a.r.from === 'made' || state === undefined || at < held.run.effectsDone) return GO;
    const pull = await ctx.use(pullOf(a, held));
    const outcome = await ctx.use(
      runGates(
        { exec: a.d.exec, git: a.d.git, readText: a.d.readText, env: a.d.env, denied: a.d.denied },
        gateInputOf(a, held, state, pull),
      ),
    );
    if (outcome.kind === 'pass') return GO;
    if (outcome.kind === 'nothing-to-push') return ctx.use(nothingToPush(a, held, at));
    if (outcome.kind === 'follow-up') return ctx.use(gateFollow(a, held, outcome));
    const stopped = outcome.cause === 'stopped-by-a-person';
    return {
      kind: 'ending',
      ending: endingOf({
        outcome: 'failed',
        releaseReason: 'stopped',
        cause: stopped ? outcome.cause : `gate-failed: ${outcome.cause}`,
        keepWorktree: true,
      }),
    };
  });

function effectDeps(a: ActInput, held: Held): EffectDeps {
  const { d } = a;
  return {
    ...d,
    release: (reason) =>
      releaseClaim(
        d,
        held.slot.slot,
        held.run,
        reason,
        a.result.effects.some((effect) => MOVING.includes(effect.kind)),
      ),
    beatNow: () => {
      const beat = d.beatOf(held.slot.slot);
      return beat === undefined
        ? async () => Promise.resolve({ kind: 'ok', value: undefined })
        : beat.beatNow();
    },
  };
}

function ask(a: ActInput, held: Held, cause: string): Op<void> {
  return op('finish-ask')(async (ctx) => {
    const text = `QUESTION: the tracker refused a write of run ${held.run.runId} (${cause}). A person must look at the permissions.`;
    await ctx.use(attempt(a.d.tracker.postComment(held.run.issue, text)));
    await ctx.use(attempt(a.d.tracker.addLabel(held.run.issue, 'wait:owner')));
  });
}

function refusedStep(
  a: ActInput,
  held: Held,
  end: Extract<EffectEnd, { readonly kind: 'refused' }>,
): Op<Step, StateError> {
  return op<{ errors: StateError }>('finish-effect-refused')(async (ctx) => {
    if ((heldOf(a.d, held.slot.slot) ?? held).run.finish.released) {
      return {
        kind: 'ending',
        ending: endingOf({
          outcome: 'failed',
          releaseReason: 'stopped',
          cause: 'effect-refused-after-release',
          stop: `effect ${String(end.index)} was refused after the release: ${end.why}`,
          keepWorktree: true,
        }),
      };
    }
    return ctx.use(
      roundOrFail(a.d, held.slot.slot, held.run, {
        cause: 'effect-refused',
        lines: [
          `effect ${String(end.index)} (${a.result.effects[end.index]?.kind ?? 'unknown'}) was refused: ${end.why}.`,
        ],
        files: [],
        effectsDone: end.index,
      }),
    );
  });
}

function endOf(
  a: ActInput,
  held: Held,
  end: Exclude<EffectEnd, { readonly kind: 'done' }>,
): Op<Step, StateError> {
  return op<{ errors: StateError }>('finish-effect-end')(async (ctx) => {
    switch (end.kind) {
      case 'refused':
        return ctx.use(refusedStep(a, held, end));
      case 'ownership-lost':
        return ctx.use(lostEnding(a.d, held, end.holderState));
      case 'blocked':
        if (end.cause === 'permission-denied') await ctx.use(ask(a, held, end.cause));
        return {
          kind: 'ending',
          ending: endingOf({
            outcome: 'blocked',
            releaseReason: 'blocked',
            cause: end.cause,
            retry: end.retry,
          }),
        };
      case 'kept':
        return {
          kind: 'ending',
          ending: endingOf({ outcome: 'paused', cause: end.cause, retry: end.retry, kept: true }),
        };
      case 'failed':
      case 'failed-no-write':
        return {
          kind: 'ending',
          ending: endingOf({
            outcome: 'failed',
            releaseReason: 'stopped',
            cause: end.cause,
            retry: end.retry,
            stop: end.stop,
            noWrite: end.kind === 'failed-no-write',
            keepWorktree: true,
          }),
        };
      default:
        return end satisfies never;
    }
  });
}

const effects: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-effects')(async (ctx) => {
    const plan = releasePlan(a.result.effects, a.d.table, a.result);
    const end = await ctx.use(
      runEffects(effectDeps(a, held), {
        slot: held.slot.slot,
        run: held.run,
        order: a.order,
        result: a.result,
        plan,
      }),
    );
    return end.kind === 'done' ? GO : ctx.use(endOf(a, held, end));
  });

const STAGES: readonly Stage[] = Object.freeze([ownership, sessionPush, gates, effects]);

export function act(a: ActInput): Op<Step, StateError> {
  return op<{ errors: StateError }>('finish-act')(async (ctx) => {
    for (const stage of STAGES) {
      const held = heldOf(a.d, a.r.slot);
      if (held === undefined) return { kind: 'out', value: { kind: 'no-run' } };
      const step = await ctx.use(stage(a, held));
      if (step.kind !== 'go') return step;
    }
    const { result } = a;
    if (result.outcome === 'needs-input') {
      await ctx.use(patchSlot(a.d.state, a.r.slot, (record) => ({ ...record, phase: 'running' })));
      const pickPosted = result.effects.some(
        (effect) => effect.kind === 'comment' && effect.marker === 'pick',
      );
      return {
        kind: 'out',
        value: { kind: 'needs-input', requests: result.requests ?? [], pickPosted },
      };
    }
    return {
      kind: 'ending',
      ending: endingOf({
        outcome: result.outcome,
        releaseReason: result.releaseReason ?? RELEASE_REASON_OF[result.outcome],
        cause: result.cause,
        routeLine: a.r.made?.routeLine,
        made: a.r.from === 'made',
        moved: result.effects.some((effect) => MOVING.includes(effect.kind)),
        keepWorktree: a.r.keepWorktree ?? false,
        extra: a.r.traceExtra ?? [],
        read: result.trace.read,
        offPath: result.trace.offPath,
      }),
    };
  });
}
