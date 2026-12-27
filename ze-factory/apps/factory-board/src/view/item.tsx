import { workflowOf } from '@better-effect/tools-pick/workflows';
import { Canvas, Sequence, type Point, type Link } from './canvas.tsx';
import type { ReactNode } from 'react';
import { list } from './ui.tsx';
import { forks, stageGuide, routeSteps, stepGuide } from './stages.tsx';
import { LEASE_MS } from '@better-effect/zf-model';
import { holderOf, markerKeyOfLine } from '@better-effect/zf-process-rules';
import { BOARD_CONFIG } from '../config.ts';
import { workflow, stageOf, KINDS, matchesKind } from '../model/workflow.ts';
import type { Workspace, WorkItem } from '../model/workflow.ts';
import type { RecordItem, History, Related, Moment } from '../model/history.ts';
import type { BoardView } from './route.ts';
import { link, sinceAt } from './ui.tsx';

function address(n: number, fields: Record<string, string> = {}): string {
  return '?' + new URLSearchParams(fields).toString() + '#/journey/' + String(n);
}
function ref(r: Related): ReactNode {
  const title = '#' + String(r.number) + ' · ' + r.title;
  return r.url.startsWith('https://github.com/' + BOARD_CONFIG.repo + '/') ? (
    <a href={address(r.number)}>{title}</a>
  ) : (
    link(r.url, title)
  );
}
function relatedList(title: string, items: readonly Related[]): ReactNode {
  if (!items.length) return '';
  return (
    <section className="relations">
      <h3>{title}</h3>
      {list(
        items.map((i) => (
          <div>
            <small>{i.state}</small> {ref(i)}
          </div>
        )),
      )}
    </section>
  );
}
const names: Readonly<Record<string, string>> = {
  plan: 'Planning',
  'plan-review': 'Plan review',
  red: 'Writing tests',
  'red-review': 'Test review',
  green: 'Implementation',
  'code-review': 'Code review',
  merge: 'Merge',
  decide: 'Choosing an option',
  approval: 'Human approval',
  'no stage': 'No stage assigned',
  'conflicting stages': 'Conflicting stage labels',
};
function name(stage: string): string {
  return Object.hasOwn(names, stage) ? names[stage]! : stage;
}
const roles: Readonly<Record<string, string>> = {
  plan: 'The planner writes or updates the plan.',
  'plan-review': 'A reviewer checks the plan and decides whether new tests are needed.',
  red: 'A test writer reproduces the problem or defines the new behavior.',
  'red-review': 'A reviewer checks the tests.',
  green: 'The developer proposes a patch. The director applies it and runs the tests.',
  'code-review': 'A reviewer checks the latest code and test results.',
  merge: 'The merge worker checks whether the approved version can join the queue.',
  decide: 'Independent reviewers consider the options.',
  approval: 'A person needs to approve or reject the decision.',
};
function next(input: {
  entry: RecordItem;
  issue: RecordItem | undefined;
  pull: RecordItem | undefined;
  stage: string;
  claim: string | undefined;
  skip: string | undefined;
  tracking: boolean;
}): string {
  const { entry, issue, pull, stage, claim, skip, tracking } = input;
  if (entry.state === 'MERGED')
    return 'GitHub merged this change. Check the linked issue for any remaining work.';
  if (entry.state === 'CLOSED') return 'This record is closed. No further step is scheduled here.';
  if (issue?.labels.includes('wait:owner'))
    return 'A person needs to answer the latest question on the issue.';
  if (claim) return claim + ' has the reservation. Watch for a handoff or a release.';
  if (tracking && issue && entry.kind === 'Issue')
    return issue.total > issue.completed
      ? 'Follow the unfinished child issues below. Their owners move each piece forward.'
      : 'The owner can check the scope and decide whether to close this tracking issue.';
  if (stage === 'approval') return 'A person must approve or reject the proposed decision.';
  if (issue?.blockers.length && (skip?.includes('dependenc') || stage === 'no stage'))
    return 'Open the unfinished dependencies below. Check again when they close.';
  if (pull?.queued)
    return 'GitHub is checking the queued change. It can merge if those checks pass.';
  if (pull?.state === 'OPEN') {
    if (pull.draft)
      return 'The author can keep working on the draft. It needs to be ready before final review.';
    if (pull.mergeable === 'CONFLICTING')
      return 'The conflicting changes need to be reconciled before merging.';
    if (pull.checks === 'PENDING' && (stage === 'code-review' || stage === 'merge' || !issue))
      return 'Wait for the current automatic checks. If one fails, the developer investigates before the change can merge.';
    if (['ERROR', 'FAILURE'].includes(pull.checks))
      return 'Check the failed tests on the latest commit. The change needs passing checks before it can merge.';
    if (pull.review === 'CHANGES_REQUESTED')
      return 'The author needs to address the review comments and request another review.';
    if (stage === 'merge' && issue?.labels.includes('system-change'))
      return 'A person must merge this system change.';
  }
  if (skip && stage !== 'no stage')
    return 'The picker skipped this work. Check the reported reason before trying again.';
  if (stage === 'conflicting stages')
    return 'Check the most recent handoff before correcting the conflicting labels.';
  if (stage === 'no stage') {
    if (entry.kind === 'PR')
      return 'Check the latest PR review and checks. No delivery stage has been recorded for this change.';
    if (issue?.labels.includes('priority:hotfix'))
      return 'A free worker checks the history. A new unblocked hotfix without a PR can enter planning automatically.';
    if (!issue)
      return 'No linked issue was identified. Check the pull request for its next review or merge requirement.';
    if (workflow(issue.labels) === 'Process')
      return 'Check the latest process request and its validation results. These tasks may have no delivery stage.';
    return 'Check the last handoff. A worker can restore a missing stage from history. New work without a handoff waits for intake.';
  }
  return Object.hasOwn(roles, stage)
    ? roles[stage]!
    : 'Check the latest recorded update for the next action.';
}
function date(value: string): string {
  return value.replace('T', ' ').slice(0, 16);
}
function eventCard(event: Moment): ReactNode {
  return (
    <li>
      <div>
        <b>{event.actor}</b> · {event.action}
      </div>
      <small>
        {date(event.at)} UTC · {link(event.url, '#' + String(event.source) + ' ↗')}
      </small>
      {event.note ? <p>{event.note}</p> : ''}
    </li>
  );
}
function timeline(
  entry: RecordItem,
  events: readonly Moment[],
  params: URLSearchParams,
): ReactNode {
  const stops = events.flatMap((v, i) =>
    v.group === 'stage' ||
    v.marker !== undefined ||
    (v.group === 'work' && Boolean(markerKeyOfLine(v.note.split('\n')[0] ?? ''))) ||
    v.action.startsWith('Submitted ') ||
    v.action === 'Approved the work' ||
    v.action === 'Requested changes' ||
    v.action.startsWith('Review ·')
      ? [i]
      : [],
  );
  const selected = Number(params.get('moment') ?? '-1');
  const start = stops.includes(selected) ? selected : -1;
  const end = stops.find((i) => i > start) ?? events.length;
  const filter = params.get('show') ?? 'all';
  const slice = start === -1 ? events : events.slice(start, end);
  const shown = slice.filter((event) => filter === 'all' || event.group === filter);
  const diagram = list(
    stops.map((i) => {
      const event = events[i]!;
      const label =
        event.marker?.kind === 'claim' && event.marker.step
          ? name(event.marker.stage) + ' · ' + event.marker.step.replaceAll('-', ' ')
          : event.action.replace(/^Added stage:(.+)$/u, (_, s: string) => name(s));
      return (
        <a
          href={address(entry.number, { moment: String(i) })}
          aria-current={i === start ? 'step' : undefined}
        >
          <b>{label}</b>
          <small>
            #{String(event.source)} · {date(event.at)}
          </small>
          <span>{event.actor}</span>
        </a>
      );
    }),
  );
  const filters = list(
    [
      ['all', 'All'],
      ['work', 'Work & labels'],
      ['code', 'Commits & reviews'],
      ['discussion', 'Comments'],
    ].map(([key = 'all', title = '']) => (
      <a
        className={key === filter ? 'on' : ''}
        href={address(entry.number, {
          ...(start === -1 ? {} : { moment: String(start) }),
          show: key,
        })}
      >
        {title}
      </a>
    )),
  );
  return (
    <div className="record-grid">
      <section>
        <div className="bar">
          <h3>Recorded path</h3>
          <a href={address(entry.number)}>Full history</a>
        </div>
        <p className="meta">Choose a point to see what happened until the next one.</p>
        <nav className="record-path" aria-label="Recorded milestones">
          {diagram}
        </nav>
      </section>
      <section>
        <h3>
          {start === -1 ? 'All activity' : events[start]!.action} · {String(shown.length)}
        </h3>
        <div className="choices">{filters}</div>
        <p className="meta">Newest first · Times in UTC</p>
        <ol className="record-events">
          {list(shown.toReversed().map(eventCard)) || (
            <li>No matching events in this part of the journey.</li>
          )}
        </ol>
      </section>
    </div>
  );
}

