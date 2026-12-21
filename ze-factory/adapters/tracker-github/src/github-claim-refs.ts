import { op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import type { ClaimRefsPort } from '@better-effect/zf-ports';
import { ghTools, recovering } from './gh-tools.ts';
import type { GhContext, GhRun } from './gh-tools.ts';

export interface ClaimRefsContext extends GhContext {
  readonly git: GhRun;
  readonly mainClone: string;
}

const UNPROCESSABLE = 422;

function refOf(ref: string): string {
  return ref.startsWith('refs/') ? ref : `refs/heads/${ref}`;
}

function claimsOf(output: string): readonly string[] {
  return output
    .split('\n')
    .map((line) => line.split('\t')[1]?.trim() ?? '')
    .filter((ref) => ref !== '');
}

export function githubClaimRefs(context: ClaimRefsContext): ClaimRefsPort {
  const { api, call } = ghTools(context);
  return {
    claimRefs: () =>
      op<{ errors: TrackerError }>('claim-refs')(async (ctx) =>
        claimsOf(
          await ctx.use(
            context.git(['-C', context.mainClone, 'ls-remote', 'origin', 'refs/heads/claim/*'], {
              write: false,
            }),
          ),
        ),
      ),
    createRef: (ref, sha) =>
      recovering<'created', 'exists'>(
        call(['api', `${api}/git/refs`, '-f', `ref=${refOf(ref)}`, '-f', `sha=${sha}`]),
        'created',
        (error) => (error.status === UNPROCESSABLE ? { value: 'exists' } : undefined),
      ),
    deleteRef: (ref) =>
      recovering<'deleted', 'gone'>(
        call(['api', '-X', 'DELETE', `${api}/git/${refOf(ref)}`]),
        'deleted',
        (error) => (error.status === UNPROCESSABLE ? { value: 'gone' } : undefined),
      ),
  };
}
