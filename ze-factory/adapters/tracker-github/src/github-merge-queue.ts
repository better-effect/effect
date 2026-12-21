import { op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { TrackerError } from '@better-effect/zf-model';
import type { MergeQueuePort } from '@better-effect/zf-ports';
import { ghTools } from './gh-tools.ts';
import type { GhContext } from './gh-tools.ts';
import { textField, toQueueState, unreadable } from './tracker-decode.ts';

const QUEUE_QUERY =
  'query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){state headRefOid mergeQueueEntry{state} timelineItems(last:50,itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT,REMOVED_FROM_MERGE_QUEUE_EVENT]){nodes{__typename ... on AddedToMergeQueueEvent{createdAt} ... on RemovedFromMergeQueueEvent{createdAt reason beforeCommit{oid}}}}}}}';
const ENQUEUE_MUTATION =
  'mutation($id:ID!,$sha:GitObjectID!){enqueuePullRequest(input:{pullRequestId:$id,expectedHeadOid:$sha}){mergeQueueEntry{state}}}';

export function githubMergeQueue(context: GhContext): MergeQueuePort {
  const { repository } = context;
  const { owner, name, read, call, decoded, headOf } = ghTools(context);
  return {
    queueState: (pr) =>
      decoded(
        'queue state',
        [
          'api',
          'graphql',
          '-f',
          `query=${QUEUE_QUERY}`,
          '-f',
          `o=${owner}`,
          '-f',
          `r=${name}`,
          '-F',
          `n=${String(pr)}`,
          '--jq',
          '.data.repository.pullRequest',
        ],
        toQueueState,
      ),
    queuePull: (pr) =>
      op<{ errors: TrackerError }>('queue-pull')(async (ctx) => {
        const sha = await ctx.use(headOf(pr));
        await ctx.use(
          call(['pr', 'merge', String(pr), '-R', repository, '--auto', '--match-head-commit', sha]),
        );
      }),
    enqueuePull: (pr) =>
      op<{ errors: TrackerError }>('enqueue-pull')(async (ctx) => {
        await ctx.use(call(['pr', 'merge', String(pr), '-R', repository, '--disable-auto']));
        const view = await ctx.use(
          read(['pr', 'view', String(pr), '-R', repository, '--json', 'id,headRefOid']),
        );
        const parsed = parseJson(view);
        const row = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : undefined;
        const id = row === undefined ? undefined : textField(row, 'id');
        const sha = row === undefined ? undefined : textField(row, 'headRefOid');
        if (id === undefined || sha === undefined)
          return ctx.fail(unreadable('pull request id', true));
        await ctx.use(
          call([
            'api',
            'graphql',
            '-f',
            `query=${ENQUEUE_MUTATION}`,
            '-f',
            `id=${id}`,
            '-f',
            `sha=${sha}`,
          ]),
        );
      }),
  };
}
