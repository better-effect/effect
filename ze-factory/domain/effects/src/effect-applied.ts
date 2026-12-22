import { createHash } from 'node:crypto';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { ResultEffect, StateError } from '@better-effect/zf-model';
import { readLedger } from '@better-effect/zf-state';
import type { LedgerEntry } from '@better-effect/zf-state';
import { rawBodyOf } from './effect-body.ts';
import type { RawBody } from './effect-body.ts';
import type { EffectDeps, EffectEnd, EffectInput } from './effect-types.ts';

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    isRecord(inner) && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).toSorted(([a], [b]) => a.localeCompare(b)))
      : inner,
  );
}

function signedBodyOf(raw: RawBody): string {
  if (raw === undefined) return '';
  return typeof raw === 'string' ? raw : `unsafe:${raw.unsafe}`;
}

export function signatureOf(
  d: EffectDeps,
  i: EffectInput,
  effect: ResultEffect,
): Op<string, StateError> {
  return op<{ errors: StateError }>('effect-signature')(async (ctx) => {
    const raw = await ctx.use(rawBodyOf(d, i, effect));
    return createHash('sha256')
      .update(`${canonical(effect)}\n${signedBodyOf(raw)}`)
      .digest('hex');
  });
}

export function keptEnd(index: number): EffectEnd {
  return {
    kind: 'refused',
    index,
    why: `effect ${String(index)} is already applied: keep it in the result as it was`,
  };
}

export function intentSignOf(ledger: readonly LedgerEntry[], index: number): string | undefined {
  return ledger.findLast(
    (entry) => entry.index === index && entry.phase === 'intent' && entry.sig !== undefined,
  )?.sig;
}

function signedOf(ledger: readonly LedgerEntry[], index: number): string | undefined {
  return ledger.findLast((entry) => entry.index === index && entry.sig !== undefined)?.sig;
}

export function changedApplied(
  d: EffectDeps,
  i: EffectInput,
): Op<EffectEnd | undefined, StateError> {
  return op<{ errors: StateError }>('effect-changed-applied')(async (ctx) => {
    const ledger = await ctx.use(readLedger(d.files, i.run.runDir));
    for (const done of ledger.filter((entry) => entry.phase === 'done')) {
      const effect = i.result.effects[done.index];
      if (effect?.kind !== done.kind) return keptEnd(done.index);
      const sig = signedOf(ledger, done.index);
      if (sig === undefined) {
        d.log.event({
          slot: i.slot,
          event: 'applied-effect-unverified',
          detail: { index: done.index },
        });
      } else if (sig !== (await ctx.use(signatureOf(d, i, effect)))) {
        return keptEnd(done.index);
      }
    }
    return undefined;
  });
}
