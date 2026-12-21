import { createHash } from 'node:crypto';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { ResultEffect, StateError } from '@better-effect/zf-model';
import { readLedger } from '@better-effect/zf-state';
import { rawBodyOf } from './effect-body.ts';
import type { EffectDeps, EffectEnd, EffectInput } from './effect-types.ts';

export const APPLIED_FILE = 'effects-applied.jsonl';

interface Applied {
  readonly index: number;
  readonly sig: string;
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    isRecord(inner) && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).toSorted(([a], [b]) => a.localeCompare(b)))
      : inner,
  );
}

function signatureOf(d: EffectDeps, i: EffectInput, effect: ResultEffect): Op<string, StateError> {
  return op<{ errors: StateError }>('effect-signature')(async (ctx) => {
    const raw = await ctx.use(rawBodyOf(d, i, effect));
    return createHash('sha256')
      .update(`${canonical(effect)}\n${raw ?? ''}`)
      .digest('hex');
  });
}

function appliedOf(text: string | undefined): readonly Applied[] {
  return (text ?? '')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .flatMap((line) => {
      const parsed = parseJson(line);
      if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return [];
      const { index, sig } = parsed.value;
      return typeof index === 'number' && typeof sig === 'string' ? [{ index, sig }] : [];
    });
}

export function noteApplied(
  d: EffectDeps,
  i: EffectInput,
  index: number,
  effect: ResultEffect,
): Op<void, StateError> {
  return op<{ errors: StateError }>('effect-note-applied')(async (ctx) => {
    const before = (await ctx.use(d.files.read(i.run.runDir, APPLIED_FILE))) ?? '';
    const sig = await ctx.use(signatureOf(d, i, effect));
    const line = JSON.stringify({ index, sig });
    const separator = before === '' || before.endsWith('\n') ? '' : '\n';
    await ctx.use(d.files.write(i.run.runDir, APPLIED_FILE, `${before}${separator}${line}\n`));
  });
}

function keptEnd(index: number): EffectEnd {
  return {
    kind: 'refused',
    index,
    why: `effect ${String(index)} is already applied: keep it in the result as it was`,
  };
}

export function changedApplied(
  d: EffectDeps,
  i: EffectInput,
): Op<EffectEnd | undefined, StateError> {
  return op<{ errors: StateError }>('effect-changed-applied')(async (ctx) => {
    const ledger = await ctx.use(readLedger(d.files, i.run.runDir));
    const applied = appliedOf(await ctx.use(d.files.read(i.run.runDir, APPLIED_FILE)));
    for (const done of ledger.filter((entry) => entry.phase === 'done')) {
      const effect = i.result.effects[done.index];
      if (effect === undefined || effect.kind !== done.kind) return keptEnd(done.index);
      const sig = applied.findLast((item) => item.index === done.index)?.sig;
      if (sig !== undefined && sig !== (await ctx.use(signatureOf(d, i, effect)))) {
        return keptEnd(done.index);
      }
    }
    return undefined;
  });
}
