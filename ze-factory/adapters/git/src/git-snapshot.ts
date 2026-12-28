import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError } from '@better-effect/zf-model';
import type { CommitFacts, GitPort } from '@better-effect/zf-ports';
import { gitFailure, trimmed } from './git-call.ts';
import type { GitOut } from './git-call.ts';

const FACTS_FORM = '--format=%H%n%T%n%P%n%B';
const OBJECT_ID: Readonly<RegExp> = Object.freeze(/^[0-9a-f]{40}$/u);

interface SnapshotInput {
  readonly out: GitOut;
  readonly checked: (cwd: string, args: readonly string[]) => Op<string, GitError>;
}

export function commitFactsOf(out: GitOut): GitPort['commitFacts'] {
  return (cwd, sha) =>
    op<{ errors: GitError }>('git-commit-facts')(async (ctx) => {
      const args = ['log', '-1', '--no-show-signature', FACTS_FORM, sha, '--'];
      if (!OBJECT_ID.test(sha)) return ctx.fail(gitFailure(args, '', 'the sha is not whole'));
      const [found = '', tree = '', parents = '', ...message] = (
        await ctx.use(out({ args, cwd }))
      ).split('\n');
      if (found !== sha || !OBJECT_ID.test(tree)) {
        return ctx.fail(gitFailure(args, '', 'the commit cannot be read'));
      }
      const facts: CommitFacts = {
        sha,
        tree,
        parents: parents.split(' ').filter((parent) => parent !== ''),
        message: message.join('\n').trim(),
      };
      return facts;
    });
}

export function snapshotCommitOf(input: SnapshotInput): GitPort['snapshotCommit'] {
  const factsOf = commitFactsOf(input.out);
  return (cwd, message) =>
    op<{ errors: GitError }>('git-snapshot-commit')(async (ctx) => {
      const tree = trimmed(await ctx.use(input.checked(cwd, ['write-tree'])));
      const args = ['commit-tree', tree, '-p', 'HEAD', '-m', message.trim()];
      return ctx.use(factsOf(cwd, trimmed(await ctx.use(input.checked(cwd, args)))));
    });
}
