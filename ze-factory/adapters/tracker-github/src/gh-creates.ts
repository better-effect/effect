import { apiCallOf } from './gh-kind.ts';

const COMMANDS: ReadonlySet<string> = new Set([
  'issue create',
  'issue comment',
  'pr create',
  'pr comment',
  'pr review',
  'pr merge',
]);
const CREATE_PATH: Readonly<RegExp> = Object.freeze(
  /\/(?:comments|reviews|issues|pulls|sub_issues|blocked_by|replies)$/u,
);
const UNLINK_PATH: Readonly<RegExp> = Object.freeze(/\/(?:sub_issue|blocked_by\/\d+)$/u);
const CREATE_MUTATION: Readonly<RegExp> = Object.freeze(
  /\b(?:addComment|addPullRequestReview\w*|addSubIssue|createIssue|createPullRequest|enqueuePullRequest)\s*\(/u,
);
const GRAPHQL = 'graphql';

function closesWithText(args: readonly string[]): boolean {
  return args[0] === 'issue' && args[1] === 'close' && args.includes('--comment');
}

function mergesNothing(args: readonly string[]): boolean {
  return args[0] === 'pr' && args[1] === 'merge' && args.includes('--disable-auto');
}

export function createsContent(args: readonly string[]): boolean {
  const call = apiCallOf(args);
  if (call === undefined) {
    if (mergesNothing(args)) return false;
    return COMMANDS.has(args.slice(0, 2).join(' ')) || closesWithText(args);
  }
  if (call.path === GRAPHQL)
    return args.some((arg) => arg.startsWith('query=') && CREATE_MUTATION.test(arg));
  if (call.method === 'POST') return CREATE_PATH.test(call.path);
  return call.method === 'DELETE' && UNLINK_PATH.test(call.path);
}
