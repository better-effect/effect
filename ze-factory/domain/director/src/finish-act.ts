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
  deps: FinishDeps,
  held: Held,
  holder: string | undefined,
): Op<Step, StateError> {
  return op<{ errors: StateError }>('finish-lost')(async (ctx) => {
    deps.beatOf(held.slot.slot)?.stop();
    if (holder !== undefined && holder !== held.run.state) {
      await ctx.use(attempt(deps.tracker.deleteRef(held.run.claimRef)));
    }
    return { kind: 'ending', ending: endingOf({ outcome: 'ownership-lost' }) };
  });
}

const ownership: Stage = (actInput, held) =>
  op<{ errors: StateError }>('finish-ownership')(async (ctx) => {
    const beat = actInput.d.beatOf(held.slot.slot);
    const deps = {
      ...actInput.d,
      proof: () => beat?.proof?.(),
      standing: () => beat?.standing?.(),
    };
    const proven = ownerProven(deps, held.run);
    const gate: Gate = proven
      ? { kind: 'verified' }
      : await ctx.use(ownershipGate(actInput.d, held.run));
    if (gate.kind === 'lost') return ctx.use(lostEnding(actInput.d, held, gate.holderState));
    if (gate.kind === 'verified') {
      await ctx.use(settleLinks(actInput.d, { slot: held.slot.slot, run: held.run }));
      return GO;
    }
    return (
      ownerWait(actInput, gate) ?? {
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

function runnerPushed(actInput: ActInput, held: Held, sha: string): Op<boolean, StateError> {
  return op<{ errors: StateError }>('finish-runner-pushed')(async (ctx) => {
    const ledger = await ctx.use(readLedger(actInput.d.files, held.run.runDir));
    const own = ledger.some((entry) => entry.kind === 'push' && entry.receipt.head === sha);
    if (own) {
      actInput.d.log.event({
        slot: held.slot.slot,
        runId: held.run.runId,
        event: 'own-push-found',
        detail: { sha },
      });
    }
    return own;
  });
}

const sessionPush: Stage = (actInput, held) =>
  op<{ errors: StateError }>('finish-session-push')(async (ctx) => {
    const worktree = held.run.worktree?.path;
    const base = actInput.order.worktree?.baseSha;
    if (actInput.r.from !== 'result' || worktree === undefined || base === undefined) return GO;
    const sha = await ctx.use(
      sessionPushCheck(actInput.d.git, {
        issue: held.run.issue,
        branch: held.run.targetBranch,
        worktree,
        baseSha: base,
        directorHead: held.run.head,
      }),
    );
    if (sha === undefined || (await ctx.use(runnerPushed(actInput, held, sha)))) return GO;
    const scope: HoldScope = `slot:${held.slot.slot}`;
    await ctx.use(
      parkSlot(actInput.d.state, {
        slot: held.slot.slot,
        cause: 'session-pushed',
        evidence: sha,
        now: actInput.d.clock.now(),
        policy: holdPolicyOf(actInput.d.breakers, scope, 'session-pushed'),
      }),
    );
    actInput.d.log.warn(
      `agent-director: ${held.slot.slot}: the session pushed ${sha}. The slot rests.`,
    );
    await ctx.use(
      attempt(
        actInput.d.core.label(held.slot.slot, { [CORE_LABELS.summary]: 'parked: session-pushed' }),
      ),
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

const prCap: Stage = (actInput, held) =>
  op<{ errors: StateError }>('finish-pr-cap')(async () =>
    Promise.resolve(capReached(actInput, held) ? capEnding() : GO),
  );

const RELEASED: readonly ReleaseOutcome[] = Object.freeze(['released', 'already']);

function releaseEarly(
  actInput: ActInput,
  held: Held,
  reason: ReleaseReason,
): Op<ReleaseOutcome, StateError> {
  return op<{ errors: StateError }>('finish-release-early')(async (ctx) => {
    const outcome = await ctx.use(
      releaseClaim(
        actInput.d,
        held.slot.slot,
        held.run,
        reason,
        dirtyHandoff(actInput.result.effects),
      ),
    );
    if (RELEASED.includes(outcome) && actInput.r.stopping !== 'now') actInput.d.early?.start();
    return outcome;
  });
}

function effectDeps(actInput: ActInput, held: Held): EffectDeps {
  const { d: deps } = actInput;
  return {
    ...deps,
    meter: deps.meterOf?.(held.slot.slot),
    proof: () => deps.beatOf(held.slot.slot)?.proof?.(),
    standing: () => deps.beatOf(held.slot.slot)?.standing?.(),
    scratchBases: (run) => scratchBasesOf(deps, run, held.slot.slot),
    release: (reason) => releaseEarly(actInput, held, reason),
    beatNow: () => {
      const beat = deps.beatOf(held.slot.slot);
      return beat === undefined
        ? async () => Promise.resolve({ kind: 'ok', value: undefined })
        : beat.beatNow();
    },
  };
}

function ask(actInput: ActInput, held: Held, cause: string): Op<void> {
  return op('finish-ask')(async (ctx) => {
    const text = `QUESTION: the tracker refused a write of run ${held.run.runId} (${cause}). A person must look at the permissions.`;
    await ctx.use(attempt(actInput.d.tracker.postComment(held.run.issue, text)));
    await ctx.use(attempt(actInput.d.tracker.addLabel(held.run.issue, 'wait:owner')));
  });
}

function refusedStep(
  actInput: ActInput,
  held: Held,
  end: Extract<EffectEnd, { readonly kind: 'refused' }>,
): Op<Step, StateError> {
  return op<{ errors: StateError }>('finish-effect-refused')(async (ctx) => {
    if ((heldOf(actInput.d, held.slot.slot) ?? held).run.finish.released) {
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
      roundOrFail(actInput.d, held.slot.slot, held.run, {
        cause: 'effect-refused',
        lines: [
          `effect ${String(end.index)} (${actInput.result.effects[end.index]?.kind ?? 'unknown'}) was refused: ${end.why}.`,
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
  actInput: ActInput,
  held: Held,
  end: Exclude<EffectEnd, { readonly kind: 'done' }>,
): Op<Step, StateError> {
  return op<{ errors: StateError }>('finish-effect-end')(async (ctx) => {
    switch (end.kind) {
      case 'refused':
        return ctx.use(refusedStep(actInput, held, end));
      case 'ownership-lost':
        return ctx.use(lostEnding(actInput.d, held, end.holderState));
      case 'blocked':
        if (end.cause === 'permission-denied') await ctx.use(ask(actInput, held, end.cause));
        return {
          kind: 'ending',
          ending: endingOf({
            outcome: 'blocked',
            releaseReason: 'blocked',
            cause: end.cause,
            retry: end.retry,
            reason: end.detail,
            moved: movedBefore(actInput.result.effects, end.index),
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
            moved: movedBefore(actInput.result.effects, end.index),
          }),
        };
      case 'failed':
      case 'failed-no-write':
        if (end.cause === PR_CAP_CAUSE) return capEnding();
        return {
          kind: 'ending',
          ending: endingOf({
            moved: movedBefore(actInput.result.effects, end.index),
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

function waitOfEnd(actInput: ActInput, end: EffectEnd): Step | undefined {
  if (end.kind === 'kept') return limitWait(actInput, end);
  return end.kind === 'failed-no-write' ? ownerWaitOfCause(actInput, end.cause) : undefined;
}

const effects: Stage = (actInput, held) =>
  op<{ errors: StateError }>('finish-effects')(async (ctx) => {
    const plan = releasePlan(actInput.result.effects, actInput.d.table, actInput.result);
    const end = await ctx.use(
      runEffects(effectDeps(actInput, held), {
        slot: held.slot.slot,
        run: held.run,
        order: actInput.order,
        result: actInput.result,
        plan,
        ...(actInput.push === undefined ? {} : { push: actInput.push }),
      }),
    );
    if (end.kind === 'done') return GO;
    const waiting = waitOfEnd(actInput, end);
    return waiting ?? ctx.use(endOf(actInput, held, end));
  });

const wipStage: Stage = (actInput, held) =>
  op<{ errors: StateError }>('finish-wip')(async (ctx) => {
    await ctx.use(pushWork(actInput.d, held.slot.slot, held.run));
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

function closing(actInput: ActInput, notes: readonly string[]): Op<Step, StateError> {
  return op<{ errors: StateError }>('finish-closing')(async (ctx) => {
    const { result } = actInput;
    if (result.outcome === 'needs-input') {
      await ctx.use(
        patchSlot(actInput.d.state, actInput.r.slot, (record) => ({ ...record, phase: 'running' })),
      );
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
        routeLine: actInput.r.made?.routeLine,
        made: actInput.r.from === 'made',
        moved: result.effects.some((effect) => MOVING.includes(effect.kind)),
        toPlan: dirtyHandoff(result.effects),
        keepWorktree: actInput.r.keepWorktree ?? false,
        extra: [...notes],
        read: result.trace.read,
        offPath: result.trace.offPath,
        summary: actInput.r.from === 'made' ? undefined : result.summary,
      }),
    };
  });
}

function withResultTrace(actInput: ActInput, ending: Ending): Ending {
  const { result } = actInput;
  return {
    ...ending,
    read: ending.read.length > 0 ? ending.read : result.trace.read,
    offPath: ending.offPath.length > 0 ? ending.offPath : result.trace.offPath,
    summary: ending.summary ?? (actInput.r.from === 'made' ? undefined : result.summary),
  };
}

export function act(input: ActInput): Op<Step, StateError> {
  return withEarlyGates(input, acted);
}

function acted(input: ActInput): Op<Step, StateError> {
  return op<{ errors: StateError }>('finish-act')(async (ctx) => {
    const actInput = settledHandoff(input);
    const notes: string[] = [];
    let push: PushPlan | undefined;
    for (const [name, stage] of STAGES) {
      const held = heldOf(actInput.d, actInput.r.slot);
      if (held === undefined) return { kind: 'out', value: { kind: 'no-run' } };
      const work = stage(
        { ...actInput, notes: [...notes], ...(push === undefined ? {} : { push }) },
        held,
      );
      const raw = await ctx.use(
        timedBy(actInput.d.meterOf?.(actInput.r.slot), `finish:${name}`, work),
      );
      const seen = actInput.d.hostWatch?.take();
      const step = await ctx.use(settledFault(actInput, { stage: name, step: raw, seen }));
      if (step.kind === 'ending')
        return { kind: 'ending', ending: withResultTrace(actInput, step.ending) };
      if (step.kind !== 'go') return step;
      notes.push(...(step.extra ?? []));
      push = step.push ?? push;
    }
    return ctx.use(closing(actInput, notes));
  });
}
