import { proposal } from './proposal.ts';
import { settledHandoff } from './change-handoff.ts';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, CORE_LABELS, PR_CAP_CAUSE, holdPolicyOf, timedBy } from '@better-effect/zf-model';
import type {
  EffectKind,
  HoldScope,
  ReleaseReason,
  ResultEffect,
  StateError,
} from '@better-effect/zf-model';
import {
  ownerProven,
  ownershipGate,
  readLedger,
  runEffects,
  releasePlan,
  settleLinks,
} from '@better-effect/zf-effects';
import type {
  EffectDeps,
  EffectEnd,
  Gate,
  PushPlan,
  ReleaseOutcome,
} from '@better-effect/zf-effects';
import { endingOf, heldOf, roundOrFail } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';
import { cleanBefore, dirtyHandoff } from './finish-clean.ts';
import { disputePatch } from './finish-dispute-patch.ts';
import { withEarlyGates } from './finish-early-gates.ts';
import { gates } from './finish-gate-stage.ts';
import { settledFault } from './finish-infra.ts';
import { releaseClaim } from './finish-release.ts';
import { capEnding, capReached, resultRules } from './finish-rules.ts';
import { GO } from './finish-stage.ts';
import { mainInRun } from './main-in-run.ts';
import { questionCheck } from './question-check.ts';
import { limitWait, ownerWait, ownerWaitOfCause } from './finish-owner-wait.ts';
import type { ActInput, Stage } from './finish-stage.ts';
import { scratchBasesOf } from './finish-scratch-bases.ts';
import { RELEASE_REASON_OF } from './finish-state.ts';
import type { Ending, FinishDeps } from './finish-types.ts';
import { sessionPushCheck } from '@better-effect/zf-gates';
import { pushWork } from './wip-push.ts';
import { parkSlot, patchSlot } from '@better-effect/zf-state';

const MOVING: readonly EffectKind[] = Object.freeze([
  'swap-state-label',
  'close-issue',
  'queue-pr',
  'enqueue-pr',
]);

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
    const beat = a.d.beatOf(held.slot.slot);
    const deps = { ...a.d, proof: () => beat?.proof?.(), standing: () => beat?.standing?.() };
    const proven = ownerProven(deps, held.run);
    const gate: Gate = proven ? { kind: 'verified' } : await ctx.use(ownershipGate(a.d, held.run));
    if (gate.kind === 'lost') return ctx.use(lostEnding(a.d, held, gate.holderState));
    if (gate.kind === 'verified') {
      await ctx.use(settleLinks(a.d, { slot: held.slot.slot, run: held.run }));
      return GO;
    }
    return (
      ownerWait(a, gate) ?? {
        kind: 'ending',
        ending: endingOf({
          outcome: 'failed',
          releaseReason: 'stopped',
          cause: `ownership-unknown: ${gate.cls}`,
          noWrite: true,
          keepWorktree: true,
        }),
      }
    );
  });

function runnerPushed(a: ActInput, held: Held, sha: string): Op<boolean, StateError> {
  return op<{ errors: StateError }>('finish-runner-pushed')(async (ctx) => {
    const ledger = await ctx.use(readLedger(a.d.files, held.run.runDir));
    const own = ledger.some((entry) => entry.kind === 'push' && entry.receipt.head === sha);
    if (own) {
      a.d.log.event({
        slot: held.slot.slot,
        runId: held.run.runId,
        event: 'own-push-found',
        detail: { sha },
      });
    }
    return own;
  });
}

const sessionPush: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-session-push')(async (ctx) => {
    const worktree = held.run.worktree?.path;
    const base = a.order.worktree?.baseSha;
    if (a.r.from !== 'result' || worktree === undefined || base === undefined) return GO;
    const sha = await ctx.use(
      sessionPushCheck(a.d.git, {
        issue: held.run.issue,
        branch: held.run.targetBranch,
        worktree,
        baseSha: base,
        directorHead: held.run.head,
      }),
    );
    if (sha === undefined || (await ctx.use(runnerPushed(a, held, sha)))) return GO;
    const scope: HoldScope = `slot:${held.slot.slot}`;
    await ctx.use(
      parkSlot(a.d.state, {
        slot: held.slot.slot,
        cause: 'session-pushed',
        evidence: sha,
        now: a.d.clock.now(),
        policy: holdPolicyOf(a.d.breakers, scope, 'session-pushed'),
      }),
    );
    a.d.log.warn(`agent-director: ${held.slot.slot}: the session pushed ${sha}. The slot rests.`);
    await ctx.use(
      attempt(a.d.core.label(held.slot.slot, { [CORE_LABELS.summary]: 'parked: session-pushed' })),
    );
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

const prCap: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-pr-cap')(async () =>
    Promise.resolve(capReached(a, held) ? capEnding() : GO),
  );

const RELEASED: readonly ReleaseOutcome[] = Object.freeze(['released', 'already']);

function releaseEarly(
  a: ActInput,
  held: Held,
  reason: ReleaseReason,
): Op<ReleaseOutcome, StateError> {
  return op<{ errors: StateError }>('finish-release-early')(async (ctx) => {
    const outcome = await ctx.use(
      releaseClaim(a.d, held.slot.slot, held.run, reason, dirtyHandoff(a.result.effects)),
    );
    if (RELEASED.includes(outcome) && a.r.stopping !== 'now') a.d.early?.start();
    return outcome;
  });
}

