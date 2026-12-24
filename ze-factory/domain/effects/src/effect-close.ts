import { op } from '@better-effect/kernel';
import { afterSent } from '@better-effect/zf-model';
import type { TrackerError } from '@better-effect/zf-model';
import { foundComment } from './effect-back.ts';
import { targetOf } from './effect-kinds.ts';
import type { Out } from './effect-kinds.ts';
import type { EffectOf, WriteJob } from './effect-types.ts';

function textOf(job: WriteJob, e: EffectOf<'close-issue'>): string {
  return e.comment.replaceAll(
    /\{\{url:(\d+)\}\}/gu,
    (whole, at: string) => job.refs.urls.get(Number(at)) ?? whole,
  );
}

export function closeWrite(job: WriteJob, e: EffectOf<'close-issue'>): Out {
  return op<{ errors: TrackerError }>('write-close-issue')(async (ctx) => {
    const { tracker } = job.d;
    const n = targetOf(e.issue, job);
    const issue = await ctx.use(tracker.issue(n));
    if (issue.state === 'closed') return {};
    const text = textOf(job, e);
    const posted = await ctx.use(foundComment(job, n, (body) => body === text));
    if (posted === undefined) await ctx.use(tracker.postComment(n, text));
    const close = tracker.closeIssue(n, e.reason);
    await ctx.use(posted === undefined ? afterSent(close) : close);
    return {};
  });
}
