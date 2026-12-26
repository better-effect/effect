import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError, GitTimes } from '@better-effect/zf-model';
import { TIMED_OUT } from './git-call.ts';
import type { GitOut } from './git-call.ts';
import type { Remote } from './git-network.ts';

export const GIT_LIST_LIMIT_MS = 20_000;
export const GIT_LIST_TRIES = 3;
export const LIST_TIMEOUT_EVENT = 'ls-remote-timeout';
export const LIST_RETRY_EVENT = 'ls-remote-retry';
const LIST_WORD = 'ls-remote';

export interface ListNote {
  readonly event: typeof LIST_TIMEOUT_EVENT | typeof LIST_RETRY_EVENT;
  readonly ref: string;
  readonly attempt: number;
  readonly tries: number;
  readonly limitMs: number;
}

export interface ListInput {
  readonly mainClone: string;
  readonly out: GitOut;
  readonly times: Pick<GitTimes, 'listSeconds' | 'listTries'> | undefined;
  readonly note: ((note: ListNote) => void) | undefined;
}

export type RemoteList = (remote: Remote, ref: string) => Op<string, GitError>;

function hung(error: GitError): boolean {
  return error.stderr === '' && error.args.includes(LIST_WORD) && error.message.includes(TIMED_OUT);
}

export function remoteListOf(input: ListInput): RemoteList {
  const { times } = input;
  const limitMs = times === undefined ? GIT_LIST_LIMIT_MS : times.listSeconds * 1000;
  const tries = times?.listTries ?? GIT_LIST_TRIES;
  return (remote, ref) =>
    op<{ errors: GitError }>('git-remote-list')(async (ctx) => {
      const args = [LIST_WORD, remote.url, ref];
      const call = { args, cwd: input.mainClone, timeout: limitMs, network: remote.words };
      for (let attempt = 1; ; attempt += 1) {
        const listed = await ctx.use(asResult(input.out(call)));
        if (listed.kind === 'ok') return listed.value;
        if (listed.kind !== 'failure') return panic(causeOf(listed));
        if (!hung(listed.error)) return ctx.fail(listed.error);
        input.note?.({ event: LIST_TIMEOUT_EVENT, ref, attempt, tries, limitMs });
        if (attempt >= tries) return ctx.fail(listed.error);
        input.note?.({ event: LIST_RETRY_EVENT, ref, attempt: attempt + 1, tries, limitMs });
      }
    });
}
