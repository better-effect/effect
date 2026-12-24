import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, attemptGit } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';

export const MERGE_FILE = 'merge-in-progress.md';
export const MERGE_WHAT =
  'The agent-director started a merge in your worktree and did not conclude it. The file names the files that hold conflict markers. Resolve them first.';
export const MERGE_MARK = 'MERGE_HEAD';
export const UNMERGED_CODES: readonly string[] = Object.freeze([
  'DD',
  'AU',
  'UD',
  'UA',
  'DU',
  'AA',
  'UU',
]);
const UNTRACKED_CODE = '??';
const RENAME_ARROW = ' -> ';
const PATH_AT = 3;
const CONFLICT_MARKER: Readonly<RegExp> = Object.freeze(/^(?:(?:<{7}|>{7})(?: |$)|={7}$)/mu);

export type ConflictRule = 'leave' | 'refuse';

export interface BaseMerge {
  readonly base: string;
  readonly state: 'committed' | 'open';
  readonly conflicts: readonly string[];
  readonly earlier?: true;
}

export interface OpenMerge {
  readonly unmerged: readonly string[];
  readonly theirs: readonly string[];
}

function plainPath(name: string): string {
  const quoted = name.length > 1 && name.startsWith('"') && name.endsWith('"');
  return quoted && !name.includes('\\') ? name.slice(1, -1) : name;
}

function pathsOf(line: string): readonly string[] {
  return line.slice(PATH_AT).split(RENAME_ARROW).map(plainPath);
}

export function unmergedOf(status: readonly string[]): readonly string[] {
  return status
    .filter((line) => UNMERGED_CODES.includes(line.slice(0, 2)))
    .flatMap(pathsOf)
    .toSorted();
}

function stagedOnly(line: string): boolean {
  const code = line.slice(0, 2);
  return code.endsWith(' ') && !code.startsWith(' ') && !UNMERGED_CODES.includes(code);
}

export function hasConflictMarkers(text: string): boolean {
  return CONFLICT_MARKER.test(text);
}

export function mergeMessageOf(base: string): string {
  return `Merge remote-tracking branch '${base}'`;
}

function mayStart(git: GitPort, path: string, base: string, rule: ConflictRule): Op<boolean> {
  return op('merge-base-check')(async (ctx) => {
    const before = await ctx.use(attemptGit(git.status(path)));
    if (!before.ok || before.value.some((line) => !line.startsWith(UNTRACKED_CODE))) return false;
    if (rule === 'leave') return true;
    const head = await ctx.use(attemptGit(git.head(path)));
    if (!head.ok) return false;
    const check = await ctx.use(attemptGit(git.mergeCheck(head.value, base)));
    return check.ok && check.value.kind === 'clean';
  });
}

function startedMerge(
  git: GitPort,
  path: string,
  base: string,
): Op<'merged' | 'conflict' | undefined> {
  return op('merge-base-start')(async (ctx) => {
    const started = await ctx.use(attemptGit(git.merge(path, base, 'no-commit-no-ff')));
    if (!started.ok) return undefined;
    const mark = await ctx.use(attemptGit(git.operationIn(path)));
    return mark.ok && mark.value === MERGE_MARK ? started.value : undefined;
  });
}

export function earlierMerge(git: GitPort, path: string, base: string): Op<BaseMerge | undefined> {
  return op('merge-left-open')(async (ctx) => {
    const open = await ctx.use(openMergeOf(git, path));
    return open === undefined
      ? undefined
      : { base, state: 'open', conflicts: open.unmerged, earlier: true };
  });
}

export function mergeBase(
  git: GitPort,
  path: string,
  base: string,
  rule: ConflictRule,
): Op<BaseMerge | undefined> {
  return op('merge-base-into-worktree')(async (ctx) => {
    const earlier = await ctx.use(earlierMerge(git, path, base));
    if (earlier !== undefined) return earlier;
    if (!(await ctx.use(mayStart(git, path, base, rule)))) return undefined;
    const started = await ctx.use(startedMerge(git, path, base));
    if (started === undefined) return undefined;
    if (started === 'merged') {
      const committed = await ctx.use(attemptGit(git.commitStaged(path, mergeMessageOf(base))));
      if (committed.ok) return { base, state: 'committed', conflicts: [] };
    }
    const after = await ctx.use(attemptGit(git.status(path)));
    return { base, state: 'open', conflicts: after.ok ? unmergedOf(after.value) : [] };
  });
}

