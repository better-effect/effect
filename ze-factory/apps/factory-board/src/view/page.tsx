import type { ReactNode } from 'react';
import { list } from './ui.tsx';
import { itemPage } from './item.tsx';
import { journey } from './journey.tsx';
import { lessons, chapters, glossary, type Topic } from './help.tsx';
import { pickerFlow } from './picker-flow.tsx';
import { workspacePage, workflowReference } from './workspace.tsx';
import type { Workspace } from '../model/workflow.ts';
import { Director } from './canvas.tsx';
import { workRows, FLOWS } from '../model/workflow.ts';
import { forecast } from '../model/forecast.ts';
import { needsPerson } from './workspace.tsx';

import type { BoardHead, FactoryBoardState } from '../model/types.ts';
import { boardStatus } from '../reader/policy.ts';
import type { ReadFailure, ReadStatus } from '../reader/types.ts';
import { anchor, ageText, countdownText, digits, hhmm } from './ui.tsx';
import { pullsPending, renderDiagnostics } from './diagnostics.tsx';
import { renderOverview } from './overview.tsx';
import type { BoardView, Route, TabName } from './route.ts';
import { workerCheck, renderRunners, statusBadge } from './runners.tsx';
import { renderRuns } from './runs.tsx';
import { renderEvents, renderJobs, renderPulls, renderTotals } from './tables.tsx';

function causeText(failure: ReadFailure): string {
  switch (failure.kind) {
    case 'token':
      return '401 the token of gh is refused';
    case 'limit':
      return `${String(failure.status)} limit${failure.resetAt === undefined ? '' : `, reset at ${hhmm(failure.resetAt)}`}`;
    case 'network':
      return `network: ${failure.message}`;
    case 'http':
      return `http ${String(failure.status)}`;
    case 'answer':
      return `answer: ${failure.message}`;
    default:
      return failure satisfies never;
  }
}

function readLine(status: ReadStatus, now: number): ReactNode {
  const { lastOkAt, nextAt, limit } = status;
  const parts: ReactNode[] = [
    lastOkAt === undefined ? (
      'no read yet'
    ) : (
      <>
        read <span data-since={String(lastOkAt)}>{ageText(lastOkAt, now)}</span> ago
      </>
    ),
  ];
  if (nextAt !== undefined) {
    const left = countdownText(Math.max(nextAt, now), now);
    parts.push(
      <>
        next in <span data-next={String(nextAt)}>{left}</span>
      </>,
    );
  }
  if (limit !== undefined) {
    parts.push(`limit ${digits(limit.remaining)} / ${digits(limit.limit)}`);
  }
  parts.push(
    lastOkAt === undefined && status.failure === undefined ? (
      <span className="status">Reading…</span>
    ) : (
      statusBadge(boardStatus(status, now))
    ),
  );
  return list(parts, ' · ');
}

function skippedLink(head: BoardHead): ReactNode {
  if (head.skipped === 0) return '';
  const noun = head.skipped === 1 ? 'comment' : 'comments';
  return <> · {anchor(head.firstSkippedURL ?? '', `${String(head.skipped)} ${noun} not read`)}</>;
}

function countLine(head: BoardHead): ReactNode {
  const questions = head.questionsWaiting === undefined ? 'unknown' : String(head.questionsWaiting);
  const pulls = head.openPulls === undefined ? 'unknown' : String(head.openPulls);
  return (
    <>
      runners {String(head.runnersLive)} live · slots {String(head.slotsWork)} work,{' '}
      {String(head.slotsIdle)} idle, {String(head.slotsExpired)} expired · open PRs {pulls} ·
      questions waiting {questions}
      {skippedLink(head)}
    </>
  );
}

function statusLine(state: FactoryBoardState, status: ReadStatus, now: number): ReactNode {
  const cause =
    status.failure === undefined ? '' : <p className="cause">{causeText(status.failure)}</p>;
  return (
    <div className="head">
      <p>{readLine(status, now)}</p>
      {cause}
      <p>{countLine(state.head)}</p>
    </div>
  );
}

