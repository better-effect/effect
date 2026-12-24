import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { Receipt } from '@better-effect/zf-state';
import type { Refusal } from './effect-check.ts';
import type { Gathered } from './effect-gather.ts';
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

export function pushBranchOf(i: Pick<EffectInput, 'run' | 'order'>): string {
  return i.run.targetBranch ?? i.order.worktree?.branch ?? '';
}

function sameRepository(head: string, repository: string): boolean {
  return head.toLowerCase() === repository.toLowerCase();
}

function unfitProblem(d: EffectDeps, i: EffectInput, g: Gathered): Refusal | undefined {
  const branch = pushBranchOf(i);
  const pull = g.snapshot.pull;
  if (branch === '' || (pull !== undefined && !sameRepository(pull.headRepository, d.repository))) {
    return {
      why: 'the push goes only to the branch that the work order recorded, in this repository',
      invalid: false,
      fail: 'defect: push-branch-not-recorded',
    };
  }
  return i.push === undefined
    ? { why: 'the push has no gated sha', invalid: false, fail: 'defect: push-not-gated' }
    : undefined;
}

export function pushProblem(d: EffectDeps, i: EffectInput, g: Gathered): Op<Refusal | undefined> {
  return op('push-plan-check')(async (ctx) => {
    const unfit = unfitProblem(d, i, g);
    if (unfit !== undefined) return unfit;
    const plan = i.push;
    if (plan?.kind !== 'gated') return undefined;
    const head = await ctx.use(attempt(d.git.head(worktreeOf(i))));
    const now = head.kind === 'ok' ? head.value : 'unreadable';
    return now === plan.sha
      ? undefined
      : {
          why: `the worktree head moved after the gates passed: ${plan.sha} to ${now}. Stop every background process and write the result again.`,
          invalid: false,
          fail: undefined,
        };
  });
}
