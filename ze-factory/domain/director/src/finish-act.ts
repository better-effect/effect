import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, CORE_LABELS, STOP_CAUSE, withGates, withWait } from '@better-effect/zf-model';
import type {
  EffectKind,
  OrderInput,
  ResultFile,
  WorkOrder,
  StateError,
} from '@better-effect/zf-model';
import { ownershipGate, runEffects, releasePlan } from '@better-effect/zf-effects';
import type { EffectDeps, EffectEnd } from '@better-effect/zf-effects';
import { endingOf, heldOf, patchRun, roundOrFail, timed } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';
import { releaseClaim } from './finish-release.ts';
import { RELEASE_REASON_OF } from './finish-state.ts';
import type { FinishDeps, FinishRequest } from './finish-types.ts';
import { runGates, sessionPushCheck } from '@better-effect/zf-gates';
import type { GateDeps, GateInput, GateResult } from '@better-effect/zf-gates';
import { queuedExec } from '@better-effect/zf-heavy-queue';
import { patchSlot } from '@better-effect/zf-state';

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
  const refused = gate.toolRefused === true;
  const free = refused && !(held.run.freeGates ?? []).includes(gate.gate);
  return roundOrFail(a.d, held.slot.slot, held.run, {
    cause: refused
      ? `gate-failed: gate-output: ${gate.gate} refused the command line of the agent-director`
      : `gate-failed: ${gate.gate}`,
    lines: [`The gate ${gate.gate} failed: ${gate.why}`],
    files,
    ...(free ? { freeGate: gate.gate } : {}),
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

const gates: Stage = (a, held) =>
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

function closing(a: ActInput, notes: readonly string[]): Op<Step, StateError> {
  return op<{ errors: StateError }>('finish-closing')(async (ctx) => {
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
        extra: [...(a.r.traceExtra ?? []), ...notes],
        read: result.trace.read,
        offPath: result.trace.offPath,
      }),
    };
  });
}

export function act(a: ActInput): Op<Step, StateError> {
  return op<{ errors: StateError }>('finish-act')(async (ctx) => {
    const notes: string[] = [];
    for (const stage of STAGES) {
      const held = heldOf(a.d, a.r.slot);
      if (held === undefined) return { kind: 'out', value: { kind: 'no-run' } };
      const step = await ctx.use(stage(a, held));
      if (step.kind !== 'go') return step;
      notes.push(...(step.extra ?? []));
    }
    return ctx.use(closing(a, notes));
  });
}
