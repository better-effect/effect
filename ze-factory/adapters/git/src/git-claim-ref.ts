import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  GitError,
  PROOF_BRANCH_WORDS,
  REQUEST_BRANCH_WORDS,
  WIP_BRANCH_WORDS,
} from '@better-effect/zf-model';
import { CLAIM_REF_UNCLEAR } from '@better-effect/zf-ports';
import type { ExecOutput, GitPort, RemoteRefMake } from '@better-effect/zf-ports';
import { GIT_FETCH_LIMIT_MS } from './git-fetch.ts';
import type { FetchInput } from './git-fetch.ts';
import { keyedOp } from './git-flight.ts';
import type { Remote } from './git-network.ts';
import { linesOf } from './git-parse.ts';

export const CLAIM_REF_INVALID = 'claim-ref-input-invalid';
export const CLAIM_REF_UNSENT = 'claim-ref-unsent';
export const CLAIM_REF_REFUSED = 'claim-ref-refused';
const DETAIL_LIMIT = 4096;
const SHA_FORM: Readonly<RegExp> = Object.freeze(/^[0-9a-f]{40}$/u);
const RUNNER_REF: Readonly<RegExp> = Object.freeze(
  new RegExp(
    `^refs/heads/(?:claim/[a-z0-9]+(?:-[a-z0-9]+)*|zf-gates/(?:red|green)/issue-[0-9]+|${REQUEST_BRANCH_WORDS}|${PROOF_BRANCH_WORDS}|${WIP_BRANCH_WORDS})$`,
    'u',
  ),
);
const NOT_CONNECTED: Readonly<RegExp> = Object.freeze(
  /Could not read from remote repository|hung up upon initial contact|does not appear to be a git repository|unable to access|could not read Username|Authentication failed|Permission denied/u,
);

const SECOND_REMOTE = 'zf-untracked';

function untrackedWords(url: string): readonly string[] {
  return ['-c', `remote.${SECOND_REMOTE}.url=${url}`];
}

type Pushed = 'made' | 'same' | 'dropped' | 'stale' | 'refused' | 'unsent' | 'unclear';

function failure(message: string, detail: string): GitError {
  return new GitError({ message, args: ['push'], stderr: detail.slice(0, DETAIL_LIMIT) });
}

const DONE_FLAGS: Readonly<Record<string, Pushed>> = Object.freeze({
  '*': 'made',
  '=': 'same',
  '-': 'dropped',
});
const HELD: Readonly<RegExp> = Object.freeze(/stale info|already exists/u);

function refusalOf(said: string): Pushed {
  if (said.includes('[remote failure]')) return 'unclear';
  return HELD.test(said) ? 'stale' : 'refused';
}

export function pushedOf(output: ExecOutput, ref: string): Pushed {
  const found = output.stdout
    .split('\n')
    .map((line) => line.split('\t'))
    .find((parts) => parts[1]?.endsWith(`:${ref}`) === true);
  if (found === undefined) return NOT_CONNECTED.test(output.stderr) ? 'unsent' : 'unclear';
  if (found[0] === '!') return refusalOf(found[2] ?? '');
  return output.code === 0 ? (DONE_FLAGS[found[0] ?? ''] ?? 'unclear') : 'unclear';
}

