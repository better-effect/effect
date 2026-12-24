import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit, startedAtOf } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { setAside } from './leftover-aside.ts';
import type { Candidate } from './leftover-candidate.ts';
import type { Pruned, Resumed } from './worktree-plan.ts';

const NAMES_LIMIT = 10;

export function hasDiverged(work: Pick<Candidate['work'], 'own' | 'behind'>): boolean {
  return work.own > 0 && work.behind > 0;
}

function namesOf(files: readonly string[]): string {
  const more = files.length - NAMES_LIMIT;
  const named = files.slice(0, NAMES_LIMIT).join(', ');
  return more > 0 ? `${named} and ${String(more)} more` : named;
}

function conflictsOf(
  git: GitPort,
  candidate: Candidate,
  remote: string,
): Op<readonly string[] | undefined> {
  return op('leftover-conflicts')(async (ctx) => {
    const check = await ctx.use(attemptGit(git.mergeCheck(candidate.work.head, remote)));
    return check.ok && check.value.kind === 'conflict' ? check.value.files : undefined;
  });
}

function asideWhyOf(
  git: GitPort,
  candidate: Candidate,
  input: { readonly remote: string; readonly holdHead: boolean },
): Op<string | undefined> {
  const { own, behind } = candidate.work;
  const diverged = `it diverged from ${input.remote} (${String(own)} commits of its own, ${String(behind)} commits behind)`;
  return op('leftover-aside-why')(async (ctx) => {
    if (!hasDiverged(candidate.work)) return undefined;
    if (input.holdHead) return `${diverged} and this run must stay at the pushed head`;
    const files = await ctx.use(conflictsOf(git, candidate, input.remote));
    return files === undefined
      ? undefined
      : `${diverged} and the merge conflicts in ${namesOf(files)}`;
  });
}

export function chosenLeftover(
  git: GitPort,
  input: {
    readonly holding: readonly Candidate[];
    readonly branch: string;
    readonly kept: Pruned[];
    readonly holdHead?: boolean;
  },
): Op<Candidate | undefined> {
  const at = { remote: `origin/${input.branch}`, holdHead: input.holdHead === true };
  const newestFirst = input.holding.toSorted(
    (a, b) => (startedAtOf(b.mark) ?? 0) - (startedAtOf(a.mark) ?? 0),
  );
  return op('leftover-chosen')(async (ctx) => {
    for (const candidate of newestFirst) {
      const why = await ctx.use(asideWhyOf(git, candidate, at));
      if (why === undefined) return candidate;
      await ctx.use(setAside(git, candidate.entry.path, why));
      input.kept.push({ path: candidate.entry.path, name: candidate.name, why });
    }
    return undefined;
  });
}

export function divergedRemoteOf(resume: Resumed | undefined): string | undefined {
  if (resume === undefined || !resume.facts.remote || !hasDiverged(resume.facts)) return undefined;
  return `origin/${resume.facts.target}`;
}
