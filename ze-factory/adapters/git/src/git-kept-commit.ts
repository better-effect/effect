import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { GitPort, KeptCommitAsk } from '@better-effect/zf-ports';
import { STAGE_INDEX, makeStageFolder, removeStageFolder } from './airlocks/stage-files.ts';
import { settled, trimmed } from './git-call.ts';
import type { GitOut } from './git-call.ts';
import { refsFault } from './git-merge-check.ts';

const KEPT_PATH: Readonly<RegExp> = Object.freeze(/^[\w.-]+(?:\/[\w.-]+)*$/u);

interface KeptCommitInput {
  readonly mainClone: string;
  readonly out: GitOut;
  readonly guard: (cwd: string) => Op<void, GitError>;
  readonly commonOf: () => Op<string, GitError>;
}

function isKeptPath(file: string): boolean {
  return (
    KEPT_PATH.test(file) && !file.split('/').some((part) => ['.', '..', '.git'].includes(part))
  );
}

function faultOf(ask: KeptCommitAsk): GitError | undefined {
  const bad = ask.files.find((file) => !isKeptPath(file.path));
  return bad === undefined
    ? refsFault([ask.tree, ...ask.parents])
    : new GitError({ message: `kept-path-invalid: ${bad.path}`, args: ['path'], stderr: '' });
}

function treeWith(input: KeptCommitInput, ask: KeptCommitAsk): Op<string, GitError> {
  const { mainClone: cwd, out } = input;
  return op<{ errors: GitError }>('git-kept-tree')(async (ctx) => {
    if (ask.files.length === 0) return `${ask.tree}^{tree}`;
    const folder = await ctx.use(settled(makeStageFolder(await ctx.use(input.commonOf()))));
    try {
      const env = { GIT_INDEX_FILE: path.join(folder, STAGE_INDEX) };
      await ctx.use(out({ args: ['read-tree', `${ask.tree}^{tree}`], cwd, env }));
      const rows: string[] = [];
      for (const file of ask.files) {
        const args = ['hash-object', '-w', '--stdin'];
        const blob = trimmed(await ctx.use(out({ args, cwd, stdin: file.text })));
        rows.push(`100644 ${blob}\t${file.path}\n`);
      }
      const update = ['update-index', '--add', '--replace', '--index-info'];
      await ctx.use(out({ args: update, cwd, env, stdin: rows.join('') }));
      return trimmed(await ctx.use(out({ args: ['write-tree'], cwd, env })));
    } finally {
      removeStageFolder(folder);
    }
  });
}

export function keptCommitOf(input: KeptCommitInput): GitPort['keptCommit'] {
  const { mainClone: cwd, out } = input;
  return (ask) =>
    op<{ errors: GitError }>('git-kept-commit')(async (ctx) => {
      const fault = faultOf(ask);
      if (fault !== undefined) return ctx.fail(fault);
      await ctx.use(input.guard(cwd));
      const tree = await ctx.use(treeWith(input, ask));
      const parents = ask.parents.flatMap((sha) => ['-p', sha]);
      const args = ['commit-tree', tree, ...parents, '-m', ask.message];
      return trimmed(await ctx.use(out({ args, cwd })));
    });
}
