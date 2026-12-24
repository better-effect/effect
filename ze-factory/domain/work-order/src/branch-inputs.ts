import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { ItemSnapshot } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';

export const PULL_FILE = 'pull.json';
export const PULL_WHAT =
  'The PR of the issue branch: `found` true with its number, state, draft flag, branch and head, or `found` false with the time of the search (`searchedAt`) and the PR that ended (`endedPull`), when there is one. A false answer is the answer of the tracker: search again only after the branch changed.';
export const BRANCH_FILE = 'branch.md';
export const BRANCH_WHAT =
  'The issue branch on the remote: the pushed head, how many commits it is ahead of and behind `origin/main`, its commits and its changed files. When no remote branch exists, the file says that nothing is pushed. It always names the sha of `origin/main`.';
export const BRANCH_LIMIT = 50;
const JSON_INDENT = 2;

export interface BranchFacts {
  readonly branch: string;
  readonly head: string | undefined;
  readonly base: string | undefined;
  readonly ahead: number;
  readonly behind: number;
  readonly commits: readonly string[];
  readonly files: readonly string[];
  readonly error?: string;
}

function timeOf(ms: number): string {
  return new Date(ms).toISOString();
}

export function pullText(snapshot: ItemSnapshot, branch: string): string {
  const { pull } = snapshot;
  const body =
    pull === undefined
      ? {
          found: false,
          branch,
          searchedAt: timeOf(snapshot.readAt),
          note: `none, searched at ${timeOf(snapshot.readAt)}`,
          ...(snapshot.endedPull === undefined ? {} : { endedPull: snapshot.endedPull }),
        }
      : {
          found: true,
          number: pull.number,
          url: pull.url,
          state: pull.state,
          draft: pull.draft,
          branch: pull.branch,
          headSha: pull.headSha,
          headRepository: pull.headRepository,
        };
  return `${JSON.stringify(body, undefined, JSON_INDENT)}\n`;
}

function countText(count: number): string {
  return `${String(count)} ${count === 1 ? 'commit' : 'commits'}`;
}

function listOf(lines: readonly string[]): string {
  return lines.length === 0 ? '- none' : lines.map((line) => `- ${line}`).join('\n');
}

function commitsOf(commits: readonly string[]): string {
  const shown = commits.slice(0, BRANCH_LIMIT);
  const rest = commits.length - shown.length;
  const noun = rest === 1 ? 'commit' : 'commits';
  const more =
    rest > 0
      ? `\n- and ${String(rest)} more ${noun}: read them with \`git log\` in a scratch worktree`
      : '';
  return `${listOf(shown)}${more}`;
}

export function branchText(facts: BranchFacts): string {
  const title = `# Branch ${facts.branch}\n\n`;
  const main = `origin/main: ${facts.base ?? 'unknown'}\n`;
  if (facts.error !== undefined) return `${title}not readable: ${facts.error}\n${main}`;
  if (facts.head === undefined) {
    return `${title}No remote branch \`${facts.branch}\`: nothing is pushed.\n${main}`;
  }
  return [
    title,
    `Pushed head: ${facts.head}\n`,
    main,
    `Ahead of origin/main: ${countText(facts.ahead)}. Behind: ${countText(facts.behind)}.\n\n`,
    `## Commits of the branch, newest first\n\n${commitsOf(facts.commits)}\n\n`,
    `## Changed files against main\n\n${listOf(facts.files)}\n`,
  ].join('');
}

export type RemoteHead =
  | { readonly ok: true; readonly value: string | undefined }
  | { readonly ok: false; readonly detail: string };

export interface BranchRead {
  readonly mainClone: string;
  readonly branch: string;
  readonly remote?: RemoteHead;
}

export function readBranch(
  git: GitPort,
  input: BranchRead,
  files: readonly string[],
): Op<BranchFacts> {
  return op('read-branch')(async (ctx) => {
    const { branch } = input;
    const main = await ctx.use(attemptGit(git.revParse('origin/main', input.mainClone)));
    const base = main.ok ? main.value : undefined;
    const none: BranchFacts = {
      branch,
      head: undefined,
      base,
      ahead: 0,
      behind: 0,
      commits: [],
      files: [],
    };
    const remote = input.remote ?? (await ctx.use(attemptGit(git.remoteHead(branch))));
    if (!remote.ok) return { ...none, error: remote.detail };
    if (remote.value === undefined) return none;
    const ahead = `origin/main..origin/${branch}`;
    const behind = `origin/${branch}..origin/main`;
    const { up, down, log } = await ctx.use(
      all({
        up: attemptGit(git.countCommits(input.mainClone, ahead)),
        down: attemptGit(git.countCommits(input.mainClone, behind)),
        log: attemptGit(git.log(input.mainClone, ahead)),
      }),
    );
    const head = remote.value;
    if (!up.ok) return { ...none, head, error: up.detail };
    if (!down.ok) return { ...none, head, error: down.detail };
    if (!log.ok) return { ...none, head, error: log.detail };
    return {
      branch,
      head,
      base,
      ahead: up.value,
      behind: down.value,
      commits: log.value,
      files,
    };
  });
}
