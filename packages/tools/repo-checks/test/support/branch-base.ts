import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gitSync } from '@better-effect/tools-io/git';
import { isolatedGitEnvironment } from '@better-effect/tools-test-support/isolated-git';
import { REPOSITORY_ROOT } from '../../src/index.ts';

export const MAIN_REF = 'origin/main';

export type BaseText =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'absent' }
  | { readonly kind: 'no-base'; readonly reason: string };

type Fork =
  | { readonly kind: 'ok'; readonly sha: string }
  | { readonly kind: 'no-base'; readonly reason: string };

interface Snapshot {
  readonly sha: string;
  readonly files: ReadonlySet<string>;
  readonly changed: ReadonlySet<string>;
}

const pathsIn = (output: string): readonly string[] =>
  output.split('\0').filter((file) => file !== '');

function forkOf(root: string, base: string, env: NodeJS.ProcessEnv): Fork {
  const fork = gitSync(root, ['merge-base', base, 'HEAD'], { env });
  return fork.kind === 'ok'
    ? { kind: 'ok', sha: fork.value.trim() }
    : { kind: 'no-base', reason: `${base} is not a ref that this clone holds` };
}

function snapshotOf(root: string, base: string): Snapshot | Extract<Fork, { kind: 'no-base' }> {
  const env = isolatedGitEnvironment(tmpdir());
  const fork = forkOf(root, base, env);
  if (fork.kind === 'no-base') return fork;
  const listed = gitSync(root, ['ls-tree', '-r', '-z', '--name-only', fork.sha], { env });
  const changed = gitSync(root, ['diff', '-z', '--name-only', '--no-renames', fork.sha, '--'], {
    env,
  });
  if (listed.kind !== 'ok' || changed.kind !== 'ok') {
    return { kind: 'no-base', reason: `git cannot compare ${root} with ${fork.sha}` };
  }
  return {
    sha: fork.sha,
    files: new Set(pathsIn(listed.value)),
    changed: new Set(pathsIn(changed.value)),
  };
}

export interface BranchBase {
  readonly textOf: (file: string) => BaseText;
  readonly filesIn: (folder: string) => readonly string[];
}

export function branchBase(root: string = REPOSITORY_ROOT, base: string = MAIN_REF): BranchBase {
  const snapshot = snapshotOf(root, base);
  if ('kind' in snapshot) return { textOf: () => snapshot, filesIn: () => [] };
  const { sha, files, changed } = snapshot;
  return {
    textOf: (file) => {
      if (!files.has(file)) return { kind: 'absent' };
      if (!changed.has(file)) {
        return { kind: 'text', text: readFileSync(path.join(root, file), 'utf8') };
      }
      const env = isolatedGitEnvironment(tmpdir());
      const shown = gitSync(root, ['show', `${sha}:${file}`], { env });
      return shown.kind === 'ok'
        ? { kind: 'text', text: shown.value }
        : { kind: 'no-base', reason: `git cannot read ${file} at ${sha}` };
    },
    filesIn: (folder) => [...files].filter((file) => file.startsWith(`${folder}/`)),
  };
}
