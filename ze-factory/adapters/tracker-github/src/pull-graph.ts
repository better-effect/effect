import { isRecord } from '@better-effect/kernel/guards';
import type { AuthorTrust } from '@better-effect/tools-pick';
import type {
  PullCheck,
  PullSnapshot,
  TrackerComment,
  TrackerReview,
} from '@better-effect/zf-model';
import { modelOfMessage } from '@better-effect/zf-model';
import { toComment, toReview } from './author-decode.ts';
import { restComment } from './held-decode.ts';
import { fullIDOf, loginOf, nodesOf, repositoryOf } from './graph-ids.ts';
import { numberField, recordField, textField, textOrEmpty } from './row-fields.ts';
import type { Row } from './row-fields.ts';
import { decodeAll, toChecks, toCommit, toPull, toStatuses } from './tracker-decode.ts';
import type { PullBase, WorkCommit } from './tracker-decode.ts';

export const PULL_PAGE = 100;
const AUTHOR = 'author{login __typename} authorAssociation';
const REVIEW_COMMENTS = `comments(first:${String(PULL_PAGE)}){totalCount nodes{fullDatabaseId url ${AUTHOR} createdAt updatedAt body}}`;
const REVIEWS = `reviews(first:${String(PULL_PAGE)}){totalCount nodes{fullDatabaseId ${AUTHOR} state commit{oid} body submittedAt url ${REVIEW_COMMENTS}}}`;
const RECENT = `recent:commits(last:${String(PULL_PAGE)}){nodes{commit{message parents{totalCount}}}}`;
const CONTEXTS = `contexts(first:${String(PULL_PAGE)}){totalCount nodes{__typename ... on CheckRun{name conclusion status detailsUrl url} ... on StatusContext{context state targetUrl}}}`;
const HEAD = `head:commits(last:1){nodes{commit{oid statusCheckRollup{${CONTEXTS}}}}}`;
const PULL_FIELDS = `number title url body isDraft state mergeable mergeStateStatus headRefName headRefOid headRepository{nameWithOwner} ${AUTHOR} mergedAt closedAt ${REVIEWS} ${RECENT} ${HEAD}`;

const MERGEABLE: Readonly<Record<string, string>> = Object.freeze({
  MERGEABLE: 'true',
  CONFLICTING: 'false',
});

export function pullQuery(n: number): string {
  return `query($o:String!,$r:String!){repository(owner:$o,name:$r){pullRequest(number:${String(n)}){${PULL_FIELDS}}}}`;
}

function lower(row: Row, key: string): string | undefined {
  return textField(row, key)?.toLowerCase();
}

function full(connection: Row | undefined): readonly unknown[] | undefined {
  if (connection === undefined) return undefined;
  const nodes = nodesOf(connection);
  return numberField(connection, 'totalCount') === nodes.length ? nodes : undefined;
}

function baseOf(row: Row, trust: AuthorTrust): PullBase | undefined {
  const state = textOrEmpty(row, 'state');
  return toPull(
    {
      number: row['number'],
      title: row['title'],
      html_url: row['url'],
      body: row['body'],
      draft: row['isDraft'],
      merged: state === 'MERGED',
      state: state === 'OPEN' ? 'open' : 'closed',
      mergeable_state: lower(row, 'mergeStateStatus'),
      head: {
        ref: row['headRefName'],
        sha: row['headRefOid'],
        repo: { full_name: recordField(row, 'headRepository')?.['nameWithOwner'] },
      },
      user: { login: loginOf(recordField(row, 'author')) },
      author_association: row['authorAssociation'],
      merged_at: row['mergedAt'],
      closed_at: row['closedAt'],
    },
    trust,
  );
}

function mergeableOf(row: Row): string {
  return MERGEABLE[textOrEmpty(row, 'mergeable')] ?? 'unknown';
}