export function openMergeOf(git: GitPort, path: string): Op<OpenMerge | undefined> {
  return op('open-merge-of-worktree')(async (ctx) => {
    const mark = await ctx.use(attemptGit(git.operationIn(path)));
    if (!mark.ok || mark.value !== MERGE_MARK) return undefined;
    const status = await ctx.use(attemptGit(git.status(path)));
    if (!status.ok) return undefined;
    return {
      unmerged: unmergedOf(status.value),
      theirs: status.value.filter(stagedOnly).flatMap(pathsOf),
    };
  });
}

export type MergeStaged =
  | { readonly kind: 'none' }
  | { readonly kind: 'markers'; readonly text: string }
  | { readonly kind: 'failed' }
  | { readonly kind: 'merge'; readonly theirs: readonly string[] };

export interface MergeReads {
  readonly git: GitPort;
  readonly readText: (file: string) => Op<string | undefined, StateError>;
}

const LISTED_FILES = 10;
const NO_MERGE: MergeStaged = Object.freeze({ kind: 'none' });
const STAGE_FAILED: MergeStaged = Object.freeze({ kind: 'failed' });

export function markersText(files: readonly string[]): string {
  const shown = files.slice(0, LISTED_FILES).map((file) => JSON.stringify(file));
  const more =
    files.length > LISTED_FILES ? ` and ${String(files.length - LISTED_FILES)} more` : '';
  return `A merge is in progress in the worktree. These files still hold conflict markers: ${shown.join(', ')}${more}. Resolve each conflict by editing the file, and remove every marker line. A line of exactly seven \`=\` counts as a marker: write a heading underline with another length. Then send \`change\` again, with \`base\` and no \`patch\`. The director concludes the merge commit only when no marker is left, and it pushes nothing before that.`;
}

function markedOf(d: MergeReads, path: string, files: readonly string[]): Op<readonly string[]> {
  return op('merge-marked-files')(async (ctx) => {
    const marked: string[] = [];
    for (const file of files) {
      const text = await ctx.use(attempt(d.readText(`${path}/${file}`)));
      if (text.kind !== 'ok' || (text.value !== undefined && hasConflictMarkers(text.value))) {
        marked.push(file);
      }
    }
    return marked;
  });
}

export function stageOpenMerge(
  d: MergeReads,
  path: string,
  conflicted: readonly string[] = [],
): Op<MergeStaged> {
  return op('stage-open-merge')(async (ctx) => {
    const merge = await ctx.use(openMergeOf(d.git, path));
    if (merge === undefined) return NO_MERGE;
    const checked = [...new Set([...conflicted, ...merge.unmerged])].toSorted();
    const marked = await ctx.use(markedOf(d, path, checked));
    if (marked.length > 0) return { kind: 'markers', text: markersText(marked) };
    const staged = await ctx.use(attemptGit(d.git.stagePaths(path, merge.unmerged)));
    return staged.ok ? { kind: 'merge', theirs: merge.theirs } : STAGE_FAILED;
  });
}

function noteHead(merge: BaseMerge): readonly string[] {
  return merge.earlier === true
    ? [
        '# A merge is in progress in your worktree',
        '',
        'An earlier run of this item left a merge open in your worktree. The agent-director started that merge. Nobody concluded the merge commit.',
      ]
    : [
        `# A merge of ${merge.base} is in progress in your worktree`,
        '',
        `The agent-director merged \`${merge.base}\` into your worktree. It did not conclude the merge commit.`,
      ];
}

export function mergeNoteText(merge: BaseMerge): string {
  const files =
    merge.conflicts.length === 0
      ? ['No file holds a conflict.']
      : [
          'These files hold conflict markers:',
          '',
          ...merge.conflicts.map((file) => `- \`${file}\``),
        ];
  return [
    ...noteHead(merge),
    'You run no git command. Do not try to merge, to commit or to abort.',
    '',
    ...files,
    '',
    'In each file, a conflict is between the lines `<<<<<<<` and `>>>>>>>`. The part above `=======` is the side of your branch. The part below it is the side of main.',
    'Edit each file with your file tools so that it holds the right content. Remove every marker line.',
    'A file that one side deleted has no markers: keep it, or name it in `remove` of `change`.',
    'Then send `change` with `base` and `message`, and with no `patch`: the agent-director refuses a patch over an open merge. The agent-director checks that no marker is left, stages the files and concludes the merge commit.',
    'Name each file that you resolved in the result.',
    '',
  ].join('\n');
}
