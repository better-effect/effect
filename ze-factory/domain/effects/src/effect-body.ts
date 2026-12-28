import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ResultEffect, StateError } from '@better-effect/zf-model';
import type { LedgerEntry } from '@better-effect/zf-state';
import type { SafeRefusal } from '@better-effect/zf-ports';
import { BODY_MAX, refusalText, resolvedPathOf } from '@better-effect/zf-work-order';
import { resolvePlaceholders } from './effect-placeholders.ts';
import type { LedgerRefs } from './effect-placeholders.ts';
import type { EffectDeps, EffectEnd, EffectInput } from './effect-types.ts';

const BODY_OF: Readonly<Partial<Record<ResultEffect['kind'], 'bodyFile' | 'file'>>> = Object.freeze(
  {
    comment: 'bodyFile',
    'edit-issue-body': 'bodyFile',
    'edit-pr-body': 'bodyFile',
    'open-pr': 'bodyFile',
    'file-issue': 'bodyFile',
    'reply-thread': 'bodyFile',
    review: 'file',
  },
);

export type BodyRead =
  | string
  | { readonly unresolved: readonly string[] }
  | { readonly missing: string }
  | { readonly unsafe: string; readonly why: SafeRefusal };
export type RawBody = string | undefined | { readonly unsafe: SafeRefusal };

export function refsOf(ledger: readonly LedgerEntry[]): LedgerRefs {
  const issues = new Map<string, number>();
  const urls = new Map<number, string>();
  for (const entry of ledger.filter((item) => item.phase === 'done')) {
    const { key, issue, url } = entry.receipt;
    if (key !== undefined && issue !== undefined) issues.set(key, issue);
    if (url !== undefined) urls.set(entry.index, url);
  }
  return { issues, urls };
}

function bodyNameOf(effect: ResultEffect): string | undefined {
  if (BODY_OF[effect.kind] === undefined) return undefined;
  if ('bodyFile' in effect) return effect.bodyFile;
  return 'file' in effect ? effect.file : undefined;
}

export function rawBodyOf(
  d: EffectDeps,
  i: EffectInput,
  effect: ResultEffect,
): Op<RawBody, StateError> {
  const name = bodyNameOf(effect);
  return op<{ errors: StateError }>('effect-raw-body')(async (ctx) => {
    if (name === undefined) return undefined;
    const inside = path.relative(i.run.runDir, resolvedPathOf(i.run.runDir, name));
    const read = await ctx.use(d.files.readSafe(i.run.runDir, inside, BODY_MAX));
    if (read.kind === 'missing') return undefined;
    return read.kind === 'refused' ? { unsafe: read.why } : read.text;
  });
}

export function bodyOf(
  d: EffectDeps,
  i: EffectInput,
  effect: ResultEffect,
  refs: LedgerRefs,
): Op<BodyRead, StateError> {
  const name = bodyNameOf(effect);
  return op<{ errors: StateError }>('effect-body')(async (ctx) => {
    if (name === undefined) return '';
    const found = await ctx.use(rawBodyOf(d, i, effect));
    if (found === undefined) return { missing: name };
    if (typeof found !== 'string') return { unsafe: name, why: found.unsafe };
    const resolved = resolvePlaceholders(found, refs);
    return 'text' in resolved ? resolved.text : { unresolved: resolved.unresolved };
  });
}

export function unresolvedEnd(index: number, body: Exclude<BodyRead, string>): EffectEnd {
  return { kind: 'refused', index, why: unresolvedText(body) };
}

function unresolvedText(body: Exclude<BodyRead, string>): string {
  if ('missing' in body) return `${body.missing} does not exist in the run folder`;
  if ('unsafe' in body) return refusalText(body.unsafe, body.why, BODY_MAX);
  return `unresolved placeholders ${body.unresolved.join(' ')}`;
}
