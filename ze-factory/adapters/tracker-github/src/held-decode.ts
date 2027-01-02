import { isRecord } from '@better-effect/kernel/guards';
import type { AuthorTrust } from '@better-effect/tools-pick';
import type { DatedBlocker, TrackerComment } from '@better-effect/zf-model';
import type { HeldItem, HeldItems } from '@better-effect/zf-ports';
import { toComment } from './author-decode.ts';
import {
  errorPathsOf,
  fullIDOf,
  loginOf,
  nodesOf,
  repositoryOf,
  touches,
  wholeNodesOf,
} from './graph-ids.ts';
import { numberField, recordField, textField } from './row-fields.ts';
import type { Row } from './row-fields.ts';
import { toIssue } from './tracker-decode.ts';

export const HELD_COMMENTS = 100;
export const HELD_BLOCKERS = 20;

export type Learn = (id: number, node: string) => void;

function namesOf(row: Row, key: string, field: string): readonly string[] | undefined {
  const nodes = wholeNodesOf(recordField(row, key));
  const names = nodes?.flatMap((node) => {
    const name = textField(node, field);
    return name === undefined ? [] : [name];
  });
  return names?.length === nodes?.length ? names : undefined;
}

function named(
  names: readonly string[],
  field: string,
): readonly Readonly<Record<string, string>>[] {
  return names.map((name) => ({ [field]: name }));
}

export function restComment(node: unknown): Row | undefined {
  if (!isRecord(node)) return undefined;
  return {
    id: fullIDOf(node['fullDatabaseId']),
    html_url: node['url'],
    user: { login: loginOf(recordField(node, 'author')) },
    author_association: node['authorAssociation'],
    created_at: node['createdAt'],
    updated_at: node['updatedAt'],
    body: node['body'],
  };
}

function stateOf(row: Row): 'open' | 'closed' {
  const state = textField(row, 'state') ?? textField(row, 'pullState');
  return state === undefined || state === 'OPEN' ? 'open' : 'closed';
}

function totalOf(connection: Row | undefined): number | undefined {
  return connection === undefined ? undefined : numberField(connection, 'totalCount');
}

export function commentRowsOf(
  connection: Row | undefined,
  trust: AuthorTrust,
  learn: Learn,
): readonly TrackerComment[] | undefined {
  const comments: TrackerComment[] = [];
  for (const node of nodesOf(connection)) {
    const comment = toComment(restComment(node), trust);
    if (comment === undefined) return undefined;
    const id = isRecord(node) ? textField(node, 'id') : undefined;
    if (id !== undefined) learn(comment.id, id);
    comments.push(comment);
  }
  return comments;
}

export function commentsOf(
  row: Row,
  trust: AuthorTrust,
  learn: Learn,
): readonly TrackerComment[] | undefined {
  const connection = recordField(row, 'comments');
  const total = totalOf(connection);
  if (total === undefined || total > HELD_COMMENTS) return undefined;
  const comments = commentRowsOf(connection, trust, learn);
  return comments?.length === total ? comments : undefined;
}

function blockerOf(node: unknown): DatedBlocker | undefined {
  if (!isRecord(node)) return undefined;
  const number = numberField(node, 'number');
  if (number === undefined) return undefined;
  const labels = namesOf(node, 'labels', 'name');
  if (labels === undefined) return undefined;
  const closedAt = textField(node, 'closedAt');
  return {
    number,
    open: node['state'] === 'OPEN',
    labels,
    ...(closedAt === undefined ? {} : { closedAt }),
  };
}

export function blockersOf(row: Row): readonly DatedBlocker[] | undefined {
  const connection = recordField(row, 'blockedBy');
  const total = totalOf(connection);
  if (total === undefined || total > HELD_BLOCKERS) return undefined;
  const blockers: DatedBlocker[] = [];
  for (const node of nodesOf(connection)) {
    const blocker = blockerOf(node);
    if (blocker === undefined) return undefined;
    blockers.push(blocker);
  }
  return blockers.length === total ? blockers : undefined;
}

export function heldItemOf(row: unknown, trust: AuthorTrust, learn: Learn): HeldItem | undefined {
  if (!isRecord(row)) return undefined;
  const labels = namesOf(row, 'labels', 'name');
  const assignees = namesOf(row, 'assignees', 'login');
  if (labels === undefined || assignees === undefined) return undefined;
  const issue = toIssue({
    number: row['number'],
    id: fullIDOf(row['fullDatabaseId']),
    title: row['title'],
    html_url: row['url'],
    state: stateOf(row),
    labels: named(labels, 'name'),
    body: row['body'],
    created_at: row['createdAt'],
    assignees: named(assignees, 'login'),
  });
  if (issue === undefined) return undefined;
  const blockers = blockersOf(row);
  return {
    issue,
    comments: commentsOf(row, trust, learn),
    ...(blockers === undefined ? {} : { blockers }),
  };
}

export function heldItemsOf(
  output: string,
  numbers: readonly number[],
  trust: AuthorTrust,
  learn: Learn,
): HeldItems | undefined {
  const repository = repositoryOf(output);
  if (repository === undefined) return undefined;
  const errors = errorPathsOf(output);
  const found = new Map<number, HeldItem>();
  for (const n of numbers) {
    const alias = `i${String(n)}`;
    if (touches(errors, ['repository', alias])) continue;
    const item = heldItemOf(repository[alias], trust, learn);
    if (item?.issue.number === n) found.set(n, item);
  }
  return found;
}
