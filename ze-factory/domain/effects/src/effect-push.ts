import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, GitError, PUSH_TRACKING_FAILED } from '@better-effect/zf-model';
import type { Out } from './effect-kinds.ts';
import type { Receipt } from '@better-effect/zf-state';
import type { WriteJob } from './effect-types.ts';
import { pushBranchOf } from './effect-push-plan.ts';
import { defectOf, isGitWord } from './git-words.ts';

const MOVED = Object.freeze(/^! \[rejected\].*\((non-fast-forward|fetch first)\)/mu);
const REFUSED = Object.freeze(/^! \[remote rejected\]/mu);

const ISSUE_BRANCH = Object.freeze(/^issue-[0-9]+$/u);

export function branchOf(job: Pick<WriteJob, 'i'>): string {
  return pushBranchOf(job.i);
}

function adoptedOf(branch: string): { readonly adopted?: string } {
  return branch === '' || ISSUE_BRANCH.test(branch) ? {} : { adopted: branch };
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
  const branch = branchOf(job);
  return job.d.git.pushSha({ sha: plan.sha, branch, ...adoptedOf(branch) });
}

type Pushed =
  | { readonly kind: 'ok' }
  | { readonly kind: 'landed' }
  | { readonly kind: 'failed'; readonly error: GitError };

function pushedOf(
  tried: { readonly kind: 'ok' } | { readonly kind: 'failed'; readonly error: GitError },
): Pushed {
  if (tried.kind === 'ok') return { kind: 'ok' };
  return tried.error.message === PUSH_TRACKING_FAILED
    ? { kind: 'landed' }
    : { kind: 'failed', error: tried.error };
}

function worktreeOf(job: WriteJob): string {
  return job.i.run.worktree?.path ?? job.i.order.worktree?.path ?? '';
}

function firstPush(job: WriteJob): Op<Pushed> {
  return op('push-first')(async (ctx) => {
    return pushedOf(await ctx.use(attempt(pushOnce(job))));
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
    return pushedOf(await ctx.use(attempt(pushOnce(job))));
  });
}

function confirmed(job: WriteJob, wt: string): Op<Pushed> {
  return op('push-confirmed')(async (ctx) => {
    if (await ctx.use(remoteIs(job, wt))) return { kind: 'ok' };
    const again = pushedOf(await ctx.use(attempt(pushOnce(job))));
    if (again.kind !== 'ok') return again;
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

function settledOf(job: WriteJob, wt: string, first: Pushed): Op<Pushed> {
  if (first.kind === 'landed') return op('push-landed')(async () => Promise.resolve(first));
  return first.kind === 'ok' ? confirmed(job, wt) : afterFailure(job, wt, first.error);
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
    const settled = await ctx.use(settledOf(job, wt, first));
    return settled.kind === 'failed'
      ? ctx.fail(settled.error)
      : { head: await ctx.use(headOf(job, wt)) };
  });
}

function headOf(job: WriteJob, wt: string): Op<string> {
  return op('push-head')(async (ctx) => {
    const plan = job.i.push;
    if (plan?.kind === 'gated') return plan.sha;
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
