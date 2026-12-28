import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, isoOf, withBudget } from '@better-effect/zf-model';
import type { ResultEffect, RunRecord, TrackerError } from '@better-effect/zf-model';
import { unlinkedOf } from '@better-effect/zf-state';
import type { LedgerEntry, Receipt } from '@better-effect/zf-state';
import { detailOf } from './effect-detail.ts';
import { readOwner } from './effect-own.ts';
import type { EffectDeps } from './effect-types.ts';
import { appendLedger, readLedger } from './ledger-safe.ts';

export type LinkDeps = Pick<EffectDeps, 'tracker' | 'budgets' | 'wait' | 'log' | 'files' | 'clock'>;

export interface LinkRun {
  readonly slot: string;
  readonly run: RunRecord;
}

export function withParent(effect: ResultEffect, receipt: Receipt): Receipt {
  return effect.kind === 'file-issue' && effect.parent !== undefined
    ? { ...receipt, parent: effect.parent }
    : receipt;
}

export function linkChild(
  d: LinkDeps,
  at: LinkRun,
  done: Pick<LedgerEntry, 'index' | 'receipt'>,
): Op<void> {
  return op('effect-sub-issue')(async (ctx) => {
    const { issue: child, parent } = done.receipt;
    if (child === undefined || parent === undefined) return;
    const link = (): Op<'linked' | 'lost', TrackerError> =>
      op<{ errors: TrackerError }>('link-sub-issue')(async (task) => {
        const issue = await task.use(d.tracker.issue(child));
        const owner = await task.use(readOwner(d.tracker, at.run));
        if (owner.kind === 'lost') return 'lost';
        await task.use(d.tracker.addSubIssue(parent, issue.restId));
        return 'linked';
      });
    const tried = await ctx.use(attempt(withBudget(link, { budgets: d.budgets, wait: d.wait })));
    if (tried.kind !== 'ok') {
      d.log.event({
        slot: at.slot,
        runId: at.run.runId,
        event: 'sub-issue-link-failed',
        detail: { issue: child, parent, cause: tried.error.class, detail: detailOf(tried.error) },
      });
      return;
    }
    if (tried.value === 'lost') {
      d.log.event({
        slot: at.slot,
        runId: at.run.runId,
        event: 'sub-issue-link-skipped',
        detail: { issue: child, parent, cause: 'ownership-lost' },
      });
      return;
    }
    await ctx.use(
      attempt(
        appendLedger(d.files, at.run.runDir, {
          index: done.index,
          phase: 'linked',
          kind: 'file-issue',
          at: isoOf(d.clock.now()),
          receipt: { issue: child, parent },
        }),
      ),
    );
  });
}

export function settleLinks(d: LinkDeps, at: LinkRun): Op<void> {
  return op('effect-settle-links')(async (ctx) => {
    const ledger = await ctx.use(attempt(readLedger(d.files, at.run.runDir)));
    if (ledger.kind !== 'ok') return;
    const once = { ...d, budgets: { ...d.budgets, 'rate-limited': 1 } };
    for (const done of unlinkedOf(ledger.value)) await ctx.use(linkChild(once, at, done));
  });
}