function effectDeps(a: ActInput, held: Held): EffectDeps {
  const { d } = a;
  return {
    ...d,
    meter: d.meterOf?.(held.slot.slot),
    proof: () => d.beatOf(held.slot.slot)?.proof?.(),
    standing: () => d.beatOf(held.slot.slot)?.standing?.(),
    scratchBases: (run) => scratchBasesOf(d, run, held.slot.slot),
    release: (reason) => releaseEarly(a, held, reason),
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

function movedBefore(effects: readonly ResultEffect[], index: number): boolean {
  return effects.slice(0, index).some((effect) => MOVING.includes(effect.kind));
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
            reason: end.detail,
            moved: movedBefore(a.result.effects, end.index),
          }),
        };
      case 'kept':
        return {
          kind: 'ending',
          ending: endingOf({
            outcome: 'paused',
            cause: end.cause,
            retry: end.retry,
            kept: true,
            reason: end.detail,
            moved: movedBefore(a.result.effects, end.index),
          }),
        };
      case 'failed':
      case 'failed-no-write':
        if (end.cause === PR_CAP_CAUSE) return capEnding();
        return {
          kind: 'ending',
          ending: endingOf({
            moved: movedBefore(a.result.effects, end.index),
            outcome: 'failed',
            releaseReason: 'stopped',
            cause: end.cause,
            retry: end.retry,
            stop: end.stop,
            reason: end.detail,
            noWrite: end.kind === 'failed-no-write',
            keepWorktree: true,
          }),
        };
      default:
        return end satisfies never;
    }
  });
}

function waitOfEnd(a: ActInput, end: EffectEnd): Step | undefined {
  if (end.kind === 'kept') return limitWait(a, end);
  return end.kind === 'failed-no-write' ? ownerWaitOfCause(a, end.cause) : undefined;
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
        ...(a.push === undefined ? {} : { push: a.push }),
      }),
    );
    if (end.kind === 'done') return GO;
    const waiting = waitOfEnd(a, end);
    return waiting ?? ctx.use(endOf(a, held, end));
  });

const wipStage: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-wip')(async (ctx) => {
    await ctx.use(pushWork(a.d, held.slot.slot, held.run));
    return GO;
  });

const STAGES: readonly (readonly [string, Stage])[] = Object.freeze([
  Object.freeze(['rules', resultRules] as const),
  Object.freeze(['ownership', ownership] as const),
  Object.freeze(['session-push', sessionPush] as const),
  Object.freeze(['pr-cap', prCap] as const),
  Object.freeze(['proposal', proposal] as const),
  Object.freeze(['main-in-run', mainInRun] as const),
  Object.freeze(['wip', wipStage] as const),
  Object.freeze(['question-check', questionCheck] as const),
  Object.freeze(['clean-before', cleanBefore] as const),
  Object.freeze(['dispute-patch', disputePatch] as const),
  Object.freeze(['gates', gates] as const),
  Object.freeze(['effects', effects] as const),
]);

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
        modelCause: result.cause !== undefined,
        routeLine: a.r.made?.routeLine,
        made: a.r.from === 'made',
        moved: result.effects.some((effect) => MOVING.includes(effect.kind)),
        toPlan: dirtyHandoff(result.effects),
        keepWorktree: a.r.keepWorktree ?? false,
        extra: [...(a.r.traceExtra ?? []), ...notes],
        read: result.trace.read,
        offPath: result.trace.offPath,
        summary: a.r.from === 'made' ? undefined : result.summary,
      }),
    };
  });
}

function withResultTrace(a: ActInput, ending: Ending): Ending {
  const { result } = a;
  return {
    ...ending,
    read: ending.read.length > 0 ? ending.read : result.trace.read,
    offPath: ending.offPath.length > 0 ? ending.offPath : result.trace.offPath,
    summary: ending.summary ?? (a.r.from === 'made' ? undefined : result.summary),
  };
}

export function act(input: ActInput): Op<Step, StateError> {
  return withEarlyGates(input, acted);
}

function acted(input: ActInput): Op<Step, StateError> {
  return op<{ errors: StateError }>('finish-act')(async (ctx) => {
    const a = settledHandoff(input);
    const notes: string[] = [];
    let push: PushPlan | undefined;
    for (const [name, stage] of STAGES) {
      const held = heldOf(a.d, a.r.slot);
      if (held === undefined) return { kind: 'out', value: { kind: 'no-run' } };
      const work = stage(
        { ...a, notes: [...notes], ...(push === undefined ? {} : { push }) },
        held,
      );
      const raw = await ctx.use(timedBy(a.d.meterOf?.(a.r.slot), `finish:${name}`, work));
      const seen = a.d.hostWatch?.take();
      const step = await ctx.use(settledFault(a, { stage: name, step: raw, seen }));
      if (step.kind === 'ending')
        return { kind: 'ending', ending: withResultTrace(a, step.ending) };
      if (step.kind !== 'go') return step;
      notes.push(...(step.extra ?? []));
      push = step.push ?? push;
    }
    return ctx.use(closing(a, notes));
  });
}
