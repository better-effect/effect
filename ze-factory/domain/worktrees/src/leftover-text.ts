export const RESUMED_FILE = 'resumed-worktree.md';
export const RESUMED_WHAT =
  'The worktree holds work of an earlier run that did not finish: its head, its commits and its changed files. Continue from it.';
export const LIST_LIMIT = 30;

export interface ResumeFacts {
  readonly path: string;
  readonly mark: string;
  readonly branch: string | undefined;
  readonly target: string;
  readonly head: string;
  readonly dirty: readonly string[];
  readonly ignored: readonly string[];
  readonly log: readonly string[];
  readonly own: number;
  readonly remote: boolean;
  readonly behind: number;
}

function listOf(lines: readonly string[]): readonly string[] {
  if (lines.length === 0) return ['', 'none', ''];
  const shown = lines.slice(0, LIST_LIMIT);
  const more = lines.length - shown.length;
  return [
    '',
    '```',
    ...shown,
    ...(more > 0 ? [`... and ${String(more)} more lines`] : []),
    '```',
    '',
  ];
}

function remoteLines(facts: ResumeFacts): readonly string[] {
  const remote = `origin/${facts.target}`;
  if (!facts.remote) {
    return [
      `- The remote branch \`${remote}\` does not exist. No commit of this worktree is pushed.`,
    ];
  }
  const lines = [
    `- Commits of this worktree that the remote branch \`${remote}\` does not hold: ${String(facts.own)}.`,
  ];
  if (facts.behind > 0 && facts.own > 0) {
    lines.push(
      `- The remote branch \`${remote}\` holds ${String(facts.behind)} commits that this worktree does not hold, so the two have diverged. The agent-director could not merge them, and you may not. Do not work on this head: the push is refused. End with the outcome \`failed\`, the reason \`stopped\` and the cause \`environment: the worktree has diverged from ${remote}\`.`,
    );
  }
  return lines;
}

export function resumeText(facts: ResumeFacts): string {
  const where = facts.branch === undefined ? 'detached' : `\`${facts.branch}\``;
  return [
    '# The worktree holds work of an earlier run',
    '',
    `The worktree \`${facts.path}\` holds work of the earlier run \`${facts.mark}\`. That run did not finish. Continue from this work. Do not start again. Do not reset, clean or delete it.`,
    '',
    `- Head: \`${facts.head}\``,
    `- Branch: ${where}`,
    ...remoteLines(facts),
    `- Commits that are not on \`origin/main\` (\`git log origin/main..HEAD --oneline\`): ${String(facts.log.length)}.`,
    ...listOf(facts.log),
    `- Changed files (\`git status --short\`): ${String(facts.dirty.length)}.`,
    ...listOf(facts.dirty),
    `- Ignored files that are not build output (\`git status --ignored\`): ${String(facts.ignored.length)}.`,
    ...listOf(facts.ignored),
  ].join('\n');
}

export function resumeNote(name: string, mark: string, facts: ResumeFacts): string {
  return `the worktree ${name} holds work of the earlier run ${mark}: head ${facts.head}, ${String(facts.own)} commits not on the remote, ${String(facts.dirty.length)} changed files, ${String(facts.ignored.length)} ignored files that are not build output; the run continues in it`;
}
