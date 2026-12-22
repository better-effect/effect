import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { gitFailure } from './git-call.ts';
import type { GitOut, GitRaw } from './git-call.ts';
import { refspecOf } from './git-network.ts';
import type { Remote } from './git-network.ts';
import { firstColumn } from './git-parse.ts';

export const GIT_FETCH_LIMIT_MS = 120_000;
export const FETCH_RETRIES = 2;
export const FETCH_RETRY_WAIT_MS = 200;
export const LOCK_TEXT = 'cannot lock ref';

export interface FetchInput {
  readonly mainClone: string;
  readonly raw: GitRaw;
  readonly out: GitOut;
  readonly guard: (cwd: string) => Op<void, GitError>;
  readonly remote: () => Op<Remote, GitError>;
  readonly fetchMs?: number;
}

export function fetchMethods(input: FetchInput): Pick<GitPort, 'fetch' | 'remoteHead'> {
  const { mainClone, raw, out } = input;
  const fetchMs = input.fetchMs ?? GIT_FETCH_LIMIT_MS;
  const fetch: GitPort['fetch'] = (refspec) =>
    op<{ errors: GitError }>('git-fetch')(async (ctx) => {
      await ctx.use(input.guard(mainClone));
      const target = await ctx.use(input.remote());
      const args = ['fetch', '--prune', '--no-recurse-submodules', target.url, refspecOf(refspec)];
      for (let attempt = 0; ; attempt += 1) {
        const call = { args, cwd: mainClone, timeout: fetchMs, network: target.words };
        const output = await ctx.use(raw(call));
        if (output.code === 0) return;
        const locked = output.stderr.includes(LOCK_TEXT);
        if (!locked || attempt >= FETCH_RETRIES) {
          return ctx.fail(gitFailure(args, output.stderr, `exit ${String(output.code)}`));
        }
        await ctx.sleep(FETCH_RETRY_WAIT_MS * (attempt + 1));
      }
    });
  const remoteHead: GitPort['remoteHead'] = (branch) =>
    op<{ errors: GitError }>('git-remote-head')(async (ctx) => {
      await ctx.use(input.guard(mainClone));
      const target = await ctx.use(input.remote());
      const args = ['ls-remote', target.url, `refs/heads/${branch}`];
      const output = await ctx.use(
        out({ args, cwd: mainClone, timeout: fetchMs, network: target.words }),
      );
      return firstColumn(output);
    });
  return { fetch, remoteHead };
}
