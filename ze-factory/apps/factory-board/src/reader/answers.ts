import {
  isArray,
  isBoolean,
  isNumber,
  isRecord,
  propertyOf,
  isString,
} from '@better-effect/kernel/guards';
import { isTrustedAuthor } from '@better-effect/tools-pick/author-trust';
import { actingLogin } from '@better-effect/tools-pick/acting-login';
import { SWEEP_LOG_WINDOW_MS } from '@better-effect/zf-model';
import { BOARD_CONFIG } from '../config.ts';
import { firstDiff, timeOf } from '../model/order.ts';
import type { BoardComment, Flow, CheckState, IssueFacts, PullFacts } from '../model/types.ts';

export interface GraphAnswer {
  readonly flow?: Flow;
  readonly kind: 'ok';
  readonly pulls: readonly PullFacts[];
  readonly issues: readonly IssueFacts[];
  readonly sweepLog: number | undefined;
  readonly questionsWaiting: number | undefined;
  readonly pullsTotal: number | undefined;
}

interface Context {
  readonly name: string;
  readonly state: CheckState;
  readonly description: string | undefined;
}

const GHOST = 'ghost';
const BOT = 'Bot';
const BOT_SUFFIX = '[bot]';
const RATE_LIMITED = 'RATE_LIMITED';
const VERDICT_CHECK = 'review/verdict';
const PASSED_CONCLUSIONS: readonly string[] = Object.freeze(['SUCCESS', 'NEUTRAL', 'SKIPPED']);
const RUNNING_STATES: readonly string[] = Object.freeze(['PENDING', 'EXPECTED']);

function stepOf(current: unknown, key: string): unknown {
  return propertyOf(current, key, (value): value is unknown => value !== undefined);
}

function at<T>(
  value: unknown,
  keys: readonly string[],
  is: (found: unknown) => found is T,
): T | undefined {
  let current: unknown = value;
  for (const key of keys) current = stepOf(current, key);
  return is(current) ? current : undefined;
}

function listOf<T>(
  value: unknown,
  parse: (item: unknown) => T | undefined,
): readonly T[] | undefined {
  if (!isArray(value)) return undefined;
  const items = value.map(parse);
  const found = items.filter((item) => item !== undefined);
  return found.length === items.length ? found : undefined;
}

function textOf(value: unknown, key: string): string | undefined {
  return at(value, [key], isString);
}

function loginOf(value: unknown, key: string): string {
  const login = at(value, [key, 'login'], isString) ?? GHOST;
  const bot = at(value, [key, '__typename'], isString) === BOT && !login.endsWith(BOT_SUFFIX);
  return actingLogin(bot ? `${login}${BOT_SUFFIX}` : login, {
    trustedLogins: [],
    actsFor: BOARD_CONFIG.actsFor,
  });
}

function issueNumberOf(url: string): number | undefined {
  const last = url.split('/').at(-1);
  const number = Number(last);
  return Number.isSafeInteger(number) && number > 0 && String(number) === last ? number : undefined;
}

function trustedComment(value: unknown) {
  const login = at(value, ['user', 'login'], isString) ?? '';
  const association = textOf(value, 'author_association') ?? 'NONE';
  const trusted = isTrustedAuthor(
    { login, association },
    { trustedLogins: [], actsFor: BOARD_CONFIG.actsFor },
  );
  return trusted ? { trusted: true, provenance: { login, association } } : {};
}
function commentOf(value: unknown): BoardComment | undefined {
  const id = at(value, ['id'], isNumber);
  const issue = issueNumberOf(textOf(value, 'issue_url') ?? '');
  const fields = [
    textOf(value, 'body'),
    textOf(value, 'created_at'),
    textOf(value, 'updated_at'),
    textOf(value, 'html_url'),
  ];
  const [body, createdAt, updatedAt, url] = fields;
  if (id === undefined || issue === undefined) return undefined;
  if (body === undefined || createdAt === undefined) return undefined;
  if (updatedAt === undefined || url === undefined) return undefined;
  const trusted = trustedComment(value);
  return {
    id,
    issue,
    author: loginOf(value, 'user'),
    createdAt,
    updatedAt,
    url,
    body,
    ...trusted,
  };
}