export function claimRefMethods(
  input: FetchInput,
): Pick<GitPort, 'createRemoteRef' | 'deleteRemoteRef'> {
  const { mainClone, raw, out } = input;
  const target = (ref: string, sha: string | undefined): Op<Remote, GitError> =>
    op<{ errors: GitError }>('git-claim-ref-target')(async (ctx) => {
      if (!RUNNER_REF.test(ref)) {
        return ctx.fail(
          failure(
            CLAIM_REF_INVALID,
            'the ref is no claim ref, no gate branch, no test branch, no proof branch and no wip branch',
          ),
        );
      }
      if (sha !== undefined && !SHA_FORM.test(sha)) {
        return ctx.fail(failure(CLAIM_REF_INVALID, 'sha is not 40 lowercase hex'));
      }
      await ctx.use(input.guard(mainClone));
      return ctx.use(input.remote());
    });
  const shaAt = (remote: Remote, ref: string): Op<string | undefined, GitError> =>
    op<{ errors: GitError }>('git-claim-ref-read')(async (ctx) => {
      const args = ['ls-remote', remote.url, ref];
      const listed = await ctx.use(out({ args, cwd: mainClone, network: remote.words }));
      return linesOf(listed)
        .map((line) => line.split(/\s+/u))
        .find(([, name]) => name === ref)?.[0];
    });
  const has = (sha: string): Op<boolean, GitError> =>
    op<{ errors: GitError }>('git-claim-ref-has')(async (ctx) => {
      const args = ['cat-file', '-e', `${sha}^{commit}`];
      return (await ctx.use(raw({ args, cwd: mainClone }))).code === 0;
    });
  const brought = keyedOp('git-claim-ref-commit', (sha) =>
    op<{ errors: GitError }>('git-claim-ref-fetch')(async (ctx) => {
      if (await ctx.use(has(sha))) return;
      const remote = await ctx.use(input.remote());
      const args = [
        'fetch',
        '--no-tags',
        '--no-recurse-submodules',
        '--no-write-fetch-head',
        remote.url,
        sha,
      ];
      const got = await ctx.use(
        raw({
          args,
          cwd: mainClone,
          timeout: input.fetchMs ?? GIT_FETCH_LIMIT_MS,
          network: remote.words,
        }),
      );
      if (got.code !== 0) return ctx.fail(failure(CLAIM_REF_UNSENT, got.stderr));
    }),
  );
  const push = (
    remote: Remote,
    change: { readonly ref: string; readonly expected: string; readonly source: string },
  ): Op<{ readonly pushed: Pushed; readonly detail: string }, GitError> =>
    op<{ errors: GitError }>('git-claim-ref-push')(async (ctx) => {
      const { ref, expected, source } = change;
      const args = [
        ...untrackedWords(remote.url),
        'push',
        '--porcelain',
        '--no-recurse-submodules',
        '--no-follow-tags',
        `--force-with-lease=${ref}:${expected}`,
        remote.url,
        `${source}:${ref}`,
      ];
      const sent = await ctx.use(asResult(raw({ args, cwd: mainClone, network: remote.words })));
      if (sent.kind === 'failure') return { pushed: 'unclear', detail: sent.error.message };
      if (sent.kind !== 'ok') return panic(causeOf(sent));
      const detail = `${sent.value.stdout}\n${sent.value.stderr}`;
      return { pushed: pushedOf(sent.value, ref), detail };
    });
  const lost = (pushed: Pushed, detail: string): GitError => {
    if (pushed === 'unsent') return failure(CLAIM_REF_UNSENT, detail);
    return failure(pushed === 'refused' ? CLAIM_REF_REFUSED : CLAIM_REF_UNCLEAR, detail);
  };
  const confirmed = (remote: Remote, make: RemoteRefMake): Op<'created' | 'exists', GitError> =>
    op<{ errors: GitError }>('git-claim-ref-confirm')(async (ctx) => {
      const read = await ctx.use(asResult(shaAt(remote, make.ref)));
      if (read.kind === 'failure') return ctx.fail(lost('unclear', read.error.message));
      if (read.kind !== 'ok') return panic(causeOf(read));
      return read.value === undefined || read.value === make.sha ? 'created' : 'exists';
    });
  return {
    createRemoteRef: ({ ref, sha }) =>
      op<{ errors: GitError }>('git-create-remote-ref')(async (ctx) => {
        const remote = await ctx.use(target(ref, sha));
        if (!(await ctx.use(has(sha)))) await ctx.use(brought(sha));
        const { pushed, detail } = await ctx.use(push(remote, { ref, expected: '', source: sha }));
        if (pushed === 'made') return ctx.use(confirmed(remote, { ref, sha }));
        if (pushed === 'same' || pushed === 'stale') return 'exists';
        if (pushed === 'refused' && (await ctx.use(shaAt(remote, ref))) !== undefined) {
          return 'exists';
        }
        return ctx.fail(lost(pushed, detail));
      }),
    deleteRemoteRef: ({ ref, sha }) =>
      op<{ errors: GitError }>('git-delete-remote-ref')(async (ctx) => {
        const remote = await ctx.use(target(ref, sha));
        const expected = sha ?? (await ctx.use(shaAt(remote, ref)));
        if (expected === undefined) return 'gone';
        const { pushed, detail } = await ctx.use(push(remote, { ref, expected, source: '' }));
        if (pushed === 'dropped') return 'deleted';
        if (pushed !== 'stale' && pushed !== 'refused') return ctx.fail(lost(pushed, detail));
        const now = await ctx.use(shaAt(remote, ref));
        if (now === undefined) return 'gone';
        return now === expected ? ctx.fail(lost('refused', detail)) : 'moved';
      }),
  };
}