function reviewRow(node: unknown): Row | undefined {
  if (!isRecord(node)) return undefined;
  return {
    id: fullIDOf(node['fullDatabaseId']),
    user: { login: loginOf(recordField(node, 'author')) },
    author_association: node['authorAssociation'],
    state: node['state'],
    commit_id: recordField(node, 'commit')?.['oid'],
    body: node['body'],
    submitted_at: node['submittedAt'],
    html_url: node['url'],
  };
}

interface Reviewed {
  readonly reviews: readonly TrackerReview[];
  readonly comments: readonly TrackerComment[];
}

function reviewedOf(row: Row, trust: AuthorTrust): Reviewed | undefined {
  const nodes = full(recordField(row, 'reviews'));
  if (nodes === undefined) return undefined;
  const reviews = decodeAll(nodes, (node) => toReview(reviewRow(node), trust));
  const lists = nodes.map((node) =>
    isRecord(node) ? full(recordField(node, 'comments')) : undefined,
  );
  if (reviews === undefined || lists.some((list) => list === undefined)) return undefined;
  const comments = decodeAll(
    lists.flatMap((list) => list ?? []),
    (node) => toComment(restComment(node), trust),
  );
  if (comments === undefined) return undefined;
  return { reviews, comments: comments.toSorted((a, b) => a.id - b.id) };
}

function commitsOf(row: Row): readonly WorkCommit[] | undefined {
  return decodeAll(nodesOf(recordField(row, 'recent')), (node) => {
    const commit = isRecord(node) ? recordField(node, 'commit') : undefined;
    if (commit === undefined) return undefined;
    const parents = recordField(commit, 'parents');
    return toCommit({
      message: commit['message'],
      parents: parents === undefined ? undefined : parents['totalCount'],
    });
  });
}

function checkRow(node: Row): Row {
  return {
    name: node['name'],
    conclusion: lower(node, 'conclusion'),
    status: lower(node, 'status'),
    html_url: node['url'],
    details_url: node['detailsUrl'],
  };
}

function statusRow(node: Row): Row {
  return { context: node['context'], state: lower(node, 'state'), target_url: node['targetUrl'] };
}

function checksOf(row: Row, headSha: string): readonly PullCheck[] | undefined {
  const [first] = nodesOf(recordField(row, 'head'));
  const commit = isRecord(first) ? recordField(first, 'commit') : undefined;
  if (commit === undefined || textField(commit, 'oid') !== headSha) return undefined;
  const rollup = recordField(commit, 'statusCheckRollup');
  if (rollup === undefined) return commit['statusCheckRollup'] === null ? [] : undefined;
  const nodes = full(recordField(rollup, 'contexts'));
  if (nodes === undefined) return undefined;
  const records = nodes.filter(isRecord);
  const runs = toChecks(records.filter((n) => n['__typename'] === 'CheckRun').map(checkRow));
  const statuses = toStatuses(
    records.filter((n) => n['__typename'] === 'StatusContext').map(statusRow),
  );
  return runs === undefined || statuses === undefined ? undefined : [...runs, ...statuses];
}

export function workModelOf(commits: readonly WorkCommit[] | undefined): string | undefined {
  const newest = commits?.findLast((commit) => !commit.merge);
  return newest === undefined ? undefined : modelOfMessage(newest.message);
}

export function graphPullOf(output: string, trust: AuthorTrust): PullSnapshot | undefined {
  const row = recordField(repositoryOf(output) ?? {}, 'pullRequest');
  const base = row === undefined ? undefined : baseOf(row, trust);
  if (row === undefined || base === undefined) return undefined;
  const reviewed = reviewedOf(row, trust);
  const checks = checksOf(row, base.headSha);
  if (reviewed === undefined || checks === undefined) return undefined;
  const workModel = workModelOf(commitsOf(row));
  return {
    ...base,
    mergeable: mergeableOf(row),
    checks,
    reviews: reviewed.reviews,
    reviewComments: reviewed.comments,
    ...(workModel === undefined ? {} : { workModel }),
  };
}
