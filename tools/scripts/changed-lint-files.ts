import { spawnSync } from 'node:child_process';

export const DEFAULT_BASE = 'origin/main';
export const EXIT_FINDINGS = 1;
export const EXIT_SETUP = 2;
export const IN_SCOPE: Readonly<RegExp> = Object.freeze(
  /^(?:packages\/[^/]+\/(?:src|test)|tools\/scripts)\/.+\.ts$/,
);
export const DATA_FOLDER: Readonly<RegExp> = Object.freeze(/(?:^|\/)fixtures\//);
export const MAX_GIT_OUTPUT_BYTES = 67_108_864;
export const GIT_VARIABLE_PREFIX = 'GIT_';
export const KERNEL_MANIFEST = 'packages/kernel/package.json';

export type ChangedFiles =
  | { readonly ok: true; readonly enforced: boolean; readonly files: readonly string[] }
  | { readonly ok: false; readonly reason: string };

type Environment = Readonly<Record<string, string | undefined>>;

type GitResult =
  | { readonly ok: true; readonly output: string }
  | { readonly ok: false; readonly detail: string };

function git(root: string, args: readonly string[], environment: Environment): GitResult {
  const result = spawnSync('git', ['-C', root, ...args], {
    env: Object.fromEntries(
      Object.entries(environment).filter(([name]) => !name.startsWith(GIT_VARIABLE_PREFIX)),
    ),
    encoding: 'utf8',
    maxBuffer: MAX_GIT_OUTPUT_BYTES,
  });
  if (result.status === 0) return { ok: true, output: result.stdout };
  const detail = result.error?.message ?? result.stderr.trim();
  return {
    ok: false,
    detail: detail === '' ? `git ended with status ${String(result.status)}` : detail,
  };
}

export function inScope(file: string): boolean {
  return IN_SCOPE.test(file) && !DATA_FOLDER.test(file);
}

export function changedFiles(root: string, base: string, environment: Environment): ChangedFiles {
  const fork = git(root, ['merge-base', base, 'HEAD'], environment);
  if (!fork.ok) {
    return {
      ok: false,
      reason: `no merge base of ${base} and HEAD (run: git fetch origin) ${fork.detail}`,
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
    ['diff', '--name-only', '-z', '--no-renames', '--diff-filter=d', fork.output.trim(), '--'],
    environment,
  );
  if (!tracked.ok) return { ok: false, reason: `git diff failed: ${tracked.detail}` };
  const untracked = git(root, ['ls-files', '-z', '--others', '--exclude-standard'], environment);
  if (!untracked.ok) return { ok: false, reason: `git ls-files failed: ${untracked.detail}` };
  const files = `${tracked.output}${untracked.output}`.split('\0').filter(inScope);
  return { ok: true, enforced: kernel.output.trim() !== '', files: [...new Set(files)].toSorted() };
}
