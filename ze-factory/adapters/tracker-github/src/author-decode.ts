import { isRecord } from '@better-effect/kernel/guards';
import { actingLogin, isTrustedAuthor } from '@better-effect/tools-pick';
import type { AuthorTrust } from '@better-effect/tools-pick';
import type { TrackerComment, TrackerReview } from '@better-effect/zf-model';
import type { IssueStanding } from '@better-effect/zf-ports';
import { numberField, recordField, textField, textOrEmpty } from './row-fields.ts';
import type { Row } from './row-fields.ts';

function authorOf(row: Row): string {
  const user = recordField(row, 'user');
  return user === undefined ? '' : textOrEmpty(user, 'login');
}

export function trustedOf(row: unknown, trust: AuthorTrust): boolean {
  if (!isRecord(row)) return false;
  const association = textField(row, 'author_association') ?? 'NONE';
  return isTrustedAuthor({ login: authorOf(row), association }, trust);
}

export function toComment(row: unknown, trust: AuthorTrust): TrackerComment | undefined {
  if (!isRecord(row)) return undefined;
  const id = numberField(row, 'id');
  const created = textField(row, 'created_at');
  if (id === undefined || created === undefined) return undefined;
  return {
    id,
    url: textOrEmpty(row, 'html_url'),
    author: actingLogin(authorOf(row), trust),
    createdAt: created,
    updatedAt: textField(row, 'updated_at') ?? created,
    body: textOrEmpty(row, 'body'),
    trusted: trustedOf(row, trust),
  };
}

export function toIssueStanding(row: unknown, trust: AuthorTrust): IssueStanding | undefined {
  if (!isRecord(row)) return undefined;
  const state = textField(row, 'state');
  const author = authorOf(row);
  if (state === undefined || author === '') return undefined;
  return {
    open: state === 'open',
    reopened: textField(row, 'state_reason') === 'reopened',
    author: actingLogin(author, trust),
    trusted: trustedOf(row, trust),
  };
}

export function toReview(row: unknown, trust: AuthorTrust): TrackerReview | undefined {
  if (!isRecord(row)) return undefined;
  const id = numberField(row, 'id');
  if (id === undefined) return undefined;
  return {
    id,
    author: actingLogin(authorOf(row), trust),
    state: textOrEmpty(row, 'state'),
    commitId: textOrEmpty(row, 'commit_id'),
    body: textOrEmpty(row, 'body'),
    submittedAt: textOrEmpty(row, 'submitted_at'),
    url: textOrEmpty(row, 'html_url'),
    trusted: trustedOf(row, trust),
  };
}
