import { ok } from '@better-effect/kernel';
import { git } from '@better-effect/tools-io';
import { failed, fromIo } from './files.ts';
import type { Step } from './files.ts';

export const DEFAULT_BASE = 'origin/main';
const BEHAVIOUR_FOLDERS: readonly string[] = Object.freeze(['src', 'test']);

function pathsOf(output: Buffer): readonly string[] {
  return output
    .toString('utf8')
    .split('\0')
    .filter((entry) => entry !== '');
}

export function changedPaths(cwd: string, ref: string): Step<ReadonlySet<string>> {
  const fork = fromIo(git(cwd, ['merge-base', '--end-of-options', ref, 'HEAD']));
  if (fork.kind !== 'ok') {
    return failed(
      `--base ${ref}: no merge base with HEAD; fetch the ref first (git fetch origin main)`,
    );
  }
  const sha = fork.value.toString('utf8').trim();
  const tracked = fromIo(git(cwd, ['diff', '--name-only', '-z', '--relative', sha]));
  if (tracked.kind !== 'ok') return tracked;
  const fresh = fromIo(git(cwd, ['ls-files', '-z', '--others', '--exclude-standard']));
  if (fresh.kind !== 'ok') return fresh;
  return ok(new Set([...pathsOf(tracked.value), ...pathsOf(fresh.value)]));
}

export function isTouched(changed: ReadonlySet<string>, folder: string, rowsFile: string): boolean {
  if (changed.has(rowsFile)) return true;
  const prefixes = BEHAVIOUR_FOLDERS.map((name) => `${folder}/${name}/`);
  return [...changed].some((file) => prefixes.some((prefix) => file.startsWith(prefix)));
}
