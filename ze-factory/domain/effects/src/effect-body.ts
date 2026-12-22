import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ResultEffect, StateError } from '@better-effect/zf-model';
import type { LedgerEntry } from '@better-effect/zf-state';
import { resolvedPathOf } from '@better-effect/zf-work-order';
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
  | { readonly missing: string };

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
): Op<string | undefined, StateError> {
  const name = bodyNameOf(effect);
  return op<{ errors: StateError }>('effect-raw-body')(async (ctx) => {
    if (name === undefined) return undefined;
    const inside = path.relative(i.run.runDir, resolvedPathOf(i.run.runDir, name));
    return ctx.use(d.files.read(i.run.runDir, inside));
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
    const resolved = resolvePlaceholders(found, refs);
    return 'text' in resolved ? resolved.text : { unresolved: resolved.unresolved };
  });
}

export function unresolvedEnd(
  index: number,
  body: { readonly unresolved: readonly string[] } | { readonly missing: string },
): EffectEnd {
  return {
    kind: 'refused',
    index,
    why:
      'missing' in body
        ? `${body.missing} does not exist in the run folder`
        : `unresolved placeholders ${body.unresolved.join(' ')}`,
  };
}
