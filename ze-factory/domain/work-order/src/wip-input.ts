import { timeout } from '@better-effect/core';
import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { messageOf, wipBranchOf } from '@better-effect/zf-model';
import type { GitError } from '@better-effect/zf-model';
import type { GitPort, Log } from '@better-effect/zf-ports';

export const WIP_FILE = 'wip-branch.md';
export const WIP_WHAT =
  'The branch that holds the work and the data of the earlier runs of this item: its head, its commits and the files of the runs. It is fetched. Read it before you start again.';
export const WIP_FETCH_MS = 60_000;
const LIST_LIMIT = 50;

export interface WipInputContext {
  readonly git: Pick<GitPort, 'remoteHead' | 'fetch' | 'log' | 'changedFiles'>;
  readonly mainClone: string;
  readonly log?: Log;
}

interface WipFacts {
  readonly branch: string;
  readonly sha: string;
  readonly commits: readonly string[];
  readonly files: readonly string[];
}

function listOf(lines: readonly string[]): readonly string[] {
  const shown = lines.slice(0, LIST_LIMIT).map((line) => `- ${line}`);
  const more = lines.length - shown.length;
  if (shown.length === 0) return ['- none'];
  return more === 0 ? shown : [...shown, `- and ${String(more)} more`];
}

export function wipText(facts: WipFacts): string {
  const ref = `origin/${facts.branch}`;
  return [
    '# The work of the earlier runs',
    '',
    `The branch \`${ref}\` is at \`${facts.sha}\`. The runner pushed it. No gate checked it.`,
    `Use it as a source: \`git show ${ref}:<path>\`, \`git diff origin/main ${ref}\`, \`git cherry-pick <sha>\`.`,
    'Do not merge the branch, do not push to it, and do not take the folder `.wip/` into a commit.',
    '',
    `Commits that are not on \`origin/main\` (\`git log origin/main..${ref}\`):`,
    '',
    ...listOf(facts.commits),
    '',
    'Files of the runs (trace, result, gate output, plan draft). Older ones are in the history:',
    `\`git log --name-only ${ref} -- .wip\`.`,
    '',
    ...listOf(facts.files),
    '',
  ].join('\n');
}

function factsOf(context: WipInputContext, issue: number): Op<WipFacts | undefined, GitError> {
  return op<{ errors: GitError }>('wip-input-facts')(async (ctx) => {
    const { git, mainClone } = context;
    const branch = wipBranchOf(issue);
    const sha = await ctx.use(git.remoteHead(branch));
    if (sha === undefined) return undefined;
    await ctx.use(git.fetch(branch));
    const commits = await ctx.use(git.log(mainClone, `origin/main..${sha}`));
    const files = await ctx.use(git.changedFiles('origin/main', sha, ['.wip']));
    return { branch, sha, commits, files };
  });
}

export function wipInputText(context: WipInputContext, issue: number): Op<string | undefined> {
  return op('wip-input')(async (ctx) => {
    const read = await ctx.use(settle(timeout(factsOf(context, issue), WIP_FETCH_MS)));
    if (read.kind === 'ok') return read.value === undefined ? undefined : wipText(read.value);
    if (read.kind === 'aborted') return panic(causeOf(read));
    context.log?.event({ event: 'wip-fetch-failed', detail: { issue, why: messageOf(read) } });
    return undefined;
  });
}
