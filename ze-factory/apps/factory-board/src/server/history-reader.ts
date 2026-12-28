import { decodePage } from '../airlocks/decode-page.ts';
import { run } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { NO_TRUSTED_LOGINS, ghCall, issueOfPull, trustFromFile } from '@better-effect/tools-pick';
import type { AuthorTrust } from '@better-effect/tools-pick';
import { parseMarker, markerKeyOfLine } from '@better-effect/zf-process-rules';
import { BOARD_CONFIG } from '../config.ts';
import type { RecordItem, History, Related, Moment } from '../model/history.ts';
import { authorOfNode, isSameRepository, isTrustedNode } from './history-trust.ts';

const query = `query($owner:String!,$repo:String!,$number:Int!,$endCursor:String){
repository(owner:$owner,name:$repo){
issueOrPullRequest(number:$number){
__typename ... on Issue{
number title state url createdAt author{
__typename login}
 labels(first:100){
nodes{
name}
}
 blockedBy(first:100){
totalCount nodes{
number title state url}
}
 subIssuesSummary{
total completed}
 subIssues(first:100){
totalCount nodes{
number title state url}
}
 parent{
number title state url}
 closedByPullRequestsReferences(first:100,includeClosedPrs:true){
nodes{
number title state url}
}
 timelineItems(first:100,after:$endCursor){
pageInfo{
hasNextPage endCursor}
 nodes{
...events}
}
}
 ... on PullRequest{
number title state url createdAt author{
__typename login}
 labels(first:100){
nodes{
name}
}
 authorAssociation headRepository{
nameWithOwner}
 isInMergeQueue headRefName headRefOid body isDraft mergeable mergeStateStatus reviewDecision closingIssuesReferences(first:100){
nodes{
number title state url}
}
 commits(last:1){
nodes{
commit{
statusCheckRollup{
state}
}
}
}
 timelineItems(first:100,after:$endCursor){
pageInfo{
hasNextPage endCursor}
 nodes{
...events ... on PullRequestReview{
author{
__typename login}
 authorAssociation body state submittedAt url}
 ... on MergedEvent{
actor{
login}
 createdAt url}
 ... on PullRequestCommit{
commit{
authoredDate author{
name user{
login}
}
 messageHeadline url}
}
 ... on ReadyForReviewEvent{
actor{
login}
 createdAt}
 ... on ConvertToDraftEvent{
actor{
login}
 createdAt}
}
}
}
}
}
}
 fragment events on Node{
... on CrossReferencedEvent{actor{login} createdAt source{... on Issue{number title url} ... on PullRequest{number title url}}}
... on ReferencedEvent{actor{login} createdAt commit{messageHeadline url}}
... on SubIssueAddedEvent{actor{login} createdAt subIssue{number title url}}
... on SubIssueRemovedEvent{actor{login} createdAt subIssue{number title url}}
... on ParentIssueAddedEvent{actor{login} createdAt parent{number title url}}
... on ParentIssueRemovedEvent{actor{login} createdAt parent{number title url}}
... on BlockingAddedEvent{actor{login} createdAt blockedIssue{number title url}}
... on BlockingRemovedEvent{actor{login} createdAt blockedIssue{number title url}}
... on BlockedByAddedEvent{actor{login} createdAt blockingIssue{number title url}}
... on BlockedByRemovedEvent{actor{login} createdAt blockingIssue{number title url}}

__typename ... on IssueComment{
author{
__typename login}
 authorAssociation body createdAt url databaseId}
 ... on LabeledEvent{
actor{
login}
 createdAt label{
name}
}
 ... on UnlabeledEvent{
actor{
login}
 createdAt label{
name}
}
 ... on ClosedEvent{
actor{
login}
 createdAt}
 ... on ReopenedEvent{
actor{
login}
 createdAt}
 ... on RenamedTitleEvent{
actor{
login}
 createdAt previousTitle currentTitle}
 ... on AssignedEvent{
actor{
login}
 createdAt assignee{
... on User{
login}
}
}
}
`;

