import { isArray, isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { AuthorTrust, Blocker } from '@better-effect/tools-pick';
import type {
  BodyEdit,
  BodyHistory,
  CreatedIssue,
  GroupRun,
  IssueRef,
  IssueSnapshot,
  PullCheck,
  PullSnapshot,
  QueueEvent,
  QueueState,
  ReviewThread,
  ThreadComment,
  FailureClass,
} from '@better-effect/zf-model';
import { ExecError, TrackerError } from '@better-effect/zf-model';
import type { ExecOutput, PullLabels } from '@better-effect/zf-ports';
import { trustedOf } from './author-decode.ts';
import { numberField, recordField, textField, textOrEmpty } from './row-fields.ts';
import type { Row } from './row-fields.ts';

export { numberField, textField };
export type { Row };

export type PullBase = Omit<PullSnapshot, 'checks' | 'reviews' | 'reviewComments'>;

const STATUS_TEXT: Readonly<RegExp> = Object.freeze(/HTTP (\d{3})/u);
const RATE_LIMIT_TEXT: Readonly<RegExp> = Object.freeze(/rate limit/iu);
const UNREACHABLE_TEXT: Readonly<RegExp> = Object.freeze(/ENOTFOUND|ECONNREFUSED/u);
const LOST_ANSWER_TEXT: Readonly<RegExp> = Object.freeze(
  /timed out|connection reset|TLS handshake|ETIMEDOUT|ECONNRESET/iu,
);
const GRAPHQL_REFUSED_TEXT: Readonly<RegExp> = Object.freeze(
  /"type"\s*:\s*"(?:NOT_FOUND|UNPROCESSABLE)"|Could not resolve to an? /u,
);
const GRAPHQL_FORBIDDEN_TEXT: Readonly<RegExp> = Object.freeze(
  /"type"\s*:\s*"FORBIDDEN"|Resource not accessible by integration/u,
);
const RUN_LINK: Readonly<RegExp> = Object.freeze(/\/runs\/(\d+)/u);
const SERVER_ERROR_FIRST = 500;
const SERVER_ERROR_LAST = 599;

export function unreadable(what: string, write: boolean): TrackerError {
  return new TrackerError({
    message: `unreadable gh output: ${what}`,
    class: 'unrecognized',
    status: undefined,
    write,
  });
}

export function statusOf(text: string): number | undefined {
  const found = STATUS_TEXT.exec(text);
  const digits = found?.[1];
  return digits === undefined ? undefined : Number(digits);
}

function textOf(failure: ExecOutput | ExecError): string {
  return failure instanceof ExecError ? failure.message : `${failure.stderr}\n${failure.stdout}`;
}

function lostAnswer(write: boolean): FailureClass {
  return write ? 'ambiguous-write' : 'outage';
}

function byStatus(status: number, text: string, write: boolean): FailureClass {
  switch (status) {
    case 401:
      return 'credentials-lost';
    case 403:
      return RATE_LIMIT_TEXT.test(text) ? 'rate-limited' : 'permission-denied';
    case 429:
      return 'rate-limited';
    case 409:
      return 'stale';
    case 422:
      return 'invalid-transition';
    default:
      return status >= SERVER_ERROR_FIRST && status <= SERVER_ERROR_LAST
        ? lostAnswer(write)
        : 'unrecognized';
  }
}

function byText(text: string, write: boolean): FailureClass {
  if (RATE_LIMIT_TEXT.test(text)) return 'rate-limited';
  if (UNREACHABLE_TEXT.test(text)) return 'outage';
  if (LOST_ANSWER_TEXT.test(text)) return lostAnswer(write);
  if (GRAPHQL_FORBIDDEN_TEXT.test(text)) return 'permission-denied';
  if (write && GRAPHQL_REFUSED_TEXT.test(text)) return 'invalid-transition';
  return write ? 'ambiguous-write' : 'unrecognized';
}

export function classOf(failure: ExecOutput | ExecError, write: boolean): FailureClass {
  if (failure instanceof ExecError && failure.reason === 'timeout') return lostAnswer(write);
  const text = textOf(failure);
  const status = statusOf(text);
  if (status === undefined) return byText(text, write);
  const known = byStatus(status, text, write);
  return known === 'unrecognized' ? byText(text, write) : known;
}

function namesOf(row: Row, key: string, field: string): readonly string[] {
  const value = row[key];
  if (!isArray(value)) return [];
  return value.flatMap((entry) => {
    if (typeof entry === 'string') return [entry];
    const name = isRecord(entry) ? textField(entry, field) : undefined;
    return name === undefined ? [] : [name];
  });
}

export function linesOf(output: string): readonly unknown[] | undefined {
  const rows: unknown[] = [];
  for (const line of output.split('\n')) {
    if (line.trim() === '') continue;
    const parsed = parseJson(line);
    if (parsed.kind !== 'ok') return undefined;
    rows.push(parsed.value);
  }
  return rows;
}

export function decodeAll<A>(
  rows: readonly unknown[],
  decode: (row: unknown) => A | undefined,
): readonly A[] | undefined {
  const decoded: A[] = [];
  for (const row of rows) {
    const one = decode(row);
    if (one === undefined) return undefined;
    decoded.push(one);
  }
  return decoded;
}

export function toPullLabels(row: unknown): PullLabels | undefined {
  if (!isRecord(row) || !('pull_request' in row)) return undefined;
  const number = numberField(row, 'number');
  if (number === undefined) return undefined;
  return {
    number,
    state: row['state'] === 'closed' ? 'closed' : 'open',
    body: textOrEmpty(row, 'body'),
    labels: namesOf(row, 'labels', 'name'),
  };
}

export function toIssue(row: unknown): IssueSnapshot | undefined {
  if (!isRecord(row)) return undefined;
  const number = numberField(row, 'number');
  const restID = numberField(row, 'id');
  if (number === undefined || restID === undefined) return undefined;
  return {
    number,
    restId: restID,
    title: textOrEmpty(row, 'title'),
    url: textOrEmpty(row, 'html_url'),
    state: row['state'] === 'closed' ? 'closed' : 'open',
    labels: namesOf(row, 'labels', 'name'),
    body: textOrEmpty(row, 'body'),
    createdAt: textOrEmpty(row, 'created_at'),
    assignees: namesOf(row, 'assignees', 'login'),
  };
}

function headRepositoryOf(head: Row | undefined): string {
  const repo = head === undefined ? undefined : recordField(head, 'repo');
  return repo === undefined ? '' : textOrEmpty(repo, 'full_name');
}

function pullState(row: Row): PullBase['state'] {
  if (row['merged'] === true) return 'merged';
  return row['state'] === 'closed' ? 'closed' : 'open';
}

export function toPull(row: unknown, trust: AuthorTrust): PullBase | undefined {
  if (!isRecord(row)) return undefined;
  const number = numberField(row, 'number');
  const head = recordField(row, 'head');
  const branch = head === undefined ? undefined : textField(head, 'ref');
  const headSha = head === undefined ? undefined : textField(head, 'sha');
  if (number === undefined || branch === undefined || headSha === undefined) return undefined;
  return {
    number,
    title: textOrEmpty(row, 'title'),
    url: textOrEmpty(row, 'html_url'),
    body: textOrEmpty(row, 'body'),
    draft: row['draft'] === true,
    state: pullState(row),
    mergeable: typeof row['mergeable'] === 'boolean' ? String(row['mergeable']) : 'unknown',
    mergeState: textOrEmpty(row, 'mergeable_state'),
    branch,
    headSha,
    headRepository: headRepositoryOf(head),
    trusted: trustedOf(row, trust),
    ...mergedAtOf(row),
  };
}

function mergedAtOf(row: Row): { readonly mergedAt?: string; readonly closedAt?: string } {
  const merged = textField(row, 'merged_at');
  const closed = textField(row, 'closed_at');
  return {
    ...(merged === undefined ? {} : { mergedAt: merged }),
    ...(closed === undefined ? {} : { closedAt: closed }),
  };
}

export interface ListedPull {
  readonly number: number;
  readonly state: 'open' | 'closed' | 'merged';
  readonly closedAt: string;
  readonly mergedAt?: string;
  readonly headRepository: string;
}

function listedState(text: string | undefined): ListedPull['state'] | undefined {
  if (text === 'OPEN') return 'open';
  if (text === 'CLOSED') return 'closed';
  return text === 'MERGED' ? 'merged' : undefined;
}

export function toListedPull(row: unknown): ListedPull | undefined {
  if (!isRecord(row)) return undefined;
  const number = numberField(row, 'number');
  const state = listedState(textField(row, 'state'));
  if (number === undefined || state === undefined) return undefined;
  const merged = textField(row, 'mergedAt');
  return {
    number,
    state,
    closedAt: textOrEmpty(row, 'closedAt'),
    headRepository: textOrEmpty(row, 'headRepository'),
    ...(merged === undefined ? {} : { mergedAt: merged }),
  };
}

function toCheck(row: unknown): PullCheck | undefined {
  if (!isRecord(row)) return undefined;
  const name = textField(row, 'name');
  if (name === undefined) return undefined;
  const link = textField(row, 'html_url') ?? textOrEmpty(row, 'details_url');
  const run = RUN_LINK.exec(textOrEmpty(row, 'details_url') + link)?.[1];
  return {
    name,
    status: textField(row, 'conclusion') ?? textOrEmpty(row, 'status'),
    link,
    runId: run === undefined ? null : Number(run),
  };
}

function toStatus(row: unknown): PullCheck | undefined {
  if (!isRecord(row)) return undefined;
  const name = textField(row, 'context');
  const state = textField(row, 'state');
  if (name === undefined || state === undefined) return undefined;
  const link = textOrEmpty(row, 'target_url');
  const run = RUN_LINK.exec(link)?.[1];
  return { name, status: state, link, runId: run === undefined ? null : Number(run) };
}

export function toStatuses(rows: readonly unknown[]): readonly PullCheck[] | undefined {
  return decodeAll(rows, toStatus);
}

export function toChecks(rows: readonly unknown[]): readonly PullCheck[] | undefined {
  return decodeAll(rows, toCheck);
}

export interface WorkCommit {
  readonly message: string;
  readonly merge: boolean;
}

export function toCommit(row: unknown): WorkCommit | undefined {
  if (!isRecord(row)) return undefined;
  const message = textField(row, 'message');
  const parents = numberField(row, 'parents');
  return message === undefined
    ? undefined
    : { message, merge: parents !== undefined && parents > 1 };
}

export function toThreadID(row: unknown): string | undefined {
  return isRecord(row) ? textField(row, 'id') : undefined;
}

function toThreadComment(row: unknown): ThreadComment | undefined {
  return isRecord(row)
    ? {
        author: textOrEmpty(row, 'author'),
        body: textOrEmpty(row, 'body'),
        createdAt: textOrEmpty(row, 'createdAt'),
      }
    : undefined;
}

export function toThread(row: unknown): ReviewThread | undefined {
  if (!isRecord(row)) return undefined;
  const id = textField(row, 'id');
  const recent = row['recent'];
  const first = toThreadComment(row['first']);
  if (id === undefined || first === undefined || !isArray(recent)) return undefined;
  const comments = decodeAll(recent, toThreadComment);
  if (comments === undefined) return undefined;
  return {
    id,
    isResolved: row['isResolved'] === true,
    path: textOrEmpty(row, 'path'),
    first,
    recent: comments,
  };
}

export function toBodyEdit(row: unknown): BodyEdit | undefined {
  if (!isRecord(row)) return undefined;
  const editedAt = textField(row, 'editedAt');
  return editedAt === undefined ? undefined : { editedAt, text: textOrEmpty(row, 'text') };
}

export function toBodyHistory(value: unknown): BodyHistory | undefined {
  if (!isRecord(value)) return undefined;
  const list = value['edits'];
  const edits = isArray(list) ? decodeAll(list, toBodyEdit) : undefined;
  return edits === undefined
    ? undefined
    : { totalCount: numberField(value, 'totalCount') ?? edits.length, edits };
}

function toQueueEvent(row: unknown): QueueEvent | undefined {
  if (!isRecord(row)) return undefined;
  const at = textField(row, 'createdAt');
  if (at === undefined) return undefined;
  const before = recordField(row, 'beforeCommit');
  return {
    kind: row['__typename'] === 'RemovedFromMergeQueueEvent' ? 'removed' : 'added',
    at,
    reason: textField(row, 'reason') ?? null,
    beforeSha: before === undefined ? null : (textField(before, 'oid') ?? null),
  };
}

export function toGroupRun(row: unknown): GroupRun | undefined {
  if (!isRecord(row)) return undefined;
  const name = textField(row, 'name');
  const conclusion = textField(row, 'conclusion');
  if (name === undefined || conclusion === undefined) return undefined;
  return { name, conclusion, runId: numberField(row, 'runId') ?? null };
}

export function toQueueState(value: unknown): QueueState | undefined {
  if (!isRecord(value)) return undefined;
  const state = textField(value, 'state');
  const headSha = textField(value, 'headRefOid');
  if (state === undefined || headSha === undefined) return undefined;
  const entry = recordField(value, 'mergeQueueEntry');
  const timeline = recordField(value, 'timelineItems');
  const nodes = timeline === undefined ? [] : timeline['nodes'];
  const events = decodeAll(isArray(nodes) ? nodes : [], toQueueEvent);
  if (events === undefined) return undefined;
  return {
    state,
    headSha,
    entry: entry === undefined ? null : (textField(entry, 'state') ?? null),
    events,
  };
}

export function toBlocker(row: unknown): Blocker | undefined {
  if (!isRecord(row)) return undefined;
  const number = numberField(row, 'number');
  if (number === undefined) return undefined;
  return {
    number,
    open: row['state'] === 'open',
    labels: namesOf(row, 'labels', 'name'),
  };
}

export function toCreatedIssue(row: unknown): CreatedIssue | undefined {
  if (!isRecord(row)) return undefined;
  const number = numberField(row, 'number');
  const createdAt = textField(row, 'created_at');
  if (number === undefined || createdAt === undefined) return undefined;
  return {
    number,
    title: textOrEmpty(row, 'title'),
    state: row['state'] === 'closed' ? 'closed' : 'open',
    body: textOrEmpty(row, 'body'),
    createdAt,
  };
}

export function toIssueRef(row: unknown): IssueRef | undefined {
  if (!isRecord(row)) return undefined;
  const number = numberField(row, 'number');
  if (number === undefined) return undefined;
  return {
    number,
    title: textOrEmpty(row, 'title'),
    state: textOrEmpty(row, 'state'),
    labels: namesOf(row, 'labels', 'name'),
  };
}