export function commentsOf(value: unknown): readonly BoardComment[] | undefined {
  return listOf(value, commentOf);
}

function labelsOf(value: unknown): readonly string[] | undefined {
  return listOf(at(value, ['labels', 'nodes'], isArray), (node) => textOf(node, 'name'));
}

function issueOf(value: unknown): IssueFacts | undefined {
  const number = at(value, ['number'], isNumber);
  const title = textOf(value, 'title');
  const labels = labelsOf(value);
  return number === undefined || title === undefined || labels === undefined
    ? undefined
    : { number, title, labels };
}

function runStateOf(status: string, conclusion: string): CheckState {
  if (status !== 'COMPLETED') return 'running';
  return PASSED_CONCLUSIONS.includes(conclusion) ? 'passed' : 'failed';
}

function statusStateOf(state: string): CheckState {
  if (state === 'SUCCESS') return 'passed';
  return RUNNING_STATES.includes(state) ? 'running' : 'failed';
}

function contextOf(node: unknown): readonly Context[] {
  const kind = textOf(node, '__typename');
  const name = textOf(node, kind === 'CheckRun' ? 'name' : 'context');
  if (name === undefined) return [];
  if (kind === 'CheckRun') {
    const state = runStateOf(textOf(node, 'status') ?? '', textOf(node, 'conclusion') ?? '');
    return [{ name, state, description: undefined }];
  }
  const state = statusStateOf(textOf(node, 'state') ?? '');
  return kind === 'StatusContext'
    ? [{ name, state, description: textOf(node, 'description') }]
    : [];
}

function contextsOf(value: unknown): readonly Context[] {
  const keys = ['commits', 'nodes', '0', 'commit', 'statusCheckRollup', 'contexts', 'nodes'];
  return (at(value, keys, isArray) ?? []).flatMap(contextOf);
}

function headOf(
  value: unknown,
): Pick<PullFacts, 'title' | 'url' | 'updatedAt' | 'body' | 'headSHA'> | undefined {
  const title = textOf(value, 'title');
  const url = textOf(value, 'url');
  const updatedAt = textOf(value, 'updatedAt');
  const body = textOf(value, 'body');
  const headSHA = textOf(value, 'headRefOid');
  if (title === undefined || url === undefined || updatedAt === undefined) return undefined;
  return body === undefined || headSHA === undefined
    ? undefined
    : { title, url, updatedAt, body, headSHA };
}

function pullOf(value: unknown): PullFacts | undefined {
  const head = headOf(value);
  const number = at(value, ['number'], isNumber);
  const draft = at(value, ['isDraft'], isBoolean);
  const labels = labelsOf(value);
  const closing = listOf(at(value, ['closingIssuesReferences', 'nodes'], isArray), issueOf);
  if (head === undefined || number === undefined || draft === undefined) return undefined;
  if (labels === undefined || closing === undefined) return undefined;
  const contexts = contextsOf(value);
  const verdict = contexts.find((context) => context.name === VERDICT_CHECK)?.description;
  const checks = contexts.map(({ name, state }) => ({ name, state }));
  return {
    ...head,
    number,
    author: loginOf(value, 'author'),
    draft,
    labels,
    checks,
    closing,
    verdict,
  };
}

function storedOf(value: unknown): BoardComment | undefined {
  const id = at(value, ['id'], isNumber);
  const issue = at(value, ['issue'], isNumber);
  const keys = ['author', 'createdAt', 'updatedAt', 'url', 'body'];
  const [author, createdAt, updatedAt, url, body] = keys.map((key) => textOf(value, key));
  if (id === undefined || issue === undefined || author === undefined) return undefined;
  if (createdAt === undefined || updatedAt === undefined) return undefined;
  if (url === undefined || body === undefined) return undefined;
  const user = stepOf(value, 'provenance');
  const trust = trustedComment({ user, author_association: stepOf(user, 'association') });
  return { id, issue, author, createdAt, updatedAt, url, body, ...trust };
}

export function storedComments(value: unknown): readonly BoardComment[] {
  return isArray(value) ? value.flatMap((item) => storedOf(item) ?? []) : [];
}

