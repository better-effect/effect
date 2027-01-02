import { FLOWS } from '@better-effect/tools-pick/workflows';
import type { ReactNode } from 'react';
import { ruleTodo } from '../model/rules.ts';
import type { FactoryBoardState } from '../model/types.ts';
import { pressureOf, workRows } from '../model/workflow.ts';
import type { Workspace, WorkRow } from '../model/workflow.ts';
import { levelBadge } from './diagnostics.tsx';
import type { BoardView } from './route.ts';
import { issueLink, cardKey } from './runners.tsx';
import { routeSteps, stageGuide, stepGuide } from './stages.tsx';
import { link, list, table } from './ui.tsx';
import { workflows } from './workspace-graph.tsx';
import {
  countText,
  FLOW_TEXT,
  flowName,
  href,
  jump,
  pathOf,
  ranked,
  readNote,
  stageName,
  workTable,
} from './workspace-parts.tsx';
import { sharedOrder } from './workspace-picker.tsx';

export function pulse(
  state: FactoryBoardState,
  ws: Workspace,
  loaded: boolean,
  stale: boolean,
): ReactNode {
  const rows = workRows(state, ws.catalog);
  const peak = pressureOf(rows);
  const high = state.findings.filter((f) => f.level === 'HIGH').length;
  const flag = stale || ws.catalogError === true ? 'Stale · ' : '';
  const people =
    state.head.questionsWaiting === undefined ? '?' : countText(state.head.questionsWaiting);
  const waiting = ws.catalog === undefined ? people : countText(rows.filter(needsPerson).length);
  const alert = loaded ? `${countText(high)} high · ${waiting} waiting` : 'Reading…';
  const worker = loaded
    ? `${countText(state.head.slotsWork)} working · ${countText(state.head.slotsIdle)} idle`
    : 'Reading…';
  return (
    <div className="signals">
      {jump(
        'attention',
        <>
          <small>{flag}Needs attention</small>
          <b>{alert}</b>
        </>,
        {},
        high > 0 ? 'alert' : '',
      )}
      {pressureLink(peak, loaded, ws.catalog === undefined)}
      {jump(
        'contributors',
        <>
          <small>
            Workers · {loaded ? countText(state.contributors.length) : '…'} contributors
          </small>
          <b>{worker}</b>
        </>,
      )}
    </div>
  );
}
function pressureLink(
  peak: ReturnType<typeof pressureOf>,
  loaded: boolean,
  partial: boolean,
): ReactNode {
  if (peak === undefined)
    return (
      <span>
        <small>Workflow</small>
        <b>{loaded ? 'No staged work' : 'Reading stages…'}</b>
      </span>
    );
  const label = peak.blocked > 0 ? 'Bottleneck' : 'Largest queue';
  const text =
    peak.blocked > 0
      ? `${countText(peak.blocked)} of ${countText(peak.open)} flagged`
      : `${countText(peak.open)} open`;
  return jump(
    'workflows',
    <>
      <small>
        {label} · {peak.flow}
        {partial ? ' · PRs only' : ''}
      </small>
      <b>
        {stageName(peak.stage)} · {text}
      </b>
    </>,
    { flow: peak.flow, node: peak.stage, detail: 'Advanced' },
    'pressure',
  );
}
export function contributors(state: FactoryBoardState): ReactNode {
  const people = state.contributors.map((login) => {
    const cards = state.runners.filter((c) => c.login === login);
    const count = (s: string): string =>
      countText(cards.flatMap((c) => c.rows).filter((r) => r.status === s).length);
    return [
      jump('runners', `@${login}`, { contributor: login }),
      count('WORKS'),
      count('IDLE'),
      count('EXPIRED'),
      countText(cards.filter((c) => c.status === 'RUNS').length),
      jump('prs', countText(state.pulls.filter((p) => p.author === login).length), {
        author: login,
      }),
      jump('runs', countText(state.runs.filter((r) => r.login === login).length), {
        contributor: login,
      }),
    ];
  });
  const workers = state.runners.flatMap((c) =>
    c.rows
      .filter((r) => r.status === 'WORKS')
      .map((r) => [
        <a href={`#/runners/${cardKey(c)}`}>
          {c.login} / {c.machine ?? 'unknown'}
        </a>,
        r.slot,
        r.issue !== undefined ? issueLink(r.issue) : '—',
        r.stage ?? '—',
        r.step ?? '—',
        r.model,
      ]),
  );
  return (
    <>
      <p className="meta">
        Select your name to see why each worker is busy, idle or stopped. The worker list below
        shows active reservations.
      </p>
      {table(['Contributor', 'Working', 'Idle', 'Expired', 'Live runners', 'PRs', 'Runs'], people)}
      <h2>Workers reporting work</h2>
      {workers.length > 0 ? (
        table(['Contributor / machine', 'Slot', 'Issue', 'Stage', 'Step', 'Model'], workers)
      ) : (
        <p>No working slots reported.</p>
      )}
    </>
  );
}
export function needsPerson(r: WorkRow): boolean {
  return (
    r.reasons.includes('Needs answer') ||
    r.stage === 'approval' ||
    (r.flow === 'System change' && r.stage === 'merge')
  );
}
function attention(
  state: FactoryBoardState,
  rows: readonly WorkRow[],
  ws: Workspace,
  now: number,
  params: URLSearchParams,
): ReactNode {
  const waits = rows.filter(needsPerson);
  const findings = state.findings.filter((f) => f.level === 'HIGH');
  const errors = rows.filter((r) => r.reasons.length > 0 && !waits.includes(r));
  const cards = list(
    findings.map((f) => (
      <div className="action">
        {levelBadge(f.level)}
        <div>
          <b>{f.text}</b>
          <p>{ruleTodo(f.rule)}</p>
        </div>
        {link(f.url, 'Evidence ↗')}
      </div>
    )),
  );
  const group = params.get('focus') === 'checks' ? 'checks' : 'human';
  return (
    <>
      <h2>Urgent warnings · {countText(findings.length)}</h2>
      {cards !== '' ? cards : <p>No urgent warnings right now.</p>}
      {jump('diagnostics', 'All diagnostics →')}
      <div className="choices">
        {jump(
          'attention',
          `Waiting for people · ${countText(waits.length)}`,
          {},
          group === 'human' ? 'on' : '',
        )}
        {jump(
          'attention',
          `Other blockers · ${countText(errors.length)}`,
          { focus: 'checks' },
          group === 'checks' ? 'on' : '',
        )}
      </div>
      {readNote(ws, now)}
      {workTable(
        ranked(group === 'checks' ? errors : waits, ws),
        Number(params.get('page')),
        'attention',
        params,
      )}
    </>
  );
}
export function workflowReference(
  state: FactoryBoardState,
  ws: Workspace,
  params: URLSearchParams,
): ReactNode {
  const flow = flowName(params);
  const available = pathOf(flow);
  const stage = available.find((s) => s === params.get('node')) ?? available[0];
  if (stage === undefined) return <p>{FLOW_TEXT[flow]}</p>;
  const rows = workRows(state, ws.catalog).filter((r) => r.stage === stage && r.flow === flow);
  const steps = [
    ...new Set([
      ...routeSteps(stage),
      ...state.runners.flatMap((c) =>
        c.rows.flatMap((s) =>
          s.stage === stage &&
          s.step !== undefined &&
          s.status === 'WORKS' &&
          rows.some((r) => r.issue?.number === s.issue)
            ? [s.step]
            : [],
        ),
      ),
    ]),
  ];
  return (
    <section className="box">
      <h3>
        {flow} · {stageName(stage)}
      </h3>
      <nav className="stage-links" aria-label="Stage instructions">
        {available.map((s) => (
          <a
            key={s}
            aria-current={s === stage ? 'step' : undefined}
            href={href('how-it-works/workflows', { flow, node: s })}
          >
            {stageName(s)}
          </a>
        ))}
      </nav>
      {stageGuide(stage, flow)}
      {stepGuide(steps, false)}
      <a
        href={href('workflows', {
          flow,
          detail: 'Advanced',
          node: stage,
          kind: params.get('kind') ?? '',
        })}
      >
        View {stageName(stage)} outcomes →
      </a>
    </section>
  );
}
function picker(state: FactoryBoardState, ws: Workspace, view: BoardView, now: number): ReactNode {
  const params = new URLSearchParams(view.search);
  return sharedOrder(state, ws, now, params);
}
export function workspacePage(
  state: FactoryBoardState,
  view: BoardView,
  ws: Workspace,
  now: number,
): ReactNode {
  const tab = view.route.tab,
    params = new URLSearchParams(view.search);
  if (tab === 'picker') return picker(state, ws, view, now);
  if (tab === 'contributors') return contributors(state);
  const rows = workRows(state, ws.catalog);
  if (tab === 'attention') return attention(state, rows, ws, now, params);
  if (tab === 'workflows') return workflows(rows, ws, now, params);
  if (ws.catalog === undefined) return readNote(ws, now);
  const issues = rows.filter(
    (r) =>
      r.issue !== undefined &&
      (tab === 'issues' ||
        (tab === 'questions' ? r.issue.labels.includes('wait:owner') : r.flow === 'Decision')),
  );
  const flow = params.get('type') ?? '';
  const filtered = issues.filter((r) => flow === '' || r.flow === flow);
  return (
    <>
      {readNote(ws, now)}
      <div className="choices">
        {list(
          ['', ...FLOWS].map((f): ReactNode =>
            jump(tab, f === '' ? 'All' : f, { type: f }, f === flow ? 'on' : ''),
          ),
        )}
      </div>
      <h2>{countText(filtered.length)} open issues</h2>
      {workTable(ranked(filtered, ws), Number(params.get('page')), tab, params)}
    </>
  );
}
