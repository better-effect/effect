import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import { refusedToApp } from './gh-login.ts';
import { apiCallOf } from './gh-kind.ts';
import type { GhRun } from './gh-tools.ts';

export interface AppSideInput {
  readonly userExec: Exec;
  readonly actor: () => string | undefined;
}

const UPDATE_BRANCH: Readonly<RegExp> = Object.freeze(/\/pulls\/\d+\/update-branch$/u);
const ME = '@me';
const PUSH_FILTER = '.permissions.push';
const ENQUEUE = 'enqueuePullRequest';
const USER_PULL_VERBS: readonly string[] = Object.freeze(['create', 'merge']);
const REFUSED: readonly TrackerError['class'][] = Object.freeze([
  'credentials-lost',
  'permission-denied',
  'invalid-transition',
]);

export function needsUser(args: readonly string[]): boolean {
  const [group, verb = ''] = args;
  if ((group === 'pr' && USER_PULL_VERBS.includes(verb)) || args.includes(ME)) return true;
  const path = apiCallOf(args)?.path;
  if (path === undefined) return false;
  if (path === 'graphql') return args.some((arg) => arg.includes(ENQUEUE));
  return path === 'user' || UPDATE_BRANCH.test(path) || args.includes(PUSH_FILTER);
}

export function splitRun(app: GhRun, user: GhRun): GhRun {
  return (args, options) => {
    if (needsUser(args)) return user(args, options);
    return op<{ errors: TrackerError }>('github-app-or-user')(async (ctx) => {
      const done = await ctx.use(asResult(app(args, options)));
      if (done.kind === 'ok') return done.value;
      if (done.kind !== 'failure') return panic(causeOf(done));
      const { error } = done;
      return REFUSED.includes(error.class) && refusedToApp(error.message)
        ? ctx.use(user(args, options))
        : ctx.fail(error);
    });
  };
}