function trail(
  events: readonly Moment[],
  number: number,
  where: string,
  selected: number,
  open: boolean,
): ReactNode {
  const nodes = events.flatMap((v, i) => {
    const marker = v.marker;
    const label =
      marker?.kind === 'claim'
        ? name(marker.stage) + ' · ' + (marker.step?.replaceAll('-', ' ') || 'reserved')
        : marker?.kind === 'released'
          ? 'Released · ' + marker.reason
          : v.group === 'stage' ||
              marker ||
              (markerKeyOfLine(v.note.split(/\r?\n/u)[0] ?? '') && v.group === 'work') ||
              v.action.startsWith('Review ·')
            ? v.action.replace(/^Added stage:(.+)$/u, (_, s: string) => name(s))
            : '';
    if (!label) return [];
    return [
      {
        title: label,
        href: address(number, { moment: String(i) }),
        subtitle: v.actor + ' · #' + String(v.source) + ' · ' + date(v.at) + ' UTC',
        tone: selected === i ? 'now' : 'past',
      },
    ];
  });
  const before = nodes.slice(0, -4);
  const chosen = events[selected];
  const evidence = chosen ? <ul className="record-events">{eventCard(chosen)}</ul> : '';
  const older = before.length ? (
    <details
      data-lesson={`prior-${String(number)}`}
      open={selected >= 0 && selected < events.length - 4}
    >
      <summary>+ {String(before.length)} earlier steps</summary>
      <div className="trail">
        {list(
          before.map((n) => (
            <a href={n.href}>
              <b>{n.title}</b>
              <small>{n.subtitle}</small>
            </a>
          )),
        )}
      </div>
    </details>
  ) : (
    ''
  );
  return (
    <>
      <div className="bar">
        <h3>Actual path</h3>
        <a href={address(number)}>All activity ↓</a>
      </div>
      {older}
      <Sequence
        items={[
          ...nodes.slice(-4),
          {
            title: (open ? 'Now · ' : 'Final state · ') + where,
            tone: open ? 'current' : 'past',
            shape: open ? 'stage' : 'terminal',
          },
        ]}
      />
      {evidence}
    </>
  );
}

