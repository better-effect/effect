import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ResultEffect, StateError, WorkState } from '@better-effect/zf-model';
import { entryFor, readLedger } from '@better-effect/zf-state';
import type { LedgerEntry } from '@better-effect/zf-state';
import type { MarkerKey } from './effect-checks.ts';
import { markerKeyNamed, postedKeys, swapFactsOf } from './effect-gather.ts';
import type { Gathered } from './effect-gather.ts';
import { gathered } from './effect-step.ts';
import { checkSwap, releasePlan } from './transitions.ts';
import type { ReleasePlan } from './transitions.ts';
import type { EffectDeps, EffectInput } from './effect-types.ts';

export interface Resolved {
  readonly effects: readonly ResultEffect[];
  readonly plan: ReleasePlan;
  readonly notes: readonly string[];
}

type SwapEffect = Extract<ResultEffect, { kind: 'swap-state-label' }>;

export function wantedOn(key: MarkerKey | 'none', state: WorkState): 'pr' | 'issue' {
  const verdict = key === 'verdict-approved' || key === 'verdict-changes-requested';
  return verdict && (state === 'red-review' || state === 'code-review') ? 'pr' : 'issue';
}

function onTarget(effect: ResultEffect, state: WorkState): ResultEffect {
  if (effect.kind !== 'comment') return effect;
  const key = effect.marker === 'none' ? 'none' : markerKeyNamed(effect.marker);
  if (key === undefined) return effect;
  const on = wantedOn(key, state);
  return on === effect.on ? effect : { ...effect, on };
}

export function demandedRow(
  e: SwapEffect,
  g: Gathered,
  before: readonly ResultEffect[],
  d: Pick<EffectDeps, 'table'>,
): SwapEffect {
  const { state } = g.facts;
  const facts = swapFactsOf(g, postedKeys(before));
  if (checkSwap(e, state, d.table, facts).kind === 'ok') return e;
  const fits = [...d.table.rules.keys()].filter(
    (row) => row !== e.row && checkSwap({ ...e, row }, state, d.table, facts).kind === 'ok',
  );
  const only = fits.length === 1 ? fits[0] : undefined;
  return only === undefined ? e : { ...e, row: only };
}

function pendingSwapAt(
  effects: readonly ResultEffect[],
  start: number,
  ledger: readonly LedgerEntry[],
): number | undefined {
  const at = effects.findIndex((effect) => effect.kind === 'swap-state-label');
  return at >= start && entryFor(ledger, at).done === undefined ? at : undefined;
}

export function resolveEffects(
  d: EffectDeps,
  i: EffectInput,
  start: number,
): Op<Resolved, StateError> {
  return op<{ errors: StateError }>('effect-resolve')(async (ctx) => {
    const ledger = await ctx.use(readLedger(d.files, i.run.runDir));
    const effects = i.result.effects.map((effect) => onTarget(effect, i.order.state));
    const at = pendingSwapAt(effects, start, ledger);
    const swap = at === undefined ? undefined : effects[at];
    const g = swap?.kind === 'swap-state-label' ? await ctx.use(gathered(d, i)) : undefined;
    if (at === undefined || swap?.kind !== 'swap-state-label' || g === undefined) {
      return { effects, plan: i.plan, notes: [] };
    }
    const demanded = demandedRow(swap, g, effects.slice(0, at), d);
    if (demanded.row === swap.row) return { effects, plan: i.plan, notes: [] };
    const resolved = effects.with(at, demanded);
    return {
      effects: resolved,
      plan: releasePlan(resolved, d.table, i.result),
      notes: [`swap row ${swap.row} -> ${demanded.row}`],
    };
  });
}
