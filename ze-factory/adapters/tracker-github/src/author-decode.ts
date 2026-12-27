import { isRecord } from '@better-effect/kernel/guards';
import { actingLogin, isTrustedAuthor } from '@better-effect/tools-pick';
import type { AuthorTrust } from '@better-effect/tools-pick';
import type { TrackerComment, TrackerReview } from '@better-effect/zf-model';
import { numberField, recordField, textField, textOrEmpty } from './row-fields.ts';
import type { Row } from './row-fields.ts';

function authorOf(row: Row): string {
  const user = recordField(row, 'user');
  return user === undefined ? '' : textOrEmpty(user, 'login');
}

function associationOf(row: Row): string {
  return textField(row, 'author_association') ?? 'NONE';
}

export function trustedOf(row: unknown, trust: AuthorTrust): boolean {
  if (!isRecord(row)) return false;
  return isTrustedAuthor({ login: authorOf(row), association: associationOf(row) }, trust);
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
    association: associationOf(row),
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
    association: associationOf(row),
  };
}