export function storedTime(value: unknown, key: string): number | undefined {
  const found = isRecord(value) ? value[key] : undefined;
  return isNumber(found) ? found : undefined;
}

export function rateLimited(value: unknown): boolean {
  const errors = at(value, ['errors'], isArray) ?? [];
  return errors.some((error) => textOf(error, 'type') === RATE_LIMITED);
}

function failureOf(value: unknown, numbers: readonly number[]): string | undefined {
  const aliases = numbers.map((number) => `i${String(number)}`);
  const errors = (at(value, ['errors'], isArray) ?? []).filter(
    (error) => !aliases.includes(at(error, ['path', '1'], isString) ?? ''),
  );
  return errors.length === 0 ? undefined : (textOf(errors.at(0), 'message') ?? 'GraphQL error');
}

function aliasIssues(repository: unknown, numbers: readonly number[]): readonly IssueFacts[] {
  return numbers.flatMap(
    (number) => issueOf(at(repository, [`i${String(number)}`], isRecord)) ?? [],
  );
}

function repositoryOf(value: unknown, numbers: readonly number[]) {
  return failureOf(value, numbers) ?? at(value, ['data', 'repository'], isRecord);
}

export function issuesOf(
  value: unknown,
  numbers: readonly number[],
): readonly IssueFacts[] | string {
  const repository = repositoryOf(value, numbers);
  if (typeof repository === 'string') return repository;
  return repository === undefined
    ? 'GraphQL answer has no repository'
    : aliasIssues(repository, numbers);
}

function flowOf(value: unknown, since: string | undefined): Flow | undefined {
  const count = (name: string) => at(value, ['data', name, 'issueCount'], isNumber);
  const opened = count('opened');
  const closed = count('closed');
  const p3 = count('parked');
  const totalCompleted = count('done');
  const oldest = at(value, ['data', 'parked', 'nodes', '0', 'createdAt'], isString);
  const nodes = at(value, ['data', 'done', 'nodes'], isArray) ?? [];
  const completed = nodes
    .map((node: unknown) => at(node, ['number'], isNumber))
    .filter((n) => n !== undefined);
  if (
    since === undefined ||
    opened === undefined ||
    closed === undefined ||
    p3 === undefined ||
    totalCompleted === undefined
  )
    return undefined;
  return { opened, closed, p3, oldest, since, completed, totalCompleted };
}
export function graphOf(
  value: unknown,
  numbers: readonly number[],
  since?: string,
): GraphAnswer | string {
  const repository = repositoryOf(value, numbers);
  if (typeof repository === 'string') return repository;
  const flow = flowOf(value, since);
  const pulls = listOf(at(repository, ['pullRequests', 'nodes'], isArray), pullOf);
  if (pulls === undefined) return 'GraphQL answer has no pull requests';
  return {
    kind: 'ok',
    pulls,
    ...(flow ? { flow } : {}),
    issues: aliasIssues(repository, numbers),
    sweepLog: at(repository, ['sweepLog', 'nodes', '0', 'number'], isNumber),
    questionsWaiting: at(value, ['data', 'waiting', 'issueCount'], isNumber),
    pullsTotal: at(repository, ['pullRequests', 'totalCount'], isNumber),
  };
}

function keptAt(comment: BoardComment, sweepLog: number, now: number): boolean {
  const time = timeOf(comment.updatedAt);
  const kept = time >= now - BOARD_CONFIG.storeWindowMs;
  return kept || (comment.issue === sweepLog && time >= now - SWEEP_LOG_WINDOW_MS);
}

export function mergeComments(
  held: readonly BoardComment[],
  fresh: readonly BoardComment[],
  sweepLog: number,
  now: number,
): readonly BoardComment[] {
  const byID = new Map<number, BoardComment>();
  for (const comment of [...held, ...fresh]) {
    const known = byID.get(comment.id);
    if (known === undefined || timeOf(comment.updatedAt) >= timeOf(known.updatedAt)) {
      byID.set(comment.id, comment);
    }
  }
  return [...byID.values()]
    .filter((comment) => keptAt(comment, sweepLog, now))
    .toSorted((a, b) => firstDiff(timeOf(a.updatedAt) - timeOf(b.updatedAt), a.id - b.id));
}
