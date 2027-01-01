import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { GitPort, MergedBranches, RemovedBranch } from '@better-effect/zf-ports';
import type { GitCall } from './git-call.ts';
import { refsFault } from './git-merge-check.ts';
import { linesOf } from './git-parse.ts';

export const MAINTAIN_LIMIT_MS = 600_000;
const MAINTAIN_ROUNDS: readonly (readonly string[])[] = Object.freeze([
  Object.freeze(['--task=commit-graph', '--task=loose-objects']),
  Object.freeze(['--task=incremental-repack', '--task=pack-refs']),
]);
const HEADS = 'refs/heads/';
const PROTECTED: readonly string[] = Object.freeze(['main', 'master']);
const BRANCH_LINE: Readonly<RegExp> = Object.freeze(
  /^(?<sha>[0-9a-f]{40}) (?<at>\d+) (?<ref>refs\/heads\/\S+) (?<tree>.*)$/u,
);

export interface CareInput {
  readonly checked: (
    args: readonly string[],
    extra?: Pick<GitCall, 'timeout' | 'stdin'>,
  ) => Op<string, GitError>;
  readonly defaultBranch: string | undefined;
}

function freeIn(line: string, before: number, kept: readonly string[]): readonly RemovedBranch[] {
  const found = BRANCH_LINE.exec(`${line} `)?.groups;
  if (found === undefined) return [];
  const { sha = '', at = '', ref = '', tree = '' } = found;
  const branch = ref.slice(HEADS.length);
  const isOld = Number(at) * 1000 < before;
  return tree.trim() === '' && isOld && !kept.includes(branch) ? [{ branch, sha }] : [];
}

export function careMethods(
  input: CareInput,
): Pick<GitPort, 'archiveSnapshot' | 'testHistory' | 'maintain' | 'removeMergedBranches'> {
  const kept = [...PROTECTED, ...(input.defaultBranch === undefined ? [] : [input.defaultBranch])];
  return {
    archiveSnapshot: (revision, target) =>
      input.checked(['archive', '--format=tar', `--output=${target}`, revision]),
    testHistory: (sha, since) =>
      op<{ errors: GitError }>('git-test-history')(async (ctx) => {
        if (!/^[a-f0-9]{40}$/u.test(sha) || !Number.isFinite(Date.parse(since)))
          return ctx.fail(
            new GitError({ message: 'Invalid history range', args: ['log'], stderr: '' }),
          );
        const patch = await ctx.use(
          input.checked([
            'log',
            '--first-parent',
            '--format=commit %H',
            '--no-ext-diff',
            '--no-textconv',
            '--no-renames',
            '--no-color',
            `--since=${since}`,
            '-p',
            '-U0',
            sha,
            '--',
            '*/src/*.ts',
          ]),
        );
        const lines = await ctx.use(
          input.checked([
            'grep',
            '--no-color',
            '-n',
            '-I',
            '-E',
            '-e',
            '^(export )?(declare )?(async |abstract )?(const|let|class|type|function|enum|interface) |^[[:space:]]*(describe|it|test)([.](skip|todo))?[(]',
            sha,
            '--',
            '*/src/*.ts',
            '*.spec.ts',
            '*.test.ts',
          ]),
        );
        return { patch, lines: lines.replaceAll(`${sha}:`, '') };
      }),
    maintain: () =>
      op<{ errors: GitError }>('git-maintain')(async (ctx) => {
        for (const tasks of MAINTAIN_ROUNDS) {
          const args = ['maintenance', 'run', '--quiet', ...tasks];
          await ctx.use(input.checked(args, { timeout: MAINTAIN_LIMIT_MS }));
        }
      }),
    removeMergedBranches: (ask: MergedBranches) =>
      op<{ errors: GitError }>('git-remove-merged-branches')(async (ctx) => {
        const fault = refsFault([ask.mergedInto, ...ask.patterns]);
        if (fault !== undefined) return ctx.fail(fault);
        if (ask.patterns.length === 0) return [];
        const listed = await ctx.use(
          input.checked([
            'for-each-ref',
            '--format=%(objectname) %(committerdate:unix) %(refname) %(worktreepath)',
            '--merged',
            ask.mergedInto,
            ...ask.patterns.map((pattern) => `${HEADS}${pattern}`),
          ]),
        );
        const free = linesOf(listed).flatMap((line) =>
          freeIn(line, ask.before, [...kept, ...ask.keep]),
        );
        if (free.length === 0) return [];
        const stdin = free.map(({ branch, sha }) => `delete ${HEADS}${branch} ${sha}\n`).join('');
        await ctx.use(input.checked(['update-ref', '--stdin'], { stdin }));
        return free;
      }),
  };
}
