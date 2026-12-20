import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model/internal/attempt.ts';
import type { Out } from './effect-kinds.ts';
import type { Receipt } from '@better-effect/zf-state/internal/effect-ledger.ts';
import type { WriteJob } from './effect-types.ts';
import { GitError } from '@better-effect/zf-model/internal/errors.ts';

const NX_FOREIGN_KEY = 'FOREIGN KEY constraint failed';
const NOT_FAST_FORWARD = Object.freeze(['non-fast-forward', 'rejected', 'fetch first']);

function remoteIs(job: WriteJob, wt: string): Op<boolean> {
  return op('push-remote-is')(async (ctx) => {
    const remote = await ctx.use(
      attempt(job.d.git.remoteHead(`issue-${String(job.i.order.issue.number)}`)),
    );
    const head = await ctx.use(attempt(job.d.git.head(wt)));
    return remote.kind === 'ok' && head.kind === 'ok' && remote.value === head.value;
  });
}

function pushOnce(job: WriteJob, wt: string, cache: boolean): Op<string, GitError> {
  const refspec = `HEAD:refs/heads/issue-${String(job.i.order.issue.number)}`;
  const env = cache
    ? { ...job.d.env, NX_CACHE_DIRECTORY: `${job.i.run.runDir}/nx-cache` }
    : job.d.env;
  return job.d.git.push(wt, refspec, env);
}

type Pushed = { readonly kind: 'ok' } | { readonly kind: 'failed'; readonly error: GitError };

function worktreeOf(job: WriteJob): string {
  return job.i.run.worktree?.path ?? job.i.order.worktree?.path ?? '';
}

function firstPush(job: WriteJob, wt: string): Op<Pushed> {
  return op('push-first')(async (ctx) => {
    let tried = await ctx.use(attempt(pushOnce(job, wt, false)));
    if (tried.kind === 'failed' && tried.error.stderr.includes(NX_FOREIGN_KEY)) {
      tried = await ctx.use(attempt(pushOnce(job, wt, true)));
    }
    return tried.kind === 'ok' ? { kind: 'ok' } : { kind: 'failed', error: tried.error };
  });
}

function movedRemote(error: GitError): GitError | undefined {
  return NOT_FAST_FORWARD.some((text) => error.stderr.includes(text))
    ? new GitError({ message: 'remote-moved', args: error.args, stderr: error.stderr })
    : undefined;
}

function afterFailure(job: WriteJob, wt: string, error: GitError): Op<Pushed> {
  return op('push-after-failure')(async (ctx) => {
    if (await ctx.use(remoteIs(job, wt))) return { kind: 'ok' };
    const moved = movedRemote(error);
    if (moved !== undefined) return { kind: 'failed', error: moved };
    const again = await ctx.use(attempt(pushOnce(job, wt, false)));
    return again.kind === 'ok' ? { kind: 'ok' } : { kind: 'failed', error: again.error };
  });
}

function confirmed(job: WriteJob, wt: string): Op<Pushed> {
  return op('push-confirmed')(async (ctx) => {
    if (await ctx.use(remoteIs(job, wt))) return { kind: 'ok' };
    const again = await ctx.use(attempt(pushOnce(job, wt, false)));
    if (again.kind === 'failed') return { kind: 'failed', error: again.error };
    return (await ctx.use(remoteIs(job, wt)))
      ? { kind: 'ok' }
      : {
          kind: 'failed',
          error: new GitError({
            message: 'the remote head is not HEAD after the push',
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
    const first = await ctx.use(firstPush(job, wt));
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