type Obj = Record<string, unknown>;
function object(v: unknown): Obj {
  return isRecord(v) ? v : {};
}
function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}
function num(v: unknown): number {
  return typeof v === 'number' ? v : 0;
}
function nodes(v: unknown): Obj[] {
  const items = object(v)['nodes'];
  return Array.isArray(items) ? items.filter(isRecord) : [];
}
function related(v: Obj): Related {
  return {
    number: num(v['number']),
    title: str(v['title']),
    url: str(v['url']),
    state: str(v['state']),
  };
}
const actions: Readonly<Record<string, string>> = Object.freeze({
  'plan-ready': 'Submitted a plan',
  'tests-ready': 'Submitted failing tests',
  'implementation-ready': 'Submitted the fix',
  'verdict-approved': 'Approved the work',
  'verdict-changes-requested': 'Requested changes',
  'failed-check': 'Reported a failed check',
  'plan-gap': 'Found a gap in the plan',
  conflict: 'Reported a conflict',
  queued: 'Entered the merge queue',
  'merge-withdrawn': 'Withdrew from merge',
  question: 'Asked a question',
  settled: 'Recorded an answer',
  verified: 'Verified existing work',
});
const names: Readonly<Record<string, string>> = Object.freeze({
  ClosedEvent: 'Closed',
  ReopenedEvent: 'Reopened',
  MergedEvent: 'Merged the pull request',
  ReadyForReviewEvent: 'Requested review',
  ConvertToDraftEvent: 'Returned to draft',
});
function firstText(...texts: string[]): string {
  return texts.find((t) => t !== '') ?? '';
}
function keyOf(trusted: boolean, line: string): ReturnType<typeof markerKeyOfLine> {
  return trusted ? markerKeyOfLine(line) : undefined;
}
function event(v: Obj, entry: Related, trust: AuthorTrust): Moment | undefined {
  const type = str(v['__typename']);
  const commit = object(v['commit']);
  const body = str(v['body']);
  const eventDate = () => str(v['createdAt'] ?? v['submittedAt'] ?? commit['authoredDate']);
  const at = eventDate();
  if (!Number.isFinite(Date.parse(at))) return undefined;
  const author = object(commit['author']);
  const trusted = isTrustedNode(v, trust);
  const actor = firstText(
    str(object(v['actor'])['login']),
    authorOfNode(v, trust),
    str(object(author['user'])['login']),
    str(author['name']),
    'Unknown account',
  );
  const url = firstText(str(v['url'] ?? commit['url']), entry.url);
  const base = { at, actor, url, source: entry.number, note: '' };
  const relationEvent = (): Moment | undefined => {
    const relation = object(
      v['blockedIssue'] ?? v['blockingIssue'] ?? v['source'] ?? v['subIssue'] ?? v['parent'],
    );
    if (num(relation['number']) !== 0) {
      const verb: Readonly<Record<string, string>> = {
        BlockingAddedEvent: 'Now blocks',
        BlockingRemovedEvent: 'No longer blocks',
        BlockedByAddedEvent: 'Now waits for',
        BlockedByRemovedEvent: 'No longer waits for',
        CrossReferencedEvent: 'Mentioned by',
        SubIssueAddedEvent: 'Added child',
        SubIssueRemovedEvent: 'Removed child',
        ParentIssueAddedEvent: 'Added parent',
        ParentIssueRemovedEvent: 'Removed parent',
      };
      return {
        ...base,
        action: `${verb[type] ?? 'Linked'} #${String(relation['number'])}`,
        note: str(relation['title']),
        url: firstText(str(relation['url']), entry.url),
        group: type === 'CrossReferencedEvent' ? 'discussion' : 'stage',
      };
    }
    return undefined;
  };
  const changeEvent = (): Moment | undefined => {
    if (type === 'ReferencedEvent')
      return {
        ...base,
        action: 'Referenced in a commit',
        group: 'code',
        note: str(commit['messageHeadline']),
      };
    if (type === 'PullRequestCommit')
      return {
        ...base,
        action: 'Authored a commit',
        group: 'code',
        note: str(commit['messageHeadline']),
      };
    if (type === 'LabeledEvent' || type === 'UnlabeledEvent') {
      const label = str(object(v['label'])['name']);
      return {
        ...base,
        action: (type === 'LabeledEvent' ? 'Added ' : 'Removed ') + label,
        group: label.startsWith('stage:') && type === 'LabeledEvent' ? 'stage' : 'work',
      };
    }
    return undefined;
  };
  const markerEvent = (): Moment | undefined => {
    if (type === 'AssignedEvent')
      return {
        ...base,
        action: `Assigned ${firstText(str(object(v['assignee'])['login']), 'a contributor')}`,
        group: 'work',
      };
    if (type === 'RenamedTitleEvent')
      return { ...base, action: 'Changed the title', group: 'work', note: str(v['currentTitle']) };
    if (names[type] !== undefined) return { ...base, action: names[type], group: 'stage' };
    if (type !== 'IssueComment' && type !== 'PullRequestReview') return undefined;
    const marker = parseMarker({ id: num(v['databaseId']), createdAt: at, body, trusted });
    if (marker) {
      const actionOf = () => {
        if (marker.kind === 'claim') return `Reserved ${marker.stage}`;
        return marker.kind === 'released'
          ? `Released ${marker.stage} · ${marker.reason}`
          : `Finished a run · ${marker.outcome}`;
      };
      const action = actionOf();
      return {
        ...base,
        actor: marker.worker,
        action,
        group: 'work',
        marker,
        note: `${marker.kind === 'claim' && marker.step !== undefined ? `${marker.step} · ` : ''}Posted by ${actor}`,
      };
    }
    return undefined;
  };
  const recorded = relationEvent() ?? changeEvent();
  if (recorded) return recorded;
  const parsed = markerEvent();
  if (parsed) return parsed;
  if (!['IssueComment', 'PullRequestReview'].includes(type)) return undefined;
  const comment = (): Moment => {
    const first = body.split(/\r?\n/u)[0] ?? '';
    const key = keyOf(trusted, first);
    const worker = /(?:^|\s)(?:worker|reviewer|planner)=([^\s]+)/u.exec(
      body.split('\n', 3).join('\n'),
    )?.[1];
    const known = key !== undefined && key !== 'never';
    const commentGroup = () => (type === 'PullRequestReview' ? 'code' : 'discussion');
    const reviewAction =
      type === 'PullRequestReview'
        ? `Review · ${str(v['state']).replaceAll('_', ' ').toLowerCase()}`
        : 'Commented';
    return {
      ...base,
      actor: known ? (worker ?? actor) : actor,
      action: known ? (actions[key] ?? key.replaceAll('-', ' ')) : reviewAction,
      group: known ? 'work' : commentGroup(),
      note: body.slice(0, 320),
    };
  };
  return comment();
}

