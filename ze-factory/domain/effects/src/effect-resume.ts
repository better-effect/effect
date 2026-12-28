import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { PullSnapshot, StateError } from '@better-effect/zf-model';
import { entryFor } from '@better-effect/zf-state';
import { refsOf } from './effect-body.ts';
import type { Gathered } from './effect-gather.ts';
import { markersLooked, rerunLooked, staleOnce } from './effect-look-back.ts';
import { currentRun } from './effect-own.ts';
import { changedIntent, jobOf, landedEntry, pairEnd, unreadEnd } from './effect-step.ts';
import type { Step } from './effect-step.ts';
import type { EffectDeps, EffectEnd, EffectInput } from './effect-types.ts';
import { unreadableEnd } from './effect-unreadable.ts';
import type { Unreadable } from './effect-unreadable.ts';
import { readLedger } from './ledger-safe.ts';

export interface ResumedRerun {
  readonly d: EffectDeps;
  readonly seen: readonly PullSnapshot[];
  readonly pending?: number;
  readonly step?: Step;
  readonly end?: EffectEnd | undefined;
}

export function resumedRerun(
  d: EffectDeps,
  i: EffectInput,
  start: number,
): Op<ResumedRerun, StateError> {
  return op<{ errors: StateError }>('effect-resumed-rerun')(async (ctx) => {
    const ledger = await ctx.use(readLedger(d.files, i.run.runDir));
    const { effects } = i.result;
    const undone = (n: number): boolean => n >= start && entryFor(ledger, n).done === undefined;
    const pending = effects.findIndex((each, n) => each.kind === 'rerun-verdict' && undone(n));
    const effect = effects[pending];
    const seen: PullSnapshot[] = [];
    if (effect === undefined) return { d, seen };
    const next = effects.findIndex((_each, n) => undone(n));
    if (next !== pending) return { d, seen };
    const reader = staleOnce(d);
    if (!entryFor(ledger, pending).intent) return { d: reader, seen, pending };
    const step: Step = { d, i, index: pending, effect, ledger, run: currentRun(d, i) };
    const sawPull = (pull: PullSnapshot): void => {
      seen.push(pull);
    };
    const watched: EffectDeps = { ...reader, sawPull };
    return { d: watched, seen, pending, step, end: await ctx.use(changedIntent(step)) };
  });
}

export function unreadFirst(
  d: EffectDeps,
  start: number,
  read: Unreadable,
  pending: number | undefined,
): EffectEnd {
  if (pending === undefined || read.unreadable !== 'stale') {
    return unreadableEnd(d, start, read, false);
  }
  const { detail } = read;
  return {
    kind: 'failed',
    index: pending,
    cause: 'stale',
    retry: undefined,
    stop: undefined,
    detail,
  };
}

export function settleRerun(
  rerun: ResumedRerun,
  g: Gathered,
): Op<EffectEnd | undefined, StateError> {
  return op<{ errors: StateError }>('effect-settle-rerun')(async (ctx) => {
    const { seen, step } = rerun;
    if (step === undefined) return undefined;
    const { snapshot } = g;
    const { pull } = snapshot;
    const job = jobOf(step, g, '', refsOf(step.ledger));
    for (const found of pull === undefined ? seen : [...seen, pull]) {
      const unpaired = pairEnd(step, { ...g, snapshot: { ...snapshot, pull: found } });
      if (unpaired !== undefined) return unpaired;
      const looked = rerunLooked(job, found);
      if (looked.kind === 'unread') return unreadEnd(step, looked);
      if (looked.receipt !== undefined) {
        await ctx.use(landedEntry(step, looked.receipt, true));
        return undefined;
      }
    }
    if (pull === undefined) return pairEnd(step, g);
    const marked = markersLooked(job, g.markers);
    return marked.kind === 'unread' ? unreadEnd(step, marked) : undefined;
  });
}
