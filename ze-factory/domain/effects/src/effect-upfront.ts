import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { EffectKind, ResultEffect, StateError } from '@better-effect/zf-model';
import { entryFor } from '@better-effect/zf-state';
import { readLedger } from './ledger-safe.ts';
import type { LedgerEntry } from '@better-effect/zf-state';
import { bodyOf, refsOf, unresolvedEnd } from './effect-body.ts';
import type { BodyRead } from './effect-body.ts';
import type { PlannedVerdict } from './effect-check.ts';
import { expectedVerdictRound } from './effect-checks.ts';
import type { ReviewStage } from './effect-checks.ts';
import type { Gathered } from './effect-gather.ts';
import { guardOf } from './effect-guard.ts';
import { labelsAfter } from './effect-labels.ts';
import type { ThreadRead } from './effect-thread.ts';
import { followUpAsk } from './follow-up-ask.ts';
import { prepare } from './effect-prepare.ts';
import { checkStep, failedEnd, isGuarded } from './effect-step.ts';
import { currentRun } from './effect-own.ts';
import type { Early, Step } from './effect-step.ts';
import type { EffectDeps, EffectEnd, EffectInput } from './effect-types.ts';

const FACT_WRITERS: readonly EffectKind[] = Object.freeze([
  'push',
  'open-pr',
  'update-branch',
  'mark-pr-ready',
  'convert-pr-to-draft',
  'edit-pr-body',
  'dismiss-review',
  'queue-pr',
  'swap-state-label',
  'close-issue',
]);
const REVIEW_STAGES: readonly string[] = Object.freeze([
  'plan-review',
  'red-review',
  'code-review',
]);
const VERDICT_MARKERS: readonly string[] = Object.freeze([
  'verdict-approved',
  'verdict-changes-requested',
]);

interface Plan {
  readonly d: EffectDeps;
  readonly i: EffectInput;
  readonly ledger: readonly LedgerEntry[];
  readonly start: number;
  readonly g: Gathered;
  readonly effects: readonly ResultEffect[];
  readonly threads: ThreadRead | undefined;
}

function isPending(p: Pick<Plan, 'ledger' | 'start'>, index: number): boolean {
  return index >= p.start && entryFor(p.ledger, index).done === undefined;
}

function writesFacts(effect: ResultEffect): boolean {
  return effect.kind === 'comment' ? effect.marker !== 'none' : FACT_WRITERS.includes(effect.kind);
}

function reviewStageOf(state: string): ReviewStage | undefined {
  return REVIEW_STAGES.find((name): name is ReviewStage => name === state);
}

function plannedOf(p: Plan, index: number): PlannedVerdict | undefined {
  const stage = reviewStageOf(p.g.facts.state);
  const effects = p.effects.slice(0, index);
  const at = effects.findLastIndex(
    (effect, n) =>
      isPending(p, n) && effect.kind === 'comment' && VERDICT_MARKERS.includes(effect.marker),
  );
  const effect = effects[at];
  return stage === undefined || effect?.kind !== 'comment'
    ? undefined
    : {
        approved: effect.marker === 'verdict-approved',
        round: expectedVerdictRound(p.g.markers, stage),
      };
}

function draftAfter(
  pending: readonly ResultEffect[],
  draft: boolean | undefined,
): boolean | undefined {
  const last = pending.findLast(
    (effect) => effect.kind === 'convert-pr-to-draft' || effect.kind === 'mark-pr-ready',
  );
  return last === undefined ? draft : last.kind === 'convert-pr-to-draft';
}

function simulatedOf(p: Plan, index: number): Gathered {
  const pending = p.effects.slice(0, index).filter((_effect, n) => isPending(p, n));
  const labels = labelsAfter(p.g.facts.labels, pending);
  const prDraft = draftAfter(pending, p.g.facts.prDraft);
  const pull = p.g.snapshot.pull;
  const snapshot =
    pull === undefined || prDraft === undefined
      ? p.g.snapshot
      : { ...p.g.snapshot, pull: { ...pull, draft: prDraft } };
  return { ...p.g, snapshot, facts: { ...p.g.facts, labels, prDraft } };
}

