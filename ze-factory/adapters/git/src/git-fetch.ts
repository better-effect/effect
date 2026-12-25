import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { gitFailure } from './git-call.ts';
import { keyedOp, sharedOp } from './git-flight.ts';
import type { GitOut, GitRaw } from './git-call.ts';
import { refspecOf } from './git-network.ts';
import type { Remote } from './git-network.ts';
import { firstColumn, linesOf } from './git-parse.ts';

export const GIT_FETCH_LIMIT_MS = 120_000;
export const FETCH_RETRIES = 2;
export const FETCH_RETRY_WAIT_MS = 200;
export const LOCK_TEXT = 'cannot lock ref';
const LOCK_PATTERN: Readonly<RegExp> = Object.freeze(
  /cannot lock ref|unable to create '[^']*\.lock'|some local refs could not be updated/iu,
);
const REF_PATTERN: Readonly<RegExp> = Object.freeze(/^refs\/[\w./*-]+$/u);

export interface FetchInput {
  readonly mainClone: string;
  readonly raw: GitRaw;
  readonly out: GitOut;
  readonly guard: (cwd: string) => Op<void, GitError>;
  readonly remote: () => Op<Remote, GitError>;
  readonly fetchMs?: number;
}

export function fetchMethods(
  input: FetchInput,
): Pick<GitPort, 'fetch' | 'remoteHead' | 'remoteRefs'> {
  const { mainClone, raw, out } = input;
  const fetchMs = input.fetchMs ?? GIT_FETCH_LIMIT_MS;
  const fetchOnce: GitPort['fetch'] = (refspec) =>
    op<{ errors: GitError }>('git-fetch')(async (ctx) => {
      await ctx.use(input.guard(mainClone));
      const target = await ctx.use(input.remote());
      const args = ['fetch', '--prune', '--no-recurse-submodules', target.url, refspecOf(refspec)];
      for (let attempt = 0; ; attempt += 1) {
        const call = { args, cwd: mainClone, timeout: fetchMs, network: target.words };
        const output = await ctx.use(raw(call));
        if (output.code === 0) return;
        const locked = LOCK_PATTERN.test(output.stderr);
        if (!locked || attempt >= FETCH_RETRIES) {
          return ctx.fail(gitFailure(args, output.stderr, `exit ${String(output.code)}`));
        }
        await ctx.sleep(FETCH_RETRY_WAIT_MS * (attempt + 1));
      }
    });
  const fullFetch = sharedOp('git-fetch-shared', () => fetchOnce(undefined));
  const fetch: GitPort['fetch'] = (refspec) =>
    refspecOf(refspec) === refspecOf(undefined) ? fullFetch() : fetchOnce(refspec);
  const headOnce = (branch: string): Op<string | undefined, GitError> =>
    op<{ errors: GitError }>('git-remote-head')(async (ctx) => {
      await ctx.use(input.guard(mainClone));
      const target = await ctx.use(input.remote());
      const args = ['ls-remote', target.url, `refs/heads/${branch}`];
      const output = await ctx.use(
        out({ args, cwd: mainClone, timeout: fetchMs, network: target.words }),
      );
      return firstColumn(output);
    });
  const remoteHead: GitPort['remoteHead'] = keyedOp('git-remote-head-shared', headOnce);
  const refsOnce = (pattern: string): Op<readonly string[], GitError> =>
    op<{ errors: GitError }>('git-remote-refs')(async (ctx) => {
      if (!REF_PATTERN.test(pattern)) {
        return ctx.fail(
          new GitError({
            message: `remote-refs-pattern-refused: ${pattern}`,
            args: [],
            stderr: '',
          }),
        );
      }
      await ctx.use(input.guard(mainClone));
      const target = await ctx.use(input.remote());
      const args = ['ls-remote', target.url, pattern];
      const output = await ctx.use(
        out({ args, cwd: mainClone, timeout: fetchMs, network: target.words }),
      );
      return linesOf(output).flatMap((line) => {
        const ref = line.split(/\s+/u)[1];
        return ref === undefined || ref === '' ? [] : [ref];
      });
    });
  const remoteRefs: GitPort['remoteRefs'] = keyedOp('git-remote-refs-shared', refsOnce);
  return { fetch, remoteHead, remoteRefs };
}
