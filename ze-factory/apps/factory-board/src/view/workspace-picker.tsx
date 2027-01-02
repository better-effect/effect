import type { ReactNode } from 'react';
import { forecast } from '../model/forecast.ts';
import type { ForecastRow } from '../model/forecast.ts';
import type { FactoryBoardState } from '../model/types.ts';
import type { Catalog, Workspace } from '../model/workflow.ts';
import { pickerOptions } from './picker-flow.tsx';
import { journeyLink, issueLink } from './runners.tsx';
import { link, list } from './ui.tsx';
import { countText, jump, stageName, stamp } from './workspace-parts.tsx';

const SHOWN_PICKS = 10;
const SHOWN_SKIPPED = 3;
const WHY: Readonly<Record<string, string>> = Object.freeze({
  plan: 'Write the plan and define what will prove the change.',
  'plan-review': 'Check the plan and whether new failing tests are necessary.',
  red: 'Write tests that fail before the change.',
  'red-review': 'Verify the failure and freeze the approved test baseline.',
  green: 'Implement the change against the approved tests.',
  'code-review': 'Review the implementation, current head and checks.',
  merge: 'Check the approved head and queue an eligible change.',
  decide: 'Two AI reviewers vote independently.',
  approval: 'A person accepts or rejects an agreed decision.',
});

