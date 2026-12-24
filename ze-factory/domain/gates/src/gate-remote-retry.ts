import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GATE_REMOTE_UNREACHABLE, attempt } from '@better-effect/zf-model';
import type { GitError } from '@better-effect/zf-model';
import type { GateName } from './gate-parse.ts';
import type { GateDeps, Step } from './gate-types.ts';

export const REMOTE_WAITS_MS: readonly number[] = Object.freeze([2000, 10_000, 30_000]);

const WHY_LIMIT = 300;
const TRANSIENT: Readonly<RegExp> = Object.freeze(
  /could not resolve host|connection (?:reset|refused|timed out|closed)|timed? ?out|returned error: (?:5\d\d|429)|early eof|rpc failed|remote end hung up|kex_exchange_identification|ssh: connect to host|temporary failure|network is unreachable|bad gateway|service unavailable|gateway time-?out|fetch failed|econnreset|etimedout|enotfound|eai_again|socket hang up|answered (?:5\d\d|429)|http (?:5\d\d|429)|cannot lock ref|unable to create '[^']*\.lock'/iu,
);

export function transientText(text: string): boolean {
  return TRANSIENT.test(text);
}

export function waitsOf(d: Pick<GateDeps, 'remoteWaitsMs'>): readonly number[] {
  return d.remoteWaitsMs ?? REMOTE_WAITS_MS;
}

export function unreachable(gate: GateName, why: string): Step {
  return {
    kind: 'failed',
    cause: `${GATE_REMOTE_UNREACHABLE}: ${gate}: ${why.slice(0, WHY_LIMIT)}`,
  };
}

export type Remote<A> =
  | { readonly kind: 'ok'; readonly value: A }
  | { readonly kind: 'failed'; readonly error: GitError; readonly transient: boolean };

export function retriedRemote<A>(
  d: Pick<GateDeps, 'remoteWaitsMs'>,
  once: () => Op<A, GitError>,
): Op<Remote<A>> {
  return op('gate-remote-retry')(async (ctx) => {
    const waits = waitsOf(d);
    for (let at = 0; ; at += 1) {
      const read = await ctx.use(attempt(once()));
      if (read.kind === 'ok') return { kind: 'ok', value: read.value };
      const transient = transientText(`${read.error.message}\n${read.error.stderr}`);
      const wait = waits[at];
      if (!transient || wait === undefined) {
        return { kind: 'failed', error: read.error, transient };
      }
      await ctx.sleep(wait);
    }
  });
}
