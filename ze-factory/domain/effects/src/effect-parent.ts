import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError, TrackerError } from '@better-effect/zf-model';
import type { LedgerEntry } from '@better-effect/zf-state';
import { nothing } from './effect-kinds.ts';
import type { Out } from './effect-kinds.ts';
import { writeRetrying } from './effect-retry.ts';
import type { Written } from './effect-retry.ts';
import type { WriteJob } from './effect-types.ts';

export const LINK_ACTION = 'link-parent';
const LINKED_ALREADY: Readonly<RegExp> = Object.freeze(
  /duplicate sub-issues|only have one parent/iu,
);

export interface ParentLink {
  readonly parent: number;
  readonly child: number;
}

export function filedOf(ledger: readonly LedgerEntry[], index: number): LedgerEntry | undefined {
  return ledger.find((entry) => entry.index === index && entry.phase === 'filed');
}

function linkWrite(job: WriteJob, link: ParentLink): Out {
  return op<{ errors: TrackerError }>('write-parent-link')(async (ctx) => {
    const child = await ctx.use(job.d.tracker.issue(link.child));
    await ctx.use(job.d.tracker.addSubIssue(link.parent, child.restId));
    return { issue: link.child };
  });
}

export function linkParent(job: WriteJob, link: ParentLink): Op<Written, StateError> {
  return op<{ errors: StateError }>('link-parent')(async (ctx) => {
    const action = `${LINK_ACTION}-${String(job.index)}`;
    const calls = { write: () => linkWrite(job, link), back: nothing };
    const done = await ctx.use(writeRetrying(job, action, calls));
    const refused = done.kind === 'used-up' && done.cls === 'invalid-transition';
    if (done.kind !== 'ok' && !refused) return done;
    await ctx.use(job.d.attempts.clear(job.i.order.issue.number, action));
    if (refused && !LINKED_ALREADY.test(done.detail ?? '')) {
      job.d.log.event({
        slot: job.i.slot,
        event: 'parent-link-refused',
        detail: { issue: link.child, parent: link.parent, why: done.detail ?? 'no text' },
      });
    }
    return { kind: 'ok', receipt: { issue: link.child } };
  });
}
