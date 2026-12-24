import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { ExecOutput, GitPort } from '@better-effect/zf-ports';
import { TIMED_OUT, gitFailure } from './git-call.ts';
import { freshOp, keyedFreshOp } from './git-flight.ts';
import type { GitOut, GitRaw } from './git-call.ts';
import { refspecOf } from './git-network.ts';
import type { Remote } from './git-network.ts';
import { firstColumn, linesOf } from './git-parse.ts';

export const GIT_FETCH_LIMIT_MS = 120_000;
export const GIT_FETCH_TRY_MS = 30_000;
export const GIT_FETCH_FRESH_MS = 45_000;
export const FETCH_RETRIES = 2;
export const FETCH_RETRY_WAIT_MS = 200;
export const LOCK_TEXT = 'cannot lock ref';
const LOCK_PATTERN: Readonly<RegExp> = Object.freeze(
  /cannot lock ref|unable to create '[^']*\.lock'|some local refs could not be updated/iu,
);
const REF_PATTERN: Readonly<RegExp> = Object.freeze(/^refs\/[\w./*-]+$/u);
const BRANCH_SPEC: Readonly<RegExp> = Object.freeze(
  /^\+refs\/heads\/([^:*]+):refs\/remotes\/origin\/\1$/u,
);
const TRACKING = 'refs/remotes/origin/';
const SIGHT_ARGS: readonly string[] = Object.freeze([
  'for-each-ref',
  '--format=%(objectname) %(refname)',
  'refs/remotes/origin',
]);

export interface FetchInput {
  readonly mainClone: string;
  readonly raw: GitRaw;
  readonly out: GitOut;
  readonly guard: (cwd: string) => Op<void, GitError>;
  readonly remote: () => Op<Remote, GitError>;
  readonly fetchMs?: number;
  readonly freshMs?: number | undefined;
  readonly now?: (() => number) | undefined;
}

interface Sight {
  readonly at: number;
  readonly heads: Map<string, string> | undefined;
  readonly dropped: Set<string>;
}

interface Tried {
  readonly output: ExecOutput;
  readonly at: number;
}

export function tryLimitsOf(totalMs: number): readonly number[] {
  const first = Math.min(GIT_FETCH_TRY_MS, totalMs);
  const second = Math.min(GIT_FETCH_TRY_MS, totalMs - first);
  const rest = totalMs - first - second;
  return [first, second, rest].filter((ms, at) => at === 0 || ms > 0);
}

export function headsOf(listing: string): Map<string, string> {
  const heads = new Map<string, string>();
  for (const line of linesOf(listing)) {
    const [sha = '', ref = ''] = line.split(/\s+/u);
    const name = ref.startsWith(TRACKING) ? ref.slice(TRACKING.length) : '';
    if (sha !== '' && name !== '' && name !== 'HEAD') heads.set(name, sha);
  }
  return heads;
}

export function staleAfter<I, A>(
  call: (input: I) => Op<A, GitError>,
  stale: () => void,
): (input: I) => Op<A, GitError> {
  return (input) =>
    op<{ errors: GitError }>('git-stale-after')(async (ctx) => {
      const done = await ctx.use(asResult(call(input)));
      stale();
      if (done.kind === 'ok') return done.value;
      if (done.kind !== 'failure') return panic(causeOf(done));
      return ctx.fail(done.error);
    });
}

export function fetchMethods(
  input: FetchInput,
): Pick<GitPort, 'fetch' | 'remoteHead' | 'remoteRefs'> & { readonly stale: () => void } {
  const { mainClone, raw, out } = input;
  const limits = tryLimitsOf(input.fetchMs ?? GIT_FETCH_LIMIT_MS);
  const freshMs = input.freshMs ?? GIT_FETCH_FRESH_MS;
  const now = input.now ?? Date.now;
  const network = (args: readonly string[], target: Remote): Op<Tried, GitError> =>
    op<{ errors: GitError }>('git-network-call')(async (ctx) => {
      for (let turn = 0; ; turn += 1) {
        const at = now();
        const timeout = limits[turn] ?? GIT_FETCH_TRY_MS;
        const call = { args, cwd: mainClone, timeout, network: target.words };
        const tried = await ctx.use(asResult(raw(call)));
        if (tried.kind === 'ok') return { output: tried.value, at };
        if (tried.kind !== 'failure') return panic(causeOf(tried));
        const last = turn >= limits.length - 1;
        if (last || !tried.error.message.includes(TIMED_OUT)) return ctx.fail(tried.error);
      }
    });
  const listed = (args: readonly string[], target: Remote): Op<string, GitError> =>
    op<{ errors: GitError }>('git-network-listed')(async (ctx) => {
      const { output } = await ctx.use(network(args, target));
      return output.code === 0
        ? output.stdout
        : ctx.fail(gitFailure(args, output.stderr, `exit ${String(output.code)}`));
    });
  const fetchOnce = (refspec: string | undefined): Op<number, GitError> =>
    op<{ errors: GitError }>('git-fetch')(async (ctx) => {
      await ctx.use(input.guard(mainClone));
      const target = await ctx.use(input.remote());
      const args = ['fetch', '--prune', '--no-recurse-submodules', target.url, refspecOf(refspec)];
      for (let attempt = 0; ; attempt += 1) {
        const { output, at } = await ctx.use(network(args, target));
        if (output.code === 0) return at;
        const locked = LOCK_PATTERN.test(output.stderr);
        if (!locked || attempt >= FETCH_RETRIES) {
          return ctx.fail(gitFailure(args, output.stderr, `exit ${String(output.code)}`));
        }
        await ctx.sleep(FETCH_RETRY_WAIT_MS * (attempt + 1));
      }
    });
  const fullOnce = (): Op<Sight, GitError> =>
    op<{ errors: GitError }>('git-fetch-full')(async (ctx) => {
      const at = await ctx.use(fetchOnce(undefined));
      const dropped = new Set<string>();
      if (freshMs <= 0) return { at, heads: undefined, dropped };
      const seen = await ctx.use(asResult(out({ args: SIGHT_ARGS, cwd: mainClone })));
      if (seen.kind !== 'ok' && seen.kind !== 'failure') return panic(causeOf(seen));
      return { at, heads: seen.kind === 'ok' ? headsOf(seen.value) : undefined, dropped };
    });
  const full = freshOp('git-fetch-shared', fullOnce, { freshMs, now, at: (sight) => sight.at });
  const noteBranch = (branch: string, fetched: boolean): Op<void, GitError> =>
    op<{ errors: GitError }>('git-fetch-note')(async (ctx) => {
      const sight = full.peek();
      if (sight?.heads === undefined) return;
      const args = ['rev-parse', '--verify', '--quiet', `${TRACKING}${branch}^{commit}`];
      const read = fetched ? await ctx.use(asResult(raw({ args, cwd: mainClone }))) : undefined;
      const sha = read?.kind === 'ok' && read.value.code === 0 ? read.value.stdout.trim() : '';
      if (sha === '') {
        sight.dropped.add(branch);
        return;
      }
      sight.heads.set(branch, sha);
      sight.dropped.delete(branch);
    });
  const specOnce = (spec: string): Op<void, GitError> =>
    op<{ errors: GitError }>('git-fetch-spec')(async (ctx) => {
      const branch = BRANCH_SPEC.exec(spec)?.[1];
      const done = await ctx.use(asResult(fetchOnce(spec)));
      if (branch === undefined && spec.includes(TRACKING)) full.stale();
      if (branch !== undefined) await ctx.use(noteBranch(branch, done.kind === 'ok'));
      if (done.kind === 'ok') return;
      if (done.kind !== 'failure') return panic(causeOf(done));
      return ctx.fail(done.error);
    });
  const specFetch = keyedFreshOp('git-fetch-spec-shared', specOnce, { freshMs, now });
  const fullFetch = (): Op<void, GitError> =>
    op<{ errors: GitError }>('git-fetch-fresh')(async (ctx) => {
      await ctx.use(full.join());
    });
  const fetch: GitPort['fetch'] = (refspec) =>
    refspec === undefined ? fullFetch() : specFetch.join(refspecOf(refspec));
  const headOnce = (branch: string): Op<string | undefined, GitError> =>
    op<{ errors: GitError }>('git-remote-head')(async (ctx) => {
      await ctx.use(input.guard(mainClone));
      const target = await ctx.use(input.remote());
      const args = ['ls-remote', target.url, `refs/heads/${branch}`];
      return firstColumn(await ctx.use(listed(args, target)));
    });
  const headShared = keyedFreshOp('git-remote-head-shared', headOnce, { freshMs, now });
  const headNow = (branch: string): Op<string | undefined, GitError> =>
    op<{ errors: GitError }>('git-remote-head-now')(async (ctx) => {
      const sha = await ctx.use(headOnce(branch));
      const sight = full.peek();
      if (sight?.heads === undefined) return sha;
      sight.dropped.delete(branch);
      if (sha === undefined) sight.heads.delete(branch);
      else sight.heads.set(branch, sha);
      return sha;
    });
  const remoteHead: GitPort['remoteHead'] = (branch, read) =>
    op<{ errors: GitError }>('git-remote-head-fresh')(async (ctx) => {
      if (read === 'fresh') return ctx.use(headNow(branch));
      const sight = full.peek();
      if (sight?.heads !== undefined && !sight.dropped.has(branch)) return sight.heads.get(branch);
      return ctx.use(headShared.join(branch));
    });
  const remoteRefs: GitPort['remoteRefs'] = (pattern) =>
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
      const output = await ctx.use(listed(args, target));
      return linesOf(output).flatMap((line) => {
        const ref = line.split(/\s+/u)[1];
        return ref === undefined || ref === '' ? [] : [ref];
      });
    });
  const stale = (): void => {
    full.stale();
    specFetch.stale();
    headShared.stale();
  };
  return { fetch, remoteHead, remoteRefs, stale };
}
