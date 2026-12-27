import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  GitError,
  PROOF_BRANCH_WORDS,
  REQUEST_BRANCH_WORDS,
  WIP_BRANCH_WORDS,
} from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { TIMED_OUT } from './git-call.ts';
import type { GitOut, GitRaw } from './git-call.ts';
import type { Remote } from './git-network.ts';

export const GIT_PUSH_LIMIT_MS = 1_800_000;
export const PUSH_STDERR_LIMIT = 4096;
export const TRACKING_WORD = 'push-tracking-failed';
const TRACKING_RETRIES = 2;
const TRACKING_RETRY_WAIT_MS = 200;
const TIMEOUT_TEXTS: readonly string[] = Object.freeze([TIMED_OUT, 'no end after']);
const SHA_FORM = Object.freeze(/^[0-9a-f]{40}$/u);
const BRANCH_FORM = Object.freeze(/^[A-Za-z0-9][A-Za-z0-9._/@-]*$/u);
const PROTECTED_BRANCHES: readonly string[] = Object.freeze(['main', 'master']);
const ISSUE_BRANCH = Object.freeze(/^issue-[0-9]+$/u);
const GATE_BRANCH: Readonly<RegExp> = Object.freeze(
  new RegExp(
    `^(?:zf-gates/(?:red|green)/issue-[0-9]+|${REQUEST_BRANCH_WORDS}|${PROOF_BRANCH_WORDS})$`,
    'u',
  ),
);
const WIP_BRANCH: Readonly<RegExp> = Object.freeze(new RegExp(`^${WIP_BRANCH_WORDS}$`, 'u'));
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
  readonly defaultBranch?: string;
  readonly pushMs?: number;
}

function pushFailure(message: string, detail: string): GitError {
  return new GitError({
    message,
    args: ['push'],
    stderr: detail.slice(0, PUSH_STDERR_LIMIT),
  });
}

const CONTENT_REFUSED_WORD = 'push-content-refused';
const CONTENT_REFUSED_TEXT: Readonly<RegExp> = Object.freeze(/\bGH(?:013|001)\b/u);

export function pushWord(text: string): string {
  if (CONTENT_REFUSED_TEXT.test(text)) return CONTENT_REFUSED_WORD;
  if (text.includes('[remote rejected]')) return 'remote-refused';
  const moved = text.includes('non-fast-forward') || text.includes('fetch first');
  if (text.includes('[rejected]') && moved) return 'remote-moved';
  return AUTH_TEXTS.some((word) => text.includes(word)) ? 'push-auth' : 'push-failed';
}

function pushable(branch: string, adopted: string | undefined): boolean {
  const forms = [ISSUE_BRANCH, GATE_BRANCH, WIP_BRANCH];
  return forms.some((form) => form.test(branch)) || branch === adopted;
}

function tracked(input: PushInput, sha: string, branch: string): Op<void, GitError> {
  return op<{ errors: GitError }>('git-push-tracking')(async (ctx) => {
    const args = ['update-ref', `refs/remotes/origin/${branch}`, sha];
    for (let attempt = 0; ; attempt += 1) {
      const written = await ctx.use(asResult(input.out({ args, cwd: input.mainClone })));
      if (written.kind === 'ok') return;
      if (written.kind !== 'failure') return panic(causeOf(written));
      if (attempt >= TRACKING_RETRIES) {
        return ctx.fail(pushFailure(TRACKING_WORD, written.error.message));
      }
      await ctx.sleep(TRACKING_RETRY_WAIT_MS * (attempt + 1));
    }
  });
}

function untracked(input: PushInput, branch: string): Op<void, GitError> {
  return op<{ errors: GitError }>('git-push-untracked')(async (ctx) => {
    const args = ['update-ref', '-d', `refs/remotes/origin/${branch}`];
    const dropped = await ctx.use(asResult(input.out({ args, cwd: input.mainClone })));
    if (dropped.kind === 'ok') return;
    if (dropped.kind !== 'failure') return panic(causeOf(dropped));
    return ctx.fail(pushFailure(TRACKING_WORD, dropped.error.message));
  });
}

export function pushShaOf(input: PushInput): GitPort['pushSha'] {
  const { mainClone, raw } = input;
  const invalid = (detail: string): GitError => pushFailure('push-input-invalid', detail);
  const checkInput = (sha: string, branch: string, adopted?: string): Op<void, GitError> =>
    op<{ errors: GitError }>('git-push-input')(async (ctx) => {
      if (!SHA_FORM.test(sha)) return ctx.fail(invalid('sha is not 40 lowercase hex'));
      if (!BRANCH_FORM.test(branch) || branch.startsWith('refs/')) {
        return ctx.fail(invalid('branch is not a branch name'));
      }
      const format = await ctx.use(
        raw({ args: ['check-ref-format', '--branch', branch], cwd: mainClone }),
      );
      if (format.code !== 0) return ctx.fail(invalid('branch is not a valid ref name'));
      if (PROTECTED_BRANCHES.includes(branch) || branch === input.defaultBranch) {
        return ctx.fail(invalid('branch is the default branch'));
      }
      if (!pushable(branch, adopted)) {
        return ctx.fail(invalid('branch is neither an issue branch nor the adopted branch'));
      }
      const known = await ctx.use(
        raw({ args: ['cat-file', '-e', `${sha}^{commit}`], cwd: mainClone }),
      );
      if (known.code !== 0) return ctx.fail(invalid('sha is not a commit of the main clone'));
    });
  return ({ sha, branch, adopted }) =>
    op<{ errors: GitError }>('git-push-sha')(async (ctx) => {
      await ctx.use(checkInput(sha, branch, adopted));
      await ctx.use(input.guard(mainClone));
      const target = await ctx.use(input.remote());
      const args = [
        'push',
        '--porcelain',
        '--no-recurse-submodules',
        '--no-follow-tags',
        target.url,
        `${sha}:refs/heads/${branch}`,
      ];
      const pushed = await ctx.use(
        asResult(
          raw({
            args,
            cwd: mainClone,
            timeout: input.pushMs ?? GIT_PUSH_LIMIT_MS,
            network: target.words,
          }),
        ),
      );
      if (pushed.kind === 'failure') {
        const timed = TIMEOUT_TEXTS.some((text) => pushed.error.message.includes(text));
        return ctx.fail(pushFailure(timed ? 'push-timeout' : 'push-failed', pushed.error.message));
      }
      if (pushed.kind !== 'ok') return panic(causeOf(pushed));
      if (pushed.value.code !== 0) {
        const text = `${pushed.value.stdout}\n${pushed.value.stderr}`;
        return ctx.fail(pushFailure(pushWord(text), pushed.value.stderr));
      }
      await ctx.use(
        GATE_BRANCH.test(branch) ? untracked(input, branch) : tracked(input, sha, branch),
      );
    });
}
