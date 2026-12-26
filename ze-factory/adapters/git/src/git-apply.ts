import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';

const APPLY_LIMIT_MS = 120_000;
const RECOUNT = '--recount';

type CheckedCall = (
  cwd: string,
  args: readonly string[],
  extra: { readonly stdin: string; readonly timeout: number },
) => Op<string, GitError>;

export function applyPatchOf(call: CheckedCall): GitPort['applyPatch'] {
  return (cwd, patch, reverse, whitespace = 'error') =>
    op<{ errors: GitError }>('git-apply-patch')(async (ctx) => {
      const once = (words: readonly string[]): Op<string, GitError> =>
        call(
          cwd,
          [
            'apply',
            '--index',
            `--whitespace=${whitespace}`,
            ...(reverse === true ? ['-R'] : []),
            ...words,
            '-',
          ],
          { stdin: patch, timeout: APPLY_LIMIT_MS },
        );
      if (whitespace === 'nowarn') {
        const plain = await ctx.use(settle(once([])));
        if (plain.kind === 'ok') return;
        if (plain.kind === 'failure') {
          const counted = await ctx.use(settle(once([RECOUNT])));
          if (counted.kind === 'ok') return;
          return ctx.fail(plain.error);
        }
      }
      await ctx.use(once([]));
    });
}