function earlyOf(p: Plan, index: number): Early {
  const before = p.effects.slice(0, index);
  return {
    changed: before.some((effect, n) => isPending(p, n) && writesFacts(effect)),
    planned: plannedOf(p, index),
  };
}

function pushPending(p: Plan, index: number): boolean {
  return p.effects.slice(0, index).some((effect, n) => isPending(p, n) && effect.kind === 'push');
}

function waits(p: Plan, index: number, placeholder: string): boolean {
  const effects = p.effects;
  const url = /^\{\{url:(\d+)\}\}$/u.exec(placeholder)?.[1];
  if (url !== undefined) {
    return (
      Number(url) < index && effects[Number(url)]?.kind === 'comment' && isPending(p, Number(url))
    );
  }
  const name = /^\{\{issue:([a-z0-9-]+)\}\}$/u.exec(placeholder)?.[1];
  return effects.some(
    (effect, n) =>
      n < index && isPending(p, n) && effect.kind === 'file-issue' && effect.id === name,
  );
}

function bodyEnd(p: Plan, index: number, body: BodyRead): EffectEnd | 'later' | undefined {
  if (typeof body === 'string') return undefined;
  if ('missing' in body || 'unsafe' in body) return unresolvedEnd(index, body);
  const stuck = body.unresolved.filter((placeholder) => !waits(p, index, placeholder));
  return stuck.length === 0 ? 'later' : unresolvedEnd(index, { unresolved: stuck });
}

function guardEnd(p: Plan, s: Step, first: { guarded: boolean }): EffectEnd | undefined {
  if (!isGuarded(s.effect) || first.guarded) return undefined;
  first.guarded = true;
  const cause = guardOf(p.d, p.i, s.run, p.g, p.ledger);
  return cause === undefined ? undefined : failedEnd(s.index, cause);
}

function oneUpfront(
  p: Plan,
  index: number,
  first: { guarded: boolean },
): Op<EffectEnd | undefined, StateError> {
  return op<{ errors: StateError }>('effect-upfront-one')(async (ctx) => {
    const effect = p.effects[index];
    if (effect === undefined) return undefined;
    const s: Step = {
      d: p.d,
      i: p.i,
      index,
      effect,
      ledger: p.ledger,
      run: currentRun(p.d, p.i),
      threads: p.threads,
    };
    const body = await ctx.use(bodyOf(p.d, p.i, effect, refsOf(p.ledger)));
    const ended = bodyEnd(p, index, body);
    if (typeof ended === 'object') return ended;
    const guarded = guardEnd(p, s, first);
    if (guarded !== undefined || ended === 'later' || typeof body !== 'string') return guarded;
    const simulated = simulatedOf(p, index);
    const early = earlyOf(p, index);
    const before = p.effects.slice(0, index);
    const ready = prepare(effect, before, simulated, body, pushPending(p, index), early.planned);
    return entryFor(p.ledger, index).intent
      ? undefined
      : ctx.use(checkStep({ ...s, effect: ready.effect }, simulated, ready.body, false, early));
  });
}

export function snapshotUnreadable(index: number): EffectEnd {
  return {
    kind: 'failed-no-write',
    index,
    cause: 'snapshot-unreadable',
    retry: undefined,
    stop: undefined,
  };
}

export function upfront(
  d: EffectDeps,
  i: EffectInput,
  effects: readonly ResultEffect[],
  g: Gathered | undefined,
  threads: ThreadRead | undefined,
): Op<EffectEnd | undefined, StateError> {
  return op<{ errors: StateError }>('effect-upfront')(async (ctx) => {
    const start = currentRun(d, i).effectsDone;
    const ledger = await ctx.use(readLedger(d.files, i.run.runDir));
    if (g === undefined) return snapshotUnreadable(start);
    const p: Plan = { d, i, ledger, start, g, effects, threads };
    const first = { guarded: false };
    for (let index = start; index < effects.length; index += 1) {
      if (!isPending(p, index)) continue;
      const ended = await ctx.use(oneUpfront(p, index, first));
      if (ended !== undefined) return ended;
    }
    return ctx.use(
      followUpAsk(
        d,
        i,
        effects.map((effect, n) => (isPending(p, n) ? effect : undefined)),
        g,
      ),
    );
  });
}
