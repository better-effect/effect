import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import type { IssueTrackerPort, ParentIssue, SubIssue } from '@better-effect/zf-ports';
import { ghTools } from './gh-tools.ts';
import type { GhContext } from './gh-tools.ts';
import { textField, numberField, recordField } from './row-fields.ts';
import type { Row } from './row-fields.ts';
import { decodeAll } from './tracker-decode.ts';

const FINISHED =
  '.[] | select(.pull_request == null and .sub_issues_summary.total > 0 and .sub_issues_summary.total == .sub_issues_summary.completed) | {number,title,body:(.body // ""),labels:[.labels[].name],subIssues:.sub_issues_summary.total}';
const CHILDREN = '.[] | {number,state,state_reason,closed_at,repository_url,sub_issues_summary}';

function positive(row: Row, key: string): number | undefined {
  const n = numberField(row, key);
  return n !== undefined && Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

function parentOf(input: unknown): ParentIssue | undefined {
  if (!isRecord(input)) return undefined;
  const number = positive(input, 'number');
  const subIssues = positive(input, 'subIssues');
  const title = textField(input, 'title');
  const body = textField(input, 'body');
  const labels = input['labels'];
  if (
    number === undefined ||
    subIssues === undefined ||
    title === undefined ||
    body === undefined ||
    !isArray(labels) ||
    !labels.every(isString)
  )
    return undefined;
  return { number, title, body, labels, subIssues };
}
function openCount(row: Row): number | undefined {
  const summary = recordField(row, 'sub_issues_summary');
  if (!summary) return undefined;
  const total = numberField(summary, 'total');
  const completed = numberField(summary, 'completed');
  if (
    total === undefined ||
    completed === undefined ||
    !Number.isSafeInteger(total) ||
    !Number.isSafeInteger(completed) ||
    completed < 0 ||
    completed > total
  )
    return undefined;
  return total - completed;
}
function reasonOf(row: Row): SubIssue['reason'] {
  const reason = textField(row, 'state_reason');
  if (reason === 'not_planned') return 'not planned';
  return reason === 'duplicate' || reason === 'completed' ? reason : undefined;
}
function statusOf(row: Row) {
  const state = textField(row, 'state');
  if (state === 'open') return { open: true, reason: undefined };
  const reason = reasonOf(row);
  if (state !== 'closed' || reason === undefined) return undefined;
  const closedAt = textField(row, 'closed_at');
  return { open: false, reason, ...(closedAt === undefined ? {} : { closedAt }) };
}
function childOf(input: unknown, local: string): SubIssue | undefined {
  if (!isRecord(input)) return undefined;
  const number = positive(input, 'number');
  const openBelow = openCount(input);
  const repository = /^https:\/\/[^/]+\/(?:api\/v3\/)?repos\/([a-z0-9-]+\/[\w.-]+)$/iu.exec(
    textField(input, 'repository_url') ?? '',
  )?.[1];
  const status = statusOf(input);
  if (number === undefined || openBelow === undefined || repository === undefined || !status)
    return undefined;
  return {
    number,
    ...status,
    ...(openBelow === 0 ? {} : { openBelow }),
    ...(repository.toLowerCase() === local.toLowerCase() ? {} : { repository }),
  };
}

export function subIssueReads(
  context: GhContext,
): Pick<IssueTrackerPort, 'finishedParents' | 'subIssues'> {
  const { api, pagedRows } = ghTools(context);
  return {
    finishedParents: () =>
      pagedRows(
        'finished parents',
        `${api}/issues?state=open&per_page=100`,
        (lines) => decodeAll(lines, parentOf),
        FINISHED,
      ),
    subIssues: (n) =>
      pagedRows(
        'sub-issues',
        `${api}/issues/${String(n)}/sub_issues?per_page=100`,
        (lines) => decodeAll(lines, (row) => childOf(row, context.repository)),
        CHILDREN,
      ),
  };
}