interface TabSpec {
  readonly tab: TabName;
  readonly href: string;
  readonly label: string;
}

const groups = [
  ['Monitor', ['overview', 'attention', 'workflows', 'picker']],
  ['Work', ['issues', 'prs', 'questions', 'decisions']],
  ['People & machines', ['director', 'contributors', 'runners', 'jobs', 'claims']],
  ['Activity', ['runs', 'events', 'analytics', 'diagnostics']],
  ['How it works', ['how-it-works', 'concepts']],
] as const;
const TABS: readonly TabSpec[] = [
  Object.freeze({ tab: 'overview', href: '#/', label: 'Overview' }),
  Object.freeze({ tab: 'attention', href: '#/attention', label: 'Needs attention' }),
  Object.freeze({ tab: 'how-it-works', href: '#/how-it-works', label: 'How it works' }),
  Object.freeze({ tab: 'workflows', href: '#/workflows', label: 'Workflows' }),
  Object.freeze({ tab: 'picker', href: '#/picker', label: 'Picker' }),
  Object.freeze({ tab: 'contributors', href: '#/contributors', label: 'Contributors' }),
  Object.freeze({ tab: 'runners', href: '#/runners', label: 'Runners' }),
  Object.freeze({ tab: 'jobs', href: '#/jobs', label: 'Jobs' }),
  Object.freeze({ tab: 'issues', href: '#/issues', label: 'Issues' }),
  Object.freeze({ tab: 'prs', href: '#/prs', label: 'PRs' }),
  Object.freeze({ tab: 'questions', href: '#/questions', label: 'Questions' }),
  Object.freeze({ tab: 'decisions', href: '#/decisions', label: 'Decisions' }),
  Object.freeze({ tab: 'runs', href: '#/runs', label: 'Runs' }),
  Object.freeze({ tab: 'events', href: '#/events', label: 'Events' }),
  Object.freeze({ tab: 'claims', href: '#/claims', label: 'Claims' }),
  Object.freeze({ tab: 'analytics', href: '#/analytics', label: 'Analytics' }),
  Object.freeze({ tab: 'diagnostics', href: '#/diagnostics', label: 'Diagnostics' }),
  Object.freeze({ tab: 'concepts', href: '#/concepts', label: 'Glossary' }),
  { tab: 'director', href: '#/director', label: 'Director' },
];
function counts(
  state: FactoryBoardState,
  ws: Workspace,
  scoped = state,
): Partial<Record<TabName, number | string>> {
  const rows = workRows(state, ws.catalog);
  const issues = rows.filter((r) => r.issue);
  const high = state.findings.filter((f) => f.level === 'HIGH').length;
  return {
    attention: high + rows.filter(needsPerson).length,
    workflows: FLOWS.length,
    picker: ws.catalog?.verified
      ? forecast(state, ws.catalog).filter((r) => r.skip === undefined && r.issue?.checked).length
      : '…',
    issues: ws.catalog ? issues.length : '…',
    prs: scoped.head.openPulls === undefined ? '…' : scoped.pulls.length,
    questions: ws.catalog
      ? issues.filter((r) => r.issue?.labels.includes('wait:owner')).length
      : (state.head.questionsWaiting ?? '…'),
    decisions: ws.catalog ? issues.filter((r) => r.flow === 'Decision').length : '…',
    director: state.head.runnersLive,
    contributors: state.contributors.length,
    runners: scoped.runners.length,
    claims: scoped.runners.flatMap((r) => r.rows).filter((r) => r.leaseUntil !== undefined).length,
    jobs: state.jobs.length,
    runs: scoped.runs.length,
    events: scoped.events.length,
    diagnostics: scoped.findings.length,
  };
}
export function renderTabs(
  state: FactoryBoardState,
  route: Route,
  ws: Workspace = {},
  all: FactoryBoardState = state,
): ReactNode {
  const badges = counts(all, ws, state);
  return groups.map(([group, tabs]) => (
    <div key={group}>
      <span className="group">{group}</span>
      {tabs.map((tab) => {
        const spec = TABS.find((t) => t.tab === tab)!;
        const value = badges[tab];
        return (
          <a
            key={tab}
            id={'tab-' + tab}
            className={
              tab === 'diagnostics' && state.findings.some((f) => f.level === 'HIGH')
                ? 'level-high'
                : undefined
            }
            href={spec.href}
            aria-current={tab === route.tab ? 'page' : undefined}
          >
            {tab === 'how-it-works' ? 'Guides' : spec.label}
            {value !== undefined && (
              <span
                className="badge"
                title={
                  tab === 'director'
                    ? 'Live runners'
                    : tab === 'picker'
                      ? 'Checked and eligible'
                      : tab === 'attention'
                        ? 'High findings plus waiting items'
                        : spec.label
                }
              >
                {value}
              </span>
            )}
          </a>
        );
      })}
    </div>
  ));
}
function learn(state: FactoryBoardState, view: BoardView, ws: Workspace): ReactNode {
  const params = new URLSearchParams(view.search);
  const topic =
    view.route.card || (params.has('journey') ? 'journey' : params.has('phase') ? 'picker' : '');
  const badges = counts(state, ws);
  if (!Object.hasOwn(lessons, topic))
    return (
      <>
        <div className="guide-grid">
          {chapters.map(([name, topics]) => (
            <section className="box" key={name}>
              <h3>{name}</h3>
              {topics.map((t) => (
                <a key={t} href={'?#/how-it-works/' + t}>
                  <b>{lessons[t][3]}</b>
                  <span>{lessons[t][0]}</span>
                </a>
              ))}
            </section>
          ))}
        </div>
      </>
    );
  const key = topic as Topic;
  const [question, explanation, action, label] = lessons[key];
  const order = chapters.flatMap(([, topics]) => topics);
  const index = order.indexOf(key);
  const previous = order[index - 1],
    next = order[index + 1];
  return (
    <>
      <div className="bar">
        <a href="?#/how-it-works">← All guides</a>
        {key !== 'journey' && (
          <a href={key === 'overview' ? '?#/' : '?#/' + key}>
            Open {label} {badges[key]} →
          </a>
        )}
      </div>
      <h2>{question}</h2>
      <p>{explanation}</p>
      <p>{action}</p>
      {key === 'workflows' && (
        <>
          {workflowReference(state, ws, params)}
          <h3>What is Intake?</h3>
          <p>
            These items have no stage label. New requests can be waiting for triage. If work already
            started, the picker checks the issue history and linked reviews for a stage it can
            safely restore. A new unblocked hotfix without a linked PR can enter planning
            automatically.
          </p>
          <h3>Where is the bottleneck?</h3>
          <p>
            The top bar shows the stage with the most flagged items. For a tie, the larger queue
            comes first. Intake and tracking records are excluded. Open the bottleneck to inspect
            failed checks, dependencies and other blockers.
          </p>
          <p>
            Stage priority is one part of the picking order.{' '}
            <a href="?#/how-it-works/picker">See how the picker compares candidates →</a>
          </p>
        </>
      )}
      {key === 'journey' && journey(params)}
      {key === 'picker' && (
        <>
          <a href="?#/how-it-works/director">How the director calls the picker →</a>
          <p>
            The director asks for a candidate when a worker is free. Only a confirmed claim lets
            that worker start.
          </p>
          {pickerFlow(state, params, ws.catalog, 'how-it-works')}
        </>
      )}
      {key === 'director' && <Director />}
      {key === 'concepts' && glossary()}
      <nav className="guide-pagination" aria-label="Guide navigation">
        {previous && (
          <a rel="prev" href={'?#/how-it-works/' + previous}>
            ← Previous · {lessons[previous][3]}
          </a>
        )}
        {next ? (
          <a rel="next" href={'?#/how-it-works/' + next}>
            Next · {lessons[next][3]} →
          </a>
        ) : (
          <a href="?#/how-it-works">Back to all guides →</a>
        )}
      </nav>
    </>
  );
}
function directorPage(state: FactoryBoardState, ws: Workspace, now: number): ReactNode {
  return (
    <>
      {workerCheck(state, ws, now)}
      <div className="bar">
        <h3>Local directors · {state.head.runnersLive} live runners</h3>
        <a href="#/runners">Worker reports →</a>
      </div>
      {state.runners.map((r) => (
        <details key={r.login + '/' + r.machine}>
          <summary>
            {r.login} / {r.machine ?? 'unknown'} · {r.rows.length} workers
          </summary>
          {renderRunners([r], now)}
        </details>
      ))}
      <details>
        <summary>How the director runs a machine</summary>
        <Director />
      </details>
      <a href="?#/how-it-works/picker">How the picker ranks candidates →</a>
    </>
  );
}
export function titleOf(tab: TabName): string {
  if (tab === 'journey') return 'Work history';
  return tab === 'prs' ? 'Pull requests' : (TABS.find((t) => t.tab === tab)?.label ?? 'Overview');
}
type TabRenderer = (
  state: FactoryBoardState,
  now: number,
  view: BoardView,
  ws: Workspace,
) => ReactNode;

