import { FLOWS, WORKFLOWS } from '@better-effect/tools-pick/workflows';
import type { Flow } from '@better-effect/tools-pick/workflows';
import type { ReactNode } from 'react';
import { priorityOf } from '../model/workflow.ts';
import type { Workspace, WorkRow } from '../model/workflow.ts';
import { journeyLink, issueLink } from './runners.tsx';
import { link, list, sinceAt, table } from './ui.tsx';

const PAGE_SIZE = 40;
const LABELS: Readonly<Record<string, string>> = Object.freeze({
  plan: 'Plan',
  'plan-review': 'Plan review',
  red: 'Red · Write tests',
  'red-review': 'Review tests',
  green: 'Green · Fix code',
  'code-review': 'Code review',
  merge: 'Merge',
  decide: 'Decide',
  approval: 'Human approval',
  'no stage': 'No stage',
});
export const FLOW_TEXT: Readonly<Record<Flow, string>> = Object.freeze({
  Delivery:
    'Intake includes new requests and work missing its stage label. Select any stage to see its items.',
  Process:
    'These tasks improve how the factory works. The diagram shows the usual checks. GitHub does not track each one separately.',
  Decision:
    'Two AI reviewers vote separately. If they agree, a person checks their choice. If they disagree, the owner decides.',
  'System change':
    'These changes affect the checks that protect the factory. A person must merge the approved change.',
  Tracking: 'Epics, tracking pages and shared logs are outside the worker queue.',
  Unclassified:
    'The labels do not tell us which path this work follows. Check the latest comments for progress.',
});
export function stageName(stage: string): string {
  return LABELS[stage] ?? stage;
}
export function href(tab: string, fields: Record<string, string> = {}): string {
  return `?${new URLSearchParams(fields).toString()}#/${tab}`;
}
export function jump(
  tab: string,
  title: ReactNode,
  fields: Record<string, string> = {},
  cls = '',
): ReactNode {
  return (
    <a className={cls} href={href(tab, fields)}>
      {title}
    </a>
  );
}
export function flowName(params: URLSearchParams): Flow {
  return FLOWS.find((f) => f === params.get('flow')) ?? 'Delivery';
}
export function pathOf(flow: Flow): readonly string[] {
  return flow === 'Unclassified' ? [] : WORKFLOWS[flow].stages;
}
export function countText(count: number): string {
  return String(count);
}
export function itemCount(count: number): string {
  return count === 1 ? '1 item' : `${countText(count)} items`;
}
export function stamp(at: number, now: number): ReactNode {
  return <>{sinceAt(at, now)} ago</>;
}
export function readNote(ws: Workspace, now: number): ReactNode {
  if (ws.catalog !== undefined && ws.catalogError !== true) return null;
  const note = ws.catalogError === true ? 'Issue refresh failed. ' : '';
  const pending =
    ws.catalogError === true
      ? 'Showing linked PRs only.'
      : 'Reading open issues… Showing linked PRs only.';
  return (
    <p className="meta">
      {note}
      {ws.catalog === undefined ? (
        pending
      ) : (
        <>Showing previous data from {stamp(ws.catalog.at, now)}</>
      )}
    </p>
  );
}
function reasons(r: WorkRow): ReactNode {
  return r.reasons.length > 0 ? <span className="danger">{r.reasons.join(' · ')}</span> : '—';
}
function subject({ issue, pulls }: WorkRow): ReactNode {
  if (issue !== undefined)
    return (
      <>
        {issueLink(issue.number)} {issue.title}
      </>
    );
  const pr = pulls[0];
  if (pr === undefined) return '—';
  return (
    <>
      {link(pr.url, `#${countText(pr.number)}`)}
      {journeyLink(pr.number)} {pr.title}
    </>
  );
}
function pullLinks({ pulls }: WorkRow): ReactNode {
  if (pulls.length === 0) return '—';
  return list(
    pulls.map((p) => (
      <>
        {link(p.url, `#${countText(p.number)}`)}
        {journeyLink(p.number)}
      </>
    )),
    ' ',
  );
}
function cellsOf(r: WorkRow): readonly ReactNode[] {
  const { issue } = r;
  return [
    <span className="subject">{subject(r)}</span>,
    stageName(r.stage),
    issue === undefined ? '—' : priorityOf(issue),
    reasons(r),
    pullLinks(r),
    issue === undefined ? '—' : countText(issue.blockedBy),
    issue === undefined ? '—' : countText(issue.blocking),
  ];
}
export function workTable(
  rows: readonly WorkRow[],
  page: number,
  tab: string,
  params: URLSearchParams,
): ReactNode {
  if (rows.length === 0) return <p className="empty">No work matches these filters.</p>;
  const end = Math.ceil(rows.length / PAGE_SIZE);
  const index = Math.max(1, Math.min(end, Number.isSafeInteger(page) ? page : 1));
  const move = (i: number, label: string): ReactNode =>
    jump(tab, label, { ...Object.fromEntries(params), page: String(i) });
  const pager =
    end > 1 ? (
      <div className="pager">
        {index > 1 ? move(index - 1, '← Previous') : ''} {countText(index)} / {countText(end)}{' '}
        {index < end ? move(index + 1, 'Next →') : ''}
      </div>
    ) : (
      ''
    );
  return (
    <>
      {table(
        ['Issue / PR', 'Stage', 'Priority', 'Needs attention', 'PRs', 'Dependencies', 'Blocks'],
        rows.slice((index - 1) * PAGE_SIZE, index * PAGE_SIZE).map((r) => cellsOf(r)),
      )}
      {pager}
    </>
  );
}
export function ranked(rows: readonly WorkRow[], ws: Workspace): WorkRow[] {
  const order = ws.catalog?.priorities ?? [];
  const rank = (r: WorkRow): number => {
    const i = r.issue === undefined ? -1 : order.indexOf(`priority:${priorityOf(r.issue)}`);
    return i < 0 ? order.length : i;
  };
  return rows.toSorted((a, b) => {
    const delta = Number(b.reasons.length > 0) - Number(a.reasons.length > 0);
    if (delta !== 0) return delta;
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return (b.issue?.blocking ?? 0) - (a.issue?.blocking ?? 0);
  });
}
