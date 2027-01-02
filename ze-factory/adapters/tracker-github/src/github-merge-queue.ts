import { op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { recordOfJSON } from '@better-effect/tools-io';
import { afterSent } from '@better-effect/zf-model';
import type { TrackerError } from '@better-effect/zf-model';
import type { MergeQueuePort } from '@better-effect/zf-ports';
import { ghTools } from './gh-tools.ts';
import type { GhContext } from './gh-tools.ts';
import { isGroupBranch, toGroupRun, toMergeGroupRun, toQueueState } from './queue-decode.ts';
import { decodeAll, textField, unreadable } from './tracker-decode.ts';

const QUEUE_QUERY =
  'query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){state headRefOid mergeQueueEntry{state} timelineItems(last:50,itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT,REMOVED_FROM_MERGE_QUEUE_EVENT]){nodes{__typename ... on AddedToMergeQueueEvent{createdAt} ... on RemovedFromMergeQueueEvent{createdAt reason beforeCommit{oid}}}}}}}';
const GROUP_RUN_LIMIT = 50;
const PAGE_LIMIT = 100;
const TIME_TEXT: Readonly<RegExp> = Object.freeze(/^[0-9TZ:.+-]+$/u);
const GROUP_RUN_FILTER =
  '.workflow_runs[] | select((.head_branch // "") | test("^gh-readonly-queue/.+/pr-[0-9]+-[0-9a-f]{40}$")) | {id, head_branch, head_sha, status, conclusion, created_at, updated_at}';
const ENQUEUE_MUTATION =
  'mutation($id:ID!,$sha:GitObjectID!){enqueuePullRequest(input:{pullRequestId:$id,expectedHeadOid:$sha}){mergeQueueEntry{state}}}';

function groupJq(pr: number, removedAt: string): string {
  const pick = `select((.head_branch // "") | test("^gh-readonly-queue/.+/pr-${String(pr)}-")) | select(.created_at <= "${removedAt}")`;
  const shape = '{name: (.name // ""), conclusion: (.conclusion // "pending"), runId: .id}';
  const found = `(max_by(.created_at) | .head_branch) as $newest | limit(${String(GROUP_RUN_LIMIT)}; .[] | select(.head_branch == $newest) | ${shape})`;
  return `.workflow_runs as $all | [$all[] | ${pick}] as $hits | if ($hits | length) == 0 and ($all | length) >= ${String(PAGE_LIMIT)} then {notFound: ($all | length)} else ($hits | ${found}) end`;
}

export function githubMergeQueue(context: GhContext): MergeQueuePort {
  const { repository } = context;
  const { api, owner, name, read, call, decoded, rows, pagedRows, headOf } = ghTools(context);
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
    groupRuns: (pr, removedAt) =>
      op<{ errors: TrackerError }>('group-runs')(async (ctx) => {
        if (!TIME_TEXT.test(removedAt))
          return ctx.fail(unreadable('the time of the removal', false));
        return await ctx.use(
          rows(
            'merge group runs',
            [
              'api',
              `${api}/actions/runs?event=merge_group&per_page=100&created=%3C%3D${encodeURIComponent(removedAt)}`,
              '--jq',
              groupJq(pr, removedAt),
            ],
            (lines) => decodeAll(lines, toGroupRun),
            (lines) =>
              lines.some((line) => isRecord(line) && 'notFound' in line)
                ? `the merge group run of PR #${String(pr)} is not among the newest ${String(PAGE_LIMIT)} merge group runs`
                : undefined,
          ),
        );
      }),
    mergeGroupRuns: (since) =>
      op<{ errors: TrackerError }>('merge-group-runs')(async (ctx) => {
        if (!TIME_TEXT.test(since)) return ctx.fail(unreadable('the start of the runs', false));
        const created = encodeURIComponent(`>=${since}`);
        return await ctx.use(
          pagedRows(
            'runs of the merge groups',
            `${api}/actions/runs?event=merge_group&per_page=100&created=${created}`,
            (lines) => decodeAll(lines.filter(isGroupBranch), toMergeGroupRun),
            GROUP_RUN_FILTER,
          ),
        );
      }),
    queuePull: (pr, head) =>
      op<{ errors: TrackerError }>('queue-pull')(async (ctx) => {
        const sha = head ?? (await ctx.use(headOf(pr)));
        await ctx.use(
          call(['pr', 'merge', String(pr), '-R', repository, '--auto', '--match-head-commit', sha]),
        );
      }),
    enqueuePull: (pr, head) =>
      op<{ errors: TrackerError }>('enqueue-pull')(async (ctx) => {
        await ctx.use(call(['pr', 'merge', String(pr), '-R', repository, '--disable-auto']));
        const view = await ctx.use(
          afterSent(read(['pr', 'view', String(pr), '-R', repository, '--json', 'id,headRefOid'])),
        );
        const row = recordOfJSON(view);
        const id = row === undefined ? undefined : textField(row, 'id');
        const sha = head ?? (row === undefined ? undefined : textField(row, 'headRefOid'));
        if (id === undefined || sha === undefined)
          return ctx.fail(unreadable('pull request id', true));
        await ctx.use(
          afterSent(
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
          ),
        );
      }),
  };
}
