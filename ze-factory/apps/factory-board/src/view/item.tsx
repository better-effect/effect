import type { ReactNode } from 'react';
import { BOARD_CONFIG } from '../config.ts';
import type { History, Moment, Related } from '../model/history.ts';
import type { Workspace } from '../model/workflow.ts';
import { relatedList } from './item-parts.tsx';
import { timeline } from './item-path.tsx';
import { summary } from './item-summary.tsx';
import type { BoardView } from './route.ts';
import { link } from './ui.tsx';

function pendingPage(id: number, failed: boolean): ReactNode {
  if (!failed) return <p role="status">Reading the history of #{String(id)}…</p>;
  return (
    <p className="cause">
      Could not read #{String(id)}. Check the number or{' '}
      {link(`https://github.com/${BOARD_CONFIG.repo}/issues/${String(id)}`, 'open GitHub ↗')}.
      Retrying automatically.
    </p>
  );
}

function warningNote({ entry, linked, partial }: History, failed: boolean): ReactNode {
  const issue = entry.kind === 'Issue' ? entry : linked;
  const omitted = entry.omitted + (linked?.omitted ?? 0);
  const warnings = [
    failed ? 'Refresh failed. Showing the previous history.' : '',
    partial ? 'The linked record could not be loaded.' : '',
    omitted === 0 ? '' : `${String(omitted)} other GitHub events are not shown.`,
    issue && issue.total > issue.children.length ? 'Showing the first 100 children.' : '',
  ].filter((warning) => warning !== '');
  return warnings.length === 0 ? '' : <p className="meta">{warnings.join(' ')}</p>;
}

function childList(children: readonly Related[]): ReactNode {
  if (children.length === 0) return '';
  return (
    <details>
      <summary>Child issues · {String(children.length)}</summary>
      {relatedList('Open a child journey', children)}
    </details>
  );
}

function eventsOf({ entry, linked }: History): readonly Moment[] {
  return [...entry.events, ...(linked?.events ?? [])].toSorted(
    (left, right) => Date.parse(left.at) - Date.parse(right.at),
  );
}

function recordPage(history: History, ws: Workspace, search: string, now: number): ReactNode {
  const { entry, linked } = history;
  const params = new URLSearchParams(search);
  const events = eventsOf(history);
  const issue = entry.kind === 'Issue' ? entry : linked;
  return (
    <>
      {summary(history, ws, now, events, Number(params.get('moment') ?? '-1'))}
      {warningNote(history, ws.historyError === true)}
      {relatedList('Waiting on', issue?.blockers ?? [])}
      {relatedList('Parent', issue?.parent ? [issue.parent] : [])}
      {relatedList(
        'Related work',
        entry.related.filter((related) => related.number !== linked?.number),
      )}
      {childList(issue?.children ?? [])}
      {timeline(entry, events, params)}
    </>
  );
}

export function itemPage(view: BoardView, ws: Workspace, now: number): ReactNode {
  const id = Number(view.route.card);
  const { history } = ws;
  if (id === 0 || Number.isNaN(id))
    return (
      <p>
        Choose Journey beside an item in <a href="?#/issues">Issues</a> or <a href="?#/prs">PRs</a>{' '}
        to see its history.
      </p>
    );
  return history?.entry.number === id
    ? recordPage(history, ws, view.search, now)
    : pendingPage(id, ws.historyError === true);
}
