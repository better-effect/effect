import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, GitError } from '@better-effect/zf-model';
import type { Out } from './effect-kinds.ts';
import type { Receipt } from '@better-effect/zf-state';
import type { WriteJob } from './effect-types.ts';
import { defectOf, isGitWord } from './git-words.ts';

const MOVED = Object.freeze(/^! \[rejected\].*\((non-fast-forward|fetch first)\)/mu);
const REFUSED = Object.freeze(/^! \[remote rejected\]/mu);

export function branchOf(job: Pick<WriteJob, 'i'>): string {
  return job.i.order.worktree?.branch ?? '';
}

function remoteIs(job: WriteJob, wt: string): Op<boolean> {
  return op('push-remote-is')(async (ctx) => {
    const remote = await ctx.use(attempt(job.d.git.remoteHead(branchOf(job))));
    const plan = job.i.push;
    if (plan?.kind === 'gated') return remote.kind === 'ok' && remote.value === plan.sha;
    const head = await ctx.use(attempt(job.d.git.head(wt)));
    return remote.kind === 'ok' && head.kind === 'ok' && remote.value === head.value;
  });
}

function pushOnce(job: WriteJob): Op<void, GitError> {
  const plan = job.i.push;
  if (plan?.kind !== 'gated') {
    return op<{ errors: GitError }>('push-not-gated')(async (ctx) => {
      await Promise.resolve();
      return ctx.fail(new GitError({ message: 'defect: push-not-gated', args: [], stderr: '' }));
    });
  }
  return job.d.git.pushSha({ sha: plan.sha, branch: branchOf(job) });
}

type Pushed = { readonly kind: 'ok' } | { readonly kind: 'failed'; readonly error: GitError };

function worktreeOf(job: WriteJob): string {
  return job.i.run.worktree?.path ?? job.i.order.worktree?.path ?? '';
}

function firstPush(job: WriteJob): Op<Pushed> {
  return op('push-first')(async (ctx) => {
    const tried = await ctx.use(attempt(pushOnce(job)));
    return tried.kind === 'ok' ? { kind: 'ok' } : { kind: 'failed', error: tried.error };
  });
}

function namedFailure(error: GitError): GitError | undefined {
  if (isGitWord(error.message) || defectOf(error.message) !== undefined) return error;
  if (MOVED.test(error.stderr)) {
    return new GitError({ message: 'remote-moved', args: error.args, stderr: error.stderr });
  }
  return REFUSED.test(error.stderr)
    ? new GitError({ message: 'remote-refused', args: error.args, stderr: error.stderr })
    : undefined;
}

function afterFailure(job: WriteJob, wt: string, error: GitError): Op<Pushed> {
  return op('push-after-failure')(async (ctx) => {
    if (await ctx.use(remoteIs(job, wt))) return { kind: 'ok' };
    const named = namedFailure(error);
    if (named !== undefined) return { kind: 'failed', error: named };
    const again = await ctx.use(attempt(pushOnce(job)));
    return again.kind === 'ok' ? { kind: 'ok' } : { kind: 'failed', error: again.error };
  });
}

function confirmed(job: WriteJob, wt: string): Op<Pushed> {
  return op('push-confirmed')(async (ctx) => {
    if (await ctx.use(remoteIs(job, wt))) return { kind: 'ok' };
    const again = await ctx.use(attempt(pushOnce(job)));
    if (again.kind === 'failed') return { kind: 'failed', error: again.error };
    return (await ctx.use(remoteIs(job, wt)))
      ? { kind: 'ok' }
      : {
          kind: 'failed',
          error: new GitError({
            message: 'the remote head is not the pushed sha after the push',
            args: [],
            stderr: '',
          }),
        };
  });
}

export function pushWrite(job: WriteJob): Out {
  return op<{ errors: GitError }>('write-push')(async (ctx) => {
    const wt = worktreeOf(job);
    if (wt === '') {
      return ctx.fail(
        new GitError({ message: 'the run has no worktree to push from', args: [], stderr: '' }),
      );
    }
    const first = await ctx.use(firstPush(job));
    const settled =
      first.kind === 'ok'
        ? await ctx.use(confirmed(job, wt))
        : await ctx.use(afterFailure(job, wt, first.error));
    return settled.kind === 'ok'
      ? { head: await ctx.use(headOf(job, wt)) }
      : ctx.fail(settled.error);
  });
}

function headOf(job: WriteJob, wt: string): Op<string> {
  return op('push-head')(async (ctx) => {
    const head = await ctx.use(attempt(job.d.git.head(wt)));
    return head.kind === 'ok' ? head.value : '';
  });
}

export function pushBack(job: WriteJob): Op<Receipt | undefined, GitError> {
  return op<{ errors: GitError }>('back-push')(async (ctx) => {
    const wt = worktreeOf(job);
    const done = await ctx.use(remoteIs(job, wt));
    return done ? { head: await ctx.use(headOf(job, wt)) } : undefined;
  });
}
