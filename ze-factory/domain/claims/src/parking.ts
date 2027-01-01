import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { tried } from '@better-effect/zf-model';
import type { IssueSnapshot } from '@better-effect/zf-model';
import type { IssueTrackerPort } from '@better-effect/zf-ports';

export function staysParked(
  tracker: Pick<IssueTrackerPort, 'dependents'>,
  issue: Pick<IssueSnapshot, 'labels' | 'number'>,
): Op<boolean> {
  return op('p3-parking')(async (ctx) => {
    if (!issue.labels.includes('priority:P3')) return false;
    const read = await ctx.use(tried(tracker.dependents(issue.number)));
    return !read.ok || !read.value.some((item) => item.open);
  });
}
