import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { MAIN_REF } from './worktree-plan.ts';

export type BranchPull =
  | { readonly kind: 'none' | 'unread' | 'not-merged' }
  | { readonly kind: 'merged'; readonly number: number; readonly mergedAt: string };

export interface MergedRule {
  readonly pullOf: (branch: string) => Op<BranchPull>;
}

export interface MergedAsk {
  readonly path: string;
  readonly head: string;
  readonly branch: string;
  readonly attached: boolean;
}

type ContentProof = 'in-main' | 'no-change' | 'none';

const CONTENT = 'its whole change is in origin/main: a merge of its head changes no file of main';
const NO_CHANGE = 'its head changes no file against the main that it holds';

function changesNothing(git: GitPort, path: string, range: string): Op<boolean | undefined> {
  return op('range-changes-nothing')(async (ctx) => {
    const files = await ctx.use(attemptGit(git.diff(path, range, true)));
    return files.ok ? files.value.trim() === '' : undefined;
  });
}

function contentProof(git: GitPort, ask: MergedAsk): Op<ContentProof> {
  const { path, head } = ask;
  return op('merged-content-proof')(async (ctx) => {
    const main = await ctx.use(attemptGit(git.revParse(MAIN_REF)));
    if (!main.ok || main.value === undefined) return 'none';
    const base = await ctx.use(attemptGit(git.mergeBase(path, main.value)));
    if (!base.ok || base.value === undefined) return 'none';
    const merge = await ctx.use(attemptGit(git.mergeCheck(main.value, head)));
    if (!merge.ok || merge.value.kind !== 'clean') return 'none';
    const landed = `${main.value}..${merge.value.tree}`;
    if ((await ctx.use(changesNothing(git, path, landed))) !== true) return 'none';
    const empty = await ctx.use(changesNothing(git, path, `${base.value}..${head}`));
    if (empty === undefined) return 'none';
    return empty ? 'no-change' : 'in-main';
  });
}

function nothingAfter(git: GitPort, ask: MergedAsk, mergedAt: string): Op<boolean> {
  return op('no-commit-after-the-merge')(async (ctx) => {
    const range = { include: ask.head, exclude: [MAIN_REF], noMerges: false, since: mergedAt };
    const later = await ctx.use(attemptGit(git.listCommits(ask.path, range)));
    return later.ok && later.value.length === 0;
  });
}

export function mergedProof(
  git: GitPort,
  rule: MergedRule,
  ask: MergedAsk,
): Op<string | undefined> {
  return op('merged-proof')(async (ctx) => {
    const content = await ctx.use(contentProof(git, ask));
    if (content === 'none' || (content === 'no-change' && !ask.attached)) return undefined;
    const pull = await ctx.use(rule.pullOf(ask.branch));
    if (pull.kind === 'merged') {
      if (!(await ctx.use(nothingAfter(git, ask, pull.mergedAt)))) return undefined;
      const why = content === 'in-main' ? CONTENT : NO_CHANGE;
      return `${why}, and pull request #${String(pull.number)} is merged`;
    }
    return pull.kind === 'none' && content === 'in-main'
      ? `${CONTENT}, and its branch has no pull request`
      : undefined;
  });
}
