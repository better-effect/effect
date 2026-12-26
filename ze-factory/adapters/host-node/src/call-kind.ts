import path from 'node:path';
import type { ExecInput } from '@better-effect/zf-ports';

const VALUE_FLAGS: ReadonlySet<string> = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--exec-path',
  '--namespace',
  '--config-env',
]);
const GIT_WORDS: ReadonlySet<string> = new Set([
  'add',
  'apply',
  'branch',
  'cat-file',
  'check-attr',
  'check-ignore',
  'checkout',
  'clean',
  'clone',
  'commit',
  'commit-tree',
  'config',
  'diff',
  'diff-index',
  'diff-tree',
  'fetch',
  'for-each-ref',
  'gc',
  'grep',
  'hash-object',
  'init',
  'log',
  'ls-files',
  'ls-remote',
  'ls-tree',
  'merge',
  'merge-base',
  'merge-file',
  'merge-tree',
  'prune',
  'push',
  'read-tree',
  'rebase',
  'remote',
  'reset',
  'restore',
  'rev-list',
  'rev-parse',
  'rm',
  'show',
  'show-ref',
  'stash',
  'status',
  'switch',
  'symbolic-ref',
  'update-index',
  'update-ref',
  'version',
  'worktree',
  'write-tree',
]);
const GH_KIND: Readonly<RegExp> = Object.freeze(/^[a-z][a-z_-]*(?:\.[a-z][a-z_-]*){0,4}$/u);
const KIND_MAX = 60;

export type CallKind = (input: Pick<ExecInput, 'command' | 'args'>) => string | undefined;

function gitWordOf(args: readonly string[]): string | undefined {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (VALUE_FLAGS.has(arg)) index += 1;
    else if (!arg.startsWith('-')) return arg;
  }
  return undefined;
}

export function gitCallKind({
  command,
  args,
}: Pick<ExecInput, 'command' | 'args'>): string | undefined {
  if (path.basename(command) !== 'git') return undefined;
  const word = gitWordOf(args);
  return word !== undefined && GIT_WORDS.has(word) ? `git.${word}` : 'git.other';
}

export function ghCallKind(kindOf: (args: readonly string[]) => string): CallKind {
  return ({ command, args }) => {
    if (command !== 'gh') return undefined;
    const kind = kindOf(args);
    return kind.length <= KIND_MAX && GH_KIND.test(kind) ? `gh.${kind}` : 'gh.other';
  };
}
