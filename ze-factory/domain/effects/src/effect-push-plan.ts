import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { Receipt } from '@better-effect/zf-state';
import type { EffectDeps, EffectInput } from './effect-types.ts';

function worktreeOf(i: EffectInput): string {
  return i.run.worktree?.path ?? i.order.worktree?.path ?? '';
}

export function headReceipt(d: EffectDeps, i: EffectInput): Op<Receipt> {
  return op('push-plan-head')(async (ctx) => {
    const head = await ctx.use(attempt(d.git.head(worktreeOf(i))));
    return head.kind === 'ok' ? { head: head.value } : {};
  });
}

export function pushHeadProblem(d: EffectDeps, i: EffectInput): Op<string | undefined> {
  return op('push-plan-head-check')(async (ctx) => {
    const plan = i.push;
    if (plan?.kind !== 'gated') return undefined;
    const head = await ctx.use(attempt(d.git.head(worktreeOf(i))));
    const now = head.kind === 'ok' ? head.value : 'unreadable';
    return now === plan.sha
      ? undefined
      : `the worktree head moved after the gates passed: ${plan.sha} to ${now}. Stop every background process and write the result again.`;
  });
}
