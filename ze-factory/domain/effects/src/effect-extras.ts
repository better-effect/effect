import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { ResultEffect } from '@better-effect/zf-model';
import { claimIsoOf } from './effect-back.ts';
import type { CheckExtras } from './effect-check.ts';
import { findingsFor } from './effect-finding-class.ts';
import { reviewFor } from './effect-review.ts';
import { threadsFor } from './effect-thread.ts';
import type { ThreadRead } from './effect-thread.ts';
import type { EffectDeps, EffectInput } from './effect-types.ts';

export interface ExtrasFacts {
  readonly hadIntent: boolean;
  readonly pullNumber: number | undefined;
  readonly known: ThreadRead | undefined;
  readonly claimAt: string | undefined;
}

function titlesOf(
  d: EffectDeps,
  i: EffectInput,
  effect: ResultEffect,
  claimAt: string | undefined,
): Op<readonly string[]> {
  return op('effect-open-titles')(async (ctx) => {
    if (effect.kind !== 'file-issue') return [];
    const found = await ctx.use(attempt(d.tracker.search(`"${effect.title}" in:title is:open`)));
    const made = await ctx.use(
      attempt(d.tracker.issuesCreatedBy(d.login, claimIsoOf(i.run.runId, claimAt))),
    );
    return [
      ...(found.kind === 'ok' ? found.value.map((issue) => issue.title) : []),
      ...(made.kind === 'ok'
        ? made.value.filter((issue) => issue.state === 'open').map((issue) => issue.title)
        : []),
    ];
  });
}

export function extrasOf(
  d: EffectDeps,
  i: EffectInput,
  effect: ResultEffect,
  facts: ExtrasFacts,
): Op<CheckExtras> {
  const branch = `issue-${String(i.order.issue.number)}`;
  return op('effect-extras')(async (ctx) => {
    const base = d.state.get();
    const titles = await ctx.use(titlesOf(d, i, effect, facts.claimAt));
    const pull =
      effect.kind === 'open-pr' ? await ctx.use(attempt(d.tracker.openPullOf(branch))) : undefined;
    const remote =
      effect.kind === 'open-pr' ? await ctx.use(attempt(d.git.remoteHead(branch))) : undefined;
    const review = await ctx.use(reviewFor(d.tracker, effect, facts.pullNumber));
    const threads = await ctx.use(threadsFor(d, effect, facts.pullNumber, facts.known));
    return {
      openTitles: titles,
      remoteHasBranch: remote?.kind === 'ok' ? remote.value !== undefined : false,
      branchPull: pull?.kind === 'ok' ? pull.value : undefined,
      prsOpened: base.counters.prsOpened,
      maxPrs: base.caps.maxPrs,
      hadIntent: facts.hadIntent,
      login: d.login,
      review,
      threads,
      findings: await ctx.use(findingsFor(d, i, effect)),
      checkAsker: d.checkAsker === true,
    };
  });
}
