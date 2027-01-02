import { reviewPanel } from './review-analytics.tsx';
import { Architecture } from './architecture.tsx';
import type { ReactNode } from 'react';
import { itemPage } from './item.tsx';
import { journey } from './journey.tsx';
import { lessons, chapters, glossary } from './help.tsx';
import type { Topic } from './help.tsx';
import { pickerFlow } from './picker-flow.tsx';
import { needsPerson, workspacePage, workflowReference } from './workspace.tsx';
import type { Workspace } from '../model/workflow.ts';
import { Director } from './canvas.tsx';
import { FLOWS } from '@better-effect/tools-pick/workflows';
import { workRows } from '../model/workflow.ts';
import { forecast } from '../model/forecast.ts';

import type { BoardHead, FactoryBoardState } from '../model/types.ts';
import { boardStatus } from '../reader/policy.ts';
import type { ReadFailure, ReadStatus } from '../reader/types.ts';
import { anchor, ageText, countdownText, digits, hhmm, list } from './ui.tsx';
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

const groups: readonly (readonly [string, readonly TabName[]])[] = Object.freeze([
  Object.freeze([
    'Monitor',
    Object.freeze(['overview', 'attention', 'workflows', 'picker'] as const),
  ] as const),
  Object.freeze([
    'Work',
    Object.freeze(['issues', 'prs', 'questions', 'decisions'] as const),
  ] as const),
  Object.freeze([
    'People & machines',
    Object.freeze(['director', 'contributors', 'runners', 'jobs', 'claims'] as const),
  ] as const),
  Object.freeze([
    'Activity',
    Object.freeze(['runs', 'events', 'analytics', 'diagnostics'] as const),
  ] as const),
  Object.freeze(['Architecture', Object.freeze(['architecture'] as const)] as const),
  Object.freeze(['How it works', Object.freeze(['how-it-works', 'concepts'] as const)] as const),
]);
const TABS: readonly TabSpec[] = Object.freeze([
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
  Object.freeze({ tab: 'architecture', href: '#/architecture', label: 'Factory startup' }),
  Object.freeze({ tab: 'director', href: '#/director', label: 'Director' }),
]);
const BADGE_TITLES: Readonly<Partial<Record<TabName, string>>> = Object.freeze({
  director: 'Live runners',
  picker: 'Checked and eligible',
  attention: 'High findings plus waiting items',
});
function counts(
  state: FactoryBoardState,
  ws: Workspace,
  scoped = state,
): Partial<Record<TabName, number | string>> {
  const rows = workRows(state, ws.catalog);
  const issues = rows.filter((r) => r.issue !== undefined);
  const high = state.findings.filter((f) => f.level === 'HIGH').length;
  return {
    attention: high + rows.filter(needsPerson).length,
    workflows: FLOWS.length,
    picker:
      ws.catalog?.verified === true
        ? forecast(state, ws.catalog).filter(
            (r) => r.skip === undefined && r.issue?.checked === true,
          ).length
        : '…',
    issues: ws.catalog ? issues.length : '…',
    prs: scoped.head.openPulls === undefined ? '…' : scoped.pulls.length,
    questions: ws.catalog
      ? issues.filter((r) => r.issue?.labels.includes('wait:owner') === true).length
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
  const high = state.findings.some((f) => f.level === 'HIGH');
  const tabLink = (tab: TabName): ReactNode => {
    const spec = TABS.find((t) => t.tab === tab);
    if (!spec) return null;
    const value = badges[tab];
    return (
      <a
        key={tab}
        id={`tab-${tab}`}
        className={tab === 'diagnostics' && high ? 'level-high' : undefined}
        href={spec.href}
        aria-current={tab === route.tab ? 'page' : undefined}
      >
        {tab === 'how-it-works' ? 'Guides' : spec.label}
        {value !== undefined && (
          <span className="badge" title={BADGE_TITLES[tab] ?? spec.label}>
            {value}
          </span>
        )}
      </a>
    );
  };
  return groups.map(([group, tabs]) => (
    <div key={group}>
      <span className="group">{group}</span>
      {tabs.map(tabLink)}
    </div>
  ));
}
function isTopic(value: string): value is Topic {
  return Object.hasOwn(lessons, value);
}
function topicOf(card: string, params: URLSearchParams): string {
  if (card !== '') return card;
  if (params.has('journey')) return 'journey';
  return params.has('phase') ? 'picker' : '';
}
function guideIndex(): ReactNode {
  return (
    <div className="guide-grid">
      {chapters.map(([name, topics]) => (
        <section className="box" key={name}>
          <h3>{name}</h3>
          {topics.map((t) => (
            <a key={t} href={`?#/how-it-works/${t}`}>
              <b>{lessons[t][3]}</b>
              <span>{lessons[t][0]}</span>
            </a>
          ))}
        </section>
      ))}
    </div>
  );
}
function topicBody(
  topic: Topic,
  state: FactoryBoardState,
  ws: Workspace,
  params: URLSearchParams,
): ReactNode {
  if (topic === 'journey') return journey(params);
  if (topic === 'director') return <Director />;
  if (topic === 'concepts') return glossary();
  if (topic === 'picker')
    return (
      <>
        <a href="?#/how-it-works/director">How the director calls the picker →</a>
        <p>
          The director asks for a candidate when a worker is free. Only a confirmed claim lets that
          worker start.
        </p>
        {pickerFlow(state, params, ws.catalog, 'how-it-works')}
      </>
    );
  if (topic !== 'workflows') return null;
  return (
    <>
      {workflowReference(state, ws, params)}
      <h3>What is Intake?</h3>
      <p>
        These items have no stage label. New requests can be waiting for triage. If work already
        started, the picker checks the issue history and linked reviews for a stage it can safely
        restore. A new unblocked hotfix without a linked PR can enter planning automatically.
      </p>
      <h3>Where is the bottleneck?</h3>
      <p>
        The top bar shows the stage with the most flagged items. For a tie, the larger queue comes
        first. Intake and tracking records are excluded. Open the bottleneck to inspect failed
        checks, dependencies and other blockers.
      </p>
      <p>
        Stage priority is one part of the picking order.{' '}
        <a href="?#/how-it-works/picker">See how the picker compares candidates →</a>
      </p>
    </>
  );
}
function pagination(topic: Topic): ReactNode {
  const order = chapters.flatMap(([, topics]) => topics);
  const index = order.indexOf(topic);
  const previous = order[index - 1];
  const next = order[index + 1];
  return (
    <nav className="guide-pagination" aria-label="Guide navigation">
      {previous !== undefined && (
        <a rel="prev" href={`?#/how-it-works/${previous}`}>
          ← Previous · {lessons[previous][3]}
        </a>
      )}
      {next === undefined ? (
        <a href="?#/how-it-works">Back to all guides →</a>
      ) : (
        <a rel="next" href={`?#/how-it-works/${next}`}>
          Next · {lessons[next][3]} →
        </a>
      )}
    </nav>
  );
}
function learn(state: FactoryBoardState, view: BoardView, ws: Workspace): ReactNode {
  const params = new URLSearchParams(view.search);
  const topic = topicOf(view.route.card, params);
  if (!isTopic(topic)) return guideIndex();
  const [question, explanation, action, label] = lessons[topic];
  return (
    <>
      <div className="bar">
        <a href="?#/how-it-works">← All guides</a>
        {topic !== 'journey' && (
          <a href={topic === 'overview' ? '?#/' : `?#/${topic}`}>
            Open {label} {counts(state, ws)[topic]} →
          </a>
        )}
      </div>
      <h2>{question}</h2>
      <p>{explanation}</p>
      <p>{action}</p>
      {topicBody(topic, state, ws, params)}
      {pagination(topic)}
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
        <details key={`${r.login}/${r.machine ?? 'undefined'}`}>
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

const extraPage: TabRenderer = (state, now, view, ws): ReactNode =>
  workspacePage(state, view, ws, now);
const RENDERERS: Readonly<Record<TabName, TabRenderer>> = Object.freeze({
  attention: extraPage,
  workflows: extraPage,
  picker: extraPage,
  contributors: extraPage,
  issues: extraPage,
  questions: extraPage,
  decisions: extraPage,
  jobs: (state, now): ReactNode => renderJobs(state.jobs, now),
  analytics: (state): ReactNode => (
    <>
      {reviewPanel(state.reviewAnalytics)}
      {renderTotals(state.totals)}
    </>
  ),
  claims: (state, now): ReactNode => (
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
  journey: (_state, now, view, ws): ReactNode => itemPage(view, ws, now),
  architecture: () => <Architecture />,
  concepts: glossary,
  'how-it-works': (state, _now, view, ws): ReactNode => learn(state, view, ws),
  director: (state, now, _view, ws): ReactNode => directorPage(state, ws, now),
  overview: (state, now, view): ReactNode => renderOverview(state, now, view.search),
  runners: (state, now): ReactNode => (
    <>
      <a href="#/director">Check limits and idle workers →</a>
      {renderRunners(state.runners, now)}
      <details>
        <summary>Jobs · {state.jobs.length}</summary>
        {renderJobs(state.jobs, now)}
      </details>
    </>
  ),
  prs: (state, now, view): ReactNode =>
    state.head.openPulls === undefined ? (
      <>
        <h2>OPEN PRS (unknown)</h2>
        {pullsPending(state)}
      </>
    ) : (
      renderPulls(state.pulls, now, view.pulls)
    ),
  runs: (state, now, view): ReactNode => (
    <>
      {renderRuns(state.runs, now, view.runs)}
      <details>
        <summary>Run totals</summary>
        {renderTotals(state.totals)}
      </details>
    </>
  ),
  events: (state): ReactNode => renderEvents(state.events),
  diagnostics: (state, now): ReactNode => renderDiagnostics(state, now),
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
