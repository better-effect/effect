import { gitSync } from '@better-effect/tools-io/git';
import { ENV_BASE, QUEUE_REMOTE, prIdentity } from './pr-size.ts';
import { outcomeMessage } from '@better-effect/kernel/guards';

export const DEFAULT_BASE = 'origin/main';
export const EXIT_FINDINGS = 1;
export const EXIT_SETUP = 2;
export const IN_SCOPE: Readonly<RegExp> = Object.freeze(
  /^(?:(?:apps\/[^/]+|packages\/(?:tools\/)?[^/]+|ze-factory\/[^/]+\/[^/]+)\/(?:src|test)|tools\/scripts)\/.+\.ts$/,
);
export const DATA_FOLDER: Readonly<RegExp> = Object.freeze(/(?:^|\/)fixtures\//);
export const GIT_VARIABLE_PREFIX = 'GIT_';
export const GUEST_GIT_DIR = 'CHANGED_LINT_GUEST_GIT_DIR';
export const KERNEL_MANIFEST = 'packages/kernel/package.json';
export const WORKTREE_HEAD = 'HEAD';
export const PR_HEAD_REF = 'refs/changed-lint/head';

export type ChangedFiles =
  | { readonly ok: true; readonly enforced: boolean; readonly files: readonly string[] }
  | { readonly ok: false; readonly reason: string };

export type Environment = Readonly<Record<string, string | undefined>>;

export interface SweepRange {
  readonly base: string;
  readonly head: string;
  readonly queue: boolean;
}

export type SweepRangeResult =
  | { readonly ok: true; readonly range: SweepRange }
  | { readonly ok: false; readonly reason: string };

export type GitResult =
  | { readonly ok: true; readonly output: string }
  | { readonly ok: false; readonly detail: string };

export function git(root: string, args: readonly string[], environment: Environment): GitResult {
  const gitDir = environment[GUEST_GIT_DIR];
  const pin = gitDir === undefined ? [] : [`--git-dir=${gitDir}`, `--work-tree=${root}`];
  const result = gitSync(root, [...pin, ...args], {
    env: Object.fromEntries(
      Object.entries(environment).filter(([name]) => !name.startsWith(GIT_VARIABLE_PREFIX)),
    ),
  });
  return result.kind === 'ok'
    ? { ok: true, output: result.value }
    : { ok: false, detail: outcomeMessage(result) };
}

export function inScope(file: string): boolean {
  return IN_SCOPE.test(file) && !DATA_FOLDER.test(file);
}

export type ChangedPaths =
  | { readonly ok: true; readonly enforced: boolean; readonly files: readonly string[] }
  | { readonly ok: false; readonly reason: string };

export function changedPaths(
  root: string,
  base: string,
  environment: Environment,
  head = WORKTREE_HEAD,
): ChangedFiles {
  const fork = git(root, ['merge-base', base, head], environment);
  if (!fork.ok) {
    return {
      ok: false,
      reason: `no merge base of ${base} and ${head} (run: git fetch origin) ${fork.detail}`,
    };
  }
  const kernel = git(
    root,
    ['ls-tree', '--name-only', fork.output.trim(), '--', KERNEL_MANIFEST],
    environment,
  );
  if (!kernel.ok) return { ok: false, reason: `git ls-tree failed: ${kernel.detail}` };
  const tracked = git(
    root,
    [
      'diff',
      '--name-only',
      '-z',
      '--no-renames',
      '--diff-filter=d',
      fork.output.trim(),
      ...(head === WORKTREE_HEAD ? [] : [head]),
      '--',
    ],
    environment,
  );
  if (!tracked.ok) return { ok: false, reason: `git diff failed: ${tracked.detail}` };
  const untracked =
    head === WORKTREE_HEAD
      ? git(root, ['ls-files', '-z', '--others', '--exclude-standard'], environment)
      : { ok: true as const, output: '' };
  if (!untracked.ok) return { ok: false, reason: `git ls-files failed: ${untracked.detail}` };
  const files = `${tracked.output}${untracked.output}`.split('\0').filter((file) => file !== '');
  return { ok: true, enforced: kernel.output.trim() !== '', files: [...new Set(files)].toSorted() };
}

export function changedFiles(
  root: string,
  base: string,
  environment: Environment,
  head = WORKTREE_HEAD,
): ChangedFiles {
  const paths = changedPaths(root, base, environment, head);
  return paths.ok ? { ...paths, files: paths.files.filter(inScope) } : paths;
}

function queuePull(environment: Environment): number | undefined {
  const { pr, queue } = prIdentity(environment);
  return queue ? pr : undefined;
}

export function sweepRange(root: string, base: string, environment: Environment): SweepRangeResult {
  const pull = queuePull(environment);
  const queueBase = environment[ENV_BASE] ?? '';
  const resolved =
    pull === undefined || queueBase === ''
      ? undefined
      : git(root, ['rev-parse', '--verify', '--quiet', `${queueBase}^{commit}`], environment);
  if (pull !== undefined && resolved?.ok === true) {
    const fetched = git(
      root,
      [
        'fetch',
        '--no-tags',
        '--quiet',
        QUEUE_REMOTE,
        `+refs/pull/${String(pull)}/head:${PR_HEAD_REF}`,
      ],
      environment,
    );
    return fetched.ok
      ? { ok: true, range: { base: resolved.output.trim(), head: PR_HEAD_REF, queue: true } }
      : { ok: false, reason: `cannot fetch refs/pull/${String(pull)}/head ${fetched.detail}` };
  }
  const fork = git(root, ['merge-base', base, 'HEAD'], environment);
  return fork.ok
    ? { ok: true, range: { base: fork.output.trim(), head: WORKTREE_HEAD, queue: false } }
    : {
        ok: false,
        reason: `no merge base of ${base} and HEAD (run: git fetch origin) ${fork.detail}`,
      };
}
