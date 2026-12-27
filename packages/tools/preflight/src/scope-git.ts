import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { settleSync } from '@better-effect/kernel';
import type { ScopeSource } from './affected-scope.ts';

const GIT_BUFFER = 256 * 1024 * 1024;

function lines(text: string | undefined): readonly string[] | undefined {
  return text?.split('\0').filter((line) => line !== '');
}

export function gitScopeSource(root: string): ScopeSource {
  const git = (args: readonly string[]): string | undefined => {
    const settled = settleSync(() =>
      execFileSync('git', [...args], {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: GIT_BUFFER,
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    );
    return settled.kind === 'ok' ? settled.value : undefined;
  };
  return {
    mergeBase: (base) => git(['merge-base', base, 'HEAD'])?.trim(),
    changedSince: (revision) => {
      const tracked = lines(git(['diff', '--name-only', '-z', '--no-renames', revision]));
      const untracked = lines(git(['ls-files', '-z', '--others', '--exclude-standard']));
      return tracked === undefined || untracked === undefined
        ? undefined
        : [...new Set([...tracked, ...untracked])];
    },
    lockAt: (revision, file) => git(['show', `${revision}:${file}`]),
    lockNow: (file) => {
      const settled = settleSync(() => readFileSync(path.join(root, file), 'utf8'));
      return settled.kind === 'ok' ? settled.value : undefined;
    },
  };
}
