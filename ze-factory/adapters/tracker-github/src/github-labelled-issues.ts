import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { op } from '@better-effect/kernel';
import type { AuthorTrust } from '@better-effect/tools-pick';
import type { TrackerError } from '@better-effect/zf-model';
import type { IssueTrackerPort, LabelledIssue } from '@better-effect/zf-ports';
import { trustedOf } from './author-decode.ts';
import { ghTools } from './gh-tools.ts';
import type { GhContext } from './gh-tools.ts';
import { numberField, textField, textOrEmpty } from './row-fields.ts';
import type { Row } from './row-fields.ts';
import { decodeAll, unreadable } from './tracker-decode.ts';

const FILTER =
  '.[] | {number, title, body, state, closed_at, labels: [.labels[].name], user: {login: .user.login}, author_association, pull_request: (.pull_request != null)}';

function namesOf(row: Row): readonly string[] {
  const listed = row['labels'];
  return isArray(listed) ? listed.filter(isString) : [];
}

function toLabelled(row: unknown, trust: AuthorTrust): LabelledIssue | undefined {
  if (!isRecord(row)) return undefined;
  const number = numberField(row, 'number');
  const title = textField(row, 'title');
  const state = textField(row, 'state');
  if (number === undefined || title === undefined || state === undefined) return undefined;
  const closedAt = textField(row, 'closed_at');
  return {
    number,
    title,
    body: textOrEmpty(row, 'body'),
    labels: namesOf(row),
    open: state === 'open',
    ...(closedAt === undefined ? {} : { closedAt }),
    trusted: trustedOf(row, trust),
  };
}

const isIssueRow = (row: unknown): boolean => !isRecord(row) || row['pull_request'] !== true;

export function labelledIssuesOf(context: GhContext): IssueTrackerPort['issuesWithLabel'] {
  const { api, pagedRows } = ghTools(context);
  const listed = (query: string) =>
    pagedRows(
      'labelled issues',
      `${api}/issues?${query}&per_page=100`,
      (lines) => decodeAll(lines.filter(isIssueRow), (row) => toLabelled(row, context.trust)),
      FILTER,
    );
  return (label, closedSince) =>
    op<{ errors: TrackerError }>('issues-with-label')(async (ctx) => {
      const from = Date.parse(closedSince);
      if (Number.isNaN(from)) return ctx.fail(unreadable('the time of the close', false));
      const named = `labels=${encodeURIComponent(label)}`;
      const open = await ctx.use(listed(`${named}&state=open`));
      const since = encodeURIComponent(closedSince);
      const closed = await ctx.use(listed(`${named}&state=closed&since=${since}`));
      return [...open, ...closed.filter((issue) => Date.parse(issue.closedAt ?? '') >= from)];
    });
}
