import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { trimmed } from './git-call.ts';
import type { GitOut, GitRaw } from './git-call.ts';
import type { Remote } from './git-network.ts';

export const GIT_PUSH_LIMIT_MS = 1_800_000;
export const PUSH_STDERR_LIMIT = 4096;
const SHA_FORM = Object.freeze(/^[0-9a-f]{40}$/u);
const BRANCH_FORM = Object.freeze(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/u);
const FALLBACK_BRANCH = 'main';
const AUTH_TEXTS: readonly string[] = Object.freeze([
  'Permission denied',
  'Authentication failed',
  'could not read Username',
  'publickey',
]);

export interface PushInput {
  readonly mainClone: string;
  readonly raw: GitRaw;
  readonly out: GitOut;
  readonly guard: (cwd: string) => Op<void, GitError>;
  readonly remote: () => Op<Remote, GitError>;
}

function pushFailure(message: string, detail: string): GitError {
  return new GitError({
    message,
    args: ['push'],
    stderr: detail.slice(0, PUSH_STDERR_LIMIT),
  });
}

export function pushWord(text: string): string {
  if (text.includes('[remote rejected]')) return 'remote-refused';
  const moved = text.includes('non-fast-forward') || text.includes('fetch first');
  if (text.includes('[rejected]') && moved) return 'remote-moved';
  return AUTH_TEXTS.some((word) => text.includes(word)) ? 'push-auth' : 'push-failed';
}

export function pushShaOf(input: PushInput): GitPort['pushSha'] {
  const { mainClone, raw, out } = input;
  const defaultBranch = (): Op<string, GitError> =>
    op<{ errors: GitError }>('git-default-branch')(async (ctx) => {
      const read = await ctx.use(
        raw({ args: ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD'], cwd: mainClone }),
      );
      const name = trimmed(read.stdout).replace('refs/remotes/origin/', '');
      return read.code === 0 && name !== '' ? name : FALLBACK_BRANCH;
    });
  const invalid = (detail: string): GitError => pushFailure('push-input-invalid', detail);
  const checkInput = (sha: string, branch: string): Op<void, GitError> =>
    op<{ errors: GitError }>('git-push-input')(async (ctx) => {
      if (!SHA_FORM.test(sha)) return ctx.fail(invalid('sha is not 40 lowercase hex'));
      if (!BRANCH_FORM.test(branch) || branch.startsWith('refs/')) {
        return ctx.fail(invalid('branch is not a branch name'));
      }
      const format = await ctx.use(
        raw({ args: ['check-ref-format', '--branch', branch], cwd: mainClone }),
      );
      if (format.code !== 0) return ctx.fail(invalid('branch is not a valid ref name'));
      if (branch === (await ctx.use(defaultBranch()))) {
        return ctx.fail(invalid('branch is the default branch'));
      }
      const known = await ctx.use(
        raw({ args: ['cat-file', '-e', `${sha}^{commit}`], cwd: mainClone }),
      );
      if (known.code !== 0) return ctx.fail(invalid('sha is not a commit of the main clone'));
    });
  return ({ sha, branch }) =>
    op<{ errors: GitError }>('git-push-sha')(async (ctx) => {
      await ctx.use(checkInput(sha, branch));
      await ctx.use(input.guard(mainClone));
      const target = await ctx.use(input.remote());
      const args = [
        'push',
        '--porcelain',
        '--no-recurse-submodules',
        target.url,
        `${sha}:refs/heads/${branch}`,
      ];
      const pushed = await ctx.use(
        asResult(raw({ args, cwd: mainClone, timeout: GIT_PUSH_LIMIT_MS, network: target.words })),
      );
      if (pushed.kind === 'failure') {
        const timed = pushed.error.message.includes('no end after');
        return ctx.fail(pushFailure(timed ? 'push-timeout' : 'push-failed', pushed.error.message));
      }
      if (pushed.kind !== 'ok') return panic(causeOf(pushed));
      if (pushed.value.code !== 0) {
        const text = `${pushed.value.stdout}\n${pushed.value.stderr}`;
        return ctx.fail(pushFailure(pushWord(text), pushed.value.stderr));
      }
      await ctx.use(
        out({ args: ['update-ref', `refs/remotes/origin/${branch}`, sha], cwd: mainClone }),
      );
    });
}