function pickLinks(row: ForecastRow): ReactNode {
  const prs = list(
    row.pulls.map((p) => {
      const failed = p.failedChecks ?? 0;
      const checks = failed > 0 ? <small> · {countText(failed)} failed</small> : '';
      return (
        <span>
          {link(p.url, `PR #${countText(p.number)}`)}
          {journeyLink(p.number)}
          {checks}
        </span>
      );
    }),
    ' ',
  );
  const issue = row.issue === undefined ? '' : issueLink(row.issue.number);
  const title = row.issue?.title ?? row.pulls[0]?.title ?? '';
  return (
    <div className="pick-links">
      {prs}
      {issue}
      <b>{title}</b>
    </div>
  );
}
function guidanceOf({ skip, priority }: ForecastRow): string {
  if (skip !== 'No stage label') return '';
  return priority === 'hotfix'
    ? ' · A free runner checks history first. A new unblocked hotfix without a PR enters planning after verification.'
    : ' · A free runner checks history for a recoverable stage. Ordinary backlog waits for intake.';
}
function skippedRow(row: ForecastRow): ReactNode {
  return (
    <li className="skipped">
      <span>Skip</span>
      <div>
        {pickLinks(row)}
        <small>
          {stageName(row.stage)} · {row.skip ?? ''}
          {guidanceOf(row)}
        </small>
      </div>
      <code>{row.priority}</code>
    </li>
  );
}
function skipGroup(label: string, items: readonly ForecastRow[]): ReactNode {
  const missing = items.filter((i) => i.stage === 'no stage').length;
  const summary = missing === 0 ? '' : ` · ${countText(missing)} without a stage`;
  return (
    <details>
      <summary>
        {label} · {countText(items.length)}
        {summary}
      </summary>
      <ol className="picks">{list(items.map((row): ReactNode => skippedRow(row)))}</ol>
    </details>
  );
}
function skippedList(rows: readonly ForecastRow[], catalog: Catalog): ReactNode {
  if (rows.length === 0) return '';
  const priority = (r: ForecastRow): number => {
    const index = catalog.priorities.indexOf(`priority:${r.priority}`);
    return index < 0 ? catalog.priorities.length : index;
  };
  const sorted = rows.toSorted((a, b) =>
    priority(a) !== priority(b) ? priority(a) - priority(b) : b.pulls.length - a.pulls.length,
  );
  const groups = new Map<string, ForecastRow[]>();
  for (const row of sorted) {
    const label = row.priority;
    const group = groups.get(label) ?? [];
    group.push(row);
    groups.set(label, group);
  }
  return (
    <section className="bypass">
      <strong>Skipped · {countText(rows.length)}</strong>
      <p className="meta">
        Already in progress or missing a requirement. Expand a priority for the reason on each item.
      </p>
      <div>{list([...groups].map(([label, items]): ReactNode => skipGroup(label, items)))}</div>
    </section>
  );
}
function verifiedLabel(catalog: Catalog): string {
  if (catalog.verified !== true) return 'First estimate · Checking who is busy and what is blocked';
  const idle = catalog.poolSize ?? 0;
  if (idle === 0) return 'Estimate only · No free workers reported';
  return `Checked for ${countText(idle)} idle ${idle === 1 ? 'worker' : 'workers'}`;
}
function rankFacts(row: ForecastRow): string {
  const { issue } = row;
  if (issue === undefined) return '';
  const facts = [row.pulls.length > 0 ? 'Open PR' : 'No PR', `Blocks ${countText(issue.blocking)}`];
  if (issue.held === true) facts.push('Waiting for room in the next stage');
  if (issue.checked !== true && issue.blockedBy > 0) facts.push('Dependency check required');
  if (issue.checked !== true && issue.claimRef === true) facts.push('Claim needs verification');
  if (issue.createdAt !== undefined) facts.push(`Opened ${issue.createdAt.slice(0, 10)}`);
  if (issue.eligible !== undefined) facts.push(`Can take this · ${issue.eligible.join(', ')}`);
  return facts.join(' · ');
}
function pickItem(row: ForecastRow, rank: number, confirmed: boolean): ReactNode {
  const action = row.repair < 2 ? 'Fix failing CI' : (WHY[row.stage] ?? 'Inspect issue history');
  const first = confirmed && rank === 1;
  const badge = first ? <b className="good">Next</b> : '';
  return (
    <li className={first ? 'first-pick' : ''}>
      <div className="rank">
        {countText(rank)}
        {badge}
      </div>
      <div>
        {pickLinks(row)}
        <div className="pick-action">
          <strong>{stageName(row.stage)}</strong> · {action}
        </div>
        <div className="why-pick">
          {row.issue?.explanation ?? 'Picker order'} · {rankFacts(row)}
        </div>
      </div>
      <code>{row.priority}</code>
    </li>
  );
}
function noList(ws: Workspace): ReactNode {
  return ws.catalogError === true ? (
    <p className="cause">Issue list unavailable. Retrying shortly.</p>
  ) : (
    <p role="status">Reading open issues and PRs…</p>
  );
}
function noCandidate(count: number, confirmed: boolean): ReactNode {
  if (count > 0) return '';
  return confirmed ? (
    <p>No tasks passed the picker checks.</p>
  ) : (
    <p>Waiting for the picker to check the list.</p>
  );
}
function firstPicks(
  ready: readonly ForecastRow[],
  skipped: readonly ForecastRow[],
  confirmed: boolean,
): readonly ReactNode[] {
  const picks = ready
    .slice(0, SHOWN_PICKS)
    .map((row, i): ReactNode => pickItem(row, i + 1, confirmed));
  const gray = skipped
    .filter((row) => row.priority === 'hotfix' || row.repair < 2)
    .slice(0, SHOWN_SKIPPED)
    .map((row): ReactNode => skippedRow(row));
  return [...picks.slice(0, 1), ...gray, ...picks.slice(1)];
}
function remainingList(ready: readonly ForecastRow[], confirmed: boolean): ReactNode {
  if (ready.length <= SHOWN_PICKS) return '';
  return (
    <details>
      <summary>Remaining candidates · {countText(ready.length - SHOWN_PICKS)}</summary>
      <ol className="picks">
        {list(
          ready
            .slice(SHOWN_PICKS)
            .map((r, i): ReactNode => pickItem(r, i + SHOWN_PICKS + 1, confirmed)),
        )}
      </ol>
    </details>
  );
}
function uncheckedList(pending: readonly ForecastRow[], confirmed: boolean): ReactNode {
  if (pending.length === 0) return '';
  return (
    <details open={!confirmed}>
      <summary>Not checked yet · {countText(pending.length)}</summary>
      <p>
        These tasks have a place in the initial sort. The picker has not confirmed that a worker can
        take them.
      </p>
      <ol className="picks">{list(pending.map((r, i): ReactNode => pickItem(r, i + 1, false)))}</ol>
    </details>
  );
}
function unlinkedList(unmatched: readonly ForecastRow[]): ReactNode {
  if (unmatched.length === 0) return '';
  return (
    <details>
      <summary>PRs outside the picker report · {countText(unmatched.length)}</summary>
      <ol className="picks">{list(unmatched.map((r) => <li>{pickLinks(r)}</li>))}</ol>
    </details>
  );
}
export function sharedOrder(
  state: FactoryBoardState,
  ws: Workspace,
  now: number,
  params: URLSearchParams,
): ReactNode {
  const { catalog } = ws;
  if (catalog === undefined) return noList(ws);
  const rows = forecast(state, catalog);
  const confirmed = catalog.verified === true;
  const ready = rows.filter((r) => r.skip === undefined && r.issue?.checked === true);
  const pending = rows.filter(
    (r) => r.issue !== undefined && r.skip === undefined && r.issue.checked !== true,
  );
  const skipped = rows.filter((r) => r.issue !== undefined && r.skip !== undefined);
  const show = params.get('skipped') !== 'hide';
  const toggle = jump('picker', show ? 'Hide skipped' : 'Show skipped', {
    ...pickerOptions(params),
    skipped: show ? 'hide' : 'show',
  });
  return (
    <>
      <div className="bar">
        <h2>Expected order · {confirmed ? countText(ready.length) : 'checking…'}</h2>
        {toggle}
      </div>
      <p className="meta">
        {verifiedLabel(catalog)} · {countText(skipped.length)} skipped · Issues read{' '}
        {stamp(catalog.at, now)}
      </p>
      {noCandidate(ready.length, confirmed)}
      <ol className="picks">{list(firstPicks(ready, show ? skipped : [], confirmed))}</ol>
      {remainingList(ready, confirmed)}
      {uncheckedList(pending, confirmed)}
      {show ? (
        <>
          {skippedList(skipped, catalog)}
          {unlinkedList(rows.filter((r) => r.issue === undefined))}
        </>
      ) : (
        ''
      )}
    </>
  );
}
