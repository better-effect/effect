import { op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import type { PullRequestPort } from '@better-effect/zf-ports';
import { BODY_FILE, ghTools, trimmed } from './gh-tools.ts';
import type { GhContext } from './gh-tools.ts';
import { decodeAll, toThread, unreadable } from './tracker-decode.ts';

export type ReviewThreadMethods = Pick<
  PullRequestPort,
  'reviewThreads' | 'replyThread' | 'resolveThread' | 'unresolveThread' | 'convertToDraft'
>;

const LOGIN = '(.author.login // "")';
const LOGIN_OR_BOT = `(${LOGIN}+(if .author.__typename=="Bot" then "[bot]" else "" end))`;
const REPLY_MUTATION =
  'mutation($id:ID!,$body:String!){addPullRequestReviewThreadReply(input:{pullRequestReviewThreadId:$id,body:$body}){comment{id}}}';
const RESOLVE_MUTATION =
  'mutation($id:ID!){resolveReviewThread(input:{threadId:$id}){thread{id isResolved}}}';
const UNRESOLVE_MUTATION =
  'mutation($id:ID!){unresolveReviewThread(input:{threadId:$id}){thread{id isResolved}}}';
const DRAFT_MUTATION =
  'mutation($id:ID!){convertPullRequestToDraft(input:{pullRequestId:$id}){pullRequest{isDraft}}}';

function threadsFilter(bots: boolean): string {
  const shape = `{author:${bots ? LOGIN_OR_BOT : LOGIN},body:(.body // ""),createdAt:(.createdAt // "")}`;
  return `.data.repository.pullRequest.reviewThreads.nodes[]|{id,isResolved,path,first:(.first.nodes[0]|${shape}),recent:[.recent.nodes[]|${shape}]}`;
}

function threadsQuery(owner: string, name: string, pr: number, bots: boolean): string {
  const comment = `author{login${bots ? ' __typename' : ''}} body createdAt`;
  return `query($endCursor:String){repository(owner:"${owner}",name:"${name}"){pullRequest(number:${String(pr)}){reviewThreads(first:100,after:$endCursor){nodes{id isResolved path first:comments(first:1){nodes{${comment}}} recent:comments(last:20){nodes{${comment}}}} pageInfo{hasNextPage endCursor}}}}}`;
}

export function githubReviewThreads(context: GhContext): ReviewThreadMethods {
  const { api, owner, name, read, call, withBody, done, rows } = ghTools(context);
  const bots = Object.keys(context.trust.actsFor ?? {}).length > 0;
  const mutate = (query: string, id: string): ReturnType<typeof call> =>
    call(['api', 'graphql', '-f', `query=${query}`, '-f', `id=${id}`]);
  return {
    reviewThreads: (pr) =>
      rows(
        'review threads',
        [
          'api',
          'graphql',
          '--paginate',
          '-f',
          `query=${threadsQuery(owner, name, pr, bots)}`,
          '--jq',
          threadsFilter(bots),
        ],
        (lines) => decodeAll(lines, (line) => toThread(line, context.trust)),
      ),
    replyThread: (thread, body) =>
      done(
        withBody(
          [
            'api',
            'graphql',
            '-f',
            `query=${REPLY_MUTATION}`,
            '-f',
            `id=${thread}`,
            '-F',
            `body=@${BODY_FILE}`,
          ],
          body,
        ),
      ),
    resolveThread: (thread) => done(mutate(RESOLVE_MUTATION, thread)),
    unresolveThread: (thread) => done(mutate(UNRESOLVE_MUTATION, thread)),
    convertToDraft: (pr) =>
      op<{ errors: TrackerError }>('convert-to-draft')(async (ctx) => {
        const id = trimmed(
          await ctx.use(read(['api', `${api}/pulls/${String(pr)}`, '--jq', '.node_id'])),
        );
        if (id === '') return ctx.fail(unreadable('pull request node id', true));
        await ctx.use(mutate(DRAFT_MUTATION, id));
      }),
  };
}
