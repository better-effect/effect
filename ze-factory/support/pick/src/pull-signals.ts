import { isArray, isRecord } from '@better-effect/kernel/guards';
import type { PullRequest } from './model.ts';

type Row = Readonly<Record<string, unknown>>;

function word(row: Row, key: string): string {
  const value = row[key];
  return typeof value === 'string' ? value : '';
}

const HEAD_QUERY = `query($owner:String!,$name:String!,$endCursor:String){
 repository(owner:$owner,name:$name){
 pullRequests(first:25,after:$endCursor,states:OPEN){
 pageInfo{hasNextPage endCursor}
 nodes{number headRefOid mergeable commits(last:1){nodes{commit{statusCheckRollup{
 contexts(first:100){nodes{... on CheckRun{name status conclusion} ... on StatusContext{context state description}}}
 }}}}}}
 }
}`;
const HEAD_FIELDS =
  '.data.repository.pullRequests.nodes[] | {number,sha:.headRefOid,mergeable,checks:(.commits.nodes[0].commit.statusCheckRollup.contexts.nodes // [])}';
function running(check: Row): boolean {
  const state = word(check, 'state');
  if (state !== '') return state === 'PENDING' || state === 'EXPECTED';
  return word(check, 'status') !== 'COMPLETED';
}
function failed(check: Row): boolean {
  if (running(check)) return false;
  const state = word(check, 'state');
  if (state !== '') return state === 'ERROR' || state === 'FAILURE';
  return !['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(word(check, 'conclusion'));
}
function conflictOf(value: unknown): boolean | undefined {
  if (value === 'CONFLICTING') return true;
  return value === 'MERGEABLE' ? false : undefined;
}
export function withSignals(pull: PullRequest, head: Row | undefined): PullRequest {
  if (
    !head ||
    head['sha'] !== pull.headSha ||
    head['number'] !== pull.number ||
    !isArray(head['checks'])
  )
    return pull;
  const checks = head['checks'].filter(isRecord);
  const ci = checks.filter(
    (check) => check['context'] !== 'review/verdict' && check['name'] !== 'review/verdict',
  );
  const approved = checks.some(
    (check) =>
      check['context'] === 'review/verdict' && word(check, 'description').startsWith('APPROVED'),
  );
  return {
    ...pull,
    signals: {
      approved,
      failed: ci.some(failed),
      running: ci.some(running),
      conflict: conflictOf(head['mergeable']),
    },
  };
}

export function headArgs(repository: string): readonly string[] {
  const [owner, name] = repository.split('/');
  return [
    'api',
    'graphql',
    '--paginate',
    '-f',
    `query=${HEAD_QUERY}`,
    '-f',
    `owner=${owner ?? ''}`,
    '-f',
    `name=${name ?? ''}`,
    '--jq',
    HEAD_FIELDS,
  ];
}
