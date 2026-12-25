import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ResultEffect } from '@better-effect/zf-model';
import { rawBodyOf } from './effect-body.ts';
import type { EffectDeps, EffectInput } from './effect-types.ts';

const CLASS_ROUND = 3;
const CLASS_TAG: Readonly<RegExp> = Object.freeze(
  /\[(?:decision|fix:\s*(?:unfixed|latest-change|bug|security|owner-decision))\]/iu,
);

export function classProblem(round: number, texts: readonly string[]): string | undefined {
  if (round < CLASS_ROUND || texts.some((text) => CLASS_TAG.test(text))) return undefined;
  return `round ${String(round)} requests changes and no finding has a class. From round ${String(CLASS_ROUND)} a critical finding starts with [fix:unfixed], [fix:latest-change], [fix:bug], [fix:security] or [fix:owner-decision], or with [decision] when a decision must settle it. Add the tag to each finding that has one of these classes. When no finding has one, approve, and put the findings in the follow-up issue`;
}

export function findingsFor(
  d: EffectDeps,
  i: EffectInput,
  effect: ResultEffect,
): Op<readonly string[]> {
  return op('effect-findings')(async (ctx) => {
    if (effect.kind !== 'comment' || effect.marker !== 'verdict-changes-requested') return [];
    const texts: string[] = [];
    for (const each of i.result.effects) {
      if (each.kind !== 'review') continue;
      const read = await ctx.use(settle(rawBodyOf(d, i, each)));
      if (read.kind === 'ok' && typeof read.value === 'string') texts.push(read.value);
    }
    return texts;
  });
}
