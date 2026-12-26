import { tmpdir } from 'node:os';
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

function forkOf(root: string, base: string, env: NodeJS.ProcessEnv): Fork {
  const fork = gitSync(root, ['merge-base', base, 'HEAD'], { env });
  return fork.kind === 'ok'
    ? { kind: 'ok', sha: fork.value.trim() }
    : { kind: 'no-base', reason: `${base} is not a ref that this clone holds` };
}

export function textAtBase(
  file: string,
  root: string = REPOSITORY_ROOT,
  base: string = MAIN_REF,
): BaseText {
  const env = isolatedGitEnvironment(tmpdir());
  const fork = forkOf(root, base, env);
  if (fork.kind === 'no-base') return fork;
  const shown = gitSync(root, ['show', `${fork.sha}:${file}`], { env });
  return shown.kind === 'ok' ? { kind: 'text', text: shown.value } : { kind: 'absent' };
}

export function filesAtBase(
  folder: string,
  root: string = REPOSITORY_ROOT,
  base: string = MAIN_REF,
): readonly string[] {
  const env = isolatedGitEnvironment(tmpdir());
  const fork = forkOf(root, base, env);
  if (fork.kind === 'no-base') return [];
  const listed = gitSync(root, ['ls-tree', '-r', '--name-only', fork.sha, '--', folder], { env });
  return listed.kind === 'ok' ? listed.value.split('\n').filter((line) => line !== '') : [];
}
