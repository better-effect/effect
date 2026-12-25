import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { workIgnored } from './ignored.ts';
import { headIsOnlyMainMerge } from './main-merge.ts';
import { mergedProof } from './merged-proof.ts';
import type { MergedRule } from './merged-proof.ts';
import { MAIN_REF } from './worktree-plan.ts';

export type WorkRead =
  | { readonly kind: 'unknown'; readonly detail: string }
  | {
      readonly kind: 'read';
      readonly head: string;
      readonly dirty: readonly string[];
      readonly ignored: readonly string[];
      readonly own: number;
      readonly behind: number;
      readonly log: readonly string[];
      readonly merged?: string;
    };

export function holdsWork(work: Extract<WorkRead, { kind: 'read' }>): boolean {
  return work.dirty.length > 0 || work.ignored.length > 0 || work.own > 0;
}

function unknown(detail: string): WorkRead {
  return { kind: 'unknown', detail };
}

type Counted =
  | { readonly ok: true; readonly ahead: number; readonly own: number; readonly behind: number }
  | { readonly ok: false; readonly detail: string };

function countsOf(
  git: GitPort,
  input: { readonly path: string; readonly branch: string; readonly remote: boolean },
): Op<Counted> {
  const { path, branch, remote } = input;
  return op('count-work')(async (ctx) => {
    const ahead = await ctx.use(attemptGit(git.countCommits(path, `${MAIN_REF}..HEAD`)));
    if (!ahead.ok) return ahead;
    if (!remote) return { ok: true, ahead: ahead.value, own: ahead.value, behind: 0 };
    const unpushed = await ctx.use(attemptGit(git.countCommits(path, `origin/${branch}..HEAD`)));
    const behind = await ctx.use(attemptGit(git.countCommits(path, `HEAD..origin/${branch}`)));
    if (!unpushed.ok) return unpushed;
    if (!behind.ok) return behind;
    const own = ahead.value > 0 ? unpushed.value : 0;
    return { ok: true, ahead: ahead.value, own, behind: behind.value };
  });
}

export interface WorkAsk {
  readonly path: string;
  readonly branch: string;
  readonly remote: boolean;
  readonly quick?: 'commits' | 'work';
  readonly merged?: MergedRule;
  readonly pullBranch?: string;
}

type Read = Extract<WorkRead, { kind: 'read' }>;
interface Headed {
  readonly head: string;
  readonly counts: Extract<Counted, { ok: true }>;
}

function readOf(seen: Headed, rest: Pick<Read, 'dirty' | 'ignored' | 'log'>): WorkRead {
  return {
    kind: 'read',
    head: seen.head,
    own: seen.counts.own,
    behind: seen.counts.behind,
    ...rest,
  };
}

type Own = Pick<Read, 'own' | 'merged'>;

function ownOf(
  git: GitPort,
  input: WorkAsk,
  read: Pick<Read, 'head' | 'own' | 'dirty' | 'ignored'>,
): Op<Own> {
  return op('own-commits-with-work')(async (ctx) => {
    const { own, head } = read;
    if (own === 0 || read.dirty.length > 0 || read.ignored.length > 0) return { own };
    if (await ctx.use(headIsOnlyMainMerge(git, input))) return { own: 0 };
    if (input.merged === undefined) return { own };
    const branch = input.pullBranch ?? input.branch;
    const merged = await ctx.use(
      mergedProof(git, input.merged, {
        path: input.path,
        head,
        branch,
        attached: input.pullBranch !== undefined,
      }),
    );
    return merged === undefined ? { own } : { own: 0, merged };
  });
}

function quickFiles(git: GitPort, input: WorkAsk, seen: Headed, own: Own): Op<WorkRead> {
  const { path } = input;
  return op('inspect-work-files')(async (ctx) => {
    const dirty = await ctx.use(attemptGit(git.status(path)));
    if (!dirty.ok) return unknown(dirty.detail);
    if (dirty.value.length > 0 && input.quick === 'work') {
      return readOf(seen, { dirty: dirty.value, ignored: [], log: [] });
    }
    const ignored = await ctx.use(attemptGit(git.ignored(path)));
    if (!ignored.ok) return unknown(ignored.detail);
    const log = await ctx.use(attemptGit(git.log(path, `${MAIN_REF}..HEAD`)));
    if (!log.ok) return unknown(log.detail);
    const rest = { dirty: dirty.value, ignored: workIgnored(ignored.value), log: log.value };
    const holds = rest.dirty.length > 0 || rest.ignored.length > 0;
    return holds ? readOf(seen, rest) : { ...readOf(seen, rest), ...own };
  });
}

function inspectQuick(git: GitPort, input: WorkAsk): Op<WorkRead> {
  const { path } = input;
  return op('inspect-work-quick')(async (ctx) => {
    const head = await ctx.use(attemptGit(git.head(path)));
    if (!head.ok) return unknown(head.detail);
    const counts = await ctx.use(countsOf(git, input));
    if (!counts.ok) return unknown(counts.detail);
    const seen = { head: head.value, counts };
    const own = await ctx.use(
      ownOf(git, input, { head: head.value, own: counts.own, dirty: [], ignored: [] }),
    );
    if (own.own > 0) return readOf(seen, { dirty: [], ignored: [], log: [] });
    return ctx.use(quickFiles(git, input, seen, own));
  });
}

export function inspectWork(git: GitPort, input: WorkAsk): Op<WorkRead> {
  if (input.quick !== undefined) return inspectQuick(git, input);
  const { path } = input;
  return op('inspect-work')(async (ctx) => {
    const head = await ctx.use(attemptGit(git.head(path)));
    const dirty = await ctx.use(attemptGit(git.status(path)));
    const ignored = await ctx.use(attemptGit(git.ignored(path)));
    const counts = await ctx.use(countsOf(git, input));
    const log = await ctx.use(attemptGit(git.log(path, `${MAIN_REF}..HEAD`)));
    if (!head.ok) return unknown(head.detail);
    if (!dirty.ok) return unknown(dirty.detail);
    if (!ignored.ok) return unknown(ignored.detail);
    if (!counts.ok) return unknown(counts.detail);
    if (!log.ok) return unknown(log.detail);
    const rest = { dirty: dirty.value, ignored: workIgnored(ignored.value), log: log.value };
    const own = await ctx.use(ownOf(git, input, { head: head.value, own: counts.own, ...rest }));
    return { ...readOf({ head: head.value, counts }, rest), ...own };
  });
}