const extraPage: TabRenderer = (state, now, view, ws) => workspacePage(state, view, ws, now);
const RENDERERS: Readonly<Record<TabName, TabRenderer>> = Object.freeze({
  attention: extraPage,
  workflows: extraPage,
  picker: extraPage,
  contributors: extraPage,
  issues: extraPage,
  questions: extraPage,
  decisions: extraPage,
  jobs: (state, now) => renderJobs(state.jobs, now),
  analytics: (state) => renderTotals(state.totals),
  claims: (state, now) => (
    <>
      <h2>Reported claims</h2>
      {renderRunners(
        state.runners
          .map((r) => ({ ...r, rows: r.rows.filter((s) => s.leaseUntil !== undefined) }))
          .filter((r) => r.rows.length > 0),
        now,
      )}
      {renderEvents(state.events.filter((e) => e.kind === 'CLAIM' || e.kind === 'RELEASED'))}
    </>
  ),
  journey: (_state, now, view, ws) => itemPage(view, ws, now),
  concepts: glossary,
  'how-it-works': (state, _now, view, ws) => learn(state, view, ws),
  director: (state, now, _view, ws) => directorPage(state, ws, now),
  overview: (state, now, view) => renderOverview(state, now, view.search),
  runners: (state, now) => (
    <>
      <a href="#/director">Check limits and idle workers →</a>
      {renderRunners(state.runners, now)}
      <details>
        <summary>Jobs · {state.jobs.length}</summary>
        {renderJobs(state.jobs, now)}
      </details>
    </>
  ),
  prs: (state, now, view) =>
    state.head.openPulls === undefined ? (
      <>
        <h2>OPEN PRS (unknown)</h2>
        {pullsPending(state)}
      </>
    ) : (
      renderPulls(state.pulls, now, view.pulls)
    ),
  runs: (state, now, view) => (
    <>
      {renderRuns(state.runs, now, view.runs)}
      <details>
        <summary>Run totals</summary>
        {renderTotals(state.totals)}
      </details>
    </>
  ),
  events: (state) => renderEvents(state.events),
  diagnostics: (state, now) => renderDiagnostics(state, now),
});

export function renderBoard(
  state: FactoryBoardState,
  status: ReadStatus,
  now: number,
  view: BoardView,
  ws: Workspace = {},
): ReactNode {
  const tab = view.route.tab;
  const content = RENDERERS[tab](state, now, view, ws);
  if (tab === 'how-it-works' || tab === 'journey')
    return (
      <>
        {content}
        {statusLine(state, status, now)}
      </>
    );
  const params = new URLSearchParams(view.search);
  return (
    <>
      {tab === 'picker' && (params.get('help') === 'picker' || params.has('detail'))
        ? pickerFlow(state, params, ws.catalog)
        : null}
      {content}
      {statusLine(state, status, now)}
    </>
  );
}
export function renderFailure(message: string): ReactNode {
  return <p className="cause">The board could not start: {message}</p>;
}