function intake(
  entry: RecordItem,
  source: RecordItem,
  tracking: boolean,
  where: string,
  nextStep: string,
): ReactNode {
  const paths: [string, string][] = [];
  if (tracking && entry.kind === 'Issue') {
    if (source.completed < source.total)
      paths.push(['Child issues still open', 'Follow the unfinished work below']);
    paths.push(['All child issues closed', 'Owner checks the scope and can close the parent']);
  } else if (entry.kind === 'PR' && source.kind === 'PR') {
    paths.push(
      ['One linked issue identified', 'Follow its workflow'],
      ['No issue identified', 'Inspect PR checks and review on GitHub'],
    );
  } else if (source.labels.includes('wait:owner')) {
    paths.push(
      ['No reply yet', 'Wait for the owner'],
      ['Owner replies', 'Check the latest handoff and stage'],
    );
  } else if (where === 'Conflicting stage labels') {
    paths.push(['Labels disagree', 'Resolve the conflict before choosing a step']);
  } else if (workflow(source.labels) === 'Process') {
    paths.push(
      ['Request received', 'Follow the process instructions'],
      ['Work submitted', 'Check the validation results'],
    );
  } else {
    paths.push(['Clear handoff in history', 'Recover the recorded stage']);
    if (source.labels.includes('priority:hotfix'))
      paths.push([
        'New hotfix without a PR, history or blockers',
        'Planning after the picker checks eligibility',
      ]);
    paths.push(['Unclear or incomplete history', 'Wait for intake']);
  }
  const points: Point[] = [
    { id: 'current', title: where, hint: nextStep, tone: 'current', shape: 'stage' },
  ];
  const links: Link[] = [];
  paths.forEach(([condition, target], index) => {
    const id = 'outcome-' + index;
    points.push(
      { id, title: condition, shape: 'outcome' },
      { id: 'to-' + index, title: target, shape: 'action' },
    );
    links.push({ from: 'current', to: id }, { from: id, to: 'to-' + index });
  });
  return (
    <section aria-label="Possible transitions">
      <p>{nextStep}</p>
      <Canvas data={{ points, links }} height={Math.max(180, paths.length * 105 + 50)} />
      <details>
        <summary>Read the possible outcomes</summary>
        {paths.map(([condition, target]) => (
          <p key={condition}>
            <strong>{condition}</strong> → {target}
          </p>
        ))}
      </details>
    </section>
  );
}
function summary(
  history: History,
  ws: Workspace,
  now: number,
  events: readonly Moment[],
  selected: number,
): ReactNode {
  const { entry, linked } = history;
  const issue = entry.kind === 'Issue' ? entry : linked;
  const pull = entry.kind === 'PR' ? entry : linked;
  const source = issue ?? entry;
  const report = ws.catalog?.issues.find((i) => i.number === issue?.number);
  const item: WorkItem = {
    number: source.number,
    title: source.title,
    labels: source.labels,
    blocking: report?.blocking ?? 0,
    blockedBy: source.blockers.length,
  };
  const stage = stageOf(item);
  const flow = workflow(source.labels);
  const tracking = flow === 'Tracking' || (source.total > 0 && stage === 'no stage');
  const kinds = KINDS.filter((kind) =>
    matchesKind({ issue: item, pulls: [], flow, stage, reasons: [] }, kind),
  );
  const badges = [entry.kind, entry.state, flow, ...kinds, ...source.labels, ...entry.labels];
  const markers = (issue?.events ?? []).flatMap((v) => (v.marker ? [v.marker] : []));
  const holder = holderOf(markers, now, LEASE_MS);
  const claim = holder?.worker;
  const open = entry.state === 'OPEN';
  const skip =
    issue?.state === 'OPEN' && open && report && stageOf(report) === stage
      ? report.skip
      : undefined;
  const facts: string[] = [];
  if (skip && !tracking) facts.push('Picker · ' + skip);
  if (open && tracking && entry.kind === 'Issue' && source.total > source.completed)
    facts.push(String(source.total - source.completed) + ' unfinished child issues');
  if (open && issue?.labels.includes('wait:owner')) facts.push('Waiting for an answer');
  if (open && issue?.blockers.length)
    facts.push(
      issue.blockers.length === 1
        ? '1 open dependency'
        : String(issue.blockers.length) + ' open dependencies',
    );
  if (open && stage === 'conflicting stages') facts.push(name(stage));
  if (open && pull?.state === 'OPEN') {
    if (pull.draft) facts.push('Draft PR');
    if (pull.mergeable === 'CONFLICTING') facts.push('Merge conflict');
    if (pull.checks && pull.checks !== 'SUCCESS') facts.push('Checks · ' + pull.checks);
    if (pull.review && pull.review !== 'APPROVED')
      facts.push('Review · ' + pull.review.replaceAll('_', ' '));
    if (pull.mergeStatus === 'BLOCKED') facts.push('GitHub blocks merging');
  }
  const where = !open
    ? entry.state
    : tracking && entry.kind === 'Issue'
      ? 'Tracking work'
      : entry.kind === 'PR' && stage === 'no stage'
        ? entry.queued
          ? 'In merge queue'
          : entry.draft
            ? 'Draft'
            : 'Open PR'
        : name(stage);
  const nextStep = next({ entry, issue, pull, stage, claim, skip, tracking });
  const signal =
    stage === 'code-review' && pull?.state === 'OPEN'
      ? pull.mergeable === 'CONFLICTING'
        ? 'code-conflict'
        : ['ERROR', 'FAILURE'].includes(pull.checks)
          ? 'code-failed-check'
          : pull.checks === 'PENDING'
            ? 'running'
            : ''
      : stage === 'merge' && pull?.queued
        ? 'queued'
        : '';
  const liveStep = holder?.stage === stage ? (holder.step ?? '') : '';
  const graph =
    tracking && entry.kind === 'Issue'
      ? ''
      : forks(
          stage,
          flow,
          signal,
          liveStep,
          ws.catalog?.issues.reduce<Record<string, number>>((totals, issue) => {
            if (workflow(issue.labels) === flow) {
              const key = stageOf(issue);
              totals[key] = (totals[key] ?? 0) + 1;
            }
            return totals;
          }, {}),
          { kind: workflowOf(source), detail: 'Overview' },
        );
  const active = holder ? holder.worker + ' · ' + (holder.step ?? 'Working') : '';
  const children = source.total ? (
    <>
      <p>
        <b>
          {String(source.completed)} of {String(source.total)} child issues closed
        </b>
      </p>
      <progress value={String(source.completed)} max={String(source.total)}></progress>
    </>
  ) : (
    ''
  );
  return (
    <section className="box record">
      <div className="bar">
        <h2>
          #{String(entry.number)} · {entry.title}
        </h2>
        {link(entry.url, 'GitHub ↗')}
      </div>
      <div className="tags">{list([...new Set(badges)].map((label) => <span>{label}</span>))}</div>
      {linked ? (
        <p>
          Linked {linked.kind} · {ref(linked)}
        </p>
      ) : (
        ''
      )}
      {children}
      {trail(events, entry.number, where, selected, open)}
      <div className="record-status">
        <div>
          <small>Where it is</small>
          <b>{where}</b>
          {active}
          {pull ? (
            <p>
              PR #{String(pull.number)} · {pull.state}
              {pull.queued ? ' · Queued' : ''}
              {pull.checks ? ' · Checks ' + pull.checks : ''}
              {pull.review ? ' · ' + pull.review.replaceAll('_', ' ') : ''}
            </p>
          ) : (
            ''
          )}
        </div>
        <div>
          <small>What might hold it up</small>
          {facts.length
            ? list(facts.map((f) => <p className="danger">{f}</p>))
            : open
              ? 'No blocker reported in the available data.'
              : 'Finished or closed.'}
        </div>
        <div>
          <small>Likely next step</small>
          {nextStep}
        </div>
      </div>
      <p className="meta">
        History read {sinceAt(history.at, now)} ago ·{' '}
        {ws.catalog ? (
          <>
            {'Picker snapshot '}
            {sinceAt(ws.catalog.at, now)}
            {' ago'}
          </>
        ) : (
          'Picker report unavailable'
        )}
        {report?.checked && open ? ' · On the picker shortlist' : ''}
      </p>
      {open ? (
        <>
          <h3>What can happen next</h3>
          {facts.length ? (
            <p className="meta">
              These branches describe the workflow. A blocker can prevent the next step from
              starting.
            </p>
          ) : (
            ''
          )}
          {graph ? (
            <>
              {graph}
              {stageGuide(stage, flow)}
              {stepGuide(routeSteps(stage), false)}
            </>
          ) : (
            intake(entry, source, tracking, where, nextStep)
          )}
        </>
      ) : (
        ''
      )}
    </section>
  );
}
export function itemPage(view: BoardView, ws: Workspace, now: number): ReactNode {
  const n = Number(view.route.card);
  const history = ws.history;
  if (!n)
    return (
      <p>
        Choose Journey beside an item in <a href="?#/issues">Issues</a> or <a href="?#/prs">PRs</a>{' '}
        to see its history.
      </p>
    );
  if (!history || history.entry.number !== n)
    return (
      <>
        {ws.historyError ? (
          <p className="cause">
            Could not read #{String(n)}. Check the number or{' '}
            {link(
              'https://github.com/' + BOARD_CONFIG.repo + '/issues/' + String(n),
              'open GitHub ↗',
            )}
            . Retrying automatically.
          </p>
        ) : (
          <p role="status">Reading the history of #{String(n)}…</p>
        )}
      </>
    );
  const { entry, linked } = history;
  const events = [...entry.events, ...(linked?.events ?? [])].toSorted(
    (a, b) => Date.parse(a.at) - Date.parse(b.at),
  );
  const issue = entry.kind === 'Issue' ? entry : linked;
  const children = issue?.children ?? [];
  const omitted = entry.omitted + (linked?.omitted ?? 0);
  const warnings = [
    ws.historyError ? 'Refresh failed. Showing the previous history.' : '',
    history.partial ? 'The linked record could not be loaded.' : '',
    omitted ? String(omitted) + ' other GitHub events are not shown.' : '',
    issue && issue.total > children.length ? 'Showing the first 100 children.' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <>
      {summary(
        history,
        ws,
        now,
        events,
        Number(new URLSearchParams(view.search).get('moment') ?? '-1'),
      )}
      {warnings ? <p className="meta">{warnings}</p> : ''}
      {relatedList('Waiting on', issue?.blockers ?? [])}
      {relatedList('Parent', issue?.parent ? [issue.parent] : [])}
      {relatedList(
        'Related work',
        entry.related.filter((r) => r.number !== linked?.number),
      )}
      {children.length ? (
        <details>
          <summary>Child issues · {String(children.length)}</summary>
          {relatedList('Open a child journey', children)}
        </details>
      ) : (
        ''
      )}
      {timeline(entry, events, new URLSearchParams(view.search))}
    </>
  );
}
