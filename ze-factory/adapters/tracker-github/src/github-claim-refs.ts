import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { GitError } from '@better-effect/zf-model';
import type { ClaimRefsPort } from '@better-effect/zf-ports';
import { ghTools, recovering } from './gh-tools.ts';
import type { GhContext } from './gh-tools.ts';
import { classOf } from './tracker-decode.ts';

export type RemoteRefs = (pattern: string) => Op<readonly string[], GitError>;

export interface ClaimRefsContext extends GhContext {
  readonly remoteRefs: RemoteRefs;
}

export const CLAIM_PATTERN = 'refs/heads/claim/*';

const UNPROCESSABLE = 422;
const REF_EXISTS: Readonly<RegExp> = Object.freeze(/\bReference already exists\b/iu);
const REF_MISSING: Readonly<RegExp> = Object.freeze(/\bReference does not exist\b/iu);

function refOf(ref: string): string {
  return ref.startsWith('refs/') ? ref : `refs/heads/${ref}`;
}

function refusedAs<B>(
  said: Readonly<RegExp>,
  value: B,
): (error: TrackerError) => { value: B } | undefined {
  return (error) => {
    const status = error.status ?? UNPROCESSABLE;
    return status === UNPROCESSABLE && said.test(error.message) ? { value } : undefined;
  };
}

function lostRead(error: GitError): TrackerError {
  const found = { code: 1, stdout: '', stderr: `${error.message}\n${error.stderr}` };
  return new TrackerError({
    message: error.message,
    class: classOf(found, false),
    status: undefined,
    write: false,
  });
}

export function githubClaimRefs(context: ClaimRefsContext): ClaimRefsPort {
  const { api, call } = ghTools(context);
  return {
    claimRefs: () =>
      op<{ errors: TrackerError }>('claim-refs')(async (ctx) => {
        const read = await ctx.use(asResult(context.remoteRefs(CLAIM_PATTERN)));
        if (read.kind === 'ok') return read.value;
        return read.kind === 'failure' ? ctx.fail(lostRead(read.error)) : panic(causeOf(read));
      }),
    createRef: (ref, sha, createsAfter) =>
      recovering<'created', 'exists'>(
        call(
          ['api', `${api}/git/refs`, '-f', `ref=${refOf(ref)}`, '-f', `sha=${sha}`],
          createsAfter,
        ),
        'created',
        refusedAs(REF_EXISTS, 'exists' as const),
      ),
    deleteRef: (ref, createsAfter) =>
      recovering<'deleted', 'gone'>(
        call(['api', '-X', 'DELETE', `${api}/git/${refOf(ref)}`], createsAfter),
        'deleted',
        refusedAs(REF_MISSING, 'gone' as const),
      ),
  };
}