export function historyItem(
  pages: unknown,
  trust: AuthorTrust = NO_TRUSTED_LOGINS,
): RecordItem | undefined {
  if (!Array.isArray(pages) || pages.length === 0) return undefined;
  const items = pages.map((page: unknown) =>
    object(object(object(object(page)['data'])['repository'])['issueOrPullRequest']),
  );
  const item = items[0];
  if (
    !item ||
    num(item['number']) === 0 ||
    items.some((i) => i['number'] !== item['number'] || !isRecord(i['timelineItems']))
  )
    return undefined;
  const assemble = (): RecordItem => {
    const info = related(item);
    const kind = item['__typename'] === 'PullRequest' ? 'PR' : 'Issue';
    const start: Moment = {
      actor: firstText(str(object(item['author'])['login']), 'Unknown account'),
      at: str(item['createdAt']),
      action: kind === 'PR' ? 'Opened the pull request' : 'Opened the issue',
      url: info.url,
      source: info.number,
      group: 'stage',
      note: info.title,
    };
    const timeline = items.flatMap((i) => nodes(i['timelineItems']));
    const events = timeline.flatMap((v) => event(v, info, trust) ?? []);
    const children = nodes(item['subIssues']).map(related);
    const summary = object(item['subIssuesSummary']);
    const blockers = nodes(item['blockedBy'])
      .map(related)
      .filter((i) => i.state === 'OPEN');
    const refs = nodes(
      item[kind === 'Issue' ? 'closedByPullRequestsReferences' : 'closingIssuesReferences'],
    ).map(related);
    const tip = object(nodes(item['commits'])[0]?.['commit']);
    const inferred =
      kind === 'PR'
        ? issueOfPull({
            number: info.number,
            branch: str(item['headRefName']),
            headSha: str(item['headRefOid']),
            draft: item['isDraft'] === true,
            body: str(item['body']),
            trusted: isTrustedNode(item, trust),
            sameRepository: isSameRepository(item, BOARD_CONFIG.repo),
          })
        : undefined;
    return {
      ...info,
      kind,
      events: [start, ...events],
      omitted: timeline.length - events.length,
      labels: nodes(item['labels']).map((l) => str(l['name'])),
      related: refs,
      children,
      blockers,
      total:
        num(summary['total']) > 0
          ? num(summary['total'])
          : num(object(item['subIssues'])['totalCount']),
      completed: num(summary['completed']),
      ...(isRecord(item['parent']) ? { parent: related(item['parent']) } : {}),
      ...(inferred !== undefined ? { inferred } : {}),
      draft: item['isDraft'] === true,
      queued: item['isInMergeQueue'] === true,
      checks: str(object(tip['statusCheckRollup'])['state']),
      review: str(item['reviewDecision']),
      mergeable: str(item['mergeable']),
      mergeStatus: str(item['mergeStateStatus']),
    };
  };
  return assemble();
}
async function load(n: number): Promise<RecordItem | undefined> {
  const [owner = '', repo = ''] = BOARD_CONFIG.repo.split('/');
  const result = await run(
    ghCall([
      'api',
      'graphql',
      '--paginate',
      '--slurp',
      '-f',
      `query=${query}`,
      '-f',
      `owner=${owner}`,
      '-f',
      `repo=${repo}`,
      '-F',
      `number=${String(n)}`,
    ]),
  );
  if (result.kind !== 'ok') return undefined;
  const decoded = decodePage(result.value);
  return decoded.kind === 'ok' ? historyItem(decoded.value, trustFromFile()) : undefined;
}
export function historyReader(): (n: number) => Promise<History | undefined> {
  const cache = new Map<number, { until: number; read: Promise<RecordItem | undefined> }>();
  async function read(n: number) {
    const now = Date.now();
    for (const [k, v] of cache) if (v.until <= now) cache.delete(k);
    const found = cache.get(n);
    if (found) return found.read;
    if (cache.size >= 64) return Promise.resolve(undefined);
    const task = load(n);
    cache.set(n, { until: now + 60000, read: task });
    return task;
  }
  return async (n: number): Promise<History | undefined> => {
    const entry = await read(n);
    if (!entry) return undefined;
    const local = entry.related.filter((i) =>
      i.url.startsWith(`https://github.com/${BOARD_CONFIG.repo}/`),
    );
    const relatedNumber = () => {
      if (local.length === 1) return local[0]?.number;
      return entry.related.length === 0 ? entry.inferred : undefined;
    };
    const other = relatedNumber();
    const linked = other !== undefined && other !== n ? await read(other) : undefined;
    return {
      at: Date.now(),
      entry,
      ...(linked && linked.kind !== entry.kind ? { linked } : {}),
      partial: Boolean(other) && (!linked || linked.kind === entry.kind),
    };
  };
}
