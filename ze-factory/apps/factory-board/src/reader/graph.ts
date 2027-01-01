import { closedIssueOf } from '@better-effect/zf-process-rules';
import { BOARD_CONFIG, DAY_MS } from '../config.ts';
import type { PullFacts } from '../model/types.ts';
import { graphOf, issuesOf, rateLimited } from './answers.ts';
import type { GraphAnswer } from './answers.ts';
import type { ReadFailure } from './types.ts';
import { waitUntilOf } from './wire.ts';
import type { Wire } from './wire.ts';

function aliasOf(number: number): string {
  const id = String(number);
  return `i${id}: issue(number: ${id}) { number title labels(first: 20) { nodes { name } } }`;
}

function queryOf(numbers: readonly number[], since: string): string {
  return [
    'query($owner: String!, $name: String!, $search: String!) {',
    'repository(owner: $owner, name: $name) {',
    'pullRequests(states: OPEN, first: 100) { totalCount nodes { number title url isDraft updatedAt body headRefOid author { __typename login } labels(first: 20) { nodes { name } } closingIssuesReferences(first: 5) { nodes { number title labels(first: 20) { nodes { name } } } } commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes { __typename ... on CheckRun { name status conclusion } ... on StatusContext { context state description } } } } } } } } }',
    `sweepLog: issues(labels: ["${BOARD_CONFIG.sweepLogLabel}"], states: OPEN, first: 1) { nodes { number } }`,
    ...numbers.map(aliasOf),
    '}',
    `opened:search(query:"repo:${BOARD_CONFIG.repo} is:issue created:>=${since}",type:ISSUE,first:1){issueCount}`,
    `closed:search(query:"repo:${BOARD_CONFIG.repo} is:issue is:closed closed:>=${since}",type:ISSUE,first:1){issueCount}`,
    `done:search(query:"repo:${BOARD_CONFIG.repo} is:issue is:closed reason:completed closed:>=${since}",type:ISSUE,first:100){issueCount nodes{... on Issue{number}}}`,
    `parked:search(query:"repo:${BOARD_CONFIG.repo} is:issue is:open label:priority:P3 sort:created-asc",type:ISSUE,first:1){issueCount nodes{... on Issue{createdAt}}}`,
    'waiting: search(query: $search, type: ISSUE, first: 1) { issueCount }',
    '}',
  ].join('\n');
}

function issuesQueryOf(numbers: readonly number[]): string {
  return [
    'query($owner: String!, $name: String!) {',
    'repository(owner: $owner, name: $name) {',
    ...numbers.map(aliasOf),
    '}',
    '}',
  ].join('\n');
}

type Posted = { readonly kind: 'ok'; readonly body: unknown } | ReadFailure;

async function postGraph(
  wire: Wire,
  query: string,
  variables: Readonly<Record<string, string | undefined>>,
  now: number,
): Promise<Posted> {
  const reply = await wire.send(`${wire.root}/graphql`, {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  if (reply.kind !== 'ok') return reply;
  if (rateLimited(reply.body)) {
    return { kind: 'limit', status: reply.status, resetAt: waitUntilOf(reply.headers, now) };
  }
  return { kind: 'ok', body: reply.body };
}

async function graphRead(
  wire: Wire,
  numbers: readonly number[],
  now: number,
): Promise<GraphAnswer | ReadFailure> {
  const { repo, waitLabel } = BOARD_CONFIG;
  const [owner, name] = repo.split('/');
  const search = `repo:${repo} is:issue is:open label:"${waitLabel}"`;
  const since = new Date(now - DAY_MS).toISOString().replace('.000Z', 'Z');
  const posted = await postGraph(wire, queryOf(numbers, since), { owner, name, search }, now);
  if (posted.kind !== 'ok') return posted;
  const answer = graphOf(posted.body, numbers, since);
  return typeof answer === 'string' ? { kind: 'answer', message: answer } : answer;
}

export function closesOf(pulls: readonly PullFacts[]): readonly number[] {
  return pulls
    .filter((pull) => pull.closing.length === 0)
    .flatMap((pull) => closedIssueOf(pull.body) ?? []);
}

async function closingFollowUp(
  wire: Wire,
  graph: GraphAnswer,
  asked: readonly number[],
  now: number,
): Promise<GraphAnswer | ReadFailure> {
  const missing = [...new Set(closesOf(graph.pulls))]
    .filter((number) => !asked.includes(number))
    .toSorted((a, b) => a - b);
  if (missing.length === 0) return graph;
  const [owner, name] = BOARD_CONFIG.repo.split('/');
  const posted = await postGraph(wire, issuesQueryOf(missing), { owner, name }, now);
  if (posted.kind !== 'ok') return posted;
  const answer = issuesOf(posted.body, missing);
  return typeof answer === 'string'
    ? { kind: 'answer', message: answer }
    : { ...graph, issues: [...graph.issues, ...answer] };
}

export async function graphWithClosing(
  wire: Wire,
  numbers: readonly number[],
  now: number,
): Promise<GraphAnswer | ReadFailure> {
  const graph = await graphRead(wire, numbers, now);
  return graph.kind === 'ok' ? closingFollowUp(wire, graph, numbers, now) : graph;
}
