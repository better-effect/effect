import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError } from '@better-effect/zf-model';
import { CLAIM_REF_UNCLEAR } from '@better-effect/zf-ports';
import type { GitPort } from '@better-effect/zf-ports';

export const GIT_REST_MS = 60_000;
const RUNNER_REF: Readonly<RegExp> = Object.freeze(/^refs\/heads\/(?:claim|zf-gates|zf-tests)\//u);
const CLAIM_REF = 'refs/heads/claim/';
const RESTING = 'git rests after a failure';

export type ClaimRefAnswer = 'created' | 'exists' | 'deleted' | 'gone' | 'moved';

export interface ClaimRefNote {
  readonly op: 'create' | 'delete';
  readonly by: 'git' | 'api';
  readonly ref: string;
  readonly answer: string;
  readonly ms: number;
  readonly why?: string;
}

export interface ClaimRefWrites {
  readonly git?: Pick<GitPort, 'createRemoteRef' | 'deleteRemoteRef'>;
  readonly note?: (note: ClaimRefNote) => void;
  readonly createsByAPI?: boolean;
}

export type ByGit<A> =
  | { readonly kind: 'done'; readonly answer: A }
  | { readonly kind: 'unclear' | 'api'; readonly why: string | undefined };

export interface ClaimRefWriter {
  readonly takes: (ref: string, op: ClaimRefNote['op']) => boolean;
  readonly createsByAPI: boolean;
  readonly create: (ref: string, sha: string) => Op<ByGit<'created' | 'exists'>>;
  readonly remove: (ref: string) => Op<ByGit<'deleted' | 'gone' | 'moved'>>;
  readonly made: (ref: string, sha: string) => void;
  readonly ended: (ref: string) => void;
  readonly note: (note: ClaimRefNote) => void;
}

function whyOf(error: GitError): string {
  const line = error.stderr
    .split('\n')
    .map((each) => each.trim())
    .find((each) => /^(?:error|fatal|ssh|remote):/u.test(each));
  return line === undefined ? error.message : `${error.message}: ${line}`.slice(0, 200);
}

export function claimRefWriter(writes: ClaimRefWrites = {}): ClaimRefWriter {
  const { git, createsByAPI = false } = writes;
  const shas = new Map<string, string>();
  const rest = { until: 0 };
  const settled = <A>(name: string, made: Op<A, GitError>): Op<ByGit<A>> =>
    op(name)(async (ctx) => {
      if (ctx.now() < rest.until) return { kind: 'api', why: RESTING };
      const result = await ctx.use(asResult(made));
      if (result.kind === 'ok') return { kind: 'done', answer: result.value };
      if (result.kind !== 'failure') return panic(causeOf(result));
      const why = whyOf(result.error);
      if (result.error.message === CLAIM_REF_UNCLEAR) return { kind: 'unclear', why };
      rest.until = ctx.now() + GIT_REST_MS;
      return { kind: 'api', why };
    });
  const off = op('claim-ref-no-git')(async () =>
    Promise.resolve({ kind: 'api', why: undefined } as const),
  );
  return {
    takes: (ref, kind) => {
      if (git === undefined || !RUNNER_REF.test(ref)) return false;
      return !(createsByAPI && kind === 'create' && ref.startsWith(CLAIM_REF));
    },
    createsByAPI,
    create: (ref, sha) =>
      git === undefined ? off : settled('claim-ref-create', git.createRemoteRef({ ref, sha })),
    remove: (ref) =>
      git === undefined
        ? off
        : settled('claim-ref-delete', git.deleteRemoteRef({ ref, sha: shas.get(ref) })),
    made: (ref, sha) => {
      shas.set(ref, sha);
    },
    ended: (ref) => {
      shas.delete(ref);
    },
    note: (note) => writes.note?.(note),
  };
}
